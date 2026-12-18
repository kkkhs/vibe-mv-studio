#!/usr/bin/env python3
"""Cross-platform local video subtitle extractor for vibe-mv-studio.

3-stage pipeline:
  1. Soft subtitle stream export via ffprobe/ffmpeg (0 OCR cost when present)
  2. Hardcoded subtitle extraction with bottom-band crop, pixel-diff frame skipping,
     and pluggable OCR backends:
       - macOS: Apple Vision (auto-compiled scripts/vision_ocr.swift -> .cache/vision_ocr)
       - Windows/Linux: RapidOCR (rapidocr-onnxruntime, PP-OCRv4 ONNX)
       - Windows fallback: native WinRT Windows.Media.Ocr via PowerShell
  3. Optional local Whisper ASR fallback (--asr-fallback)
"""
from __future__ import annotations

import argparse
from collections import Counter
from difflib import SequenceMatcher
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from typing import Any

CJK_RE = re.compile(r"[\u4e00-\u9fff]")
LATIN_RE = re.compile(r"[A-Za-z]")
PUNCT_ONLY_RE = re.compile(r"^[\W_]+$", re.UNICODE)
CREDIT_NOISE_RE = re.compile(
    r"(?:字幕组|压制|校对|时间轴|翻译\s*[:：]|后期\s*[:：]|片源\s*[:：]|仅供学习交流)"
)
MUSIC_PLACEHOLDER_RE = re.compile(
    r"^[♪♫🎵🎶\s\[\]()【】\-—~]*(?:音乐|music|instrumental|bgm|纯音乐|间奏)?[♪♫🎵🎶\s\[\]()【】\-—~]*$",
    re.IGNORECASE,
)
SRT_BLOCK_RE = re.compile(
    r"(\d{2}:\d{2}:\d{2}[,\.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,\.]\d{3})[^\n]*\n([\s\S]*?)(?=\n\n|\Z)"
)
HTML_TAG_RE = re.compile(r"<[^>]+>|\{\\[^}]+\}")
TEXT_SUB_CODECS = {"subrip", "srt", "ass", "ssa", "mov_text", "webvtt", "text"}


def find_media_binary(repo_root: Path, name: str) -> str | None:
    exe = f"{name}.exe" if os.name == "nt" else name
    compositor_candidates = list((repo_root / "node_modules" / "@remotion").glob(f"compositor-*/{exe}"))
    for cand in compositor_candidates:
        if cand.is_file():
            return str(cand)
    sys_bin = shutil.which(name)
    if sys_bin:
        return sys_bin
    return None


