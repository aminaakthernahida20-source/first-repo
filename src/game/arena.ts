import { HayBale, TireStack } from './types';

export const WORLD_W = 1760;
export const WORLD_H = 1160;
export const CENTER_X = WORLD_W / 2;
export const CENTER_Y = WORLD_H / 2;

// Stadium inner track (rounded rectangle inside concrete barriers)
export const ARENA_HALF_W = 730;
export const ARENA_HALF_H = 440;
export const ARENA_CORNER_R = 210;

// Signed distance to the inner barrier wall.
// Negative = inside track, Positive = outside / penetrating wall.
export function arenaWallInfo(x: number, y: number): { dist: number; nx: number; ny: number } {
  const dx = x - CENTER_X;
  const dy = y - CENTER_Y;
  const innerW = ARENA_HALF_W - ARENA_CORNER_R;
  const innerH = ARENA_HALF_H - ARENA_CORNER_R;

  const ax = Math.abs(dx) - innerW;
  const ay = Math.abs(dy) - innerH;

  if (ax > 0 && ay > 0) {
    const len = Math.hypot(ax, ay) || 0.0001;
    return {
      dist: len - ARENA_CORNER_R,
      nx: (ax / len) * (dx >= 0 ? 1 : -1),
      ny: (ay / len) * (dy >= 0 ? 1 : -1),
    };
  }
  if (ax > ay) {
    return {
      dist: ax - ARENA_CORNER_R,
      nx: dx >= 0 ? 1 : -1,
      ny: 0,
    };
  }
  return {
    dist: ay - ARENA_CORNER_R,
    nx: 0,
    ny: dy >= 0 ? 1 : -1,
  };
}

export function isPointInArena(x: number, y: number, margin = 45): boolean {
  return arenaWallInfo(x, y).dist < -margin;
}

export function randomPointInArena(margin = 90): { x: number; y: number } {
  for (let i = 0; i < 40; i++) {
    const x = CENTER_X + (Math.random() * 2 - 1) * (ARENA_HALF_W - margin);
    const y = CENTER_Y + (Math.random() * 2 - 1) * (ARENA_HALF_H - margin);
    if (isPointInArena(x, y, margin)) {
      return { x, y };
    }
  }
  return { x: CENTER_X, y: CENTER_Y };
}

function traceRoundedStadium(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  r: number
): void {
  const rr = Math.min(r, hw, hh);
  const left = cx - hw;
  const right = cx + hw;
  const top = cy - hh;
  const bottom = cy + hh;
  ctx.beginPath();
  ctx.moveTo(left + rr, top);
  ctx.lineTo(right - rr, top);
  ctx.arcTo(right, top, right, top + rr, rr);
  ctx.lineTo(right, bottom - rr);
  ctx.arcTo(right, bottom, right - rr, bottom, rr);
  ctx.lineTo(left + rr, bottom);
  ctx.arcTo(left, bottom, left, bottom - rr, rr);
  ctx.lineTo(left, top + rr);
  ctx.arcTo(left, top, left + rr, top, rr);
  ctx.closePath();
}

