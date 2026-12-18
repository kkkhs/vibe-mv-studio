import React, { useId } from 'react';
import { Img, OffthreadVideo, staticFile, useVideoConfig } from 'remotion';
import type { BeatSample, CameraMotion, SubtitleRenderProps } from './types';

export type CinemaColorGrade = 'hk_90s' | 'warm_amber' | 'midnight_neon' | 'rain_blue';
export type CinemaTransitionKind = 'dissolve' | 'warm_bloom' | 'zoom_settle';
export interface CinemaArtStageProps {
  artAsset?: string;
  prevArtAsset?: string;
  videoAsset?: string;
  videoPlaybackRate?: number;
  videoStartFrom?: number;
  transitionKind?: CinemaTransitionKind;
  frame: number;
  fps?: number;
  sceneTimeSec: number;
  sceneDurationSec: number;
  beat: BeatSample;
  cameraMotion?: CameraMotion;
  colorGrade?: CinemaColorGrade;
  letterbox?: boolean;
  filmGrain?: boolean;
  rain?: boolean;
  bokeh?: boolean;
  lightLeak?: boolean;
  chapter?: string;
  chapterPosition?: 'center' | 'top_left';
  children?: React.ReactNode;
  atmosphereOverlay?: React.ReactNode;
}
const grades: Record<CinemaColorGrade, string> = {
  hk_90s: 'sepia(0.24) saturate(0.78) contrast(1.12)',
  warm_amber: 'sepia(0.38) saturate(0.92) contrast(1.06)',
  midnight_neon: 'saturate(1.15) hue-rotate(8deg) contrast(1.18) brightness(0.82)',
  rain_blue: 'saturate(0.78) hue-rotate(-14deg) contrast(1.08) brightness(0.92)',
};
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export const CINEMA_BAR_HEIGHT = (1080 - 1920 / 2.35) / 2;

/** Bounded offsets, organic float, and >=1.16 scale leave overscan margin on 1080p/portrait. */
export function cinemaCamera(motion: CameraMotion, progress: number, timeSec: number, pulse: number) {
  const p = clamp01(progress);
  const eased = 1 - Math.pow(1 - p, 3);
  let x = 0, y = 0, scale = 1.2;
  if (motion === 'push_in') scale = 1.16 + eased * 0.12;
  if (motion === 'pull_out') scale = 1.28 - eased * 0.12;
  if (motion === 'pan_left') x = 64 - eased * 128;
  if (motion === 'pan_right') x = -64 + eased * 128;
  if (motion === 'tilt_up') y = 36 - eased * 72;
  if (motion === 'drift_float') { x = Math.sin(timeSec * 0.35) * 28; y = Math.cos(timeSec * 0.28) * 18; }
  if (motion === 'handheld') { x = Math.sin(timeSec * 7) * 5 + Math.sin(timeSec * 13) * 2; y = Math.cos(timeSec * 9) * 4; }
  const floatX = motion === 'static' ? 0 : Math.sin(timeSec * 0.55) * 6;
  const floatY = motion === 'static' ? 0 : Math.cos(timeSec * 0.42) * 4;
  const rot = motion === 'static' ? 0 : Math.sin(timeSec * 0.35) * 0.35;
  return { x: x + floatX, y: y + floatY, scale: scale + clamp01(pulse) * 0.004, rot };
}