def run_media_bin(bin_path: str, args: list[str]) -> subprocess.CompletedProcess[str]:
    """Run bundled ffmpeg/ffprobe with its parent directory on DYLD_LIBRARY_PATH / LD_LIBRARY_PATH."""
    bin_dir = str(Path(bin_path).resolve().parent)
    env = os.environ.copy()
    for var in ("DYLD_LIBRARY_PATH", "LD_LIBRARY_PATH"):
        prev = env.get(var, "")
        env[var] = f"{bin_dir}{os.pathsep}{prev}" if prev else bin_dir
    return subprocess.run(
        [bin_path, *args],
        cwd=bin_dir,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def fmt_lrc_time(sec: float) -> str:
    sec = max(0.0, sec)
    mins = int(sec // 60)
    rem = sec - mins * 60
    return f"[{mins:02d}:{rem:05.2f}]"


def parse_srt_ts(ts: str) -> float:
    ts = ts.replace(",", ".")
    h, m, s = ts.split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


def has_cjk(text: str) -> bool:
    return bool(CJK_RE.search(text))


def select_lang_text(lines: list[dict[str, Any]], lang: str, prefer_zh: bool) -> tuple[str, float]:
    clean: list[dict[str, Any]] = []
    for item in lines:
        txt = str(item.get("text", "")).strip()
        conf = float(item.get("confidence", 1.0))
        if not txt or conf < 0.45 or PUNCT_ONLY_RE.match(txt) or CREDIT_NOISE_RE.search(txt):
            continue
        clean.append({"text": txt, "confidence": conf, "y": float(item.get("y", 0.5))})
    if not clean:
        return "", 0.0

    zh_lines = [c for c in clean if has_cjk(c["text"])]
    en_lines = [c for c in clean if not has_cjk(c["text"]) and LATIN_RE.search(c["text"])]

    if lang == "zh":
        if not zh_lines:
            return "", 0.0
        return " ".join(c["text"] for c in zh_lines), sum(c["confidence"] for c in zh_lines) / len(zh_lines)
    if lang == "en":
        if not en_lines:
            return "", 0.0
        return " ".join(c["text"] for c in en_lines), sum(c["confidence"] for c in en_lines) / len(en_lines)
    if lang == "bilingual":
        parts = []
        if zh_lines:
            parts.append(" ".join(c["text"] for c in zh_lines))
        if en_lines:
            parts.append(" ".join(c["text"] for c in en_lines))
        if not parts:
            parts = [c["text"] for c in clean]
        return " / ".join(parts), sum(c["confidence"] for c in clean) / len(clean)

    # auto: prefer CJK lines when song uses Chinese subtitles, else top clean line
    if prefer_zh and zh_lines:
        return " ".join(c["text"] for c in zh_lines), sum(c["confidence"] for c in zh_lines) / len(zh_lines)
    return clean[0]["text"], clean[0]["confidence"]


def decode_ffprobe_packet_data(data_field: str) -> bytes:
    """Decode `ffprobe -show_packets -show_data` hex dump lines into raw bytes."""
    hex_chunks: list[str] = []
    for line in str(data_field).splitlines():
        if ":" not in line:
            continue
        after_addr = line.split(":", 1)[1].lstrip()
        # Two+ spaces separate the hex byte columns from the ASCII preview column.
        hex_part = re.split(r"\s{2,}", after_addr, maxsplit=1)[0]
        cleaned = re.sub(r"[^0-9a-fA-F]", "", hex_part)
        if cleaned:
            hex_chunks.append(cleaned)
    return bytes.fromhex("".join(hex_chunks))


def try_extract_soft_subtitles(
    video_path: Path,
    repo_root: Path,
    start_sec: float | None,
    end_sec: float | None,
    lang: str,
) -> tuple[list[tuple[float, str]] | None, str | None]:
    ffprobe = find_media_binary(repo_root, "ffprobe")
    if not ffprobe:
        return None, None

    probe = run_media_bin(
        ffprobe,
        [
            "-v", "error",
            "-select_streams", "s",
            "-show_entries", "stream=index,codec_name:stream_tags=language",
            "-of", "json",
            str(video_path.resolve()),
        ],
    )
    if probe.returncode != 0:
        return None, None
    try:
        streams = json.loads(probe.stdout or "{}").get("streams", [])
    except json.JSONDecodeError:
        return None, None

    text_streams: list[tuple[int, dict[str, Any]]] = [
        (sub_idx, s)
        for sub_idx, s in enumerate(streams)
        if str(s.get("codec_name", "")).lower() in TEXT_SUB_CODECS
    ]
    if not text_streams:
        return None, None

    chosen_sub_idx, chosen = text_streams[0]
    if lang in ("zh", "en"):
        wanted = {"zh", "chi", "zho", "chs", "cht"} if lang == "zh" else {"en", "eng"}
        for sub_idx, s in text_streams:
            tag = str(s.get("tags", {}).get("language", "")).lower()
            if tag in wanted:
                chosen_sub_idx, chosen = sub_idx, s
                break

    lo = start_sec if start_sec is not None else 0.0
    hi = end_sec if end_sec is not None else float("inf")
    codec = str(chosen.get("codec_name", "subrip")).lower()
    raw_items: list[tuple[float, float, str]] = []

    # Fast primary path: read subtitle packet payloads directly via ffprobe (works even with stripped ffmpeg muxers)
    pkt_proc = run_media_bin(
        ffprobe,
        [
            "-v", "error",
            "-select_streams", f"s:{chosen_sub_idx}",
            "-show_packets",
            "-show_data",
            "-of", "json",
            str(video_path.resolve()),
        ],
    )
    if pkt_proc.returncode == 0 and pkt_proc.stdout:
        try:
            packets = json.loads(pkt_proc.stdout).get("packets", [])
            for pkt in packets:
                pts_raw = pkt.get("pts_time") or pkt.get("dts_time")
                data_raw = pkt.get("data")
                if pts_raw is None or not data_raw:
                    continue
                st = float(pts_raw)
                dur = float(pkt.get("duration_time") or 2.0)
                raw_bytes = decode_ffprobe_packet_data(str(data_raw))
                if codec == "mov_text" and len(raw_bytes) >= 2:
                    txt_len = int.from_bytes(raw_bytes[:2], "big")
                    if txt_len <= len(raw_bytes) - 2:
                        raw_bytes = raw_bytes[2 : 2 + txt_len]
                txt = raw_bytes.decode("utf-8", errors="replace").replace("\r\n", "\n")
                if codec in ("ass", "ssa") and txt.count(",") >= 8:
                    txt = txt.split(",", 8)[8]
                    txt = txt.replace("\\N", "\n").replace("\\n", "\n")
                raw_items.append((st, st + dur, txt))
        except Exception:
            raw_items = []

    # Secondary fallback: system ffmpeg -f srt if packet dump returned empty
    if not raw_items:
        sys_ffmpeg = shutil.which("ffmpeg")
        if sys_ffmpeg:
            with tempfile.TemporaryDirectory(prefix="vibe_mv_sub_") as td:
                srt_path = Path(td) / "sub.srt"
                ext_proc = run_media_bin(
                    sys_ffmpeg,
                    ["-y", "-i", str(video_path.resolve()), "-map", f"0:{chosen['index']}", "-f", "srt", str(srt_path.resolve())],
                )
                if ext_proc.returncode == 0 and srt_path.is_file():
                    raw = srt_path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
                    for m in SRT_BLOCK_RE.finditer(raw):
                        raw_items.append((parse_srt_ts(m.group(1)), parse_srt_ts(m.group(2)), m.group(3)))

    entries: list[tuple[float, str]] = []
    for st, ed, body in raw_items:
        if ed <= lo or st >= hi:
            continue
        body_lines = [HTML_TAG_RE.sub("", ln).strip() for ln in body.splitlines()]
        body_lines = [
            ln
            for ln in body_lines
            if ln and not CREDIT_NOISE_RE.search(ln) and not MUSIC_PLACEHOLDER_RE.match(ln)
        ]
        if not body_lines:
            continue
        wrapped = [{"text": ln, "confidence": 1.0, "y": idx / max(1, len(body_lines))} for idx, ln in enumerate(body_lines)]
        prefer_zh = any(has_cjk(ln) for ln in body_lines)
        txt, _ = select_lang_text(wrapped, lang, prefer_zh)
        if txt:
            entries.append((max(lo, st), txt))

    if not entries or ((hi - lo) >= 10.0 and len(entries) < 2):
        return None, None
    return entries, f"soft_sub:{codec}"


def pick_ocr_backend(requested: str) -> str:
    if requested != "auto":
        return requested
    if sys.platform == "darwin":
        return "apple_vision"
    if sys.platform == "win32":
        try:
            import rapidocr_onnxruntime  # noqa: F401
            return "rapidocr"
        except ImportError:
            return "winrt"
    return "rapidocr"


def ensure_apple_vision_binary(repo_root: Path) -> Path:
    swift_src = Path(__file__).resolve().parent / "vision_ocr.swift"
    if not swift_src.is_file():
        raise RuntimeError(f"Missing Apple Vision helper: {swift_src}")
    cache_dir = repo_root / ".cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    mod_cache = cache_dir / "swift_modules"
    mod_cache.mkdir(parents=True, exist_ok=True)
    bin_path = cache_dir / "vision_ocr"
    if not bin_path.is_file() or bin_path.stat().st_mtime < swift_src.stat().st_mtime:
        proc = subprocess.run(
            ["swiftc", "-O", "-module-cache-path", str(mod_cache), str(swift_src), "-o", str(bin_path)],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"Failed to compile vision_ocr.swift: {proc.stderr.strip()}")
    return bin_path


def run_ocr_apple_vision(
    repo_root: Path,
    kept_frames: list[dict[str, Any]],
    crop_top: float,
    crop_bottom: float,
    langs_csv: str,
) -> dict[str, list[dict[str, Any]]]:
    bin_path = ensure_apple_vision_binary(repo_root)
    with tempfile.TemporaryDirectory(prefix="vibe_mv_vocr_") as td:
        manifest_path = Path(td) / "manifest.json"
        out_path = Path(td) / "ocr_out.json"
        manifest_path.write_text(json.dumps(kept_frames), encoding="utf-8")
        proc = subprocess.run(
            [str(bin_path), str(manifest_path), str(out_path), str(crop_top), str(crop_bottom), langs_csv],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"vision_ocr failed: {proc.stderr.strip()}")
        rows = json.loads(out_path.read_text(encoding="utf-8"))
    return {row["file"]: row.get("lines", []) for row in rows}


def run_ocr_rapidocr(
    kept_frames: list[dict[str, Any]],
    crop_top: float,
    crop_bottom: float,
) -> dict[str, list[dict[str, Any]]]:
    try:
        from PIL import Image
        from rapidocr_onnxruntime import RapidOCR
    except ImportError as exc:
        raise RuntimeError(
            "RapidOCR backend requires 'rapidocr-onnxruntime' and 'Pillow' (pip install rapidocr-onnxruntime pillow)."
        ) from exc

    engine = RapidOCR()
    by_file: dict[str, list[dict[str, Any]]] = {}
    for item in kept_frames:
        fpath = Path(item["file"])
        with Image.open(fpath) as im:
            w, h = im.size
            y0 = int(max(0, min(h - 16, round(crop_top * h))))
            y1 = int(max(y0 + 16, min(h, round(crop_bottom * h))))
            cropped = im.crop((0, y0, w, y1)).convert("RGB")
            buf_path = fpath.with_suffix(".crop.png")
            cropped.save(buf_path)
        res, _ = engine(str(buf_path))
        buf_path.unlink(missing_ok=True)
        lines: list[dict[str, Any]] = []
        if res:
            for box, text, score in res:
                ys = [pt[1] for pt in box]
                y_center = (sum(ys) / len(ys)) / max(1, (y1 - y0))
                lines.append({"text": str(text).strip(), "confidence": round(float(score), 3), "y": round(y_center, 3)})
            lines.sort(key=lambda r: r["y"])
        by_file[fpath.name] = lines
    return by_file


def run_ocr_winrt(
    kept_frames: list[dict[str, Any]],
    crop_top: float,
    crop_bottom: float,
    lang: str,
) -> dict[str, list[dict[str, Any]]]:
    try:
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError("WinRT OCR helper requires Pillow (pip install pillow) for band cropping.") from exc

    ps_tag = "en-US" if lang == "en" else "zh-Hans-CN"
    with tempfile.TemporaryDirectory(prefix="vibe_mv_winrt_") as td:
        td_path = Path(td)
        crop_list: list[tuple[str, str]] = []
        for item in kept_frames:
            fpath = Path(item["file"])
            out_crop = td_path / fpath.name
            with Image.open(fpath) as im:
                w, h = im.size
                y0 = int(max(0, min(h - 16, round(crop_top * h))))
                y1 = int(max(y0 + 16, min(h, round(crop_bottom * h))))
                im.crop((0, y0, w, y1)).save(out_crop)
            crop_list.append((fpath.name, str(out_crop)))

        ps_script = td_path / "run_ocr.ps1"
        files_json = td_path / "files.json"
        files_json.write_text(json.dumps([{"name": n, "path": p} for n, p in crop_list]), encoding="utf-8")
        ps_script.write_text(
            f"""
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
function Await($op, $type) {{
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  $t.Wait()
  return $t.Result
}}
$langObj = New-Object Windows.Globalization.Language("{ps_tag}")
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langObj)
if (-not $engine) {{ $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }}
$items = Get-Content -Raw "{str(files_json)}" | ConvertFrom-Json
$out = @()
foreach ($it in $items) {{
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($it.path)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  $lines = @()
  foreach ($ln in $res.Lines) {{
    $lines += @{{ text = $ln.Text; confidence = 0.85; y = 0.5 }}
  }}
  $out += @{{ file = $it.name; lines = $lines }}
  $stream.Dispose()
}}
$out | ConvertTo-Json -Depth 4
""".strip(),
            encoding="utf-8",
        )
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ps_script)],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"WinRT OCR failed: {proc.stderr.strip()}")
        rows = json.loads(proc.stdout or "[]")
        if isinstance(rows, dict):
            rows = [rows]
        return {row["file"]: row.get("lines", []) for row in rows}