// Deterministic pseudo-random for rich baked dirt texture
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createArenaProps(): { tireStacks: TireStack[]; hayBales: HayBale[] } {
  const tireStacks: TireStack[] = [];
  const hayBales: HayBale[] = [];

  // Two chunky tire-barrier stacks inside the straight-edge flanks (great drift markers & cover)
  const islandOffsets = [
    { x: CENTER_X - 315, y: CENTER_Y, r: 30, h: 3 },
    { x: CENTER_X + 315, y: CENTER_Y, r: 30, h: 3 },
  ];
  for (const isl of islandOffsets) {
    tireStacks.push({ x: isl.x, y: isl.y, radius: isl.r, height: isl.h, rot: 0.4 });
  }

  // Corner bumper tire cushions hugging the inside of the 4 sweeping curves
  const cornerAngles = [
    { cx: CENTER_X + (ARENA_HALF_W - ARENA_CORNER_R), cy: CENTER_Y + (ARENA_HALF_H - ARENA_CORNER_R), a0: 0.25, a1: 1.32 },
    { cx: CENTER_X - (ARENA_HALF_W - ARENA_CORNER_R), cy: CENTER_Y + (ARENA_HALF_H - ARENA_CORNER_R), a0: 1.82, a1: 2.89 },
    { cx: CENTER_X - (ARENA_HALF_W - ARENA_CORNER_R), cy: CENTER_Y - (ARENA_HALF_H - ARENA_CORNER_R), a0: 3.39, a1: 4.46 },
    { cx: CENTER_X + (ARENA_HALF_W - ARENA_CORNER_R), cy: CENTER_Y - (ARENA_HALF_H - ARENA_CORNER_R), a0: 4.96, a1: 6.03 },
  ];

  for (const c of cornerAngles) {
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      const ang = c.a0 + (c.a1 - c.a0) * t;
      const rad = ARENA_CORNER_R - 22;
      tireStacks.push({
        x: c.cx + Math.cos(ang) * rad,
        y: c.cy + Math.sin(ang) * rad,
        radius: 19,
        height: i === 1 || i === 2 ? 2 : 1,
        rot: ang + i * 0.6,
      });
    }
  }

  // Scatter golden hay bales near straightaway edges (can be knocked around & burst straw!)
  const baleSpecs = [
    { x: CENTER_X - 180, y: CENTER_Y - ARENA_HALF_H + 34, a: 0.04 },
    { x: CENTER_X - 122, y: CENTER_Y - ARENA_HALF_H + 34, a: -0.05 },
    { x: CENTER_X + 122, y: CENTER_Y - ARENA_HALF_H + 34, a: 0.02 },
    { x: CENTER_X + 180, y: CENTER_Y - ARENA_HALF_H + 34, a: -0.04 },

    { x: CENTER_X - 180, y: CENTER_Y + ARENA_HALF_H - 34, a: -0.03 },
    { x: CENTER_X - 122, y: CENTER_Y + ARENA_HALF_H - 34, a: 0.04 },
    { x: CENTER_X + 122, y: CENTER_Y + ARENA_HALF_H - 34, a: -0.02 },
    { x: CENTER_X + 180, y: CENTER_Y + ARENA_HALF_H - 34, a: 0.05 },

    { x: CENTER_X - ARENA_HALF_W + 34, y: CENTER_Y - 32, a: Math.PI / 2 + 0.03 },
    { x: CENTER_X - ARENA_HALF_W + 34, y: CENTER_Y + 32, a: Math.PI / 2 - 0.04 },
    { x: CENTER_X + ARENA_HALF_W - 34, y: CENTER_Y - 32, a: Math.PI / 2 - 0.03 },
    { x: CENTER_X + ARENA_HALF_W - 34, y: CENTER_Y + 32, a: Math.PI / 2 + 0.04 },

    // Two pairs flanking the center islands
    { x: CENTER_X - 315, y: CENTER_Y - 58, a: 0.08 },
    { x: CENTER_X + 315, y: CENTER_Y + 58, a: -0.08 },
  ];

  for (const b of baleSpecs) {
    hayBales.push({
      x: b.x,
      y: b.y,
      homeX: b.x,
      homeY: b.y,
      w: 52,
      h: 26,
      angle: b.a,
      intact: 1,
      hitCooldown: 0,
      vx: 0,
      vy: 0,
      angVel: 0,
    });
  }

  return { tireStacks, hayBales };
}

