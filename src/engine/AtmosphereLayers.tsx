import React, { useId } from 'react';
import { Img, staticFile, useVideoConfig } from 'remotion';
import { clamp, hash2d } from './pixelDraw';
import type { BeatSample } from './types';

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

export interface LivingSubjectLayerProps {
  asset: string;
  frame: number;
  fps?: number;
  sceneTimeSec: number;
  sceneProgress: number;
  beat?: BeatSample;
  xPct?: number;
  bottomPct?: number;
  heightPct?: number;
  parallaxX?: number;
  parallaxY?: number;
  scaleRange?: [number, number];
  breatheAmp?: number;
  swayDeg?: number;
  entrySlidePx?: number;
  rimGlowColor?: string;
  flipX?: boolean;
  filter?: string;
  opacity?: number;
  style?: React.CSSProperties;
}

/**
 * Waist-up / bust-up character layer anchored to the bottom edge so limbs never float
 * or skate across floors. Drives smooth 60fps chest breathing, cubic-eased parallax,
 * gentle pendulum sway, and subtle entrance settle.
 */
export const LivingSubjectLayer: React.FC<LivingSubjectLayerProps> = ({
  asset,
  frame,
  fps = 60,
  sceneTimeSec,
  sceneProgress,
  beat,
  xPct = 50,
  bottomPct = 0,
  heightPct = 80,
  parallaxX = 18,
  parallaxY = 0,
  scaleRange = [1.0, 1.045],
  breatheAmp = 0.008,
  swayDeg = 0.75,
  entrySlidePx = 16,
  rimGlowColor,
  flipX = false,
  filter,
  opacity = 1,
  style,
}) => {
  const { width, height } = useVideoConfig();
  const timeSec = frame / Math.max(1, fps);
  const kick = beat?.kickPulse ?? 0;

  const entryEased = easeOutCubic(sceneTimeSec / 0.45);
  const entryDx = (1 - entryEased) * entrySlidePx * (width / 1920);
  const pEased = easeOutCubic(sceneProgress);
  const dx = (pEased - 0.5) * parallaxX * 2 * (width / 1920) + entryDx;
  const dy = (pEased - 0.5) * parallaxY * 2 * (height / 1080);

  const baseScale = scaleRange[0] + (scaleRange[1] - scaleRange[0]) * pEased;
  const breathWave = Math.sin(timeSec * Math.PI * 2 * 0.38);
  const scaleY = baseScale * (1 + breathWave * breatheAmp + kick * 0.005);
  const scaleX = baseScale * (flipX ? -1 : 1) * (1 - breathWave * (breatheAmp * 0.35) + kick * 0.003);
  const sway = Math.sin(timeSec * 1.15 + 0.4) * swayDeg;

  const anchorX = (xPct / 100) * width + dx;
  const anchorY = (bottomPct / 100) * height - dy;
  const targetH = (heightPct / 100) * height;

  const combinedFilter = rimGlowColor
    ? `${filter ? `${filter} ` : ''}drop-shadow(0 0 18px ${rimGlowColor})`
    : filter;

  return (
    <div
      style={{
        position: 'absolute',
        left: anchorX,
        bottom: anchorY,
        height: targetH,
        transformOrigin: '50% 100%',
        transform: `translate3d(-50%, 0, 0) rotate(${sway.toFixed(3)}deg) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`,
        filter: combinedFilter,
        opacity,
        pointerEvents: 'none',
        ...style,
      }}
    >
      <Img
        src={staticFile(asset)}
        style={{
          height: '100%',
          width: 'auto',
          maxWidth: 'none',
          display: 'block',
        }}
      />
    </div>
  );
};

export interface SpotlightBeamsProps {
  timeSec: number;
  beat?: BeatSample;
  colorPrimary?: string;
  colorSecondary?: string;
  intensity?: number;
  dustCount?: number;
}

/**
 * Smooth 60fps sweeping volumetric theater spotlight cones + floating lit dust motes.
 * Designed to render via CinemaArtStage `atmosphereOverlay` so background and hero
 * sit inside one shared light bath.
 */
