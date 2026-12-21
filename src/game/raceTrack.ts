import { HayBale, TireStack } from './types';

// Spacious Wide-Runway Desert Airfield Race Circuit
export const RACE_WORLD_W = 3600;
export const RACE_WORLD_H = 2100;
export const RACE_CX = RACE_WORLD_W / 2;
export const RACE_CY = RACE_WORLD_H / 2;

// Outer wall (stadium perimeter)
export const OUTER_HW = 1580;
export const OUTER_HH = 830;
export const OUTER_R = 540;

// Inner infield barrier wall (leaves a super-wide 380px runway all the way around!)
export const INNER_HW = 1200;
export const INNER_HH = 450;
export const INNER_R = 160;

// Centerline oval
const MID_HW = (OUTER_HW + INNER_HW) / 2; // 1390
const MID_HH = (OUTER_HH + INNER_HH) / 2; // 640
const MID_R = (OUTER_R + INNER_R) / 2; // 350

export const TRACK_WIDTH = OUTER_HW - INNER_HW; // 380px wide runway!
export const TOTAL_LAPS = 3;

export interface Waypoint {
  x: number;
  y: number;
  tx: number; // unit forward tangent
  ty: number;
  nx: number; // unit outward normal
  ny: number;
}

function roundedRectSDF(
  x: number,
  y: number,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  r: number
): { dist: number; nx: number; ny: number } {
  const dx = x - cx;
  const dy = y - cy;
  const innerW = hw - r;
  const innerH = hh - r;
  const ax = Math.abs(dx) - innerW;
  const ay = Math.abs(dy) - innerH;

  if (ax > 0 && ay > 0) {
    const len = Math.hypot(ax, ay) || 0.0001;
    return {
      dist: len - r,
      nx: (ax / len) * (dx >= 0 ? 1 : -1),
      ny: (ay / len) * (dy >= 0 ? 1 : -1),
    };
  }
  if (ax > ay) {
    return { dist: ax - r, nx: dx >= 0 ? 1 : -1, ny: 0 };
  }
  return { dist: ay - r, nx: 0, ny: dy >= 0 ? 1 : -1 };
}

// Outer barrier: dist > 0 means penetrating outer wall; push inward (-nx, -ny)
export function raceOuterWallInfo(x: number, y: number): { dist: number; nx: number; ny: number } {
  return roundedRectSDF(x, y, RACE_CX, RACE_CY, OUTER_HW, OUTER_HH, OUTER_R);
}

// Inner infield barrier: dist < 0 means inside infield island; push outward (+nx, +ny)
export function raceInnerWallInfo(x: number, y: number): { dist: number; nx: number; ny: number } {
  return roundedRectSDF(x, y, RACE_CX, RACE_CY, INNER_HW, INNER_HH, INNER_R);
}

// Build ordered centerline waypoints going counter-clockwise starting from bottom straight heading RIGHT (+X)!
export function buildRaceWaypoints(): Waypoint[] {
  const pts: Array<{ x: number; y: number }> = [];
  const straightX = MID_HW - MID_R; // 1040
  const straightY = MID_HH - MID_R; // 290

  const addLine = (x0: number, y0: number, x1: number, y1: number, steps: number) => {
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      pts.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t });
    }
  };
  const addArc = (cx: number, cy: number, r: number, a0: number, a1: number, steps: number) => {
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const a = a0 + (a1 - a0) * t;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  };

  // Start at bottom-center heading RIGHT (+X)
  addLine(RACE_CX, RACE_CY + MID_HH, RACE_CX + straightX, RACE_CY + MID_HH, 12);
  // Bottom-right corner sweeping up
  addArc(RACE_CX + straightX, RACE_CY + straightY, MID_R, Math.PI / 2, 0, 10);
  // Right straight going up (-Y)
  addLine(RACE_CX + MID_HW, RACE_CY + straightY, RACE_CX + MID_HW, RACE_CY - straightY, 8);
  // Top-right corner sweeping left
  addArc(RACE_CX + straightX, RACE_CY - straightY, MID_R, 0, -Math.PI / 2, 10);
  // Top straight going left (-X)
  addLine(RACE_CX + straightX, RACE_CY - MID_HH, RACE_CX - straightX, RACE_CY - MID_HH, 24);
  // Top-left corner sweeping down
  addArc(RACE_CX - straightX, RACE_CY - straightY, MID_R, -Math.PI / 2, -Math.PI, 10);
  // Left straight going down (+Y)
  addLine(RACE_CX - MID_HW, RACE_CY - straightY, RACE_CX - MID_HW, RACE_CY + straightY, 8);
  // Bottom-left corner sweeping right
  addArc(RACE_CX - straightX, RACE_CY + straightY, MID_R, Math.PI, Math.PI / 2, 10);
  // Finish bottom straight approaching start/finish line
  addLine(RACE_CX - straightX, RACE_CY + MID_HH, RACE_CX, RACE_CY + MID_HH, 12);

  return pts.map((p, i) => {
    const next = pts[(i + 1) % pts.length];
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    // Outward normal for CCW loop
    const nx = ty;
    const ny = -tx;
    return { x: p.x, y: p.y, tx, ty, nx: -nx, ny: -ny };
  });
}

