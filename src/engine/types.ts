import type React from 'react';

export interface LyricWord {
  text: string;
  startSec: number;
  endSec: number;
}

export type LyricEmphasis = 'normal' | 'impact' | 'whisper';

export interface LyricLine {
  startSec: number;
  endSec: number;
  text: string;
  highlight?: string;
  highlights?: string[];
  /** Per-line emotional emphasis tier (default: 'normal') */
  emphasis?: LyricEmphasis;
  words?: LyricWord[];
}

export type SubtitleMotionStyle = 'kinetic' | 'dreamy' | 'glitch' | 'sharp' | 'cinematic';

export type SubtitleUnderlineStyle = 'beam' | 'brush' | 'double' | 'pixel';

export type SubtitleBackdropStyle = 'cinematic' | 'warm' | 'dark' | 'minimal';

/**
 * Per-song subtitle visual identity.
 * Every field is optional and falls back cleanly to the selected VibePreset or default theme.
 */
export interface SubtitleTheme {
  /** Primary underline & accent color (start of gradient) */
  accentPrimary?: string;
  /** Secondary underline & accent color (end of gradient / spark halo) */
  accentSecondary?: string;
  /** Outer glow RGBA color for highlighted keywords & underline bloom */
  glowRgba?: string;
  /** Unsung lyric text color */
  inactiveColor?: string;
  /** Sung (active) lyric text color */
  activeColor?: string;
  /** Highlight keyword resting tint before/while sweeping */
  highlightTint?: string;
  /** Highlight keyword peak lit color (default: '#FFFFFF') */
  highlightActiveColor?: string;
  /** Bottom backdrop scrim character */
  backdropStyle?: SubtitleBackdropStyle;
  /** Optional custom backdrop base RGB triplet or hex (e.g. '#140905' or '20, 9, 5') */
  backdropTint?: string;
  /** Entrance & lyric kinetic motion profile */
  motionStyle?: SubtitleMotionStyle;
  /** Signature keyword underline visual treatment */
  underlineStyle?: SubtitleUnderlineStyle;
}

/**
 * Per-song post-processing atmosphere configuration for BeatFX.
 */
export interface VibeFxConfig {
  /** Global CRT scanline opacity (0..1, default 0.45) */
  scanlineOpacity?: number;
  /** Cinematic edge vignette intensity multiplier (0..1.5, default 0.95) */
  vignetteStrength?: number;
  /** Vignette tint color (hex '#1a0616' or RGB triplet '26, 6, 22', default '2, 4, 10') */
  vignetteColor?: string;
  /** Deterministic analog film grain opacity (0..1, default 0) */
  grainOpacity?: number;
  /** Optional soft atmospheric light-leak / glow tint (CSS color e.g. 'rgba(255, 140, 36, 0.24)') */
  warmGlowColor?: string;
  /** Optional multiplier/opacity for warmGlowColor overlay (0..1, default 1) */
  warmGlowOpacity?: number;
  /** Beat camera shake & micro-zoom multiplier (0..2, default 1.0) */
  shakeScale?: number;
  /** Heavy-beat chromatic aberration multiplier (0..2, default 1.0) */
  chromaScale?: number;
  /** Snare / drop glitch strip intensity multiplier (0..2, default 1.0) */
  glitchScale?: number;
  /** Optional left chromatic fringe RGB triplet or hex */
  chromaLeftColor?: string;
  /** Optional right chromatic fringe RGB triplet or hex */
  chromaRightColor?: string;
  /** Optional glitch strip primary RGBA color */
  glitchPrimaryColor?: string;
  /** Optional glitch strip secondary RGBA color */
  glitchSecondaryColor?: string;
}

export type VibePresetId =
  | 'starlight'
  | 'vinyl-noir'
  | 'daylight-break'
  | 'y2k-signal'
  | 'morning-film'
  | 'pine-ink';

export type AspectRatioId = '16:9' | '9:16';

export interface AspectPreset {
  id: AspectRatioId;
  label: string;
  width: number;
  height: number;
  logicalWidth: number;
  logicalHeight: number;
  pixelScale: number;
  isPortrait: boolean;
}

export interface VibePreset {
  id: VibePresetId;
  name: string;
  tagline: string;
  palette: {
    bgDeep: string;
    bgMid: string;
    bgLight: string;
    accentPrimary: string;
    accentSecondary: string;
    highlight: string;
    ink: string;
  };
  subtitleTheme: SubtitleTheme;
  vibeFx: VibeFxConfig;
}

export interface ClimaxRange {
  startSec: number;
  endSec: number;
  intensity: number;
}

export interface BeatImpact {
  timeSec: number;
  kind: 'flash' | 'glitch' | 'heavy_drop';
  intensity: number;
}

export interface BeatGrid {
  bpm: number;
  durationSec: number;
  source: string;
  kicks: number[];
  snares: number[];
  climaxRanges: ClimaxRange[];
  impacts?: BeatImpact[];
  energySampleHz?: number;
  energyCurve?: number[];
}

