import React, { useId } from 'react';
import { useVideoConfig } from 'remotion';
import type { BeatSample, SubtitleRenderProps } from './types';

export type ComicPanel = 'single' | 'split_vertical' | 'diagonal_slash' | 'triptych' | 'zoom_insert';
export interface ComicStageProps {
  frame: number;
  beat: BeatSample;
  children?: React.ReactNode;
  /** Optional individual panel contents rendered sequentially with clip-paths matching `panel` */
  panels?: React.ReactNode[];
  /** Optional foreground breakout layer rendered ON TOP of the comic panel ink borders */
  breakout?: React.ReactNode;
  sceneTimeSec?: number;
  staggerSec?: number;
  impactFlash?: boolean;
  panel?: ComicPanel;
  halftone?: boolean;
  speedlines?: boolean;
  splatter?: boolean;
  vhs?: boolean;
  timestamp?: 'REC' | 'PLAY';
  fps?: number;
}

function panelClipPath(panel: ComicPanel, index: number, portrait: boolean): string | undefined {
  if (panel === 'split_vertical') {
    return index === 0 ? 'polygon(0 0, 50% 0, 50% 100%, 0 100%)' : 'polygon(50% 0, 100% 0, 100% 100%, 50% 100%)';
  }
  if (panel === 'diagonal_slash') {
    return index === 0 ? 'polygon(0 0, 63% 0, 36% 100%, 0 100%)' : 'polygon(63% 0, 100% 0, 100% 100%, 36% 100%)';
  }
  if (panel === 'triptych') {
    if (portrait) {
      if (index === 0) return 'polygon(0 0, 100% 0, 100% 33.33%, 0 33.33%)';
      if (index === 1) return 'polygon(0 33.33%, 100% 33.33%, 100% 66.66%, 0 66.66%)';
      return 'polygon(0 66.66%, 100% 66.66%, 100% 100%, 0 100%)';
    }
    if (index === 0) return 'polygon(0 0, 33.33% 0, 33.33% 100%, 0 100%)';
    if (index === 1) return 'polygon(33.33% 0, 66.66% 0, 66.66% 100%, 33.33% 100%)';
    return 'polygon(66.66% 0, 100% 0, 100% 100%, 66.66% 100%)';
  }
  if (panel === 'zoom_insert' && index >= 1) {
    return 'polygon(68.75% 6.5%, 94.75% 6.5%, 94.75% 43.5%, 68.75% 43.5%)';
  }
  return undefined;
}