export const SpotlightBeams: React.FC<SpotlightBeamsProps> = ({
  timeSec,
  beat,
  colorPrimary = '#ffcb7a',
  colorSecondary = '#ff5468',
  intensity = 1,
  dustCount = 26,
}) => {
  const { width, height } = useVideoConfig();
  const id = useId().replace(/:/g, '');
  const kick = beat?.kickPulse ?? 0;
  const energy = beat?.energy ?? 0.5;
  const glowOpacity = clamp(0.18 * intensity + energy * 0.08 + kick * 0.08, 0.08, 0.42);

  const sweepA = Math.sin(timeSec * 0.42) * width * 0.22;
  const sweepB = Math.cos(timeSec * 0.34 + 1.2) * width * 0.24;
  const sweepC = Math.sin(timeSec * 0.28 + 2.4) * width * 0.16;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', mixBlendMode: 'screen' }}
    >
      <defs>
        <linearGradient id={`${id}beamA`} x1="0.2" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor={colorPrimary} stopOpacity={glowOpacity * 1.1} />
          <stop offset="62%" stopColor={colorPrimary} stopOpacity={glowOpacity * 0.35} />
          <stop offset="100%" stopColor={colorPrimary} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}beamB`} x1="0.8" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor={colorSecondary} stopOpacity={glowOpacity * 0.95} />
          <stop offset="65%" stopColor={colorSecondary} stopOpacity={glowOpacity * 0.28} />
          <stop offset="100%" stopColor={colorSecondary} stopOpacity="0" />
        </linearGradient>
      </defs>

      <polygon
        points={`${width * 0.18},-40 ${width * 0.26},-40 ${width * 0.62 + sweepA},${height + 40} ${width * 0.32 + sweepA},${height + 40}`}
        fill={`url(#${id}beamA)`}
      />
      <polygon
        points={`${width * 0.74},-40 ${width * 0.83},-40 ${width * 0.68 + sweepB},${height + 40} ${width * 0.42 + sweepB},${height + 40}`}
        fill={`url(#${id}beamB)`}
      />
      <polygon
        points={`${width * 0.46},-40 ${width * 0.54},-40 ${width * 0.64 + sweepC},${height + 40} ${width * 0.38 + sweepC},${height + 40}`}
        fill={`url(#${id}beamA)`}
        opacity="0.6"
      />

      {Array.from({ length: dustCount }, (_, i) => {
        const px = ((hash2d(i, 1, 901) * width + timeSec * (14 + (i % 5) * 6)) % (width + 60)) - 30;
        const py = height * (0.14 + hash2d(i, 2, 901) * 0.74) + Math.sin(timeSec * 0.9 + i * 1.3) * 18;
        const r = 1.4 + (i % 3) * 0.9;
        const flicker = 0.22 + 0.22 * Math.sin(timeSec * 2.1 + i * 1.7);
        return (
          <circle
            key={i}
            cx={px}
            cy={py}
            r={r}
            fill={i % 3 === 0 ? colorSecondary : colorPrimary}
            opacity={flicker * intensity}
          />
        );
      })}
    </svg>
  );
};

export interface DriftingSmokePlumesProps {
  timeSec: number;
  beat?: BeatSample;
  color?: string;
  opacity?: number;
  count?: number;
}

/** Smooth 60fps upward-curling translucent lounge smoke plumes. */
export const DriftingSmokePlumes: React.FC<DriftingSmokePlumesProps> = ({
  timeSec,
  beat,
  color = '#f4dcd0',
  opacity = 0.13,
  count = 5,
}) => {
  const { width, height } = useVideoConfig();
  const id = useId().replace(/:/g, '');
  const pulse = 1 + (beat?.kickPulse ?? 0) * 0.08;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', mixBlendMode: 'screen' }}
    >
      <defs>
        <radialGradient id={`${id}wisp`}>
          <stop offset="0%" stopColor={color} stopOpacity="0.9" />
          <stop offset="45%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>

      {Array.from({ length: count }, (_, i) => {
        const cycle = (timeSec * (0.045 + (i % 3) * 0.014) + i * 0.23) % 1;
        const cx = width * (0.14 + ((i * 0.19) % 0.76)) + Math.sin(timeSec * 0.45 + i * 2.1) * (55 * (width / 1920));
        const cy = height * (1.08 - cycle * 1.16);
        const rx = (210 + (i % 3) * 75) * (width / 1920) * pulse;
        const ry = (115 + (i % 2) * 55) * (height / 1080);
        const edgeFade = Math.sin(cycle * Math.PI);
        return (
          <ellipse
            key={i}
            cx={cx}
            cy={cy}
            rx={rx}
            ry={ry}
            fill={`url(#${id}wisp)`}
            opacity={opacity * edgeFade}
          />
        );
      })}
    </svg>
  );
};