export const RACE_WAYPOINTS: Waypoint[] = buildRaceWaypoints();

// Returns normalized progress [0..1) along the circuit for any point on the track
export function getRaceProgress(x: number, y: number): { progress: number; wpIndex: number } {
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < RACE_WAYPOINTS.length; i++) {
    const wp = RACE_WAYPOINTS[i];
    const dx = x - wp.x;
    const dy = y - wp.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  return {
    progress: bestIdx / RACE_WAYPOINTS.length,
    wpIndex: bestIdx,
  };
}

export function randomPointOnRaceTrack(margin = 75): { x: number; y: number } {
  const wp = RACE_WAYPOINTS[Math.floor(Math.random() * RACE_WAYPOINTS.length)];
  const maxLane = TRACK_WIDTH * 0.5 - margin;
  const lane = (Math.random() * 2 - 1) * maxLane;
  // Normal perpendicular to tangent
  const nx = -wp.ty;
  const ny = wp.tx;
  return {
    x: wp.x + nx * lane,
    y: wp.y + ny * lane,
  };
}

export function createRaceProps(): { tireStacks: TireStack[]; hayBales: HayBale[] } {
  const tireStacks: TireStack[] = [];
  const hayBales: HayBale[] = [];

  // Outer sweeping corner safety tire cushions (hugging outer perimeter so runway stays wide open!)
  const straightX = OUTER_HW - OUTER_R;
  const straightY = OUTER_HH - OUTER_R;
  const corners = [
    { cx: RACE_CX + straightX, cy: RACE_CY + straightY, a0: 0.22, a1: 1.34 },
    { cx: RACE_CX + straightX, cy: RACE_CY - straightY, a0: -1.34, a1: -0.22 },
    { cx: RACE_CX - straightX, cy: RACE_CY - straightY, a0: -2.92, a1: -1.8 },
    { cx: RACE_CX - straightX, cy: RACE_CY + straightY, a0: 1.8, a1: 2.92 },
  ];

  for (const c of corners) {
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      const a = c.a0 + (c.a1 - c.a0) * t;
      const rad = OUTER_R - 22;
      tireStacks.push({
        x: c.cx + Math.cos(a) * rad,
        y: c.cy + Math.sin(a) * rad,
        radius: 19,
        height: 2,
        rot: a,
      });
    }
  }

  // Hay bales lining outer runoff edges on the long straightaways (knockable with straw bursts!)
  const straightXs = [-680, -618, 520, 582];
  for (const ox of straightXs) {
    hayBales.push({
      x: RACE_CX + ox,
      y: RACE_CY - OUTER_HH + 32,
      homeX: RACE_CX + ox,
      homeY: RACE_CY - OUTER_HH + 32,
      w: 52,
      h: 26,
      angle: 0.03,
      intact: 1,
      hitCooldown: 0,
      vx: 0,
      vy: 0,
      angVel: 0,
    });
    hayBales.push({
      x: RACE_CX + ox,
      y: RACE_CY + OUTER_HH - 32,
      homeX: RACE_CX + ox,
      homeY: RACE_CY + OUTER_HH - 32,
      w: 52,
      h: 26,
      angle: -0.04,
      intact: 1,
      hitCooldown: 0,
      vx: 0,
      vy: 0,
      angVel: 0,
    });
  }

  return { tireStacks, hayBales };
}