/** Native 1080p vector treatment; children provide the song's subjects and panel contents. */
export const ComicStage: React.FC<ComicStageProps> = ({ frame, beat, children, panels, breakout, sceneTimeSec, staggerSec = 0.18, impactFlash = false, panel = 'single', halftone = true, speedlines = true, splatter = true, vhs = true, timestamp, fps = 60 }) => {
  const { width, height } = useVideoConfig();
  const portrait = height > width;
  const id = useId().replace(/:/g, '');
  const pulse = Math.max(0, Math.min(1, beat.heavyDrop + beat.snarePulse));
  const flashOn = impactFlash && (beat.heavyDrop > 0.72 || beat.snarePulse > 0.88);
  const tSec = sceneTimeSec ?? frame / Math.max(1, fps);
  const tearY = (Math.floor(frame / 4) * 137 % Math.max(1, height - 80)) + 30;
  const seconds = Math.floor(Math.max(0, frame) / Math.max(1, fps));
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
  const vhsFilter = vhs ? 'drop-shadow(-2px 0 rgba(218,18,47,0.35)) drop-shadow(2px 0 rgba(37,209,215,0.3))' : undefined;
  return <div style={{ position: 'relative', width, height, overflow: 'hidden', background: '#eee9df' }}>
    <div style={{ position: 'absolute', inset: 0, filter: vhsFilter }}>
      {children}
      {panels && panels.map((node, idx) => {
        const localT = Math.max(0, tSec - idx * staggerSec);
        const appear = Math.min(1, localT / 0.18);
        const eased = 1 - Math.pow(1 - appear, 3);
        const slam = 1 + (1 - eased) * 0.06;
        const txPct = idx === 0 ? -4.5 * (1 - eased) : idx === 1 ? 5.5 * (1 - eased) : 0;
        const tyPct = idx === 1 ? -3.0 * (1 - eased) : idx >= 2 ? 4.0 * (1 - eased) : 0;
        const clip = panelClipPath(panel, idx, portrait);
        return (
          <div
            key={idx}
            style={{
              position: 'absolute',
              inset: 0,
              clipPath: clip,
              opacity: eased,
              transform: `translate3d(${txPct.toFixed(3)}%, ${tyPct.toFixed(3)}%, 0) scale(${slam.toFixed(4)})`,
              transformOrigin: 'center center',
            }}
          >
            {node}
          </div>
        );
      })}
    </div>
    <svg viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
      <defs><pattern id={id} width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="2" fill="#080808" /></pattern></defs>
      {halftone && <rect width={width} height={height} fill={'url(#' + id + ')'} opacity="0.16" />}
      {speedlines && <g stroke="#090909" opacity={0.12 + pulse * 0.55}>{Array.from({ length: 48 }, (_, i) => {
        const angle = i * Math.PI / 24;
        const r = (400 + i * 79 % 260) * Math.min(width / 1920, height / 1080);
        return <line key={i} x1={width / 2 + Math.cos(angle) * r} y1={height * 0.454 + Math.sin(angle) * r} x2={width / 2 + Math.cos(angle) * Math.max(width, height)} y2={height * 0.454 + Math.sin(angle) * Math.max(width, height)} strokeWidth={2 + i % 5} />;
      })}</g>}
      {splatter && <g opacity={pulse * 0.85}>{Array.from({ length: 36 }, (_, i) => <ellipse key={i} cx={(i * 367 + 71) % width} cy={(i * 193 + 47) % (height * 0.79)} rx={4 + i % 7 * 4} ry={3 + i % 5 * 6} fill={i % 3 ? '#a40820' : '#070707'} />)}</g>}
      <g fill="none" stroke="#080808" strokeWidth="18">
        <rect x="14" y="14" width={width - 28} height={height - 28} />
        {panel === 'split_vertical' && <path d={`M${width / 2} 14V${height - 14}`} />}
        {panel === 'diagonal_slash' && <path d={`M${width * 0.63} 14L${width * 0.36} ${height - 14}`} strokeWidth="30" />}
        {panel === 'triptych' && <path d={portrait ? `M14 ${height / 3}H${width - 14}M14 ${height * 2 / 3}H${width - 14}` : `M${width / 3} 14V${height - 14}M${width * 2 / 3} 14V${height - 14}`} />}
        {panel === 'zoom_insert' && <rect x={width * 0.6875} y={height * 0.065} width={width * 0.26} height={height * 0.37} />}
      </g>
    </svg>
    {breakout && <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', filter: vhsFilter }}>{breakout}</div>}
    {flashOn && <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'rgba(164, 8, 32, 0.22)', mixBlendMode: 'screen' }} />}
    <svg viewBox={`0 0 ${width} ${height}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
      {vhs && <g>
        <rect x={Math.sin(frame * 1.7) * 24 - 30} y={tearY} width={width + 60} height={8 + pulse * 28} fill="#080808" opacity="0.4" />
        <path d={'M0 ' + (tearY - 5) + 'H' + width} stroke="#e82035" strokeWidth="4" opacity="0.5" />
        <path d={'M0 ' + (tearY + 8) + 'H' + width} stroke="#44ddd9" strokeWidth="3" opacity="0.4" />
        {Array.from({ length: Math.ceil(height / 12) }, (_, i) => <path key={i} d={'M0 ' + i * 12 + 'H' + width} stroke="#000" opacity="0.05" />)}
      </g>}
    </svg>
    {timestamp && <div style={{ position: 'absolute', top: 52, left: 64, font: portrait ? '26px monospace' : '32px monospace', color: '#fff', textShadow: '2px 2px #000' }}>{timestamp === 'REC' && <span style={{ color: '#c40827', opacity: frame % Math.max(1, fps) < fps / 2 ? 1 : 0 }}>● </span>}{timestamp} {clock}</div>}
  </div>;
};

export const ComicSubtitle: React.FC<SubtitleRenderProps> = ({ lyric, timeSec, beat, width, height }) => {
  if (!lyric || timeSec < lyric.startSec || timeSec > lyric.endSec) return null;
  const portrait = height > width;
  const impact = lyric.emphasis === 'impact';
  const highlights = lyric.highlights ?? (lyric.highlight ? [lyric.highlight] : []);
  const pattern = highlights.length ? new RegExp('(' + highlights.map(h => h.replace(/[.*+?^\$\{\}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g') : null;
  return <div style={{ position: 'absolute', left: width * 0.08, right: width * 0.08, bottom: portrait ? height * 0.16 : impact ? 200 : 92, textAlign: 'center', pointerEvents: 'none' }}>
    <div style={{ display: 'inline-block', maxWidth: '100%', boxSizing: 'border-box', padding: portrait ? '18px 24px' : '20px 48px', overflowWrap: 'anywhere', background: impact ? '#a40820' : '#eee9df', color: impact ? '#fff5e7' : '#101010', fontFamily: 'Impact, "Arial Black", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", sans-serif', fontWeight: 900, fontSize: portrait ? (impact ? 62 : 46) : impact ? 92 : lyric.emphasis === 'whisper' ? 44 : 60, lineHeight: 1.25, transform: 'rotate(-2deg) scale(' + (1 + (impact ? beat.kickPulse * 0.025 : 0)) + ')', clipPath: 'polygon(1% 5%, 98% 0, 100% 88%, 97% 100%, 0 94%, 2% 65%, 0 30%)', textShadow: impact ? '3px 3px #080808, -2px -2px #080808' : undefined, borderBottom: '8px solid #080808' }}>
      {(pattern ? lyric.text.split(pattern) : [lyric.text]).map((part, i) => <span key={i} style={{ color: highlights.includes(part) ? (impact ? '#fff' : '#a40820') : undefined }}>{part}</span>)}
    </div>
  </div>;
};
