import React from 'react';
import { Img, staticFile, useVideoConfig } from 'remotion';
import type { BeatSample } from './types';

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function smoothstep(t: number): number {
  const p = clamp01(t);
  return p * p * (3 - 2 * p);
}

function lerpRange(val: number | [number, number] | undefined, progress: number, fallback: number): number {
  if (val === undefined) return fallback;
  if (typeof val === 'number') return val;
  const e = smoothstep(progress);
  return val[0] + (val[1] - val[0]) * e;
}

export interface CelSpriteLayerProps {
  /** Sprite sheet image relative to public/, arranged in cols x rows aligned cells */
  spriteSheet?: string;
  /** Alternative list of aligned frame PNG paths relative to public/ */
  frames?: string[];
  cols?: number;
  rows?: number;
  frameCount?: number;
  frame: number;
  fps?: number;
  /** Limited-animation cadence (default: 8 fps for classic 90s OVA "koma-uchi" feel) */
  animFps?: number;
  /** When true, switches frame pose on beat kick pulses instead of steady animFps */
  stepOnBeat?: boolean;
  beat?: BeatSample;
  sceneProgress?: number;
  /** Horizontal center position as percentage of stage width (0..100, or [from, to]) */
  x?: number | [number, number];
  /** Foot baseline Y position as percentage of stage height from top (0..100, or [from, to]) */
  y?: number | [number, number];
  /** Target character height as percentage of stage height */
  heightPct?: number;
  /** Cell width / cell height ratio (default: 1.0) */
  cellAspectRatio?: number;
  flipX?: boolean;
  breathe?: number;
  beatBounce?: number;
  tiltDeg?: number | [number, number];
  shadow?: boolean;
  shadowWidthPct?: number;
  filter?: string;
  opacity?: number;
  style?: React.CSSProperties;
}

/**
 * Animated hand-drawn character sprite layer driven cleanly at 8-12fps limited animation
 * or synchronized to beat kicks, with 60fps trajectory glide and contact shadow.
 */
