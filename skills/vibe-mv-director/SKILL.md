---
name: vibe-mv-director
description: Make local 1080p60 animated music videos from audio and lyrics with Remotion; read the whole song, storyboard, draw, inspect and render.
---

# v4 animated MV workflow

## Pre-flight: run inside the local template

Before any creative work, check that the current directory has `package.json` with name `vibe-mv-studio`, `src/engine/`, `scripts/align_audio.py` and `node_modules/`. Installing the Skill installs instructions, not the renderer. If the template is missing, help the user run `git clone https://github.com/kkkhs/vibe-mv-studio.git && cd vibe-mv-studio && npm install` before continuing. If only dependencies are missing, run `npm install` in the template.

Never bypass a missing template with `ffmpeg -loop 1`. Never deliver only a PNG or cover and call it an MV. Finish with a native Remotion MP4 render and a passing `verify:render` result.

## Input route: one reference image and an MP3

A single user image is only a reference for character appearance, colors or atmosphere. It may appear as a freeze-frame in at most one opening scene; never paste it across the whole song.

Without an image generation tool, automatically choose `PixelCanvas` or `ComicStage` and write multiple scenes with real frame-by-frame animation, borrowing the reference subject and palette. With an image generation tool, first generate a consistent set of animation-only storyboard illustrations with different shot distances and compositions covering the whole MV, then use `CinemaArtStage` with independent moving layers and character actions. One repeated still with camera motion is insufficient.

If a local video carries soft or hardcoded subtitles, run `scripts/align_audio.py --auto-lrc --lrc-lang auto|zh|en|bilingual` (backed by `scripts/extract_lrc.py`: soft-sub stream extraction -> pixel-diff skipped macOS Vision / RapidOCR / WinRT OCR -> optional `--asr-fallback`) to extract timed LRC automatically. If audio has no LRC and no video subtitles exist, first ask for lyric text/LRC or verify the lyrics with the user. Never invent lyrics. If the user wants an instrumental or subtitle-free MV, align the audio without `--lrc`, set `instrumental: true` and `lyrics: []` in the storyboard and run the audit with `--instrumental`. Use `beats.json` beats and energy sections to pace multiple visual scenes; this mode still requires actions, camera shots and a continuous timeline. Use at least three scenes unless the clip is under 6s.

All videos must be 100% animation: illustration, comics, cel animation or pixel art. Never generate realistic human photographs or use photographed people. Keep characters drawn, including faces, skin and clothing.

Choose a style for each song after reading all lyrics and its narrative arc. Use `PixelCanvas` for playful retro animation, `ComicStage` for hard black/white/red comic panels with VHS, or `CinemaArtStage` for 90s hand-drawn urban cel animation with layered 2.5D camera movement. Change character design and visual language with the song; do not reuse the same little character for every track. Generated illustrations may come from any provider, or be drawn locally. No particular model, image vendor or publishing platform is required.

This repository is an Agent Skill and a small local Remotion template. Render 320×180 (16:9, 1920×1080) or 180×320 (9:16, 1080×1920) deterministic pixel frames at integer 6× scale, 60fps. Use `mulberry32` or `hash2d`, never `Math.random()` in rendering. Keep audio and renders on local disk.

## Step 0: understand the whole song

Read every lyric before editing. Learn the creative background from user-provided material; if it is missing, ask or clearly state your interpretation. Decide the emotional theme, palette, character appearance and one evolving `coreMotif`. Put that understanding into atmosphere and actions, never encyclopedia text on the video.

## Author and check