def filter_frames_by_pixel_diff(
    frame_entries: list[dict[str, Any]],
    crop_top: float,
    crop_bottom: float,
    diff_threshold: float,
) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """Keep frames whose bottom subtitle band changed meaningfully; map skipped frames to nearest prior kept frame."""
    try:
        from PIL import Image
    except ImportError:
        return frame_entries, {Path(e["file"]).name: Path(e["file"]).name for e in frame_entries}

    kept: list[dict[str, Any]] = []
    source_map: dict[str, str] = {}
    prev_bytes: bytes | None = None
    last_kept_name = ""
    last_kept_sec = -999.0

    for entry in frame_entries:
        fpath = Path(entry["file"])
        sec = float(entry["sec"])
        with Image.open(fpath) as im:
            w, h = im.size
            y0 = int(max(0, min(h - 8, round(crop_top * h))))
            y1 = int(max(y0 + 8, min(h, round(crop_bottom * h))))
            sig = im.crop((0, y0, w, y1)).convert("L").resize((96, 24))
            cur_bytes = sig.tobytes()

        keep = False
        if prev_bytes is None:
            keep = True
        else:
            mad = sum(abs(a - b) for a, b in zip(prev_bytes, cur_bytes)) / len(cur_bytes)
            if mad >= diff_threshold or (sec - last_kept_sec) >= 2.0:
                keep = True

        if keep:
            kept.append(entry)
            prev_bytes = cur_bytes
            last_kept_name = fpath.name
            last_kept_sec = sec
        source_map[fpath.name] = last_kept_name

    return kept, source_map