export const CelSpriteLayer: React.FC<CelSpriteLayerProps> = ({
  spriteSheet,
  frames,
  cols = 2,
  rows = 2,
  frameCount,
  frame,
  fps = 60,
  animFps = 8,
  stepOnBeat = false,
  beat,
  sceneProgress = 0,
  x = 50,
  y = 79,
  heightPct = 56,
  cellAspectRatio = 1,
  flipX = false,
  breathe = 0.015,
  beatBounce = 0.032,
  tiltDeg = 0,
  shadow = true,
  shadowWidthPct,
  filter,
  opacity = 1,
  style,
}) => {
  const { width, height } = useVideoConfig();
  const totalFrames = frameCount ?? (frames ? frames.length : Math.max(1, cols * rows));

  let poseIndex = 0;
  if (stepOnBeat && beat) {
    poseIndex = Math.abs(Math.floor(beat.beatIndex + (beat.beatPhase > 0.5 ? 1 : 0))) % totalFrames;
  } else {
    const holdFrames = Math.max(1, Math.round(fps / Math.max(1, animFps)));
    poseIndex = Math.floor(Math.max(0, frame) / holdFrames) % totalFrames;
  }

  const timeSec = frame / Math.max(1, fps);
  const posX = (lerpRange(x, sceneProgress, 50) / 100) * width;
  const baseY = (lerpRange(y, sceneProgress, 79) / 100) * height;
  const kick = beat?.kickPulse ?? 0;
  const bouncePx = Math.abs(Math.sin(timeSec * animFps * Math.PI * 0.5)) * (beatBounce * 18) + kick * 10;
  const breatheScaleY = 1 + Math.sin(timeSec * 3.2) * breathe + kick * (beatBounce * 0.65);
  const breatheScaleX = 1 - Math.sin(timeSec * 3.2) * (breathe * 0.45);
  const tilt = lerpRange(tiltDeg, sceneProgress, 0);

  const cellH = (heightPct / 100) * height;
  const cellW = cellH * cellAspectRatio;
  const shadowW = shadowWidthPct !== undefined ? (shadowWidthPct / 100) * width : cellW * 0.58;
  const shadowH = Math.max(12, shadowW * 0.16);

  const col = poseIndex % cols;
  const row = Math.floor(poseIndex / cols);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        opacity,
        ...style,
      }}
    >
      {shadow && (
        <div
          style={{
            position: 'absolute',
            left: posX - shadowW / 2,
            top: baseY - shadowH * 0.55,
            width: shadowW,
            height: shadowH,
            borderRadius: '50%',
            background: 'radial-gradient(ellipse at center, rgba(2, 6, 14, 0.58) 0%, rgba(2, 6, 14, 0) 72%)',
            transform: `scale(${(1 - bouncePx * 0.008).toFixed(3)})`,
          }}
        />
      )}

      <div
        style={{
          position: 'absolute',
          left: posX - cellW / 2,
          top: baseY - cellH - bouncePx,
          width: cellW,
          height: cellH,
          overflow: 'hidden',
          transformOrigin: '50% 96%',
          transform: `rotate(${tilt.toFixed(2)}deg) scale(${(flipX ? -breatheScaleX : breatheScaleX).toFixed(4)}, ${breatheScaleY.toFixed(4)})`,
          filter,
        }}
      >
        {frames && frames.length > 0 ? (
          <Img
            src={staticFile(frames[poseIndex % frames.length])}
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
        ) : spriteSheet ? (
          <Img
            src={staticFile(spriteSheet)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${cols * 100}%`,
              height: `${rows * 100}%`,
              maxWidth: 'none',
              maxHeight: 'none',
              transform: `translate3d(${-(col * 100) / cols}%, ${-(row * 100) / rows}%, 0)`,
            }}
          />
        ) : null}
      </div>
    </div>
  );
};

export interface ParallaxLayerProps {
  asset: string;
  widthPct: number;
  x: number | [number, number];
  y: number | [number, number];
  sceneProgress: number;
  depth?: number;
  cameraX?: number;
  cameraY?: number;
  scale?: number | [number, number];
  rotateDeg?: number | [number, number];
  beat?: BeatSample;
  beatShake?: number;
  opacity?: number;
  filter?: string;
  shadow?: boolean;
  style?: React.CSSProperties;
}

/**
 * Independent 2.5D foreground/midground prop layer (sofas, tables, beams) that translates
 * and scales smoothly relative to background camera movement.
 */
export const ParallaxLayer: React.FC<ParallaxLayerProps> = ({
  asset,
  widthPct,
  x,
  y,
  sceneProgress,
  depth = 1,
  cameraX = 0,
  cameraY = 0,
  scale = 1,
  rotateDeg = 0,
  beat,
  beatShake = 0,
  opacity = 1,
  filter,
  shadow = true,
  style,
}) => {
  const { width, height } = useVideoConfig();
  const kick = beat?.kickPulse ?? 0;
  const cx = (lerpRange(x, sceneProgress, 50) / 100) * width + cameraX * depth * (width / 1920);
  const cy = (lerpRange(y, sceneProgress, 65) / 100) * height + cameraY * depth * (height / 1080) + kick * beatShake;
  const sc = lerpRange(scale, sceneProgress, 1) * (1 + kick * 0.008);
  const rot = lerpRange(rotateDeg, sceneProgress, 0);
  const wPx = (widthPct / 100) * width;

  return (
    <div
      style={{
        position: 'absolute',
        left: cx,
        top: cy,
        width: wPx,
        transform: `translate(-50%, -50%) scale(${sc.toFixed(4)}) rotate(${rot.toFixed(2)}deg)`,
        filter: shadow
          ? `${filter ? `${filter} ` : ''}drop-shadow(0 14px 20px rgba(2, 6, 14, 0.55))`
          : filter,
        opacity,
        pointerEvents: 'none',
        ...style,
      }}
    >
      <Img src={staticFile(asset)} style={{ width: '100%', height: 'auto', display: 'block' }} />
    </div>
  );
};

export interface ComicSfxBurstProps {
  text: string;
  xPct: number;
  yPct: number;
  rotateDeg?: number;
  beat: BeatSample;
  sceneTimeSec: number;
  triggerSec?: number;
  color?: string;
  accent?: string;
  fontSize?: number;
}

/** Bold jagged starburst + comic sound-effect callout synchronized to entrance and beat impact. */
export const ComicSfxBurst: React.FC<ComicSfxBurstProps> = ({
  text,
  xPct,
  yPct,
  rotateDeg = -9,
  beat,
  sceneTimeSec,
  triggerSec = 0.25,
  color = '#a40820',
  accent = '#fff5e7',
  fontSize = 46,
}) => {
  const { width, height } = useVideoConfig();
  const elapsed = sceneTimeSec - triggerSec;
  if (elapsed < 0) return null;
  const pop = elapsed < 0.14 ? 0.55 + 0.58 * clamp01(elapsed / 0.14) : 1 + Math.max(0, 0.13 - (elapsed - 0.14)) * 0.9;
  const scale = pop + beat.kickPulse * 0.08 + beat.snarePulse * 0.05;
  const opacity = clamp01(elapsed / 0.07);
  const cx = (xPct / 100) * width;
  const cy = (yPct / 100) * height;
  const boxW = Math.max(240, text.length * fontSize * 1.08);
  const boxH = fontSize * 2.75;

  return (
    <div
      style={{
        position: 'absolute',
        left: cx,
        top: cy,
        width: boxW,
        height: boxH,
        transform: `translate(-50%, -50%) rotate(${rotateDeg}deg) scale(${scale.toFixed(4)})`,
        opacity,
        pointerEvents: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <svg
        viewBox="0 0 240 120"
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }}
      >
        <polygon
          points="14,56 34,26 76,34 114,6 146,32 198,14 202,46 234,62 196,82 214,112 162,96 124,116 92,94 42,108 50,76"
          fill={color}
          stroke="#080808"
          strokeWidth="6"
          strokeLinejoin="miter"
        />
      </svg>
      <span
        style={{
          position: 'relative',
          color: accent,
          fontFamily: 'Impact, "Arial Black", "Noto Sans CJK SC", sans-serif',
          fontWeight: 900,
          fontSize,
          letterSpacing: 3,
          textShadow: '3px 3px 0 #080808, -2px -2px 0 #080808',
        }}
      >
        {text}
      </span>
    </div>
  );
};
