# vibe-mv-studio

[English](./README.md) | **简体中文**

把本地音频和 LRC 歌词做成动画 MV。你用熟悉的 AI 编程助手读歌、写分镜和画场景，Remotion 负责渲染 1080p60 视频。

项目由一份导演 Skill 和一个小型本地模板组成。支持像素、美漫、手绘赛璐璐三种画风，输出 16:9 横屏或 9:16 竖屏。音频与成片留在本地；手绘底图可以自己画，也可以用你选择的生图工具制作。没有指定模型、媒体服务或发布平台。

## 三种画风，按歌来选

所有人物都用动画或插画表现，不使用写实真人照片或真人摄影。先读完整首歌再选画风，人物造型和动作也跟着歌曲变。

| 像素动画 · PixelCanvas | 黑白红美漫 · ComicStage | 90s 手绘赛璐璐 · CinemaArtStage |
| :---: | :---: | :---: |
| ![像素星轨](./docs/assets/showcase/case_starlight_butterfly.png) | ![原创雨夜漫画](./docs/assets/showcase/style_noir_comic.png) | ![手绘雨巷](./docs/assets/showcase/style_cel_anime_alley.png) |
| 复古游戏感，代码逐帧绘制 | 粗墨线、分格、半调网点和 VHS | 本地手绘底图、分层运镜、颗粒和雨夜 |

![手绘机车隧道](./docs/assets/showcase/style_cel_anime_tunnel.png)

展示图仅用于介绍画风。新增雨巷、机车与漫画图为原创无字插画，仓库不附带商业歌曲音频或歌词。自带的 22 秒 demo 使用原创歌词与合成节拍。

## 一首歌怎么做成片

```mermaid
flowchart LR
  A["准备音频与歌词"]
  B["通读全曲，选画风写分镜"]
  C["画场景或制作插画底图"]
  D["质检并抽帧盲看"]
  E["渲染横屏或竖屏视频与封面"]
  A --> B --> C --> D --> E
  D -->|修改| C
```

## 项目怎么工作

```mermaid
flowchart TB
  Agent["AI 编程助手"] --> Skill["SKILL.md"]
  Skill --> Story["分镜与场景代码"]
  Story --> Pixel["PixelCanvas · 像素"]
  Story --> Comic["ComicStage · 美漫与 VHS"]
  Story --> Cinema["CinemaArtStage · 赛璐璐与 2.5D"]
  Story --> Audit["audit_storyboard.mjs"]
  Pixel --> Render["Remotion + 自定义字幕"]
  Comic --> Render
  Cinema --> Render
  Audit --> Review["抽帧看图"]
  Render --> Review
  Review --> Output["16:9 / 9:16 · 1080p60 MP4"]
```

## 快速上手

两步都要做：装 Skill 是装导演说明，克隆本地仓库并 `npm install` 才能渲染。

第一步，安装导演说明：
```bash
npx skills add kkkhs/vibe-mv-studio
```

也可以复制 `skills/vibe-mv-director` 到助手的 Skill 目录。`.agents/skills/` 和 `.claude/skills/` 链接同一份文件。渲染需要 Node.js（>=18.18）、本地仓库和 Chromium。

第二步，克隆模板、安装依赖，跑自带原创 demo：

```bash
git clone https://github.com/kkkhs/vibe-mv-studio.git
cd vibe-mv-studio
npm install
npm run demo:render
```

视频在 `songs/demo_starlight/renders/demo_starlight_1080p60.mp4`，`npm run studio` 打开交互预览。

## 换成自己的歌

只有视频文件，或仅有 1 个 MP3 + 1 张图而没有 `.lrc`？若本地视频自带有软字幕或硬字幕，直接给 `scripts/align_audio.py` 加 `--auto-lrc`（可选 `--lrc-lang auto|zh|en|bilingual`）或单独运行 `scripts/extract_lrc.py`，即可按“内嵌字幕轨道优先 -> 像素差分跳帧 + macOS Vision / RapidOCR / WinRT 识别 -> 可选 Whisper `--asr-fallback`”自动生成 LRC。纯参考图也不会拿一张图撑整首：没生图工具时助手会自动用 `PixelCanvas` 或 `ComicStage` 写多幕动画；有生图工具时则制作分镜底图与去背主角层，配合 `AtmosphereLayers.tsx`（`LivingSubjectLayer`、`SpotlightBeams`、`DriftingSmokePlumes`、`TumblingCards3D`、`PerspectiveGridFloor`、`ComicLightningFx`）、`MotionLayers.tsx`（`CelSpriteLayer`、`ParallaxLayer`、`ComicSfxBurst`）与 `prepare_sprite.py` 实现 60fps 自然动态；想做纯音乐或无字幕 MV 时不传 `--lrc`，设 `instrumental: true`、`lyrics: []` 并以 `--instrumental` 审计。渲染完跑 `npm run verify:render` 确认音画与动态帧正常。

给助手本地音频和 LRC，让它先读全曲，选画风、写分镜，给你看关键帧，再渲染。整首歌可以直接制作；选片段时也先读完整歌词。

在 `songs/<slug>/` 写分镜与场景，在 `songs/registry.ts` 注册。新歌设 `qualityProfile: 'v4'`，每幕标注 `cameraShot`。自定义字幕通过 `SongConfig.renderSubtitle` 接入；省略时保留原像素字幕。

```bash
python3 scripts/align_audio.py --song my_song --audio /path/song.wav --lrc /path/song.lrc --bpm 110 --json
# 若本地视频自带有字幕，可自动提词并对齐：
python3 scripts/align_audio.py --song my_song --audio /path/mv.mkv --bpm 110 --auto-lrc --lrc-lang auto --json
npm run audit:song -- --song my_song --strict --v4
npm run typecheck
npx remotion still src/index.ts MySongMV songs/my_song/renders/check.png --frame=90
npx remotion render src/index.ts MySongMV songs/my_song/renders/song_1080p60.mp4 --codec=h264 --pixel-format=yuv420p --crf=16
npm run verify:render -- --video songs/my_song/renders/song_1080p60.mp4 --audio /path/song.wav --json
node scripts/make_cover.mjs --frame songs/my_song/renders/check.png --title "Song title" --out songs/my_song/renders/cover.png --json
```

横屏为 1920×1080，竖屏为 1080×1920，均为 60fps。用 `ASPECT_PRESETS` 设置尺寸；像素逻辑画布按 6 倍放大。Cinema 横屏有 2.35:1 黑边，竖屏使用窄黑边与底部字幕安全区。竖屏插画应单独构图，避免裁掉人物。插画放 `public/art/`，该目录不入 Git。

通常一句一幕，最多两句，每幕 ≤4.8s；单句长词例外 ≤6.5s。标明理由的无词前奏、间奏或尾奏可到 12s，全曲没有总时长上限。遮住字幕逐幕看图，审计通过不能代替看图和听音频。

## 继续看

- [Director Skill](./skills/vibe-mv-director/SKILL.md)
- [Quality gates](./docs/QUALITY_GATES.md)
- [Aspect presets](./src/presets/aspects.ts)
- [Comic Stage](./src/engine/ComicStage.tsx) / [Cinema Stage](./src/engine/CinemaArtStage.tsx)
- [动态与氛围图层](./src/engine/AtmosphereLayers.tsx) / [精灵去背工具](./scripts/prepare_sprite.py) / [视频自动提词](./scripts/extract_lrc.py)

[MIT](./LICENSE)