def cluster_ocr_frames(
    timeline: list[tuple[float, list[dict[str, Any]]]],
    fps: float,
    lang: str,
) -> list[tuple[float, str]]:
    step = 1.0 / max(0.5, fps)
    cjk_frames = sum(1 for _, lines in timeline if any(has_cjk(str(l.get("text", ""))) for l in lines))
    prefer_zh = cjk_frames >= max(1, int(len(timeline) * 0.2))

    groups: list[dict[str, Any]] = []
    for sec, raw_lines in timeline:
        txt, conf = select_lang_text(raw_lines, lang, prefer_zh)
        if not txt:
            continue
        norm = re.sub(r"\s+", " ", txt).strip()
        if groups:
            last = groups[-1]
            if sec - last["endSec"] <= 0.8:
                ratio = SequenceMatcher(None, last["anchor"].lower(), norm.lower()).ratio()
                if ratio >= 0.72:
                    last["endSec"] = sec + step
                    last["samples"].append((sec, norm, conf))
                    continue
        groups.append({"startSec": sec, "endSec": sec + step, "anchor": norm, "samples": [(sec, norm, conf)]})

    out: list[tuple[float, str]] = []
    for g in groups:
        span = g["endSec"] - g["startSec"]
        if len(g["samples"]) <= 1 and fps >= 2.0 and span < 0.35:
            continue
        if span > 15.0 and len({s[1] for s in g["samples"]}) == 1:
            continue
        samples = g["samples"]
        mid_lo = len(samples) // 3
        mid_hi = max(mid_lo + 1, (2 * len(samples)) // 3)
        mid_slice = samples[mid_lo:mid_hi]
        freq = Counter(s[1] for s in mid_slice)
        best = max(mid_slice, key=lambda s: (freq[s[1]], s[2], len(s[1])))[1]
        out.append((round(g["startSec"], 3), best))
    return out


def try_asr_fallback(video_path: Path, start_sec: float | None, end_sec: float | None) -> tuple[list[tuple[float, str]] | None, str | None]:
    # Optional Whisper fallback if installed locally (never auto-downloads when unused)
    offset = start_sec or 0.0
    for mod in ("mlx_whisper", "whisper"):
        try:
            if mod == "mlx_whisper":
                import mlx_whisper  # type: ignore
                res = mlx_whisper.transcribe(str(video_path))
                segs = res.get("segments", [])
            else:
                import whisper  # type: ignore
                model = whisper.load_model("base")
                res = model.transcribe(str(video_path))
                segs = res.get("segments", [])
            entries: list[tuple[float, str]] = []
            for seg in segs:
                st = float(seg.get("start", 0.0))
                txt = str(seg.get("text", "")).strip()
                if not txt:
                    continue
                if start_sec is not None and st < start_sec:
                    continue
                if end_sec is not None and st >= end_sec:
                    continue
                entries.append((max(offset, st), txt))
            if entries:
                return entries, f"asr:{mod}"
        except ImportError:
            continue
    return None, None


def extract_lrc(
    video_path: Path,
    out_lrc: Path,
    repo_root: Path,
    start_sec: float | None = None,
    end_sec: float | None = None,
    fps: float = 4.0,
    crop_top: float = 0.75,
    crop_bottom: float = 1.0,
    lang: str = "auto",
    ocr_backend: str = "auto",
    diff_threshold: float = 3.5,
    asr_fallback: bool = False,
) -> dict[str, Any]:
    if not video_path.is_file():
        raise RuntimeError(f"Video file not found: {video_path}")
    if end_sec is not None and start_sec is not None and end_sec <= start_sec:
        raise RuntimeError(f"--end ({end_sec}) must be greater than --start ({start_sec})")

    # Stage 1: Embedded soft subtitles
    soft_entries, soft_method = try_extract_soft_subtitles(video_path, repo_root, start_sec, end_sec, lang)
    if soft_entries:
        out_lrc.parent.mkdir(parents=True, exist_ok=True)
        out_lrc.write_text(
            "\n".join(f"{fmt_lrc_time(t)}{txt}" for t, txt in soft_entries) + "\n",
            encoding="utf-8",
        )
        return {
            "ok": True,
            "method": soft_method,
            "backend": "ffmpeg_srt",
            "lrcPath": str(out_lrc),
            "linesCount": len(soft_entries),
            "framesTotal": 0,
            "framesOcrd": 0,
            "framesSkipped": 0,
            "timestampsMode": "source_absolute",
        }

    # Stage 2: Hardcoded subtitle OCR with pixel-diff frame skipping
    ffmpeg = find_media_binary(repo_root, "ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg not found in node_modules/@remotion or PATH.")

    backend = pick_ocr_backend(ocr_backend)
    langs_csv = "en-US" if lang == "en" else "zh-Hans,en-US"
    frames_total = 0
    frames_ocrd = 0
    frames_skipped = 0
    entries: list[tuple[float, str]] = []

    with tempfile.TemporaryDirectory(prefix="vibe_mv_ext_") as td:
        frames_dir = Path(td) / "frames"
        frames_dir.mkdir(parents=True, exist_ok=True)
        ff_args = ["-y"]
        if start_sec is not None and start_sec > 0:
            ff_args += ["-ss", f"{start_sec:.3f}"]
        ff_args += ["-i", str(video_path.resolve())]
        if end_sec is not None:
            dur = end_sec - (start_sec or 0.0)
            ff_args += ["-t", f"{dur:.3f}"]
        ff_args += ["-r", str(fps), "-vf", "scale=1280:-2", "-q:v", "3", str(frames_dir / "f_%05d.jpg")]
        proc = run_media_bin(ffmpeg, ff_args)
        if proc.returncode == 0:
            jpgs = sorted(frames_dir.glob("f_*.jpg"))
            frames_total = len(jpgs)
            if jpgs:
                base_start = start_sec or 0.0
                frame_entries = [
                    {"file": str(p.resolve()), "sec": round(base_start + idx / fps, 3)}
                    for idx, p in enumerate(jpgs)
                ]
                kept_frames, source_map = filter_frames_by_pixel_diff(
                    frame_entries, crop_top, crop_bottom, diff_threshold
                )
                frames_ocrd = len(kept_frames)
                frames_skipped = max(0, frames_total - frames_ocrd)

                if backend == "apple_vision":
                    ocr_by_file = run_ocr_apple_vision(repo_root, kept_frames, crop_top, crop_bottom, langs_csv)
                elif backend == "rapidocr":
                    ocr_by_file = run_ocr_rapidocr(kept_frames, crop_top, crop_bottom)
                elif backend == "winrt":
                    ocr_by_file = run_ocr_winrt(kept_frames, crop_top, crop_bottom, lang)
                else:
                    raise RuntimeError(f"Unsupported OCR backend: {backend}")

                timeline = [
                    (float(e["sec"]), ocr_by_file.get(source_map.get(Path(e["file"]).name, Path(e["file"]).name), []))
                    for e in frame_entries
                ]
                entries = cluster_ocr_frames(timeline, fps, lang)

    if entries:
        out_lrc.parent.mkdir(parents=True, exist_ok=True)
        out_lrc.write_text(
            "\n".join(f"{fmt_lrc_time(t)}{txt}" for t, txt in entries) + "\n",
            encoding="utf-8",
        )
        return {
            "ok": True,
            "method": f"ocr:{backend}",
            "backend": backend,
            "lrcPath": str(out_lrc),
            "linesCount": len(entries),
            "framesTotal": frames_total,
            "framesOcrd": frames_ocrd,
            "framesSkipped": frames_skipped,
            "timestampsMode": "source_absolute",
        }

    # Stage 3: Optional ASR fallback
    if asr_fallback:
        asr_entries, asr_method = try_asr_fallback(video_path, start_sec, end_sec)
        if asr_entries:
            out_lrc.parent.mkdir(parents=True, exist_ok=True)
            out_lrc.write_text(
                "\n".join(f"{fmt_lrc_time(t)}{txt}" for t, txt in asr_entries) + "\n",
                encoding="utf-8",
            )
            return {
                "ok": True,
                "method": asr_method,
                "backend": asr_method,
                "lrcPath": str(out_lrc),
                "linesCount": len(asr_entries),
                "framesTotal": frames_total,
                "framesOcrd": frames_ocrd,
                "framesSkipped": frames_skipped,
                "timestampsMode": "source_absolute",
            }

    return {
        "ok": False,
        "method": "none",
        "backend": backend,
        "lrcPath": None,
        "linesCount": 0,
        "framesTotal": frames_total,
        "framesOcrd": frames_ocrd,
        "framesSkipped": frames_skipped,
        "error": "No soft or hardcoded subtitles detected (pass --asr-fallback if mlx_whisper or whisper is installed).",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Cross-platform video subtitle to LRC extractor")
    parser.add_argument("--video", required=True, help="Path to local video file (.mp4/.mkv/.mov)")
    parser.add_argument("--out", required=True, help="Output .lrc path")
    parser.add_argument("--start", type=float, default=None, help="Optional slice start in seconds")
    parser.add_argument("--end", type=float, default=None, help="Optional slice end in seconds")
    parser.add_argument("--fps", type=float, default=4.0, help="Frame sampling rate for hardcoded subtitle OCR")
    parser.add_argument("--crop-top", type=float, default=0.75, help="Normalized top of subtitle strip (0..1)")
    parser.add_argument("--crop-bottom", type=float, default=1.0, help="Normalized bottom of subtitle strip (0..1)")
    parser.add_argument("--lang", choices=["auto", "zh", "en", "bilingual"], default="auto", help="Subtitle language mode")
    parser.add_argument("--ocr", choices=["auto", "apple_vision", "rapidocr", "winrt"], default="auto", help="OCR backend")
    parser.add_argument("--diff-threshold", type=float, default=3.5, help="Pixel-diff skip threshold (0..255)")
    parser.add_argument("--asr-fallback", action="store_true", help="Fallback to local Whisper when no subtitles found")
    parser.add_argument("--json", action="store_true", dest="json_out", help="Output strict JSON")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    result = extract_lrc(
        video_path=Path(args.video).expanduser().resolve(),
        out_lrc=Path(args.out).expanduser().resolve(),
        repo_root=repo_root,
        start_sec=args.start,
        end_sec=args.end,
        fps=args.fps,
        crop_top=args.crop_top,
        crop_bottom=args.crop_bottom,
        lang=args.lang,
        ocr_backend=args.ocr,
        diff_threshold=args.diff_threshold,
        asr_fallback=args.asr_fallback,
    )
    if args.json_out:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    if not result.get("ok"):
        sys.exit(1)


if __name__ == "__main__":
    main()
