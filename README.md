# vibe-mv-studio

**English** | [简体中文](./README.zh-CN.md)

Make an animated music video from local audio and LRC lyrics. Your AI coding assistant reads the song, writes the storyboard and draws the scenes. Remotion renders the video at 1080p60.

This repo is a director Skill and a small local template. It supports pixel art, noir comics and hand-drawn cel animation, in landscape 16:9 or portrait 9:16. Audio and renders stay on disk. Draw the illustration assets yourself or use an image tool you prefer. No specific model, media service or publishing platform is required.

## Choose a look for the song

Every video uses animation or illustration, including its characters. Do not use realistic human photos or photographed people. Read the whole song before choosing a style, and give each track its own cast and actions.

| Pixel animation · PixelCanvas | Black/white/red comics · ComicStage | 90s cel animation · CinemaArtStage |
| :---: | :---: | :---: |
| ![Pixel orbit](./docs/assets/showcase/case_starlight_butterfly.png) | ![Original rainy city comic](./docs/assets/showcase/style_noir_comic.png) | ![Hand-drawn rainy alley](./docs/assets/showcase/style_cel_anime_alley.png) |
| Retro game feel, drawn frame by frame in code | Ink lines, panels, halftone and VHS | Local illustrated assets, layered camera moves, grain and rain |

![Hand-drawn motorcycle tunnel](./docs/assets/showcase/style_cel_anime_tunnel.png)

These images show the available looks. The new alley, motorcycle and comic images are original illustrations without text. No commercial audio or lyrics are included. The bundled 22-second demo uses original lyrics and a synthesized beat.

## From song to video

```mermaid
flowchart LR
  A["Prepare audio and lyrics"]
  B["Read the whole song and storyboard"]
  C["Draw scenes or illustration assets"]
  D["Audit and inspect stills without subtitles"]
  E["Render landscape or portrait video and cover"]
  A --> B --> C --> D --> E
  D -->|Revise| C
```

## How the parts fit together

```mermaid
flowchart TB
  Agent["AI coding assistant"] --> Skill["SKILL.md"]
  Skill --> Story["Storyboard and scene code"]
  Story --> Pixel["PixelCanvas · Pixel art"]
  Story --> Comic["ComicStage · Comics and VHS"]
  Story --> Cinema["CinemaArtStage · Cel art and 2.5D"]
  Story --> Audit["audit_storyboard.mjs"]
  Pixel --> Render["Remotion + custom subtitles"]
  Comic --> Render
  Cinema --> Render
  Audit --> Review["Inspect rendered stills"]
  Render --> Review
  Review --> Output["16:9 / 9:16 · 1080p60 MP4"]
```

## Quick start

Both steps are needed: install the Skill for instructions, then clone the local template and run `npm install` for rendering.

First, install the director instructions:
```bash
npx skills add kkkhs/vibe-mv-studio
```

You can also copy `skills/vibe-mv-director` into your assistant’s Skill directory. The `.agents/skills/` and `.claude/skills/` entries link to the same file. Rendering needs Node.js (>=18.18), the local repo and Chromium.

Second, clone the template, install dependencies and try the original demo:

```bash
git clone https://github.com/kkkhs/vibe-mv-studio.git
cd vibe-mv-studio
npm install
npm run demo:render
```

The video is saved to `songs/demo_starlight/renders/demo_starlight_1080p60.mp4`. Run `npm run studio` for interactive previews.

## Use your own song

Only have a video file or an MP3 without LRC? When starting from a local `.mp4`/`.mkv`/`.mov` with soft or hardcoded subtitles, pass `--auto-lrc` (and optional `--lrc-lang auto|zh|en|bilingual`) to `scripts/align_audio.py` or run `scripts/extract_lrc.py` directly (extracts text tracks first, falls back to pixel-diff skipped OCR via macOS Vision / RapidOCR / WinRT, or optional `--asr-fallback`). If you only have a reference picture and an MP3 with no lyrics, the picture guides character and mood without being stretched across the song: without an image tool, the assistant writes animated scenes in `PixelCanvas` or `ComicStage`; with one, it generates storyboard illustrations for `CinemaArtStage` layered with `LivingSubjectLayer`, `AtmosphereLayers.tsx` (`SpotlightBeams`, `DriftingSmokePlumes`, `TumblingCards3D`, `PerspectiveGridFloor`, `ComicLightningFx`), and `MotionLayers.tsx` (`CelSpriteLayer`, `ParallaxLayer`, `ComicSfxBurst`). For instrumental or subtitle-free MVs, align without `--lrc`, set `instrumental: true` and `lyrics: []`, then audit with `--instrumental`. After rendering, run `npm run verify:render` to check that the output is an actual changing video with audio.

Give your assistant local audio and LRC lyrics. Ask it to read the whole song, choose a look, write the storyboard and show keyframes before rendering. Full songs are supported; read all lyrics even when making an excerpt.

Write the storyboard and scenes under `songs/<slug>/` and register them in `songs/registry.ts`. New songs use `qualityProfile: 'v4'` and a `cameraShot` per scene. Connect custom subtitles through `SongConfig.renderSubtitle`; omitting it keeps the original pixel subtitles.

```bash
python3 scripts/align_audio.py --song my_song --audio /path/song.wav --lrc /path/song.lrc --bpm 110 --json
# Or extract soft/hardcoded subtitles automatically from a local music video:
python3 scripts/align_audio.py --song my_song --audio /path/mv.mkv --bpm 110 --auto-lrc --lrc-lang auto --json
npm run audit:song -- --song my_song --strict --v4
npm run typecheck
npx remotion still src/index.ts MySongMV songs/my_song/renders/check.png --frame=90
npx remotion render src/index.ts MySongMV songs/my_song/renders/song_1080p60.mp4 --codec=h264 --pixel-format=yuv420p --crf=16
npm run verify:render -- --video songs/my_song/renders/song_1080p60.mp4 --audio /path/song.wav --json
node scripts/make_cover.mjs --frame songs/my_song/renders/check.png --title "Song title" --out songs/my_song/renders/cover.png --json
```

Landscape is 1920×1080; portrait is 1080×1920, both at 60fps. Set dimensions with `ASPECT_PRESETS`; pixel buffers scale by an integer 6×. Cinema uses 2.35:1 bars in landscape and narrow bars with a subtitle safe area in portrait. Compose portrait illustrations separately to keep characters in frame. Put local art in `public/art/`, which Git ignores.

Aim for one lyric line per scene, at most two, and ≤4.8s per scene. A marked long single line may last ≤6.5s. Instrumental intros, interludes or outros with a stated reason may last ≤12s. There is no total duration cap for a full song. Inspect every scene without subtitles; passing the audit does not replace looking at frames and listening to the audio.

## More details

- [Director Skill](./skills/vibe-mv-director/SKILL.md)
- [Quality gates](./docs/QUALITY_GATES.md)
- [Aspect presets](./src/presets/aspects.ts)
- [Comic Stage](./src/engine/ComicStage.tsx) / [Cinema Stage](./src/engine/CinemaArtStage.tsx)
- [Motion & Atmosphere Layers](./src/engine/AtmosphereLayers.tsx) / [Sprite Prep](./scripts/prepare_sprite.py) / [Auto LRC](./scripts/extract_lrc.py)

[MIT](./LICENSE)