export const CinemaArtStage: React.FC<CinemaArtStageProps> = ({ artAsset, prevArtAsset, videoAsset, videoPlaybackRate = 1, videoStartFrom = 0, transitionKind = 'dissolve', frame, fps = 60, sceneTimeSec, sceneDurationSec, beat, cameraMotion = 'push_in', colorGrade = 'hk_90s', letterbox = true, filmGrain = true, rain = false, bokeh = false, lightLeak = false, chapter, chapterPosition = 'center', children, atmosphereOverlay }) => {
  const { width, height } = useVideoConfig();
  const portrait = height > width;
  const barHeight = portrait ? height * 0.045 : Math.max(0, (height - width / 2.35) / 2);
  const id = useId().replace(/:/g, '');
  const camera = cinemaCamera(cameraMotion, sceneTimeSec / Math.max(0.1, sceneDurationSec), sceneTimeSec, beat.kickPulse);
  const fade = clamp01(sceneTimeSec / 0.32);
  const entryZoomBoost = transitionKind === 'zoom_settle' ? Math.pow(1 - clamp01(sceneTimeSec / 0.36), 3) * 0.035 : 0;
  const warmBloomOpacity = transitionKind === 'warm_bloom' ? clamp01(1 - sceneTimeSec / 0.28) * 0.38 : 0;
  const grainTick = Math.floor(frame / Math.max(1, fps / 24));
  const imageStyle: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };
  const chapterOpacity = clamp01(sceneTimeSec / 0.65) * clamp01((Math.min(3.8, sceneDurationSec) - sceneTimeSec) / 0.8);
  const chapterTop = chapterPosition === 'top_left' ? (letterbox ? barHeight + 34 : 52) : height * 0.39;
  return <div style={{ position: 'relative', width, height, overflow: 'hidden', background: '#090a0c' }}>
    <div style={{ position: 'absolute', inset: 0, transform: 'translate(' + camera.x * width / 1920 + 'px,' + camera.y * height / 1080 + 'px) rotate(' + camera.rot.toFixed(3) + 'deg) scale(' + (camera.scale + entryZoomBoost).toFixed(4) + ')', filter: grades[colorGrade] }}>
      {videoAsset ? (
        <OffthreadVideo src={staticFile(videoAsset)} muted playbackRate={videoPlaybackRate} startFrom={videoStartFrom} style={imageStyle} />
      ) : (
        <>
          {prevArtAsset && fade < 1 && <Img src={staticFile(prevArtAsset)} style={imageStyle} />}
          {artAsset && <Img src={staticFile(artAsset)} style={{ ...imageStyle, opacity: prevArtAsset ? fade : 1 }} />}
        </>
      )}
    </div>
    {children}
    {atmosphereOverlay}
    {warmBloomOpacity > 0.01 && <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'radial-gradient(circle at 48% 42%, rgba(255, 184, 96, 0.85), rgba(226, 62, 48, 0.25) 60%, transparent 100%)', opacity: warmBloomOpacity, mixBlendMode: 'screen' }} />}
    <svg viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
      <defs>
        <filter id={id + 'grain'}><feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="3" seed={grainTick % 97} /><feColorMatrix type="saturate" values="0" /></filter>
        <radialGradient id={id + 'glow'}><stop stopColor="#ffcd84" stopOpacity="0.55" /><stop offset="1" stopColor="#ffcd84" stopOpacity="0" /></radialGradient>
        <linearGradient id={id + 'leak'}><stop stopColor="#ff8d37" stopOpacity="0.32" /><stop offset="0.35" stopColor="#e34226" stopOpacity="0" /></linearGradient>
      </defs>
      {rain && <g stroke="#d6e5ec">{Array.from({ length: 100 }, (_, i) => {
        const x = i * 137 % (width + 60) - 30;
        const y = (i * 83 + frame * 17) % (height + 120) - 100;
        return <path key={i} d={'M' + x + ' ' + y + 'l-12 58'} strokeWidth={i % 3 + 1} opacity="0.18" />;
      })}{Array.from({ length: 24 }, (_, i) => <ellipse key={i} cx={i * 239 % width} cy={(i * 173 + frame * (1 + i % 3)) % height} rx={3 + i % 4} ry={8 + i % 5} fill="#b2d0df" fillOpacity="0.12" strokeOpacity="0.18" />)}</g>}
      {bokeh && <g>{Array.from({ length: 16 }, (_, i) => <circle key={i} cx={i * 277 % width + Math.sin(frame / 120 + i) * 16} cy={i * 191 % height} r={35 + i % 5 * 20} fill={'url(#' + id + 'glow)'} opacity={0.25 + Math.sin(frame / 90 + i) * 0.08} />)}</g>}
      {lightLeak && <rect width={width} height={height} fill={'url(#' + id + 'leak)'} opacity={0.6 + Math.sin(frame / 110) * 0.2} />}
      {filmGrain && <rect width={width} height={height} filter={'url(#' + id + 'grain)'} opacity="0.055" style={{ mixBlendMode: 'soft-light' }} />}
      {letterbox && <g fill="#050505"><rect width={width} height={barHeight} /><rect y={height - barHeight} width={width} height={barHeight} /></g>}
    </svg>
    {chapter && <div style={{ position: 'absolute', top: chapterTop, left: chapterPosition === 'top_left' ? width * 0.06 : width * 0.1, right: width * 0.1, textAlign: chapterPosition === 'top_left' ? 'left' : 'center', opacity: chapterOpacity, color: '#efe4c8', fontFamily: 'Georgia, "Noto Serif CJK SC", serif', fontSize: portrait ? 42 : chapterPosition === 'top_left' ? 44 : 52, letterSpacing: portrait ? 4 : chapterPosition === 'top_left' ? 8 : 12, overflowWrap: 'anywhere', transform: 'translateY(' + (1 - chapterOpacity) * 12 + 'px)', textShadow: '0 4px 18px rgba(0, 0, 0, 0.94), 0 1px 4px #000' }}>{chapter}</div>}
  </div>;
};

export const CinemaSubtitle: React.FC<SubtitleRenderProps & { color?: 'warm_yellow' | 'ivory' }> = ({ lyric, timeSec, width, height, color = 'warm_yellow' }) => {
  if (!lyric || timeSec < lyric.startSec || timeSec > lyric.endSec) return null;
  const portrait = height > width;
  const barHeight = Math.max(0, (height - width / 2.35) / 2);
  const opacity = Math.min(clamp01((timeSec - lyric.startSec) / 0.12), clamp01((lyric.endSec - timeSec) / 0.12));
  return <div style={{ position: 'absolute', left: width * 0.08, right: width * 0.08, bottom: portrait ? height * 0.16 : 24, minHeight: portrait ? 80 : Math.max(60, barHeight - 48), padding: 12, background: portrait ? 'rgba(5,5,5,0.6)' : undefined, overflowWrap: 'anywhere', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', color: color === 'ivory' ? '#f4efdf' : '#e7cf8a', fontFamily: 'Georgia, "Noto Serif CJK SC", "Songti SC", serif', fontSize: portrait ? 44 : 38, lineHeight: 1.25, letterSpacing: 2, textShadow: '0 2px 3px #000', opacity, pointerEvents: 'none' }}>{lyric.text}</div>;
};