export interface TumblingCards3DProps {
  timeSec: number;
  beat?: BeatSample;
  count?: number;
  variant?: 'crimson_gold' | 'noir_red';
  seed?: number;
}

const CARD_RANKS = ['A', 'K', 'Q', 'J', '10'];
const CARD_SUITS = ['♥', '♠', '♦', '♥', '♣'];

/**
 * Deterministic 60fps CSS 3D playing cards tumbling gently across foreground and
 * midground depth with subtle beat-coupled angular drift.
 */
export const TumblingCards3D: React.FC<TumblingCards3DProps> = ({
  timeSec,
  beat,
  count = 6,
  variant = 'crimson_gold',
  seed = 311,
}) => {
  const { width, height } = useVideoConfig();
  const kick = beat?.kickPulse ?? 0;
  const speedBoost = 1 + (beat?.energy ?? 0.4) * 0.25;
  const borderCol = variant === 'crimson_gold' ? '#e7c275' : '#d81e37';
  const suitCol = variant === 'crimson_gold' ? '#b8102e' : '#a40820';

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        perspective: 900,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      {Array.from({ length: count }, (_, i) => {
        const depth = 0.35 + (i / Math.max(1, count - 1)) * 0.65; // 0.35..1.0
        const cycle = (timeSec * (0.14 + depth * 0.08) * speedBoost + hash2d(i, 1, seed)) % 1;
        const startX = width * (0.08 + hash2d(i, 2, seed) * 0.84);
        const driftX = Math.sin(timeSec * (0.8 + i * 0.13) + i) * 70 * (width / 1920);
        const x = startX + driftX;
        const y = -120 + cycle * (height + 240);

        const rx = timeSec * (38 + i * 11) + i * 47;
        const ry = timeSec * (52 + i * 9) + i * 83;
        const rz = timeSec * (24 + i * 7) + i * 31;

        const w = (64 + depth * 56) * (width / 1920);
        const h = w * 1.42;
        const rank = CARD_RANKS[i % CARD_RANKS.length];
        const suit = CARD_SUITS[i % CARD_SUITS.length];
        const edgeFade = Math.sin(clamp01(cycle) * Math.PI);
        const isForeground = depth > 0.82;

        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: x,
              top: y,
              width: w,
              height: h,
              borderRadius: Math.max(5, w * 0.09),
              background: variant === 'crimson_gold'
                ? 'linear-gradient(145deg, #fbf5e8 0%, #eadbc0 100%)'
                : 'linear-gradient(145deg, #f3ede4 0%, #dcd2c4 100%)',
              border: `2px solid ${borderCol}`,
              boxShadow: '0 10px 26px rgba(0, 0, 0, 0.45)',
              transform: `translate(-50%, -50%) scale(${(1 + kick * 0.03).toFixed(3)}) rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg) rotateZ(${rz.toFixed(1)}deg)`,
              transformStyle: 'preserve-3d',
              backfaceVisibility: 'visible',
              filter: isForeground ? 'blur(1.2px)' : undefined,
              opacity: clamp(edgeFade * (0.55 + depth * 0.35), 0, 0.92),
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: Math.max(4, w * 0.09),
              boxSizing: 'border-box',
              color: suitCol,
              fontFamily: 'Georgia, serif',
              fontWeight: 800,
            }}
          >
            <div style={{ fontSize: Math.max(11, w * 0.2), lineHeight: 1 }}>{rank}{suit}</div>
            <div style={{ fontSize: Math.max(18, w * 0.42), textAlign: 'center', lineHeight: 1 }}>{suit}</div>
            <div style={{ fontSize: Math.max(11, w * 0.2), lineHeight: 1, textAlign: 'right', transform: 'rotate(180deg)' }}>
              {rank}{suit}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export interface PerspectiveGridFloorProps {
  timeSec: number;
  beat?: BeatSample;
  bpm?: number;
  horizonPct?: number;
  lineColor?: string;
  accentColor?: string;
  glow?: boolean;
}

/**
 * True 3D perspective floor grid scrolling continuously toward the camera at 60fps
 * synced cleanly to BPM.
 */
export const PerspectiveGridFloor: React.FC<PerspectiveGridFloorProps> = ({
  timeSec,
  beat,
  bpm = 92,
  horizonPct = 62,
  lineColor = 'rgba(218, 28, 54, 0.55)',
  accentColor = 'rgba(255, 240, 232, 0.28)',
  glow = true,
}) => {
  const { width, height } = useVideoConfig();
  const id = useId().replace(/:/g, '');
  const horizonY = height * (horizonPct / 100);
  const floorH = Math.max(40, height - horizonY);
  const vanishX = width * 0.5;
  const kick = beat?.kickPulse ?? 0;

  // Synced perspective scroll speed: 0.65 depth units per beat
  const phase = (timeSec * (bpm / 60) * 0.65) % 1;
  const numRows = 12;
  const numRays = 16;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    >
      <defs>
        <linearGradient id={`${id}floorWash`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={lineColor} stopOpacity="0" />
          <stop offset="45%" stopColor={lineColor} stopOpacity={glow ? (0.16 + kick * 0.14).toFixed(3) : '0.1'} />
          <stop offset="100%" stopColor={lineColor} stopOpacity="0.32" />
        </linearGradient>
      </defs>

      <rect x={0} y={horizonY} width={width} height={floorH} fill={`url(#${id}floorWash)`} />
      <line x1={0} y1={horizonY} x2={width} y2={horizonY} stroke={accentColor} strokeWidth={2} />

      {/* Perspective depth sleepers scrolling smoothly toward the viewer */}
      {Array.from({ length: numRows }, (_, i) => {
        const u = (i + phase) / numRows; // 0 (horizon) -> 1 (near edge)
        const depthProj = Math.pow(u, 2.25);
        const y = horizonY + depthProj * floorH;
        const strokeOp = clamp01(u * 1.15);
        return (
          <line
            key={`r${i}`}
            x1={0}
            y1={y}
            x2={width}
            y2={y}
            stroke={i % 2 === 0 ? lineColor : accentColor}
            strokeWidth={1.2 + u * 2.2}
            opacity={(strokeOp * (0.65 + kick * 0.25)).toFixed(3)}
          />
        );
      })}

      {/* Vanishing-point radiating tile seams */}
      {Array.from({ length: numRays + 1 }, (_, i) => {
        const offset = (i / numRays - 0.5) * 2.6;
        const bottomX = vanishX + offset * width;
        const horizonRayX = vanishX + offset * width * 0.08;
        return (
          <line
            key={`c${i}`}
            x1={horizonRayX}
            y1={horizonY}
            x2={bottomX}
            y2={height + 10}
            stroke={lineColor}
            strokeWidth={1.8}
            opacity={(0.65 + kick * 0.2).toFixed(3)}
          />
        );
      })}
    </svg>
  );
};

export interface ComicLightningFxProps {
  timeSec: number;
  beat: BeatSample;
  color?: string;
  coreColor?: string;
  seed?: number;
}

/**
 * Deterministic graphic-novel lightning bolts & angular slash accents triggered smoothly
 * on snare/heavy-drop peaks without noisy full-frame strobing.
 */
export const ComicLightningFx: React.FC<ComicLightningFxProps> = ({
  timeSec,
  beat,
  color = '#d91430',
  coreColor = '#fff4ee',
  seed = 509,
}) => {
  const { width, height } = useVideoConfig();
  const drive = Math.max(beat.snarePulse, beat.heavyDrop, beat.kickPulse * 0.65);
  if (drive < 0.22) return null;

  const variant = Math.floor(timeSec * 3.0);
  const op = clamp01((drive - 0.22) / 0.55);

  const buildBolt = (idx: number): string => {
    const startX = width * (idx === 0 ? 0.16 : 0.84) + (hash2d(variant, idx, seed) - 0.5) * width * 0.08;
    let cx = startX;
    let cy = -10;
    const pts: string[] = [`M${cx.toFixed(1)} ${cy.toFixed(1)}`];
    for (let s = 1; s <= 6; s++) {
      cx += (hash2d(variant + s, idx * 7 + s, seed) - 0.5) * width * 0.11;
      cy = (s / 6) * height * 0.68;
      pts.push(`L${cx.toFixed(1)} ${cy.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  const boltA = buildBolt(0);
  const boltB = buildBolt(1);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', mixBlendMode: 'screen' }}
    >
      <g fill="none" opacity={(op * 0.85).toFixed(3)} strokeLinecap="butt" strokeLinejoin="miter">
        <path d={boltA} stroke={color} strokeWidth={10} />
        <path d={boltA} stroke={coreColor} strokeWidth={3.2} />
        <path d={boltB} stroke={color} strokeWidth={8} />
        <path d={boltB} stroke={coreColor} strokeWidth={2.5} />
      </g>
    </svg>
  );
};