export function buildArenaBackground(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = WORLD_W;
  canvas.height = WORLD_H;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(197409);

  // 1. Outer dry scrubland / county fairground earth
  const bgGrad = ctx.createRadialGradient(CENTER_X - 180, CENTER_Y - 120, 120, CENTER_X, CENTER_Y, WORLD_W * 0.65);
  bgGrad.addColorStop(0, '#8e714c');
  bgGrad.addColorStop(0.65, '#6f583d');
  bgGrad.addColorStop(1, '#4c3c2b');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Scrub grass patches & dusty ground texture outside arena
  for (let i = 0; i < 160; i++) {
    const x = rand() * WORLD_W;
    const y = rand() * WORLD_H;
    const info = arenaWallInfo(x, y);
    if (info.dist < 28) continue;
    const r = 18 + rand() * 52;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(92, 86, 52, 0.24)' : 'rgba(65, 50, 34, 0.22)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scattered gravel apron around outside of concrete wall
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W + 64, ARENA_HALF_H + 64, ARENA_CORNER_R + 64);
  ctx.fillStyle = '#7e6a50';
  ctx.fill();

  // Outer spectator bleachers along top and bottom straights (authentic derby ground detail)
  const drawBleacher = (bx: number, by: number, bw: number, bh: number, rows: number) => {
    // Long warm sunset shadow
    ctx.fillStyle = 'rgba(28, 18, 10, 0.42)';
    ctx.fillRect(bx + 12, by + 14, bw, bh);
    // Steel frame
    ctx.fillStyle = '#4e4841';
    ctx.fillRect(bx, by, bw, bh);
    // Wooden bench planks
    for (let r = 0; r < rows; r++) {
      const ry = by + 5 + r * ((bh - 10) / rows);
      ctx.fillStyle = r % 2 === 0 ? '#7c654b' : '#6f5941';
      ctx.fillRect(bx + 4, ry, bw - 8, ((bh - 10) / rows) * 0.65);
      // Tiny colorful spectator dots for lively county fair feeling
      for (let s = bx + 14; s < bx + bw - 14; s += 16 + rand() * 14) {
        if (rand() < 0.35) continue;
        const shirtColors = ['#9c3f34', '#3f5b72', '#c29c49', '#d2c7b4', '#5c6b48', '#7d4a3a', '#35322f'];
        ctx.fillStyle = shirtColors[Math.floor(rand() * shirtColors.length)];
        ctx.beginPath();
        ctx.arc(s, ry + 3, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c8a382';
        ctx.beginPath();
        ctx.arc(s, ry + 2.2, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = '#36302a';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);
  };

  drawBleacher(CENTER_X - 460, 26, 380, 46, 4);
  drawBleacher(CENTER_X + 80, 26, 380, 46, 4);
  drawBleacher(CENTER_X - 460, WORLD_H - 72, 380, 46, 4);
  drawBleacher(CENTER_X + 80, WORLD_H - 72, 380, 46, 4);

  // Outer barrier concrete shadow cast toward east-southeast
  ctx.save();
  traceRoundedStadium(ctx, CENTER_X + 10, CENTER_Y + 12, ARENA_HALF_W + 22, ARENA_HALF_H + 22, ARENA_CORNER_R + 22);
  ctx.fillStyle = 'rgba(28, 17, 8, 0.45)';
  ctx.fill();
  ctx.restore();

  // Outer thick concrete jersey barrier wall
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W + 22, ARENA_HALF_H + 22, ARENA_CORNER_R + 22);
  ctx.fillStyle = '#8d867a';
  ctx.fill();

  // Sun-lit west/top rim bevel on concrete barrier
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#aca496';
  ctx.stroke();

  // Hazard stripe blocks along concrete wall top face
  ctx.save();
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W + 10, ARENA_HALF_H + 10, ARENA_CORNER_R + 10);
  ctx.setLineDash([34, 42]);
  ctx.lineWidth = 11;
  ctx.strokeStyle = '#a34432';
  ctx.stroke();
  ctx.lineDashOffset = 34;
  ctx.strokeStyle = '#d3c8b2';
  ctx.stroke();
  ctx.restore();

  // Subtle cracks & weathered grit on concrete barrier
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W + 22, ARENA_HALF_H + 22, ARENA_CORNER_R + 22);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#5b564e';
  ctx.stroke();

  // 2. Inner Dirt Arena Surface
  ctx.save();
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W, ARENA_HALF_H, ARENA_CORNER_R);
  ctx.clip();

  // Base warm sun-baked clay dirt gradient (golden sunset lit from top-left)
  const dirtGrad = ctx.createRadialGradient(
    CENTER_X - 240,
    CENTER_Y - 170,
    80,
    CENTER_X,
    CENTER_Y,
    ARENA_HALF_W * 1.15
  );
  dirtGrad.addColorStop(0, '#c69e70');
  dirtGrad.addColorStop(0.55, '#b0865a');
  dirtGrad.addColorStop(1, '#8c653e');
  ctx.fillStyle = dirtGrad;
  ctx.fillRect(CENTER_X - ARENA_HALF_W, CENTER_Y - ARENA_HALF_H, ARENA_HALF_W * 2, ARENA_HALF_H * 2);

  // Subtle darker loose-dirt banking near the outer wall
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W, ARENA_HALF_H, ARENA_CORNER_R);
  ctx.lineWidth = 90;
  ctx.strokeStyle = 'rgba(104, 70, 39, 0.32)';
  ctx.stroke();

  // Packed oval racing groove (darker compacted clay track ring)
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W - 140, ARENA_HALF_H - 135, ARENA_CORNER_R - 80);
  ctx.lineWidth = 135;
  ctx.strokeStyle = 'rgba(122, 85, 50, 0.28)';
  ctx.stroke();

  // Faint lighter dusty apron inside the center derby bowl
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W - 255, ARENA_HALF_H - 225, ARENA_CORNER_R - 120);
  ctx.fillStyle = 'rgba(198, 162, 118, 0.22)';
  ctx.fill();

  // Concentric tractor-graded dirt ruts
  for (let i = 0; i < 6; i++) {
    traceRoundedStadium(
      ctx,
      CENTER_X,
      CENTER_Y,
      ARENA_HALF_W - 75 - i * 38,
      ARENA_HALF_H - 72 - i * 32,
      Math.max(40, ARENA_CORNER_R - i * 24)
    );
    ctx.lineWidth = 3 + rand() * 4;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(92, 62, 34, 0.14)' : 'rgba(218, 184, 138, 0.1)';
    ctx.stroke();
  }

  // Organic dirt blotches, damp clay patches, and old oil stains
  for (let i = 0; i < 240; i++) {
    const x = CENTER_X + (rand() * 2 - 1) * ARENA_HALF_W;
    const y = CENTER_Y + (rand() * 2 - 1) * ARENA_HALF_H;
    const rx = 14 + rand() * 75;
    const ry = rx * (0.4 + rand() * 0.55);
    ctx.fillStyle =
      rand() > 0.5
        ? `rgba(108, 74, 42, ${0.06 + rand() * 0.08})`
        : `rgba(212, 177, 132, ${0.05 + rand() * 0.07})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scattered fine pebbles & dirt clods
  for (let i = 0; i < 950; i++) {
    const x = CENTER_X + (rand() * 2 - 1) * ARENA_HALF_W;
    const y = CENTER_Y + (rand() * 2 - 1) * ARENA_HALF_H;
    const r = 1 + rand() * 2.4;
    ctx.fillStyle =
      rand() > 0.35
        ? `rgba(82, 56, 33, ${0.22 + rand() * 0.25})`
        : `rgba(228, 204, 168, ${0.2 + rand() * 0.2})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Weathered painted chalk center derby circle + crossed scuff marks
  ctx.save();
  ctx.strokeStyle = 'rgba(235, 224, 198, 0.32)';
  ctx.lineWidth = 7;
  ctx.setLineDash([28, 16]);
  ctx.beginPath();
  ctx.arc(CENTER_X, CENTER_Y, 138, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(235, 224, 198, 0.24)';
  ctx.beginPath();
  ctx.arc(CENTER_X, CENTER_Y, 44, 0, Math.PI * 2);
  ctx.stroke();

  // Faded painted centerline stripe along main straightaways
  ctx.strokeStyle = 'rgba(235, 224, 198, 0.19)';
  ctx.lineWidth = 5;
  ctx.setLineDash([24, 34]);
  ctx.beginPath();
  ctx.moveTo(CENTER_X - 490, CENTER_Y);
  ctx.lineTo(CENTER_X - 160, CENTER_Y);
  ctx.moveTo(CENTER_X + 160, CENTER_Y);
  ctx.lineTo(CENTER_X + 490, CENTER_Y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Faded vintage checkered start strip at bottom straight
  const stripX = CENTER_X - 18;
  const stripY = CENTER_Y + 215;
  const sq = 18;
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 2; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(235, 226, 206, 0.22)' : 'rgba(54, 42, 30, 0.22)';
      ctx.fillRect(stripX + c * sq, stripY + r * sq, sq, sq);
    }
  }
  ctx.restore();

  // Old baked rubber skid arcs from previous derby heats
  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const cx = CENTER_X + (rand() * 2 - 1) * 420;
    const cy = CENTER_Y + (rand() * 2 - 1) * 230;
    const rad = 70 + rand() * 140;
    const a0 = rand() * Math.PI * 2;
    const a1 = a0 + 0.5 + rand() * 0.9;
    ctx.strokeStyle = `rgba(48, 34, 22, ${0.12 + rand() * 0.08})`;
    ctx.lineWidth = 5 + rand() * 3;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, a0, a1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, rad + 22, a0, a1);
    ctx.stroke();
  }

  // Inner barrier wall sunset shadow cast onto the dirt
  traceRoundedStadium(ctx, CENTER_X + 12, CENTER_Y + 12, ARENA_HALF_W + 6, ARENA_HALF_H + 6, ARENA_CORNER_R + 6);
  ctx.lineWidth = 24;
  ctx.strokeStyle = 'rgba(42, 26, 12, 0.28)';
  ctx.stroke();

  ctx.restore();

  // Crisp inner wall rim line
  traceRoundedStadium(ctx, CENTER_X, CENTER_Y, ARENA_HALF_W, ARENA_HALF_H, ARENA_CORNER_R);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#50493f';
  ctx.stroke();

  // Subtle corner floodlight poles casting long diagonal shadows (unlit dusk/golden hour fixtures)
  const lightPoles = [
    { x: 112, y: 112 },
    { x: WORLD_W - 112, y: 112 },
    { x: 112, y: WORLD_H - 112 },
    { x: WORLD_W - 112, y: WORLD_H - 112 },
  ];
  for (const p of lightPoles) {
    ctx.strokeStyle = 'rgba(30, 20, 10, 0.26)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 70, p.y + 84);
    ctx.stroke();

    ctx.fillStyle = '#3f3a34';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6f695f';
    ctx.beginPath();
    ctx.arc(p.x - 2, p.y - 2, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}