export type SceneMood =
  | 'cold'
  | 'alley'
  | 'glitch'
  | 'climax'
  | 'arcade'
  | 'abyss'
  | 'warm'
  | 'dreamy'
  | 'nightmare'
  | 'surreal';

export type SceneTransition = 'cut' | 'smooth' | 'flash' | 'glitch';

export type CameraShot = 'extreme_wide' | 'wide' | 'medium' | 'closeup' | 'extreme_closeup' | 'dutch_angle' | 'over_shoulder' | 'split_panel' | 'empty_mood';
export type CameraMotion = 'push_in' | 'pull_out' | 'pan_left' | 'pan_right' | 'tilt_up' | 'drift_float' | 'handheld' | 'static';

export interface SceneSpec {
  cameraShot?: CameraShot;
  cameraMotion?: CameraMotion;
  artAsset?: string;
  videoAsset?: string;
  chapter?: string;
  /** A single long lyric may extend a scene to 6.5 seconds. */
  longLineException?: boolean;
  /** Only for lyrics explicitly describing shadows or backlighting. */
  allowSilhouette?: boolean;
  characterAction?: string;
  id: string;
  index: number;
  title: string;
  startSec: number;
  endSec: number;
  styleTag: string;
  mood: SceneMood;
  /** Transition style entering this scene (default: 'cut') */
  transition?: SceneTransition;
  /** Visual pacing note describing camera/motion shift */
  beatNote?: string;
  /** Gate 3: Exact lyric line(s) anchored to this scene */
  lyricAnchor: string;
  /** Gate 3: Concrete visual action, hero prop, and causal link tied to coreMotif */
  concreteAction: string;
  /** Gate 5: Mute-subtitle visual audit checkpoint (what a viewer recognizes within 1s) */
  visualCheck: string;
  /** Optional post-FX intensity boost for peak climax segments (0..1) */
  intensityBoost?: number;
  palette: string[];
  keyframeSec?: number;
}

export interface KeyframePreset {
  filename: string;
  timeSec: number;
  label: string;
}

export interface StoryboardSpec {
  /** Explicit lyric-free visual MV, paced by beats and energy. */
  instrumental?: boolean;
  qualityProfile?: 'v2' | 'v3' | 'v4';
  visualStyle?: 'pixel' | 'comic_vhs' | 'cinema_ai_hybrid' | 'custom';
  fullSong?: boolean;
  castNotes?: string;
  characterCast?: Record<string, import('./pixelCharacter').CharacterAppearance>;
  slug: string;
  compositionId: string;
  title: string;
  /** Optional subtitle/credit used ONLY for cover art, never injected into main MV canvas */
  subtitle?: string;
  /** Gate 2: Single unifying visual motif evolving across all scenes */
  coreMotif: string;
  /** Optional plug-and-play Vibe preset ID */
  vibePreset?: VibePresetId;
  /** Optional aspect ratio preset ID (default: '16:9') */
  aspectRatio?: AspectRatioId;
  bpm: number;
  fps: number;
  width: number;
  height: number;
  durationSec: number;
  /** Path relative to public/, e.g. 'audio/demo_starlight/demo_beat.wav' */
  audioFile: string;
  /** Optional per-song subtitle theme override */
  subtitleTheme?: SubtitleTheme;
  /** Optional per-song BeatFX atmosphere override */
  vibeFx?: VibeFxConfig;
  scenes: SceneSpec[];
  lyrics: LyricLine[];
  keyframes: KeyframePreset[];
}

export interface BeatSample {
  kickPulse: number;
  snarePulse: number;
  climaxLevel: number;
  impactFlash: number;
  impactGlitch: number;
  heavyDrop: number;
  energy: number;
  beatIndex: number;
  beatPhase: number;
}

export interface SceneRenderProps {
  timeSec: number;
  sceneTimeSec: number;
  sceneProgress: number;
  sceneDurationSec: number;
  frame: number;
  fps: number;
  /** Output composition width in pixels (1920 for 16:9, 1080 for 9:16) */
  width: number;
  /** Output composition height in pixels (1080 for 16:9, 1920 for 9:16) */
  height: number;
  /** Logical pixel buffer width (320 for 16:9, 180 for 9:16) */
  logicalWidth: number;
  /** Logical pixel buffer height (180 for 16:9, 320 for 9:16) */
  logicalHeight: number;
  /** Resolved aspect ratio preset ID */
  aspectRatio: AspectRatioId;
  /** True when height > width (9:16 vertical) */
  isPortrait: boolean;
  beat: BeatSample;
  storyboard: StoryboardSpec;
  scene: SceneSpec;
  activeLyric: LyricLine | null;
}

export interface SubtitleRenderProps {
  lyric: LyricLine | null;
  prevLyric: LyricLine | null;
  timeSec: number;
  beat: BeatSample;
  width: number;
  height: number;
  theme?: SubtitleTheme;
}

export interface SongConfig {
  renderSubtitle?: (props: SubtitleRenderProps) => React.ReactNode;
  slug: string;
  compositionId: string;
  storyboard: StoryboardSpec;
  beats: BeatGrid;
  lyrics: LyricLine[];
  renderScene: (sceneId: string, props: SceneRenderProps) => React.ReactNode;
}