1. Align local audio and LRC with `scripts/align_audio.py` (pass `--auto-lrc` when extracting subtitles from a local video). Read the whole song even if rendering an excerpt.
2. Create `songs/<slug>/storyboard.ts`, scenes and registry entry. For new productions set `qualityProfile: 'v4'`, `visualStyle`, `fullSong` and a `cameraShot` per scene. Existing v3 songs remain supported. Set `coreMotif`, `castNotes`, and optional `characterCast`. For vertical videos, set `aspectRatio: '9:16'` with `width: 1080, height: 1920` (or use `ASPECT_PRESETS['9:16']` from `src/presets/aspects.ts`) and read `logicalWidth`/`logicalHeight` from `SceneRenderProps`. Every scene needs `characterAction`, exact `lyricAnchor`, `concreteAction` and `visualCheck`.
3. Prefer one lyric line per scene, at most two. Keep a continuous timeline and scenes ≤4.8s. `longLineException: true` permits only a single long lyric, ≤6.5s. For an instrumental intro/interlude/bridge/outro with no overlapping lyric, `longLineException: true` plus an explicit reason in `lyricAnchor` or `beatNote` permits up to 12s in v4 or explicit instrumental mode. Full songs have no total duration cap. Vary camera distance; three identical consecutive shots need revision. Never repeat adjacent character actions or combine unrelated images.
4. For pixel scenes, draw colored characters using `src/engine/pixelCharacter.ts`: skin, hair, eyes, layered clothing, expression and a specific everyday action. Avoid faceless black figures and repetitive standing. Only literal shadow/backlight lyrics permit local `allowSilhouette: true`; keep their combined duration ≤15%.
5. For comic or cinema scenes, use the corresponding Stage and `renderSubtitle: props => <ComicSubtitle {...props} />` or `CinemaSubtitle`. Cinema assets are local paths relative to `public/`; `public/art/` is ignored. Compose portrait assets for portrait output rather than relying on a landscape crop. Keep faces and actions inside the safe area. Avoid driving choppy low-fps full-body cutouts or sliding flat stickers across floors: prefer `src/engine/AtmosphereLayers.tsx` (`LivingSubjectLayer` for bottom-anchored 60fps breathing/sway, `SpotlightBeams`/`DriftingSmokePlumes` inside `CinemaArtStage`'s `atmosphereOverlay`, `TumblingCards3D`, `PerspectiveGridFloor`, `ComicLightningFx`) alongside `src/engine/MotionLayers.tsx` (`CelSpriteLayer`, `ParallaxLayer`, `ComicSfxBurst`), chroma-keyed with `scripts/prepare_sprite.py`, plus `CinemaArtStage` (`transitionKind`, `videoAsset`, `chapterPosition`) and `ComicStage` (staggered directional `panels`, `breakout`, `impactFlash`). One moving still alone is a pan/zoom, not full character animation. Optional chapter cards should carry only intentional story text.
6. Run strict audit and typecheck. Extract every scene's keyframe using native Remotion still. Hide the bottom 20% subtitle area in 16:9 (or bottom ~30% in 9:16): identify subject, action, lyric association and motif within a second. Refine and repeat until all scenes read clearly.
7. Render the MP4 using native Remotion. Run `npm run verify:render -- --video <out.mp4> --audio <wav> --json` and require a passing result for video/audio tracks, matching duration and changing frames before declaring completion. Stills and covers alone never complete the task. Create a clean cover (`make_cover.mjs` auto-detects `9:16` portrait PNG keyframes or accepts `--aspect 9:16`). Listen to the result for clipped audio and synchronization. Keep credits, dates, labels, placeholder text and technical captions off the main video.

```bash
python3 scripts/align_audio.py --song my_song --audio /path/song.wav --lrc /path/song.lrc --bpm 110 --json
node scripts/audit_storyboard.mjs --song my_song --strict --v4 --json
npm run typecheck
npx remotion still src/index.ts MySongMV songs/my_song/renders/check.png --frame=90
npx remotion render src/index.ts MySongMV songs/my_song/renders/song_1080p60.mp4 --codec=h264 --pixel-format=yuv420p --crf=16
npm run verify:render -- --video songs/my_song/renders/song_1080p60.mp4 --audio /path/song.wav --json
node scripts/make_cover.mjs --frame songs/my_song/renders/check.png --title "Song title" --subtitle "Pixel MV" --out songs/my_song/renders/cover.png --json
```

For the included demo: `npm run demo:render`. No external media services are required. Audio and render folders are ignored by Git. The audit can check timing and declared actions, but cannot prove visual quality or semantic association; inspect the PNGs yourself.

The audit rejects reusing a single `artAsset` across scenes (or using fewer than two unique assets in `cinema_ai_hybrid`) in a film of at least four scenes. From six scenes onward, the same asset cannot appear three times consecutively or in more than 35% of scenes. Scene code must dispatch by scene identity, switch/object map or `scene.artAsset`. These checks and five-point pixel differences catch common static exports, but do not replace visual review of character animation.
