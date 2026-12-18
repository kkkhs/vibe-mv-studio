#!/usr/bin/env python3
"""Pure-local audio trimmer, 48kHz stereo WAV transcoder, dual-band beat extractor,
and LRC lyric parser for vibe-mv-studio.

Zero external Python packages required (uses Python stdlib + Remotion's bundled ffmpeg).
Zero network requests.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from typing import Any

LRC_LINE_RE = re.compile(r"((?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)")
LRC_TIME_RE = re.compile(r"\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]")
LRC_OFFSET_RE = re.compile(r"\[offset:\s*([+-]?\d+)\s*\]", re.IGNORECASE)
HIGHLIGHT_MARK_RE = re.compile(r"\*\*(.+?)\*\*")


def find_ffmpeg(repo_root: Path) -> str | None:
    exe = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
    compositor_candidates = list((repo_root / "node_modules" / "@remotion").glob(f"compositor-*/{exe}"))
    for cand in compositor_candidates:
        if cand.is_file():
            return str(cand)
    sys_ffmpeg = shutil.which("ffmpeg")
    if sys_ffmpeg:
        return sys_ffmpeg
    return None


def run_ffmpeg(ffmpeg_bin: str, args: list[str]) -> subprocess.CompletedProcess[str]:
    """Run ffmpeg with its parent directory on DYLD_LIBRARY_PATH / LD_LIBRARY_PATH and cwd."""
    bin_dir = str(Path(ffmpeg_bin).resolve().parent)
    env = os.environ.copy()
    for var in ("DYLD_LIBRARY_PATH", "LD_LIBRARY_PATH"):
        prev = env.get(var, "")
        env[var] = f"{bin_dir}{os.pathsep}{prev}" if prev else bin_dir
    return subprocess.run(
        [ffmpeg_bin, *args],
        cwd=bin_dir,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def trim_and_transcode_wav(
    audio_path: Path,
    out_wav: Path,
    repo_root: Path,
    start_sec: float | None,
    end_sec: float | None,
) -> None:
    """Transcode (and optionally trim) local audio to 48kHz 16-bit stereo WAV."""
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg = find_ffmpeg(repo_root)

    if ffmpeg:
        args = ["-y"]
        if start_sec is not None and start_sec > 0:
            args += ["-ss", f"{start_sec:.3f}"]
        args += ["-i", str(audio_path.resolve()), "-vn"]
        if end_sec is not None:
            dur = end_sec - (start_sec or 0.0)
            if dur <= 0:
                raise RuntimeError(f"--end ({end_sec}) must be greater than --start ({start_sec or 0})")
            args += ["-t", f"{dur:.3f}"]
        args += ["-ac", "2", "-ar", "48000", "-sample_fmt", "s16", str(out_wav.resolve())]
        proc = run_ffmpeg(ffmpeg, args)
        if proc.returncode != 0:
            raise RuntimeError(f"ffmpeg transcode failed: {proc.stderr.strip()}")
        return

    # Pure-Python fallback for WAV inputs when ffmpeg is absent
    if audio_path.suffix.lower() != ".wav":
        raise RuntimeError(
            f"Cannot decode non-WAV audio '{audio_path.name}': ffmpeg not found in node_modules/@remotion or PATH."
        )
    if start_sec is None and end_sec is None:
        shutil.copy2(audio_path, out_wav)
        return

    with wave.open(str(audio_path), "rb") as rf:
        params = rf.getparams()
        sr = params.framerate
        start_frame = max(0, int((start_sec or 0.0) * sr))
        end_frame = min(params.nframes, int(end_sec * sr)) if end_sec is not None else params.nframes
        if end_frame <= start_frame:
            raise RuntimeError(f"Invalid trim range: start={start_sec}, end={end_sec}")
        rf.setpos(start_frame)
        frames = rf.readframes(end_frame - start_frame)
    with wave.open(str(out_wav), "wb") as wf:
        wf.setparams(params)
        wf.writeframes(frames)


def decode_mono_samples(wav_path: Path, repo_root: Path, tmp_dir: Path) -> tuple[list[float], int]:
    """Read normalized mono float samples [-1, 1] at <= 24kHz for snappy onset detection."""
    target = wav_path
    with wave.open(str(target), "rb") as wf:
        n_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        sr = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    if sampwidth != 2:
        ffmpeg = find_ffmpeg(repo_root)
        if not ffmpeg:
            raise RuntimeError(f"Unsupported WAV sample width {sampwidth * 8}-bit without ffmpeg.")
        conv = tmp_dir / "mono_s16.wav"
        proc = run_ffmpeg(
            ffmpeg,
            ["-y", "-i", str(wav_path.resolve()), "-ac", "1", "-ar", "22050", "-sample_fmt", "s16", str(conv.resolve())],
        )
        if proc.returncode != 0:
            raise RuntimeError(f"ffmpeg mono resample failed: {proc.stderr.strip()}")
        return decode_mono_samples(conv, repo_root, tmp_dir)

    total_ints = len(raw) // 2
    ints = struct.unpack(f"<{total_ints}h", raw)
    if n_channels == 1:
        samples = [v / 32768.0 for v in ints]
    else:
        samples = [
            sum(ints[i + ch] for ch in range(n_channels)) / (n_channels * 32768.0)
            for i in range(0, total_ints, n_channels)
        ]

    if sr > 24000:
        step = max(2, sr // 22050)
        samples = samples[::step]
        sr = sr // step

    return samples, sr


def pick_peaks(curve: list[float], hop_sec: float, min_gap_sec: float, threshold_mul: float) -> list[float]:
    if len(curve) < 5:
        return []
    win = max(5, int(1.2 / hop_sec))
    peaks: list[float] = []
    last_t = -999.0
    global_mean = sum(curve) / len(curve)
    min_floor = global_mean * 0.72

    for i in range(1, len(curve) - 1):
        val = curve[i]
        if val <= min_floor or val < curve[i - 1] or val < curve[i + 1]:
            continue
        lo = max(0, i - win)
        hi = min(len(curve), i + win + 1)
        local_avg = sum(curve[lo:hi]) / (hi - lo)
        if val >= local_avg * threshold_mul:
            t = i * hop_sec
            if t - last_t >= min_gap_sec:
                peaks.append(round(t, 4))
                last_t = t
    return peaks


def extract_beats(samples: list[float], sr: int, bpm: float, source_name: str) -> dict[str, Any]:
    """Pure-Python dual-band onset & RMS energy extractor."""
    duration = len(samples) / sr
    hop = max(128, int(sr * 0.02))  # 20ms hop (50Hz)
    hop_sec = hop / sr

    rc = 1.0 / (2.0 * math.pi * 170.0)
    dt = 1.0 / sr
    alpha = dt / (rc + dt)

    low_energy: list[float] = []
    high_energy: list[float] = []
    rms_50hz: list[float] = []

    lp = 0.0
    for start in range(0, len(samples) - hop, hop):
        lo_sum = 0.0
        hi_sum = 0.0
        tot_sum = 0.0
        for s in samples[start : start + hop]:
            lp = lp + alpha * (s - lp)
            hp = s - lp
            lo_sum += lp * lp
            hi_sum += hp * hp
            tot_sum += s * s
        low_energy.append(math.sqrt(lo_sum / hop))
        high_energy.append(math.sqrt(hi_sum / hop))
        rms_50hz.append(math.sqrt(tot_sum / hop))

    low_flux = [max(0.0, low_energy[i] - low_energy[i - 1]) for i in range(1, len(low_energy))]
    high_flux = [max(0.0, high_energy[i] - high_energy[i - 1]) for i in range(1, len(high_energy))]

    kicks = pick_peaks(low_flux, hop_sec, min_gap_sec=0.26, threshold_mul=1.5)
    snares = pick_peaks(high_flux, hop_sec, min_gap_sec=0.32, threshold_mul=1.6)

    step_10hz = max(1, int(round(0.1 / hop_sec)))
    raw_10hz = [
        sum(rms_50hz[i : i + step_10hz]) / max(1, len(rms_50hz[i : i + step_10hz]))
        for i in range(0, len(rms_50hz), step_10hz)
    ]
    max_e = max(raw_10hz) if raw_10hz else 1.0
    energy_curve = [round(v / (max_e or 1.0), 3) for v in raw_10hz]

    climax_ranges: list[dict[str, float]] = []
    if energy_curve:
        sorted_e = sorted(energy_curve)
        thresh = sorted_e[int(len(sorted_e) * 0.68)]
        in_range = False
        r_start = 0.0
        for idx, val in enumerate(energy_curve):
            t = idx / 10.0
            if val >= thresh and not in_range:
                in_range = True
                r_start = t
            elif val < thresh * 0.88 and in_range:
                if t - r_start >= 1.5:
                    climax_ranges.append({"startSec": round(r_start, 2), "endSec": round(t, 2), "intensity": 0.95})
                in_range = False
        if in_range and duration - r_start >= 1.5:
            climax_ranges.append({"startSec": round(r_start, 2), "endSec": round(duration, 2), "intensity": 0.95})

    if not climax_ranges:
        climax_ranges.append(
            {"startSec": round(duration * 0.5, 2), "endSec": round(duration * 0.85, 2), "intensity": 0.95}
        )

    impacts = [
        {"timeSec": cr["startSec"], "kind": "heavy_drop", "intensity": 1.0}
        for cr in climax_ranges[:3]
    ]

    return {
        "bpm": round(bpm, 2),
        "durationSec": round(duration, 3),
        "source": f"local audio alignment ({source_name})",
        "kicks": kicks,
        "snares": snares,
        "climaxRanges": climax_ranges,
        "impacts": impacts,
        "energySampleHz": 10,
        "energyCurve": energy_curve,
    }


def parse_lrc(lrc_path: Path, duration_sec: float, trim_start: float = 0.0) -> list[dict[str, Any]]:
    raw_text = lrc_path.read_text(encoding="utf-8", errors="replace")
    offset_ms = 0
    off_match = LRC_OFFSET_RE.search(raw_text)
    if off_match:
        offset_ms = int(off_match.group(1))

    entries: list[tuple[float, str]] = []
    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        m = LRC_LINE_RE.match(line)
        if not m:
            continue
        tags_str, body = m.group(1), m.group(2).strip()
        if not body:
            continue
        for tm in LRC_TIME_RE.finditer(tags_str):
            mins = int(tm.group(1))
            secs = int(tm.group(2))
            frac_str = tm.group(3) or "0"
            frac = int(frac_str) / (1000.0 if len(frac_str) == 3 else 100.0 if len(frac_str) == 2 else 10.0)
            t = mins * 60.0 + secs + frac + offset_ms / 1000.0 - trim_start
            entries.append((t, body))

    entries.sort(key=lambda item: item[0])
    lyrics: list[dict[str, Any]] = []
    for idx, (start_t, body) in enumerate(entries):
        if start_t >= duration_sec:
            continue
        next_t = entries[idx + 1][0] if idx + 1 < len(entries) else duration_sec
        if next_t <= 0:
            continue
        clamped_start = max(0.0, start_t)
        clamped_end = min(duration_sec, max(clamped_start + 0.4, next_t - 0.05))
        if clamped_end <= clamped_start:
            continue

        highlights = HIGHLIGHT_MARK_RE.findall(body)
        clean_text = HIGHLIGHT_MARK_RE.sub(r"\1", body)

        row: dict[str, Any] = {
            "startSec": round(clamped_start, 3),
            "endSec": round(clamped_end, 3),
            "text": clean_text,
        }
        if len(highlights) == 1:
            row["highlight"] = highlights[0]
        elif len(highlights) > 1:
            row["highlights"] = highlights
        lyrics.append(row)

    return lyrics


def main() -> None:
    parser = argparse.ArgumentParser(description="Pure-local audio trimmer, beat extractor & LRC aligner")
    parser.add_argument("--song", required=True, help="Target song slug under songs/<slug>/")
    parser.add_argument("--audio", required=True, help="Path to local MP3/WAV/M4A/FLAC file")
    parser.add_argument("--lrc", help="Optional path to local .lrc file (supports **keyword** highlights)")
    parser.add_argument("--auto-lrc", action="store_true", help="Extract soft or hardcoded video subtitles to LRC when --lrc is omitted")
    parser.add_argument("--lrc-lang", choices=["auto", "zh", "en", "bilingual"], default="auto", help="Subtitle language mode for --auto-lrc")
    parser.add_argument("--start", type=float, default=None, help="Optional trim start in seconds")
    parser.add_argument("--end", type=float, default=None, help="Optional trim end in seconds")
    parser.add_argument("--bpm", type=float, default=110.0, help="Estimated/known BPM (default: 110)")
    parser.add_argument("--json", action="store_true", dest="json_out", help="Output strict JSON")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    audio_path = Path(args.audio).expanduser().resolve()
    if not audio_path.is_file():
        raise SystemExit(f"Audio file not found: {audio_path}")

    song_dir = repo_root / "songs" / args.song
    song_dir.mkdir(parents=True, exist_ok=True)

    wav_name = f"{args.song}.wav"
    song_wav = song_dir / "audio" / wav_name
    public_wav = repo_root / "public" / "audio" / args.song / wav_name

    trim_and_transcode_wav(audio_path, song_wav, repo_root, args.start, args.end)
    public_wav.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(song_wav, public_wav)

    with tempfile.TemporaryDirectory(prefix="vibe_mv_align_") as td:
        samples, sr = decode_mono_samples(song_wav, repo_root, Path(td))
        beats = extract_beats(samples, sr, args.bpm, audio_path.name)

    beats_out = song_dir / "beats.json"
    beats_out.write_text(json.dumps(beats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    lyrics_out = song_dir / "lyrics.json"
    lyrics_count = 0
    lrc_extracted = False
    lrc_method: str | None = None
    lrc_error: str | None = None
    resolved_lrc: Path | None = None
    if args.lrc:
        resolved_lrc = Path(args.lrc).expanduser().resolve()
        if not resolved_lrc.is_file():
            raise SystemExit(f"LRC file not found: {resolved_lrc}")
    elif args.auto_lrc:
        scripts_dir = str(Path(__file__).resolve().parent)
        if scripts_dir not in sys.path:
            sys.path.insert(0, scripts_dir)
        from extract_lrc import extract_lrc

        extracted_path = song_dir / "extracted.lrc"
        ext_res = extract_lrc(
            video_path=audio_path,
            out_lrc=extracted_path,
            repo_root=repo_root,
            start_sec=args.start,
            end_sec=args.end,
            lang=args.lrc_lang,
        )
        lrc_method = ext_res.get("method")
        if ext_res.get("ok") and extracted_path.is_file():
            resolved_lrc = extracted_path
            lrc_extracted = True
        else:
            lrc_error = str(ext_res.get("error") or "Subtitle extraction failed")

    if resolved_lrc:
        lyrics = parse_lrc(resolved_lrc, float(beats["durationSec"]), trim_start=args.start or 0.0)
        lyrics_out.write_text(json.dumps(lyrics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        lyrics_count = len(lyrics)
    elif lyrics_out.is_file():
        try:
            existing = json.loads(lyrics_out.read_text(encoding="utf-8"))
            if isinstance(existing, list):
                lyrics_count = len(existing)
        except Exception:
            pass

    result = {
        "ok": True,
        "song": args.song,
        "durationSec": beats["durationSec"],
        "bpm": beats["bpm"],
        "audioFile": f"audio/{args.song}/{wav_name}",
        "songWavPath": str(song_wav),
        "publicWavPath": str(public_wav),
        "beatsPath": str(beats_out),
        "lyricsPath": str(lyrics_out) if lyrics_out.is_file() else None,
        "kicksCount": len(beats["kicks"]),
        "snaresCount": len(beats["snares"]),
        "lyricsCount": lyrics_count,
        "lrcExtracted": lrc_extracted,
        "lrcMethod": lrc_method,
        **({"lrcError": lrc_error} if lrc_error else {}),
    }

    if args.json_out:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print(f"[align] {args.song} | {beats['durationSec']}s @ {beats['bpm']} BPM")
        print(f"        WAV   -> {public_wav}")
        print(f"        Beats -> {beats_out} (kicks={len(beats['kicks'])}, snares={len(beats['snares'])})")
        if resolved_lrc:
            print(f"        LRC   -> {lyrics_out} ({lyrics_count} lines{', ' + lrc_method if lrc_method else ''})")
        elif lrc_error:
            print(f"        LRC   -> skipped ({lrc_error})")


if __name__ == "__main__":
    main()