function traceRoundedRect(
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

export function buildRaceBackground(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = RACE_WORLD_W;
  canvas.height = RACE_WORLD_H;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(88421);

  // 1. Outer sun-bleached desert scrubland
  const bg = ctx.createRadialGradient(RACE_CX - 300, RACE_CY - 220, 200, RACE_CX, RACE_CY, RACE_WORLD_W * 0.65);
  bg.addColorStop(0, '#9a7a52');
  bg.addColorStop(0.6, '#755c3f');
  bg.addColorStop(1, '#4c3b29');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, RACE_WORLD_W, RACE_WORLD_H);

  // Desert scrub patches
  for (let i = 0; i < 240; i++) {
    const x = rand() * RACE_WORLD_W;
    const y = rand() * RACE_WORLD_H;
    const r = 24 + rand() * 72;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(92, 86, 52, 0.22)' : 'rgba(65, 50, 34, 0.18)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.45 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Spectator grandstands along bottom and top straights
  const drawStand = (sx: number, sy: number, sw: number, sh: number) => {
    ctx.fillStyle = 'rgba(26, 17, 9, 0.42)';
    ctx.fillRect(sx + 14, sy + 16, sw, sh);
    ctx.fillStyle = '#4e473f';
    ctx.fillRect(sx, sy, sw, sh);
    for (let r = 0; r < 5; r++) {
      const ry = sy + 6 + r * ((sh - 12) / 5);
      ctx.fillStyle = r % 2 === 0 ? '#7c654b' : '#6e573e';
      ctx.fillRect(sx + 6, ry, sw - 12, ((sh - 12) / 5) * 0.65);
      for (let p = sx + 18; p < sx + sw - 18; p += 18 + rand() * 14) {
        if (rand() < 0.35) continue;
        const colors = ['#9c3f34', '#3f5b72', '#c29c49', '#d2c7b4', '#5c6b48', '#35322f'];
        ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
        ctx.beginPath();
        ctx.arc(p, ry + 4, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = '#332d27';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(sx, sy, sw, sh);
  };
  drawStand(RACE_CX - 640, RACE_CY + OUTER_HH + 64, 580, 62);
  drawStand(RACE_CX + 60, RACE_CY + OUTER_HH + 64, 580, 62);
  drawStand(RACE_CX - 640, RACE_CY - OUTER_HH - 126, 580, 62);
  drawStand(RACE_CX + 60, RACE_CY - OUTER_HH - 126, 580, 62);

  // Outer concrete barrier shadow
  traceRoundedRect(ctx, RACE_CX + 12, RACE_CY + 14, OUTER_HW + 28, OUTER_HH + 28, OUTER_R + 28);
  ctx.fillStyle = 'rgba(26, 16, 8, 0.45)';
  ctx.fill();

  // Outer concrete barrier
  traceRoundedRect(ctx, RACE_CX, RACE_CY, OUTER_HW + 28, OUTER_HH + 28, OUTER_R + 28);
  ctx.fillStyle = '#8b8478';
  ctx.fill();

  // Hazard stripe band on outer barrier
  ctx.save();
  traceRoundedRect(ctx, RACE_CX, RACE_CY, OUTER_HW + 14, OUTER_HH + 14, OUTER_R + 14);
  ctx.setLineDash([42, 46]);
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#a34432';
  ctx.stroke();
  ctx.lineDashOffset = 42;
  ctx.strokeStyle = '#d3c8b2';
  ctx.stroke();
  ctx.restore();

  // 2. Wide Desert Runway Track Surface (380px wide!)
  ctx.save();
  traceRoundedRect(ctx, RACE_CX, RACE_CY, OUTER_HW, OUTER_HH, OUTER_R);
  ctx.clip();

  // Dusty gravel/dirt shoulder filling full outer perimeter
  ctx.fillStyle = '#9f7b53';
  ctx.fillRect(0, 0, RACE_WORLD_W, RACE_WORLD_H);

  // Main wide cracked sun-bleached runway asphalt/hardpack strip
  traceRoundedRect(ctx, RACE_CX, RACE_CY, MID_HW, MID_HH, MID_R);
  ctx.lineWidth = TRACK_WIDTH - 48;
  ctx.strokeStyle = '#5e5850';
  ctx.stroke();

  // Subtle dusty tan drift overlay across runway surface (gritty desert airfield feel!)
  traceRoundedRect(ctx, RACE_CX, RACE_CY, MID_HW, MID_HH, MID_R);
  ctx.lineWidth = TRACK_WIDTH - 86;
  ctx.strokeStyle = '#6c645a';
  ctx.stroke();

  // Runway edge lines (weathered dusty white)
  traceRoundedRect(ctx, RACE_CX, RACE_CY, OUTER_HW - 36, OUTER_HH - 36, OUTER_R - 36);
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(232, 222, 200, 0.55)';
  ctx.stroke();

  traceRoundedRect(ctx, RACE_CX, RACE_CY, INNER_HW + 36, INNER_HH + 36, INNER_R + 36);
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(232, 222, 200, 0.55)';
  ctx.stroke();

  // Wide runway painted red/cream rumble curbs around curves
  ctx.save();
  traceRoundedRect(ctx, RACE_CX, RACE_CY, OUTER_HW - 24, OUTER_HH - 24, OUTER_R - 24);
  ctx.setLineDash([28, 28]);
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#9e3e2d';
  ctx.stroke();
  ctx.lineDashOffset = 28;
  ctx.strokeStyle = '#d4cab5';
  ctx.stroke();

  traceRoundedRect(ctx, RACE_CX, RACE_CY, INNER_HW + 24, INNER_HH + 24, INNER_R + 24);
  ctx.setLineDash([28, 28]);
  ctx.strokeStyle = '#9e3e2d';
  ctx.stroke();
  ctx.lineDashOffset = 28;
  ctx.strokeStyle = '#d4cab5';
  ctx.stroke();
  ctx.restore();

  // Faded yellow airport-runway centerline dashes
  ctx.save();
  traceRoundedRect(ctx, RACE_CX, RACE_CY, MID_HW, MID_HH, MID_R);
  ctx.setLineDash([56, 48]);
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(222, 184, 86, 0.58)';
  ctx.stroke();
  ctx.restore();

  // Dust & gravel flecks across the wide runway for speed sensation
  for (let i = 0; i < 1600; i++) {
    const x = rand() * RACE_WORLD_W;
    const y = rand() * RACE_WORLD_H;
    const od = raceOuterWallInfo(x, y).dist;
    const id = raceInnerWallInfo(x, y).dist;
    if (od > 0 || id < 0) continue;
    const r = 1.2 + rand() * 3.0;
    ctx.fillStyle =
      rand() > 0.45
        ? `rgba(196, 162, 118, ${0.14 + rand() * 0.2})`
        : `rgba(42, 36, 30, ${0.14 + rand() * 0.2})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Painted directional runway arrows along straights so race flow is unmistakable
  const drawChevron = (ax: number, ay: number, angle: number) => {
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(235, 224, 198, 0.34)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(-26, -42);
    ctx.lineTo(18, 0);
    ctx.lineTo(-26, 42);
    ctx.stroke();
    ctx.restore();
  };
  // Bottom straight going right (0 rad)
  drawChevron(RACE_CX + 460, RACE_CY + MID_HH, 0);
  drawChevron(RACE_CX - 540, RACE_CY + MID_HH, 0);
  // Right straight going up (-PI/2)
  drawChevron(RACE_CX + MID_HW, RACE_CY, -Math.PI / 2);
  // Top straight going left (PI)
  drawChevron(RACE_CX + 460, RACE_CY - MID_HH, Math.PI);
  drawChevron(RACE_CX, RACE_CY - MID_HH, Math.PI);
  drawChevron(RACE_CX - 460, RACE_CY - MID_HH, Math.PI);
  // Left straight going down (PI/2)
  drawChevron(RACE_CX - MID_HW, RACE_CY, Math.PI / 2);

  // Checkered Start / Finish Line across the wide bottom runway straight!
  const finishX = RACE_CX;
  const finishTop = RACE_CY + INNER_HH + 22;
  const finishBot = RACE_CY + OUTER_HH - 22;
  const sq = 22;
  const rows = Math.floor((finishBot - finishTop) / sq);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < 3; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(238, 232, 218, 0.86)' : 'rgba(34, 28, 24, 0.86)';
      ctx.fillRect(finishX - 33 + c * sq, finishTop + r * sq, sq, sq);
    }
  }

  // Painted starting grid brackets behind the finish line (room for all 7 cars!)
  ctx.strokeStyle = 'rgba(235, 224, 198, 0.45)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 7; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const gx = RACE_CX - 95 - row * 92;
    const gy = RACE_CY + MID_HH + (col === 0 ? -68 : 68);
    ctx.beginPath();
    ctx.moveTo(gx + 22, gy - 26);
    ctx.lineTo(gx + 34, gy - 26);
    ctx.lineTo(gx + 34, gy + 26);
    ctx.lineTo(gx + 22, gy + 26);
    ctx.stroke();
  }

  // Inner barrier shadow cast onto runway
  traceRoundedRect(ctx, RACE_CX + 12, RACE_CY + 14, INNER_HW + 8, INNER_HH + 8, INNER_R + 8);
  ctx.lineWidth = 22;
  ctx.strokeStyle = 'rgba(32, 20, 10, 0.34)';
  ctx.stroke();

  ctx.restore(); // end outer track clip

  // 3. Inner Desert Airfield Infield Island
  traceRoundedRect(ctx, RACE_CX, RACE_CY, INNER_HW, INNER_HH, INNER_R);
  const infGrad = ctx.createRadialGradient(RACE_CX - 220, RACE_CY - 110, 80, RACE_CX, RACE_CY, INNER_HW * 1.1);
  infGrad.addColorStop(0, '#b59062');
  infGrad.addColorStop(0.65, '#967248');
  infGrad.addColorStop(1, '#7a5c3a');
  ctx.fillStyle = infGrad;
  ctx.fill();

  // Inner concrete retaining wall
  ctx.lineWidth = 18;
  ctx.strokeStyle = '#8b8478';
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#50493f';
  ctx.stroke();

  // Infield airfield details: dusty crossed dirt strip + hangar roofs + painted logo badge
  ctx.save();
  traceRoundedRect(ctx, RACE_CX, RACE_CY, INNER_HW - 24, INNER_HH - 24, Math.max(40, INNER_R - 24));
  ctx.clip();

  // Old dirt infield cross-strip
  ctx.strokeStyle = 'rgba(130, 94, 56, 0.35)';
  ctx.lineWidth = 110;
  ctx.beginPath();
  ctx.moveTo(RACE_CX - 860, RACE_CY);
  ctx.lineTo(RACE_CX + 860, RACE_CY);
  ctx.stroke();

  // Corrugated steel airfield hangars / pit garages inside infield
  const drawHangar = (hx: number, hy: number, hw: number, hh: number, roof: string) => {
    ctx.fillStyle = 'rgba(26, 17, 9, 0.38)';
    ctx.fillRect(hx + 12, hy + 14, hw, hh);
    ctx.fillStyle = roof;
    ctx.fillRect(hx, hy, hw, hh);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 2;
    for (let x = hx + 16; x < hx + hw; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, hy);
      ctx.lineTo(x, hy + hh);
      ctx.stroke();
    }
    ctx.strokeStyle = '#38322c';
    ctx.lineWidth = 3;
    ctx.strokeRect(hx, hy, hw, hh);
  };
  drawHangar(RACE_CX - 540, RACE_CY - 140, 260, 120, '#6e6a63');
  drawHangar(RACE_CX + 260, RACE_CY - 120, 290, 130, '#785a47');
  drawHangar(RACE_CX - 150, RACE_CY + 140, 320, 110, '#5e6656');

  // Faded painted runway emblem circle in center of infield
  ctx.fillStyle = 'rgba(235, 224, 198, 0.16)';
  ctx.font = '900 132px "Big Shoulders Display", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AIRFIELD 01', RACE_CX, RACE_CY - 18);

  // Scattered infield tire piles & desert bushes
  for (let i = 0; i < 65; i++) {
    const x = RACE_CX + (rand() * 2 - 1) * (INNER_HW - 60);
    const y = RACE_CY + (rand() * 2 - 1) * (INNER_HH - 60);
    ctx.fillStyle = rand() > 0.45 ? 'rgba(92, 92, 54, 0.42)' : 'rgba(62, 48, 32, 0.35)';
    ctx.beginPath();
    ctx.arc(x, y, 8 + rand() * 14, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Crisp outer wall rim
  traceRoundedRect(ctx, RACE_CX, RACE_CY, OUTER_HW, OUTER_HH, OUTER_R);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#50493f';
  ctx.stroke();

  return canvas;
}
