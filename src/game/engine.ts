import {
  arenaWallInfo,
  buildArenaBackground,
  CENTER_X,
  CENTER_Y,
  createArenaProps,
  randomPointInArena,
  WORLD_H,
  WORLD_W,
} from './arena';
import { SoundEngine } from './audio';
import {
  Car,
  CarLivery,
  GamePhase,
  HayBale,
  HudSnapshot,
  InputState,
  Particle,
  Popup,
  PowerUp,
  PowerUpType,
  TireStack,
} from './types';

const HIGH_SCORE_KEY = 'drift_wreck_high_score';

const PLAYER_LIVERY: CarLivery = {
  id: 'player',
  name: 'SUNSET RUNNER',
  number: '01',
  body: '#C95B24',
  roof: '#B54B1B',
  hood: '#2A2521',
  stripe: '#ECE1CE',
  stripeStyle: 'twin',
  accent: '#F0B64D',
  style: 'brawler',
};

const BOT_LIVERIES: CarLivery[] = [
  {
    id: 'rustyRed',
    name: 'IRON RUST',
    number: '07',
    body: '#A63A2B',
    roof: '#8F3023',
    hood: '#614235',
    stripe: '#E8D9BF',
    stripeStyle: 'hoodpatch',
    accent: '#E07A47',
    style: 'brawler',
  },
  {
    id: 'dustyBlue',
    name: 'DUST DEVIL',
    number: '14',
    body: '#3F6480',
    roof: '#335269',
    hood: '#3F6480',
    stripe: '#E4DCCB',
    stripeStyle: 'side',
    accent: '#88AAC4',
    style: 'drifter',
  },
  {
    id: 'fadedYellow',
    name: 'TAXI WRECK',
    number: '88',
    body: '#C9A136',
    roof: '#B38C2A',
    hood: '#C9A136',
    stripe: '#292520',
    stripeStyle: 'center',
    accent: '#F0CF6A',
    style: 'flanker',
  },
  {
    id: 'oliveGreen',
    name: 'FIELD TANK',
    number: '23',
    body: '#5D6E42',
    roof: '#4D5C36',
    hood: '#52613A',
    stripe: '#DFD8C6',
    stripeStyle: 'star',
    accent: '#91A36F',
    style: 'tank',
  },
  {
    id: 'matteBlack',
    name: 'NIGHT CROW',
    number: '99',
    body: '#292726',
    roof: '#1F1E1D',
    hood: '#33302E',
    stripe: '#736C64',
    stripeStyle: 'center',
    accent: '#B85A34',
    style: 'interceptor',
  },
  {
    id: 'whiteStripes',
    name: 'WILD CARD',
    number: '42',
    body: '#DFD8CA',
    roof: '#CFC7B8',
    hood: '#DFD8CA',
    stripe: '#9E3228',
    stripeStyle: 'twin',
    accent: '#30475E',
    style: 'wildcat',
  },
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export class DriftWreckEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bgCanvas: HTMLCanvasElement;
  private skidCanvas: HTMLCanvasElement;
  private skidCtx: CanvasRenderingContext2D;
  public sound: SoundEngine;

  private phase: GamePhase = 'title';
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private hudEmitAcc = 0;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private input: InputState = {
    left: false,
    right: false,
    gas: false,
    brake: false,
    boost: false,
    steerAnalog: 0,
    useAnalogSteer: false,
  };
  private boostPressedEdge = false;

  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;
  private isTouchLayout = false;

  private camX = CENTER_X;
  private camY = CENTER_Y;
  private camZoom = 0.9;
  private shakeMag = 0;
  private hitStopTimer = 0;

  private cars: Car[] = [];
  private tireStacks: TireStack[] = [];
  private hayBales: HayBale[] = [];
  private powerUps: PowerUp[] = [];
  private particles: Particle[] = [];
  private popups: Popup[] = [];
  private nextPowerUpId = 1;
  private powerUpSpawnTimer = 3.5;

  private wave = 1;
  private score = 0;
  private highScore = 0;
  private isNewBest = false;
  private kills = 0;
  private maxCombo = 1;
  private damageDealt = 0;
  private multiplier = 1;
  private comboProgress = 0; // builds toward next multiplier while drifting
  private comboDecay = 0; // 0..1 remaining time before dropping multiplier
  private elapsedTime = 0;
  private driftPopupCooldown = 0;
  private finishDelay = 0;
  private pendingPhase: GamePhase | null = null;
  private demoRespawnTimer = 0;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context');
    }
    this.ctx = context;
    this.onHudUpdate = onHudUpdate;
    this.sound = new SoundEngine();

    this.bgCanvas = buildArenaBackground();
    this.skidCanvas = document.createElement('canvas');
    this.skidCanvas.width = WORLD_W;
    this.skidCanvas.height = WORLD_H;
    this.skidCtx = this.skidCanvas.getContext('2d')!;

    try {
      const saved = parseInt(localStorage.getItem(HIGH_SCORE_KEY) || '0', 10);
      if (Number.isFinite(saved) && saved > 0) this.highScore = saved;
    } catch {
      // ignore storage errors
    }

    this.resize();
    this.setupDemoBattle();
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const dt = Math.min(rawDt, 0.05);

      this.update(dt);
      this.render();

      this.hudEmitAcc += dt;
      if (this.hudEmitAcc >= 0.065) {
        this.hudEmitAcc = 0;
        this.emitHud();
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
    this.emitHud();
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.sound.updateContinuous(0, 0, false, false);
    this.sound.dispose();
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.viewW = Math.max(320, rect.width || window.innerWidth);
    this.viewH = Math.max(320, rect.height || window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);
    this.isTouchLayout = this.viewW <= 900 || window.matchMedia('(pointer: coarse)').matches;
  }

  public setTouchLayout(enabled: boolean): void {
    this.isTouchLayout = enabled;
  }

  public setInput(partial: Partial<InputState>): void {
    if (partial.boost && !this.input.boost) {
      this.boostPressedEdge = true;
    }
    Object.assign(this.input, partial);
  }

  public triggerBoostTap(): void {
    this.boostPressedEdge = true;
  }

  public toggleMute(): boolean {
    this.sound.unlock();
    const muted = this.sound.toggleMute();
    this.emitHud();
    return muted;
  }

  public startNewGame(): void {
    this.sound.unlock();
    this.wave = 1;
    this.score = 0;
    this.isNewBest = false;
    this.kills = 0;
    this.maxCombo = 1;
    this.damageDealt = 0;
    this.multiplier = 1;
    this.comboProgress = 0;
    this.comboDecay = 0;
    this.finishDelay = 0;
    this.pendingPhase = null;
    this.phase = 'playing';
    this.clearSkids();
    this.spawnWave(1, true);
    this.addPopup('WRECK EM!', 'WAVE 1', CENTER_X, CENTER_Y - 30, '#F5EFE2', 1.25);
    this.emitHud();
  }

  public startNextWave(): void {
    this.sound.unlock();
    const prevPlayer = this.getPlayer();
    const carryHp = prevPlayer ? Math.min(100, Math.max(60, prevPlayer.hp + 35)) : 100;
    this.wave += 1;
    this.finishDelay = 0;
    this.pendingPhase = null;
    this.phase = 'playing';
    this.spawnWave(this.wave, false, carryHp);
    this.addPopup(`WAVE ${this.wave}`, 'TOUGHER RIVALS', CENTER_X, CENTER_Y - 30, '#F2C14E', 1.25);
    this.emitHud();
  }

  private clearSkids(): void {
    this.skidCtx.clearRect(0, 0, WORLD_W, WORLD_H);
  }

  private setupDemoBattle(): void {
    this.phase = 'title';
    this.clearSkids();
    const props = createArenaProps();
    this.tireStacks = props.tireStacks;
    this.hayBales = props.hayBales;
    this.powerUps = [];
    this.particles = [];
    this.popups = [];
    this.cars = [];

    // Spawn all 6 bots for lively background demo derby!
    for (let i = 0; i < BOT_LIVERIES.length; i++) {
      const ang = (i / BOT_LIVERIES.length) * Math.PI * 2;
      const sx = CENTER_X + Math.cos(ang) * 340;
      const sy = CENTER_Y + Math.sin(ang) * 210;
      const car = this.createCar(BOT_LIVERIES[i], false, sx, sy, ang + Math.PI + 0.35, 1);
      car.turbo = 45 + Math.random() * 40;
      this.cars.push(car);
    }
    this.spawnPowerUp('repair');
    this.spawnPowerUp('nitro');
    this.camX = CENTER_X;
    this.camY = CENTER_Y;
    this.demoRespawnTimer = 0;
  }

  private spawnWave(waveNum: number, resetProps: boolean, playerHp = 100): void {
    if (resetProps) {
      const props = createArenaProps();
      this.tireStacks = props.tireStacks;
      this.hayBales = props.hayBales;
    } else {
      // Gently clear only old wrecks & refresh hay bales a little between waves
      this.hayBales = createArenaProps().hayBales;
    }
    this.powerUps = [];
    this.particles = [];
    this.popups = [];
    this.cars = [];
    this.powerUpSpawnTimer = 4.2;
    this.boostPressedEdge = false;
    this.multiplier = 1;
    this.comboProgress = 0;
    this.comboDecay = 0;

    // Player starts south center facing north-east into the derby pit
    const player = this.createCar(PLAYER_LIVERY, true, CENTER_X, CENTER_Y + 285, -Math.PI / 2, 1);
    player.hp = playerHp;
    player.turbo = 55; // give player a ready turbo punch right away!
    this.cars.push(player);

    // 6 aggressive rival cars arranged around the oval rim
    const spawnSpots = [
      { x: CENTER_X - 490, y: CENTER_Y - 190, a: 0.38 },
      { x: CENTER_X - 180, y: CENTER_Y - 300, a: 1.25 },
      { x: CENTER_X + 180, y: CENTER_Y - 300, a: 1.9 },
      { x: CENTER_X + 490, y: CENTER_Y - 190, a: 2.75 },
      { x: CENTER_X - 515, y: CENTER_Y + 190, a: -0.42 },
      { x: CENTER_X + 515, y: CENTER_Y + 190, a: -2.72 },
    ];

    const waveBoost = 1 + (waveNum - 1) * 0.1;
    for (let i = 0; i < BOT_LIVERIES.length; i++) {
      const s = spawnSpots[i];
      const bot = this.createCar(BOT_LIVERIES[i], false, s.x, s.y, s.a, waveBoost);
      bot.maxHp = Math.round(92 + (waveNum - 1) * 16);
      bot.hp = bot.maxHp;
      bot.turbo = 25 + Math.random() * 35;
      this.cars.push(bot);
    }

    // Drop two inviting initial arena power-ups
    this.spawnPowerUp('nitro', CENTER_X, CENTER_Y - 8);
    this.spawnPowerUp('bumper', CENTER_X - 415, CENTER_Y - 22);

    this.camX = player.x;
    this.camY = player.y - 40;
  }

  private createCar(
    livery: CarLivery,
    isPlayer: boolean,
    x: number,
    y: number,
    angle: number,
    waveBoost: number
  ): Car {
    return {
      id: isPlayer ? 'player' : `${livery.id}_${Math.random().toString(36).slice(2, 6)}`,
      isPlayer,
      livery,
      x,
      y,
      vx: 0,
      vy: 0,
      angle,
      angularVel: 0,
      steerAngle: 0,
      length: 58,
      width: 30,
      radius: 21,
      hp: isPlayer ? 100 : 95,
      maxHp: isPlayer ? 100 : 95,
      turbo: isPlayer ? 50 : 30,
      maxTurbo: 100,
      alive: true,
      drifting: false,
      driftIntensity: 0,
      driftTime: 0,
      isBoosting: false,
      boostTimer: 0,
      boostCooldown: 0,
      shieldTimer: 0,
      hitFlash: 0,
      spinTimer: 0,
      braking: false,
      reversing: false,
      smokeAcc: 0,
      fireAcc: 0,
      lastLeftWheelX: x,
      lastLeftWheelY: y,
      lastRightWheelX: x,
      lastRightWheelY: y,
      hasPrevWheels: false,
      lastAttackerId: null,
      lastHitTime: 0,
      aiTargetId: null,
      aiThinkTimer: 0.1 + Math.random() * 0.4,
      aiDodgeTimer: 0,
      aiDodgeDir: 1,
      aiStuckTimer: 0,
      aiReverseTimer: 0,
      aiPreferredDist: 80 + Math.random() * 90,
      aiAggression:
        livery.style === 'brawler' || livery.style === 'wildcat'
          ? 0.92
          : livery.style === 'tank'
          ? 0.85
          : 0.72 + Math.random() * 0.2,
      aiDriftBias: livery.style === 'drifter' ? 1.35 : livery.style === 'flanker' ? 1.15 : 0.9,
      waveBoost,
      wreckAngle: angle,
      wreckFireTime: 0,
      dentSeed: Math.random() * 100,
    };
  }

  private getPlayer(): Car | undefined {
    return this.cars.find((c) => c.isPlayer);
  }

  private getAliveEnemies(): Car[] {
    return this.cars.filter((c) => !c.isPlayer && c.alive);
  }

  private spawnPowerUp(forcedType?: PowerUpType, fx?: number, fy?: number): void {
    const types: PowerUpType[] = ['repair', 'bumper', 'nitro'];
    const type = forcedType ?? types[Math.floor(Math.random() * types.length)];
    let px = fx ?? CENTER_X;
    let py = fy ?? CENTER_Y;

    if (fx === undefined || fy === undefined) {
      for (let attempt = 0; attempt < 25; attempt++) {
        const pt = randomPointInArena(105);
        const nearTire = this.tireStacks.some((t) => dist(pt.x, pt.y, t.x, t.y) < t.radius + 44);
        const nearCar = this.cars.some((c) => c.alive && dist(pt.x, pt.y, c.x, c.y) < 100);
        const nearOther = this.powerUps.some((p) => dist(pt.x, pt.y, p.x, p.y) < 120);
        if (!nearTire && !nearCar && !nearOther) {
          px = pt.x;
          py = pt.y;
          break;
        }
      }
    }

    this.powerUps.push({
      id: this.nextPowerUpId++,
      type,
      x: px,
      y: py,
      radius: 19,
      age: 0,
      maxAge: 24,
      bobOffset: Math.random() * Math.PI * 2,
    });
  }

  private addScore(points: number): void {
    if (this.phase !== 'playing') return;
    this.score += Math.round(points);
    if (this.score > this.highScore) {
      this.highScore = this.score;
      this.isNewBest = true;
      try {
        localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore));
      } catch {
        // ignore
      }
    }
  }

  private addPopup(
    text: string,
    subtext: string | undefined,
    x: number,
    y: number,
    color: string,
    scale = 1
  ): void {
    // Keep popups readable by limiting overlap slightly
    if (this.popups.length > 14) {
      this.popups.shift();
    }
    this.popups.push({
      text,
      subtext,
      x,
      y,
      vy: -56,
      life: 0,
      maxLife: 1.05,
      color,
      scale,
    });
  }

  private spawnParticle(p: Particle): void {
    if (this.particles.length >= 420) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private spawnDust(x: number, y: number, vx: number, vy: number, size: number, alpha = 0.42): void {
    this.spawnParticle({
      kind: 'dust',
      x,
      y,
      vx,
      vy,
      size,
      grow: 24 + Math.random() * 14,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.35,
      color: Math.random() > 0.4 ? '#C9A97E' : '#B58F62',
      alpha,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 2.5,
      drag: 2.2,
    });
  }

  private spawnTireSmoke(x: number, y: number, vx: number, vy: number, intensity: number): void {
    this.spawnParticle({
      kind: 'smoke',
      x,
      y,
      vx,
      vy,
      size: 7 + intensity * 6 + Math.random() * 4,
      grow: 26 + intensity * 16,
      life: 0,
      maxLife: 0.5 + Math.random() * 0.35,
      color: Math.random() > 0.35 ? '#E2DDD3' : '#C8C1B4',
      alpha: 0.28 + intensity * 0.22,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 2,
      drag: 1.9,
    });
  }

  private spawnEngineSmoke(x: number, y: number, dark: boolean): void {
    this.spawnParticle({
      kind: 'darkSmoke',
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: (Math.random() - 0.5) * 26 - 18,
      vy: -24 - Math.random() * 28,
      size: dark ? 8 + Math.random() * 5 : 6 + Math.random() * 4,
      grow: dark ? 22 : 16,
      life: 0,
      maxLife: dark ? 0.85 + Math.random() * 0.4 : 0.65 + Math.random() * 0.3,
      color: dark ? '#2B2622' : '#5E5851',
      alpha: dark ? 0.56 : 0.34,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 1.6,
      drag: 0.8,
    });
  }

  private spawnSparks(x: number, y: number, nx: number, ny: number, count: number, speed = 260): void {
    const baseAngle = Math.atan2(ny, nx);
    for (let i = 0; i < count; i++) {
      const a = baseAngle + (Math.random() - 0.5) * 1.9;
      const sp = speed * (0.45 + Math.random() * 0.9);
      this.spawnParticle({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 2.2 + Math.random() * 2.2,
        grow: 0,
        life: 0,
        maxLife: 0.18 + Math.random() * 0.24,
        color: Math.random() > 0.35 ? '#FFB13D' : '#FFF1B8',
        color2: '#D9531E',
        alpha: 1,
        rot: a,
        vRot: 0,
        drag: 3.4,
      });
    }
  }

  private spawnExplosion(car: Car): void {
    const x = car.x;
    const y = car.y;

    // Permanent scorch crater on skid canvas
    const sc = this.skidCtx;
    sc.save();
    const grad = sc.createRadialGradient(x, y, 4, x, y, 66);
    grad.addColorStop(0, 'rgba(20, 14, 10, 0.86)');
    grad.addColorStop(0.5, 'rgba(42, 28, 18, 0.58)');
    grad.addColorStop(1, 'rgba(60, 42, 26, 0)');
    sc.fillStyle = grad;
    sc.beginPath();
    sc.arc(x, y, 66, 0, Math.PI * 2);
    sc.fill();
    sc.restore();

    // Shockwave dust ring
    this.spawnParticle({
      kind: 'ring',
      x,
      y,
      vx: 0,
      vy: 0,
      size: 16,
      grow: 290,
      life: 0,
      maxLife: 0.48,
      color: '#D5B285',
      alpha: 0.65,
      rot: 0,
      vRot: 0,
      drag: 0,
    });

    // Fireball blooms
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 25 + Math.random() * 175;
      this.spawnParticle({
        kind: 'fire',
        x: x + Math.cos(a) * 10,
        y: y + Math.sin(a) * 10,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 14 + Math.random() * 18,
        grow: 26,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.42,
        color: i % 3 === 0 ? '#FFE27A' : i % 2 === 0 ? '#F2741F' : '#B82E18',
        alpha: 0.95,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 3,
        drag: 3.1,
      });
    }

    // Thick billowing black smoke
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 20 + Math.random() * 120;
      this.spawnParticle({
        kind: 'darkSmoke',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 20,
        size: 16 + Math.random() * 18,
        grow: 32,
        life: 0,
        maxLife: 1.0 + Math.random() * 0.7,
        color: i % 2 === 0 ? '#24201D' : '#403934',
        alpha: 0.72,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 1.4,
        drag: 1.4,
      });
    }

    // Flying painted metal panels & spinning rubber tires
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 140 + Math.random() * 290;
      const isTire = i < 2;
      this.spawnParticle({
        kind: isTire ? 'tire' : 'debris',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: isTire ? 9 : 5 + Math.random() * 6,
        grow: 0,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.65,
        color: isTire ? '#1E1D1B' : i % 3 === 0 ? '#3A3531' : car.livery.body,
        alpha: 1,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 18,
        drag: 1.8,
      });
    }

    this.spawnSparks(x, y, 0, -1, 32, 340);
    this.shakeMag = Math.max(this.shakeMag, 19);
    this.hitStopTimer = 0.055;
    this.sound.playExplosion();
  }

  private spawnStrawBurst(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 55 + Math.random() * 145;
      this.spawnParticle({
        kind: 'straw',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: 6 + Math.random() * 6,
        grow: 0,
        life: 0,
        maxLife: 0.6 + Math.random() * 0.55,
        color: Math.random() > 0.35 ? '#DFB95C' : '#B89239',
        alpha: 0.95,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 12,
        drag: 2.8,
      });
    }
  }

  private update(dt: number): void {
    this.elapsedTime += dt;

    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= dt;
      this.shakeMag = Math.max(0, this.shakeMag - dt * 28);
      return;
    }

    this.driftPopupCooldown = Math.max(0, this.driftPopupCooldown - dt);

    // Handle delayed victory/gameover transition so explosion finishes cinematically
    if (this.pendingPhase) {
      this.finishDelay -= dt;
      if (this.finishDelay <= 0) {
        this.phase = this.pendingPhase;
        this.pendingPhase = null;
        this.emitHud();
      }
    }

    // Spawn power-ups periodically
    const aliveCount = this.cars.filter((c) => c.alive).length;
    if (aliveCount > 1 && this.phase !== 'gameover') {
      this.powerUpSpawnTimer -= dt;
      if (this.powerUpSpawnTimer <= 0 && this.powerUps.length < 3) {
        this.spawnPowerUp();
        this.powerUpSpawnTimer = this.phase === 'title' ? 5.5 : 7.0 + Math.random() * 3.0;
      }
    }

    // Update power-ups
    for (let i = this.powerUps.length - 1; i >= 0; i--) {
      const pu = this.powerUps[i];
      pu.age += dt;
      if (pu.age >= pu.maxAge) {
        this.powerUps.splice(i, 1);
      }
    }

    // Update all cars
    for (const car of this.cars) {
      if (!car.alive) {
        // Slowly emit ember smoke from charred wreck
        car.wreckFireTime = Math.max(0, car.wreckFireTime - dt);
        car.smokeAcc += dt;
        if (car.smokeAcc > (car.wreckFireTime > 0 ? 0.14 : 0.42)) {
          car.smokeAcc = 0;
          this.spawnEngineSmoke(car.x, car.y, car.wreckFireTime > 0);
          if (car.wreckFireTime > 0 && Math.random() < 0.55) {
            this.spawnParticle({
              kind: 'fire',
              x: car.x + (Math.random() - 0.5) * 18,
              y: car.y + (Math.random() - 0.5) * 12,
              vx: (Math.random() - 0.5) * 20,
              vy: -30 - Math.random() * 25,
              size: 6 + Math.random() * 6,
              grow: 4,
              life: 0,
              maxLife: 0.25 + Math.random() * 0.2,
              color: Math.random() > 0.4 ? '#F2741F' : '#FFD966',
              alpha: 0.9,
              rot: 0,
              vRot: 0,
              drag: 1.5,
            });
          }
        }
        continue;
      }

      if (car.isPlayer && this.phase === 'playing') {
        this.updatePlayerControls(car, dt);
      } else {
        this.updateAIControls(car, dt);
      }
      this.checkArenaWallCollision(car);
      this.checkTireStackCollisions(car);
      this.checkPowerUpPickup(car);
      this.emitCarEffects(car, dt);
    }

    // Car-to-car collisions (with directional damage & ram knockback)
    this.resolveCarCollisions();

    // Update movable hay bales
    this.updateHayBales(dt);

    // Update particles & floating popups
    this.updateParticles(dt);
    this.updatePopups(dt);

    // Update drift combo decay
    if (this.phase === 'playing') {
      const player = this.getPlayer();
      if (player && player.alive) {
        if (player.drifting) {
          this.comboDecay = 1;
          this.comboProgress += dt * (0.68 + player.driftIntensity * 0.65);
          if (this.comboProgress >= 1 && this.multiplier < 5) {
            this.comboProgress -= 1;
            this.multiplier += 1;
            this.maxCombo = Math.max(this.maxCombo, this.multiplier);
            if (this.driftPopupCooldown <= 0) {
              this.addPopup(`DRIFT x${this.multiplier}!`, undefined, player.x, player.y - 34, '#F5C451', 1.05);
              this.driftPopupCooldown = 0.65;
            }
          } else if (this.multiplier === 5) {
            this.comboProgress = 1;
          }
          // Drift points stream
          this.addScore(dt * 42 * this.multiplier * (0.6 + player.driftIntensity));
        } else if (this.multiplier > 1 || this.comboDecay > 0) {
          this.comboDecay -= dt * 0.27;
          if (this.comboDecay <= 0) {
            this.multiplier = 1;
            this.comboProgress = 0;
            this.comboDecay = 0;
          }
        }
      }
    }

    // Demo battle auto-refresh when only 1 bot survives
    if (this.phase === 'title') {
      const aliveBots = this.cars.filter((c) => c.alive).length;
      if (aliveBots <= 1) {
        this.demoRespawnTimer += dt;
        if (this.demoRespawnTimer > 2.4) {
          this.setupDemoBattle();
        }
      }
    }

    // Victory check
    if (this.phase === 'playing' && !this.pendingPhase) {
      const player = this.getPlayer();
      const enemiesLeft = this.getAliveEnemies().length;
      if (player && player.alive && enemiesLeft === 0) {
        const waveBonus = 500 * this.wave + Math.round(player.hp * 6);
        this.addScore(waveBonus);
        this.addPopup('ARENA CLEARED!', `+${waveBonus}`, player.x, player.y - 44, '#F5C451', 1.3);
        this.pendingPhase = 'victory';
        this.finishDelay = 1.25;
      }
    }

    // Audio continuous engine + tire screech
    const p = this.getPlayer();
    if (this.phase === 'playing' && p && p.alive) {
      const spd = Math.hypot(p.vx, p.vy) / 460;
      this.sound.updateContinuous(spd, p.drifting ? p.driftIntensity : 0, p.isBoosting, true);
    } else {
      this.sound.updateContinuous(0, 0, false, false);
    }

    // Camera follow & shake decay
    this.updateCamera(dt);
    this.shakeMag = Math.max(0, this.shakeMag - dt * 36);
    this.boostPressedEdge = false;
  }

  private updatePlayerControls(car: Car, dt: number): void {
    car.hitFlash = Math.max(0, car.hitFlash - dt * 4.5);
    car.shieldTimer = Math.max(0, car.shieldTimer - dt);
    car.spinTimer = Math.max(0, car.spinTimer - dt);
    car.boostCooldown = Math.max(0, car.boostCooldown - dt);

    const steerInput = this.input.useAnalogSteer
      ? clamp(this.input.steerAnalog, -1, 1)
      : (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);

    const throttle = this.input.gas ? 1 : 0;
    const brake = this.input.brake ? 1 : 0;

    // Turbo Ram activation: tap fires guaranteed 0.45s burst using 24 turbo; hold drains smoothly
    if (this.boostPressedEdge && car.turbo >= 24 && !car.isBoosting && car.boostCooldown <= 0) {
      car.isBoosting = true;
      car.boostTimer = 0.45;
      car.turbo = Math.max(0, car.turbo - 22);
      this.sound.playTurbo();
      this.shakeMag = Math.max(this.shakeMag, 4.5);
      // Give immediate forward surge kick
      car.vx += Math.cos(car.angle) * 140;
      car.vy += Math.sin(car.angle) * 140;
    }

    if (car.isBoosting) {
      car.boostTimer -= dt;
      if (this.input.boost && car.turbo > 0) {
        car.turbo = Math.max(0, car.turbo - dt * 48);
        if (car.boostTimer < 0.1) car.boostTimer = 0.1;
      }
      if (car.boostTimer <= 0 || (!this.input.boost && car.boostTimer <= 0)) {
        car.isBoosting = false;
        car.boostCooldown = 0.22;
      }
    }

    this.applyDrivingForces(car, steerInput, throttle, brake, dt, 1.0);
  }

  private updateAIControls(car: Car, dt: number): void {
    car.hitFlash = Math.max(0, car.hitFlash - dt * 4.5);
    car.shieldTimer = Math.max(0, car.shieldTimer - dt);
    car.spinTimer = Math.max(0, car.spinTimer - dt);
    car.boostCooldown = Math.max(0, car.boostCooldown - dt);
    car.aiDodgeTimer = Math.max(0, car.aiDodgeTimer - dt);
    car.aiReverseTimer = Math.max(0, car.aiReverseTimer - dt);

    // Pick smart target periodically (bots fight each other AND the player!)
    car.aiThinkTimer -= dt;
    if (car.aiThinkTimer <= 0 || !car.aiTargetId) {
      car.aiThinkTimer = 0.8 + Math.random() * 1.1;
      let bestTarget: Car | null = null;
      let bestScore = -Infinity;

      for (const other of this.cars) {
        if (other.id === car.id || !other.alive) continue;
        const d = dist(car.x, car.y, other.x, other.y);
        let sc = -d * 0.85;
        // Prefer low HP targets for exciting derby finishes
        sc += (1 - other.hp / other.maxHp) * 190;
        // Slightly favor player in active play, but keep bots actively brawling each other
        if (other.isPlayer && this.phase === 'playing') {
          sc += 65 * car.aiAggression;
        }
        if (car.livery.style === 'flanker') {
          // Bonus for broadside opportunities
          const toMe = Math.atan2(car.y - other.y, car.x - other.x);
          const flankFactor = Math.abs(Math.sin(toMe - other.angle));
          sc += flankFactor * 110;
        }
        sc += (Math.random() - 0.5) * 120;
        if (sc > bestScore) {
          bestScore = sc;
          bestTarget = other;
        }
      }
      car.aiTargetId = bestTarget ? bestTarget.id : null;
    }

    // Check for incoming boosting rammer — dodge!
    if (car.aiDodgeTimer <= 0) {
      for (const other of this.cars) {
        if (other.id === car.id || !other.alive || !other.isBoosting) continue;
        const d = dist(car.x, car.y, other.x, other.y);
        if (d < 270) {
          const toSelfX = (car.x - other.x) / (d || 1);
          const toSelfY = (car.y - other.y) / (d || 1);
          const align = Math.cos(other.angle) * toSelfX + Math.sin(other.angle) * toSelfY;
          if (align > 0.72) {
            car.aiDodgeTimer = 0.65;
            const cross = Math.cos(other.angle) * toSelfY - Math.sin(other.angle) * toSelfX;
            car.aiDodgeDir = cross >= 0 ? 1 : -1;
            break;
          }
        }
      }
    }

    let targetX = CENTER_X;
    let targetY = CENTER_Y;

    // Seek nearby power-up if damaged or very close
    let seekingPowerUp = false;
    for (const pu of this.powerUps) {
      const d = dist(car.x, car.y, pu.x, pu.y);
      const wantRepair = pu.type === 'repair' && car.hp < car.maxHp * 0.65 && d < 420;
      const wantOther = (pu.type === 'bumper' || pu.type === 'nitro') && d < 240;
      if (wantRepair || wantOther || (car.livery.style === 'tank' && d < 320)) {
        targetX = pu.x;
        targetY = pu.y;
        seekingPowerUp = true;
        break;
      }
    }

    const target = this.cars.find((c) => c.id === car.aiTargetId && c.alive);
    if (!seekingPowerUp && target) {
      const d = dist(car.x, car.y, target.x, target.y);
      const leadTime = clamp(d / 520, 0, 0.55);
      targetX = target.x + target.vx * leadTime;
      targetY = target.y + target.vy * leadTime;

      // Flanker aims slightly offset to hit sides
      if (car.livery.style === 'flanker' && d > 110) {
        const sideX = -Math.sin(target.angle) * 44;
        const sideY = Math.cos(target.angle) * 44;
        targetX += sideX;
        targetY += sideY;
      }

      // Trigger AI turbo ram when lined up
      if (
        !car.isBoosting &&
        car.boostCooldown <= 0 &&
        car.turbo >= 42 &&
        d > 95 &&
        d < 330
      ) {
        const aimErr = Math.abs(normalizeAngle(Math.atan2(targetY - car.y, targetX - car.x) - car.angle));
        if (aimErr < 0.34 && Math.random() < dt * (1.2 + car.aiAggression)) {
          car.isBoosting = true;
          car.boostTimer = 0.5;
          car.turbo = Math.max(0, car.turbo - 30);
          car.vx += Math.cos(car.angle) * 115;
          car.vy += Math.sin(car.angle) * 115;
        }
      }
    }

    // Dodge override
    if (car.aiDodgeTimer > 0) {
      const dodgeAng = car.angle + car.aiDodgeDir * 1.25;
      targetX = car.x + Math.cos(dodgeAng) * 180;
      targetY = car.y + Math.sin(dodgeAng) * 180;
    }

    // Smooth wall avoidance pulling back into the dirt bowl
    const wall = arenaWallInfo(car.x, car.y);
    if (wall.dist > -115) {
      targetX = lerp(targetX, CENTER_X, 0.65);
      targetY = lerp(targetY, CENTER_Y, 0.65);
    }

    // Unstick if pinned against wall or wreck
    const speed = Math.hypot(car.vx, car.vy);
    if (speed < 48 && !car.isBoosting) {
      car.aiStuckTimer += dt;
      if (car.aiStuckTimer > 0.85) {
        car.aiReverseTimer = 0.55;
        car.aiStuckTimer = 0;
      }
    } else {
      car.aiStuckTimer = Math.max(0, car.aiStuckTimer - dt * 1.4);
    }

    if (car.isBoosting) {
      car.boostTimer -= dt;
      if (car.boostTimer <= 0) {
        car.isBoosting = false;
        car.boostCooldown = 1.6 + Math.random() * 1.1;
      }
    }

    const desiredAngle = Math.atan2(targetY - car.y, targetX - car.x);
    let angleErr = normalizeAngle(desiredAngle - car.angle);

    let steer = clamp(angleErr * 1.9 * car.aiDriftBias, -1, 1);
    let throttle = 0.92;
    let brake = 0;

    if (car.aiReverseTimer > 0) {
      throttle = 0;
      brake = 1;
      steer = -Math.sign(angleErr || 1);
    } else if (Math.abs(angleErr) > 1.75 && speed > 190) {
      // Swing rear around in a badass AI handbrake drift
      brake = 0.7;
      throttle = 0.4;
    }

    const aiScale = this.phase === 'title' ? 0.94 : Math.min(1.08, 0.83 * car.waveBoost);
    this.applyDrivingForces(car, steer, throttle, brake, dt, aiScale);
  }

  private applyDrivingForces(
    car: Car,
    steerInput: number,
    throttle: number,
    brake: number,
    dt: number,
    powerScale: number
  ): void {
    const fx = Math.cos(car.angle);
    const fy = Math.sin(car.angle);
    const rx = -fy;
    const ry = fx;

    let forwardVel = car.vx * fx + car.vy * fy;
    let lateralVel = car.vx * rx + car.vy * ry;

    // Visual front wheel steer angle
    car.steerAngle = lerp(car.steerAngle, steerInput * 0.5, dt * 12);

    const speed = Math.hypot(car.vx, car.vy);
    const accel = (car.isBoosting ? 790 : 495) * powerScale;
    const maxSpeed = (car.isBoosting ? 575 : 375) * powerScale;
    const reverseMax = 165 * powerScale;

    car.braking = brake > 0.1 && forwardVel > 25;
    car.reversing = brake > 0.1 && forwardVel <= 25;

    if (car.isBoosting) {
      forwardVel += accel * dt;
    } else if (throttle > 0) {
      forwardVel += accel * throttle * dt;
    }

    if (brake > 0) {
      if (forwardVel > 25) {
        forwardVel -= 560 * brake * dt;
      } else {
        forwardVel -= 295 * brake * dt;
      }
    } else if (throttle === 0 && !car.isBoosting) {
      // Natural rolling drag
      forwardVel *= Math.exp(-1.75 * dt);
    }

    forwardVel = clamp(forwardVel, -reverseMax, maxSpeed);

    // Slippery, satisfying arcade drift physics!
    const turningHard = Math.abs(steerInput) > 0.25 && speed > 95;
    const handbraking = car.braking && Math.abs(steerInput) > 0.1;

    // Kick the rear out smoothly when turning under throttle or braking
    const lateralGrip = car.spinTimer > 0
      ? 1.15
      : handbraking
      ? 1.45
      : turningHard && (throttle > 0 || car.isBoosting)
      ? 2.25
      : turningHard
      ? 3.1
      : 6.2;

    const steerRate =
      car.spinTimer > 0
        ? 0.45
        : handbraking
        ? 3.55
        : car.isBoosting
        ? 2.15
        : 2.75;

    const speedFactor = clamp(Math.abs(forwardVel) / 140, 0, 1);
    const dirSign = forwardVel >= -10 ? 1 : -1;

    if (Math.abs(steerInput) > 0.01 && speed > 16) {
      const targetAngVel = steerInput * steerRate * (0.45 + 0.55 * speedFactor) * dirSign;
      // Add slight extra tail-out momentum on hard turns
      car.angularVel = lerp(car.angularVel, targetAngVel, dt * (handbraking ? 9.5 : 7.8));
      // Kick lateral slide slightly opposite to turn for unmistakable arcade drift feel
      if ((throttle > 0 || handbraking) && speed > 120 && car.spinTimer <= 0) {
        lateralVel -= steerInput * (handbraking ? 155 : 72) * dt;
      }
    } else {
      car.angularVel *= Math.exp(-6.5 * dt);
    }

    // Damp lateral velocity according to current grip
    lateralVel *= Math.exp(-lateralGrip * dt);

    // Slight speed bleed during heavy sideways slide so drifting feels weighty
    const slideSpeed = Math.abs(lateralVel);
    if (slideSpeed > 65 && !car.isBoosting) {
      forwardVel *= Math.exp(-0.35 * dt);
    }

    car.angle = normalizeAngle(car.angle + car.angularVel * dt);

    const nfx = Math.cos(car.angle);
    const nfy = Math.sin(car.angle);
    const nrx = -nfy;
    const nry = nfx;

    car.vx = nfx * forwardVel + nrx * lateralVel;
    car.vy = nfy * forwardVel + nry * lateralVel;

    car.x += car.vx * dt;
    car.y += car.vy * dt;

    // Detect active drifting & charge Turbo / Ram bar
    const isDrifting =
      speed > 105 &&
      (slideSpeed > 52 || (turningHard && Math.abs(car.angularVel) > 1.35 && slideSpeed > 36));
    car.drifting = isDrifting;

    if (isDrifting) {
      car.driftIntensity = clamp((slideSpeed - 34) / 145, 0.25, 1);
      car.driftTime += dt;
      if (!car.isBoosting) {
        const chargeRate = car.isPlayer ? 24 : 13;
        car.turbo = Math.min(car.maxTurbo, car.turbo + chargeRate * car.driftIntensity * dt);
      }
    } else {
      car.driftIntensity = Math.max(0, car.driftIntensity - dt * 5);
      car.driftTime = 0;
      // Gentle passive trickle so players are never completely stranded
      car.turbo = Math.min(car.maxTurbo, car.turbo + (car.isPlayer ? 2.8 : 4.2) * dt);
    }
  }

  private checkArenaWallCollision(car: Car): void {
    const info = arenaWallInfo(car.x, car.y);
    const limit = -car.radius - 4;
    if (info.dist > limit) {
      const pen = info.dist - limit;
      car.x -= info.nx * pen;
      car.y -= info.ny * pen;

      const vn = car.vx * info.nx + car.vy * info.ny;
      if (vn > 0) {
        const bounce = vn > 140 ? 0.42 : 0.22;
        car.vx -= (1 + bounce) * vn * info.nx;
        car.vy -= (1 + bounce) * vn * info.ny;
        // Scrape tangential friction
        car.vx *= 0.92;
        car.vy *= 0.92;

        if (vn > 110) {
          const hitX = car.x + info.nx * car.radius;
          const hitY = car.y + info.ny * car.radius;
          this.spawnSparks(hitX, hitY, -info.nx, -info.ny, Math.min(12, Math.floor(vn / 28)), 190);
          this.spawnDust(hitX, hitY, -info.nx * 50, -info.ny * 50, 10, 0.5);
          if (car.isPlayer) {
            this.shakeMag = Math.max(this.shakeMag, Math.min(9, vn * 0.022));
            this.sound.playCrash(vn / 360, false);
          }
          // Light wall damage on huge slams
          if (vn > 235) {
            const wallDmg = (vn - 220) * 0.045 * (car.shieldTimer > 0 ? 0.35 : 1);
            this.applyDamage(car, wallDmg, null, 'WALL');
          }
        }
      }
    }
  }

  private checkTireStackCollisions(car: Car): void {
    for (const tire of this.tireStacks) {
      const dx = car.x - tire.x;
      const dy = car.y - tire.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const minD = car.radius + tire.radius;
      if (d < minD) {
        const nx = dx / d;
        const ny = dy / d;
        car.x += nx * (minD - d);
        car.y += ny * (minD - d);
        const vn = car.vx * nx + car.vy * ny;
        if (vn < 0) {
          // Tires are bouncy!
          car.vx -= 1.62 * vn * nx;
          car.vy -= 1.62 * vn * ny;
          car.angularVel += (Math.random() - 0.5) * 1.4;
          if (Math.abs(vn) > 95) {
            this.spawnDust(
              tire.x + nx * tire.radius,
              tire.y + ny * tire.radius,
              nx * 60,
              ny * 60,
              11,
              0.5
            );
            if (car.isPlayer) {
              this.shakeMag = Math.max(this.shakeMag, 4);
              this.sound.playCrash(Math.abs(vn) / 380, false);
            }
          }
        }
      }
    }
  }

  private checkPowerUpPickup(car: Car): void {
    for (let i = this.powerUps.length - 1; i >= 0; i--) {
      const pu = this.powerUps[i];
      if (dist(car.x, car.y, pu.x, pu.y) < car.radius + pu.radius + 6) {
        this.powerUps.splice(i, 1);
        if (pu.type === 'repair') {
          const heal = Math.round(car.maxHp * 0.38);
          car.hp = Math.min(car.maxHp, car.hp + heal);
          if (car.isPlayer) {
            this.addPopup(`+${heal} HP`, 'REPAIRED', car.x, car.y - 34, '#79C46C', 1.1);
            this.addScore(100);
            this.sound.playPowerUp();
          }
        } else if (pu.type === 'bumper') {
          car.shieldTimer = 10.5;
          if (car.isPlayer) {
            this.addPopup('ARMOR UP!', 'HEAVY BUMPER', car.x, car.y - 34, '#E8C05A', 1.12);
            this.addScore(125);
            this.sound.playPowerUp();
          }
        } else if (pu.type === 'nitro') {
          car.turbo = car.maxTurbo;
          if (car.isPlayer) {
            this.addPopup('FULL NITRO!', 'RAM READY', car.x, car.y - 34, '#F28B3B', 1.12);
            this.addScore(100);
            this.sound.playPowerUp();
          }
        }
        this.spawnParticle({
          kind: 'ring',
          x: pu.x,
          y: pu.y,
          vx: 0,
          vy: 0,
          size: 12,
          grow: 145,
          life: 0,
          maxLife: 0.32,
          color: pu.type === 'repair' ? '#79C46C' : pu.type === 'bumper' ? '#E8C05A' : '#F28B3B',
          alpha: 0.72,
          rot: 0,
          vRot: 0,
          drag: 0,
        });
      }
    }
  }

  private resolveCarCollisions(): void {
    const n = this.cars.length;
    for (let i = 0; i < n; i++) {
      const a = this.cars[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.cars[j];
        if (!a.alive && !b.alive) continue;

        // Fast dual-hull contact detection (front bumper + rear bumper spheres)
        const aOff = 13;
        const bOff = 13;
        const rNode = 15.5;
        let bestOverlap = 0;
        let hitX = 0;
        let hitY = 0;
        let nx = 0;
        let ny = 0;

        for (let sa = -1; sa <= 1; sa += 2) {
          const ax = a.x + Math.cos(a.angle) * aOff * sa;
          const ay = a.y + Math.sin(a.angle) * aOff * sa;
          for (let sb = -1; sb <= 1; sb += 2) {
            const bx = b.x + Math.cos(b.angle) * bOff * sb;
            const by = b.y + Math.sin(b.angle) * bOff * sb;
            const dx = bx - ax;
            const dy = by - ay;
            const d = Math.hypot(dx, dy) || 0.001;
            const minD = rNode * 2;
            if (d < minD) {
              const ov = minD - d;
              if (ov > bestOverlap) {
                bestOverlap = ov;
                nx = dx / d;
                ny = dy / d;
                hitX = ax + nx * rNode;
                hitY = ay + ny * rNode;
              }
            }
          }
        }

        if (bestOverlap <= 0) continue;

        // Separate cars cleanly
        const massA = a.alive ? 1 : 2.2;
        const massB = b.alive ? 1 : 2.2;
        const totalInv = 1 / massA + 1 / massB;
        if (a.alive) {
          a.x -= nx * bestOverlap * (1 / massA / totalInv);
          a.y -= ny * bestOverlap * (1 / massA / totalInv);
        }
        if (b.alive) {
          b.x += nx * bestOverlap * (1 / massB / totalInv);
          b.y += ny * bestOverlap * (1 / massB / totalInv);
        }

        // Relative velocity along contact normal (pointing from A to B)
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVelN = rvx * nx + rvy * ny;
        if (relVelN > 0) continue;

        const impactSpeed = -relVelN;
        const restitution = a.isBoosting || b.isBoosting ? 0.62 : 0.45;
        const jImp = (-(1 + restitution) * relVelN) / totalInv;

        if (a.alive) {
          const boostResistA = a.isBoosting ? 0.42 : 1;
          a.vx -= (jImp / massA) * nx * boostResistA;
          a.vy -= (jImp / massA) * ny * boostResistA;
        }
        if (b.alive) {
          const boostResistB = b.isBoosting ? 0.42 : 1;
          b.vx += (jImp / massB) * nx * boostResistB;
          b.vy += (jImp / massB) * ny * boostResistB;
        }

        if (impactSpeed < 45) continue;

        // Angular torque based on where impact struck relative to car center
        const addSpin = (car: Car, fx: number, fy: number, scale: number) => {
          const rx = hitX - car.x;
          const ry = hitY - car.y;
          const torque = (rx * fy - ry * fx) * 0.0011 * scale;
          car.angularVel = clamp(car.angularVel + torque, -8.5, 8.5);
        };
        if (a.alive) addSpin(a, -nx * impactSpeed, -ny * impactSpeed, b.isBoosting ? 2.4 : 1.0);
        if (b.alive) addSpin(b, nx * impactSpeed, ny * impactSpeed, a.isBoosting ? 2.4 : 1.0);

        // If one car is a dead wreck, just sparks & thump
        if (!a.alive || !b.alive) {
          this.spawnSparks(hitX, hitY, nx, ny, 8, 210);
          if (a.isPlayer || b.isPlayer) {
            this.sound.playCrash(impactSpeed / 320, false);
            this.shakeMag = Math.max(this.shakeMag, Math.min(8, impactSpeed * 0.02));
          }
          continue;
        }

        // Directional damage analysis!
        // Normal points A -> B.
        // For A hitting B: if A's nose aligns with normal, A is the attacker.
        const aNoseAlign = Math.cos(a.angle) * nx + Math.sin(a.angle) * ny; // +1 = A nose-first into B
        const bNoseAlign = Math.cos(b.angle) * -nx + Math.sin(b.angle) * -ny; // +1 = B nose-first into A

        const hitOnBFromFront = Math.abs(Math.cos(b.angle) * nx + Math.sin(b.angle) * ny);
        const hitOnAFromFront = Math.abs(Math.cos(a.angle) * nx + Math.sin(a.angle) * ny);

        // Side/rear check: dot < 0.65 OR hit squarely from behind (noseAlign < -0.5)
        const bHitSideOrRear = hitOnBFromFront < 0.68 || bNoseAlign < -0.45;
        const aHitSideOrRear = hitOnAFromFront < 0.68 || aNoseAlign < -0.45;

        const baseDmg = clamp((impactSpeed - 35) * 0.095, 3, 28);

        let dmgToB = baseDmg;
        let dmgToA = baseDmg;
        let labelB: string | null = null;
        let labelA: string | null = null;

        const aIsRamming = a.isBoosting && aNoseAlign > 0.35;
        const bIsRamming = b.isBoosting && bNoseAlign > 0.35;

        // Directional multipliers
        if (bHitSideOrRear && aNoseAlign > 0.35) {
          dmgToB *= 2.0; // 2x side/rear damage!
          dmgToA *= 0.22;
          labelB = bNoseAlign < -0.45 ? 'REAR END!' : 'SIDE SLAM!';
          b.spinTimer = Math.max(b.spinTimer, 0.35);
        } else if (aHitSideOrRear && bNoseAlign > 0.35) {
          dmgToA *= 2.0;
          dmgToB *= 0.22;
          labelA = aNoseAlign < -0.45 ? 'REAR END!' : 'SIDE SLAM!';
          a.spinTimer = Math.max(a.spinTimer, 0.35);
        }

        // Turbo Ram bonus!
        if (aIsRamming) {
          dmgToB = dmgToB * 2.15 + 14;
          dmgToA *= 0.14;
          labelB = bHitSideOrRear ? 'T-BONE RAM!' : 'RAM SLAM!';
          b.spinTimer = Math.max(b.spinTimer, 0.68);
          b.vx += nx * 245;
          b.vy += ny * 245;
          b.angularVel += (Math.random() > 0.5 ? 1 : -1) * 5.8;
        }
        if (bIsRamming) {
          dmgToA = dmgToA * 2.15 + 14;
          dmgToB *= 0.14;
          labelA = aHitSideOrRear ? 'T-BONE RAM!' : 'RAM SLAM!';
          a.spinTimer = Math.max(a.spinTimer, 0.68);
          a.vx -= nx * 245;
          a.vy -= ny * 245;
          a.angularVel += (Math.random() > 0.5 ? 1 : -1) * 5.8;
        }

        // Heavy Bumper power-up: +65% outgoing damage, -65% incoming damage
        if (a.shieldTimer > 0) {
          dmgToB *= 1.65;
          dmgToA *= 0.35;
        }
        if (b.shieldTimer > 0) {
          dmgToA *= 1.65;
          dmgToB *= 0.35;
        }

        // Apply cooldown so scraping cars don't tick 60 times/sec
        const now = this.elapsedTime;
        const playerInvolved = a.isPlayer || b.isPlayer;
        const isHeavy = aIsRamming || bIsRamming || impactSpeed > 260;

        if (now - b.lastHitTime > 0.11 || aIsRamming) {
          this.applyDamage(b, dmgToB, a, labelB ?? undefined);
          b.lastHitTime = now;
        }
        if (now - a.lastHitTime > 0.11 || bIsRamming) {
          this.applyDamage(a, dmgToA, b, labelA ?? undefined);
          a.lastHitTime = now;
        }

        // Sparks & metallic crunch juice
        this.spawnSparks(hitX, hitY, -nx, -ny, isHeavy ? 20 : 10, isHeavy ? 310 : 220);
        this.spawnSparks(hitX, hitY, nx, ny, isHeavy ? 20 : 10, isHeavy ? 310 : 220);
        this.spawnDust(hitX, hitY, 0, 0, isHeavy ? 16 : 10, 0.45);

        if (playerInvolved) {
          this.sound.playCrash(impactSpeed / 260, isHeavy);
          this.shakeMag = Math.max(this.shakeMag, isHeavy ? 13 : Math.min(8, impactSpeed * 0.025));
          if (isHeavy) {
            this.hitStopTimer = Math.max(this.hitStopTimer, 0.036);
          }

          // Combo reward & points for landing solid player hits
          if (a.isPlayer && dmgToB >= 8) {
            this.damageDealt += Math.round(dmgToB);
            this.comboDecay = 1;
            const mult = Math.max(1, this.multiplier);
            this.addScore(dmgToB * 7 * mult);
            // Bonus turbo for landing rams/side hits
            a.turbo = Math.min(a.maxTurbo, a.turbo + (bHitSideOrRear ? 10 : 5));
            if (labelB && b.alive) {
              this.addPopup(labelB, `+${Math.round(dmgToB * 7 * mult)}`, hitX, hitY - 26, aIsRamming ? '#FFA63D' : '#F4E7CF', isHeavy ? 1.18 : 1.0);
            }
          } else if (b.isPlayer && dmgToA >= 8) {
            this.damageDealt += Math.round(dmgToA);
            this.comboDecay = 1;
            const mult = Math.max(1, this.multiplier);
            this.addScore(dmgToA * 7 * mult);
            b.turbo = Math.min(b.maxTurbo, b.turbo + (aHitSideOrRear ? 10 : 5));
            if (labelA && a.alive) {
              this.addPopup(labelA, `+${Math.round(dmgToA * 7 * mult)}`, hitX, hitY - 26, bIsRamming ? '#FFA63D' : '#F4E7CF', isHeavy ? 1.18 : 1.0);
            }
          }
        } else if (this.phase === 'playing') {
          // Subtle distance-attenuated distant bot crunch!
          const p = this.getPlayer();
          if (p && dist(p.x, p.y, hitX, hitY) < 520) {
            this.sound.playCrash(impactSpeed / 560, false);
          }
        }
      }
    }
  }

  private applyDamage(target: Car, amount: number, attacker: Car | null, reason?: string): void {
    if (!target.alive || amount <= 0) return;
    target.hp = Math.max(0, target.hp - amount);
    target.hitFlash = 1;
    if (attacker) {
      target.lastAttackerId = attacker.id;
    }

    if (target.hp <= 0) {
      target.alive = false;
      target.wreckAngle = target.angle;
      target.wreckFireTime = 16;
      target.isBoosting = false;
      target.drifting = false;
      target.vx *= 0.25;
      target.vy *= 0.25;
      this.spawnExplosion(target);

      if (this.phase === 'playing') {
        if (target.isPlayer) {
          this.addPopup('WRECKED!', undefined, target.x, target.y - 36, '#E85D3F', 1.35);
          this.pendingPhase = 'gameover';
          this.finishDelay = 1.35;
        } else {
          const playerGotKill = attacker?.isPlayer || target.lastAttackerId === 'player';
          const killPts = (playerGotKill ? 400 : 200) * Math.max(1, this.multiplier);
          this.kills += 1;
          this.addScore(killPts);
          if (playerGotKill) {
            const p = this.getPlayer();
            if (p && p.alive) {
              p.turbo = Math.min(p.maxTurbo, p.turbo + 35);
              this.multiplier = Math.min(5, this.multiplier + 1);
              this.maxCombo = Math.max(this.maxCombo, this.multiplier);
              this.comboDecay = 1;
            }
          }
          this.addPopup(
            playerGotKill ? 'WRECKED!' : 'KO!',
            `+${killPts}`,
            target.x,
            target.y - 38,
            '#FF9E3D',
            1.28
          );
          void reason;
        }
      }
    }
  }

  private emitCarEffects(car: Car, dt: number): void {
    const cos = Math.cos(car.angle);
    const sin = Math.sin(car.angle);
    const rearOffset = -20;
    const trackHalf = 11.5;

    const lx = car.x + cos * rearOffset - sin * trackHalf;
    const ly = car.y + sin * rearOffset + cos * trackHalf;
    const rx = car.x + cos * rearOffset + sin * trackHalf;
    const ry = car.y + sin * rearOffset - cos * trackHalf;

    // Persistent skid marks & tire smoke while drifting or braking hard
    if ((car.drifting || car.braking) && Math.hypot(car.vx, car.vy) > 75) {
      if (car.hasPrevWheels) {
        const sc = this.skidCtx;
        const alpha = clamp(car.drifting ? 0.24 + car.driftIntensity * 0.26 : 0.2, 0.14, 0.5);
        sc.lineCap = 'round';
        // Outer lighter dirt rut groove
        sc.strokeStyle = `rgba(92, 62, 34, ${alpha * 0.55})`;
        sc.lineWidth = 8.5;
        sc.beginPath();
        sc.moveTo(car.lastLeftWheelX, car.lastLeftWheelY);
        sc.lineTo(lx, ly);
        sc.moveTo(car.lastRightWheelX, car.lastRightWheelY);
        sc.lineTo(rx, ry);
        sc.stroke();
        // Dark rubber skid mark
        sc.strokeStyle = `rgba(38, 28, 20, ${alpha})`;
        sc.lineWidth = 4.6;
        sc.beginPath();
        sc.moveTo(car.lastLeftWheelX, car.lastLeftWheelY);
        sc.lineTo(lx, ly);
        sc.moveTo(car.lastRightWheelX, car.lastRightWheelY);
        sc.lineTo(rx, ry);
        sc.stroke();
      }

      // Kick up thick gray/white tire smoke & dusty dirt clouds
      if (Math.random() < (car.drifting ? 0.72 : 0.3)) {
        const driftSide = Math.random() > 0.5 ? { x: lx, y: ly } : { x: rx, y: ry };
        this.spawnTireSmoke(
          driftSide.x,
          driftSide.y,
          -car.vx * 0.14 + (Math.random() - 0.5) * 32,
          -car.vy * 0.14 + (Math.random() - 0.5) * 32,
          car.driftIntensity || 0.4
        );
      }
      if (Math.random() < 0.65) {
        this.spawnDust(
          lx + (Math.random() - 0.5) * 6,
          ly + (Math.random() - 0.5) * 6,
          -car.vx * 0.18 + (Math.random() - 0.5) * 40,
          -car.vy * 0.18 + (Math.random() - 0.5) * 40,
          6 + Math.random() * 6,
          0.38
        );
      }
    } else if (Math.hypot(car.vx, car.vy) > 135 && Math.random() < 0.28) {
      // Regular dusty track rooster-tails even when cruising fast
      const side = Math.random() > 0.5 ? { x: lx, y: ly } : { x: rx, y: ry };
      this.spawnDust(side.x, side.y, -car.vx * 0.1, -car.vy * 0.1, 5 + Math.random() * 5, 0.26);
    }

    car.lastLeftWheelX = lx;
    car.lastLeftWheelY = ly;
    car.lastRightWheelX = rx;
    car.lastRightWheelY = ry;
    car.hasPrevWheels = true;

    // Turbo Ram exhaust fire!
    if (car.isBoosting) {
      const exX = car.x - cos * 30;
      const exY = car.y - sin * 30;
      this.spawnParticle({
        kind: 'fire',
        x: exX + (Math.random() - 0.5) * 6,
        y: exY + (Math.random() - 0.5) * 6,
        vx: -cos * (120 + Math.random() * 80) + car.vx * 0.3,
        vy: -sin * (120 + Math.random() * 80) + car.vy * 0.3,
        size: 7 + Math.random() * 5,
        grow: 4,
        life: 0,
        maxLife: 0.14 + Math.random() * 0.08,
        color: Math.random() > 0.35 ? '#FF9F2E' : '#FFE484',
        alpha: 0.95,
        rot: car.angle,
        vRot: 0,
        drag: 2.5,
      });
    }

    // Damage smoke below 50% HP, engine flames below 25% HP!
    const hpRatio = car.hp / car.maxHp;
    if (hpRatio < 0.5) {
      car.smokeAcc += dt;
      const interval = hpRatio < 0.25 ? 0.08 : 0.16;
      if (car.smokeAcc >= interval) {
        car.smokeAcc = 0;
        const hoodX = car.x + cos * 16;
        const hoodY = car.y + sin * 16;
        this.spawnEngineSmoke(hoodX, hoodY, hpRatio < 0.32);
        // Oil drip on dirt
        if (Math.random() < 0.25) {
          this.skidCtx.fillStyle = 'rgba(28, 22, 16, 0.26)';
          this.skidCtx.beginPath();
          this.skidCtx.arc(car.x, car.y, 2.5 + Math.random() * 2.5, 0, Math.PI * 2);
          this.skidCtx.fill();
        }
      }
    }
    if (hpRatio < 0.26) {
      car.fireAcc += dt;
      if (car.fireAcc >= 0.09) {
        car.fireAcc = 0;
        const hoodX = car.x + cos * 16 + (Math.random() - 0.5) * 8;
        const hoodY = car.y + sin * 16 + (Math.random() - 0.5) * 8;
        this.spawnParticle({
          kind: 'fire',
          x: hoodX,
          y: hoodY,
          vx: car.vx * 0.25 + (Math.random() - 0.5) * 28,
          vy: car.vy * 0.25 - 25 - Math.random() * 24,
          size: 6 + Math.random() * 5,
          grow: 6,
          life: 0,
          maxLife: 0.22 + Math.random() * 0.16,
          color: Math.random() > 0.45 ? '#F26B1D' : '#FFD966',
          alpha: 0.92,
          rot: 0,
          vRot: 0,
          drag: 1.6,
        });
      }
    }
  }

  private updateHayBales(dt: number): void {
    for (const b of this.hayBales) {
      b.hitCooldown = Math.max(0, b.hitCooldown - dt);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.angVel * dt;
      b.vx *= Math.exp(-4.2 * dt);
      b.vy *= Math.exp(-4.2 * dt);
      b.angVel *= Math.exp(-4.5 * dt);

      // Keep inside wall
      const wall = arenaWallInfo(b.x, b.y);
      if (wall.dist > -22) {
        b.x -= wall.nx * (wall.dist + 22);
        b.y -= wall.ny * (wall.dist + 22);
        b.vx *= -0.35;
        b.vy *= -0.35;
      }

      // Cars knock hay bales flying & burst loose straw!
      for (const car of this.cars) {
        if (!car.alive) continue;
        const dx = b.x - car.x;
        const dy = b.y - car.y;
        const d = Math.hypot(dx, dy) || 0.001;
        const minD = car.radius + 17;
        if (d < minD) {
          const nx = dx / d;
          const ny = dy / d;
          b.x += nx * (minD - d) * 0.9;
          b.y += ny * (minD - d) * 0.9;
          b.vx += car.vx * 0.55 + nx * 80;
          b.vy += car.vy * 0.55 + ny * 80;
          b.angVel += (Math.random() - 0.5) * 6;
          car.vx *= 0.97;
          car.vy *= 0.97;
          if (b.hitCooldown <= 0 && Math.hypot(car.vx, car.vy) > 90) {
            b.hitCooldown = 0.28;
            this.spawnStrawBurst(b.x, b.y, 10);
          }
        }
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.grow * dt;
      p.rot += p.vRot * dt;
      if (p.drag > 0) {
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
      }
    }
  }

  private updatePopups(dt: number): void {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life += dt;
      if (pop.life >= pop.maxLife) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= Math.exp(-2.8 * dt);
    }
  }

  private updateCamera(dt: number): void {
    const isPortrait = this.viewH > this.viewW;
    // Dynamic zoom so both phone and desktop have generous sightlines
    const fitW = this.viewW / 1080;
    const fitH = this.viewH / 760;
    let targetZoom = this.phase === 'title'
      ? Math.max(0.46, Math.min(this.viewW / 1450, this.viewH / 980))
      : isPortrait
      ? clamp(fitW * 1.48, 0.56, 0.85)
      : clamp(Math.min(fitW, fitH) * 1.06, 0.66, 1.05);

    const player = this.getPlayer();
    let tx = CENTER_X;
    let ty = CENTER_Y;

    if (this.phase !== 'title' && player) {
      // Smooth velocity lookahead
      const lookX = player.alive ? clamp(player.vx * 0.24, -110, 110) : 0;
      const lookY = player.alive ? clamp(player.vy * 0.24, -90, 90) : 0;
      tx = player.x + lookX;
      ty = player.y + lookY;
      // Offset slightly on mobile so car rests cleanly above touch pedals
      if (this.isTouchLayout) {
        ty += isPortrait ? 68 : 26;
      }
      if (player.isBoosting) {
        targetZoom *= 0.96;
      }
    } else {
      // Title screen: gentle sweeping pan tracking the action cluster
      const alive = this.cars.filter((c) => c.alive);
      if (alive.length > 0) {
        let sx = 0;
        let sy = 0;
        for (const c of alive) {
          sx += c.x;
          sy += c.y;
        }
        tx = lerp(CENTER_X, sx / alive.length, 0.32);
        ty = lerp(CENTER_Y, sy / alive.length, 0.32);
      }
    }

    // Clamp camera softly so outer desert edge isn't overly exposed
    const maxOffsetX = Math.max(0, (WORLD_W - this.viewW / targetZoom) * 0.5 + 30);
    const maxOffsetY = Math.max(0, (WORLD_H - this.viewH / targetZoom) * 0.5 + 30);
    tx = clamp(tx, CENTER_X - maxOffsetX, CENTER_X + maxOffsetX);
    ty = clamp(ty, CENTER_Y - maxOffsetY, CENTER_Y + maxOffsetY);

    this.camX = lerp(this.camX, tx, dt * 6.5);
    this.camY = lerp(this.camY, ty, dt * 6.5);
    this.camZoom = lerp(this.camZoom, targetZoom, dt * 4.2);
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Outer dusty fallback backdrop
    ctx.fillStyle = '#4c3c2b';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Apply camera transform + screen shake
    const sx = (Math.random() - 0.5) * this.shakeMag * 2;
    const sy = (Math.random() - 0.5) * this.shakeMag * 2;

    ctx.save();
    ctx.translate(this.viewW / 2 + sx, this.viewH / 2 + sy);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    // 1. Pre-rendered gritty dirt arena & bleachers
    ctx.drawImage(this.bgCanvas, 0, 0);

    // 2. Persistent tire skid marks, oil drips, and scorch craters
    ctx.drawImage(this.skidCanvas, 0, 0);

    // 3. Hay bales (low ground props)
    for (const b of this.hayBales) {
      this.drawHayBale(ctx, b);
    }

    // 4. Power-ups
    for (const pu of this.powerUps) {
      this.drawPowerUp(ctx, pu);
    }

    // 5. Tire stack barriers
    for (const t of this.tireStacks) {
      this.drawTireStack(ctx, t);
    }

    // 6. Wrecked cars underneath active cars
    for (const c of this.cars) {
      if (!c.alive) this.drawCar(ctx, c);
    }

    // 7. Ground-level dust & tire smoke particles
    this.drawParticlesByLayer(ctx, 'low');

    // 8. Live muscle cars
    for (const c of this.cars) {
      if (c.alive) this.drawCar(ctx, c);
    }

    // 9. Upper-layer fire, sparks, debris, shockwave rings, heavy smoke
    this.drawParticlesByLayer(ctx, 'high');

    // 10. Floating impact & drift popups
    this.drawPopups(ctx);

    ctx.restore();

    // 11. Warm dusty golden-hour edge vignette (no dark sci-fi tint)
    const vig = ctx.createRadialGradient(
      this.viewW * 0.45,
      this.viewH * 0.45,
      Math.min(this.viewW, this.viewH) * 0.34,
      this.viewW * 0.5,
      this.viewH * 0.5,
      Math.max(this.viewW, this.viewH) * 0.78
    );
    vig.addColorStop(0, 'rgba(255, 200, 120, 0)');
    vig.addColorStop(0.75, 'rgba(62, 42, 24, 0.14)');
    vig.addColorStop(1, 'rgba(38, 25, 14, 0.48)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // 12. Subtle off-screen enemy direction arrows during gameplay
    if (this.phase === 'playing') {
      this.drawOffscreenIndicators(ctx);
    }
  }

  private drawTireStack(ctx: CanvasRenderingContext2D, t: TireStack): void {
    // Sunset shadow
    ctx.fillStyle = 'rgba(28, 17, 8, 0.38)';
    ctx.beginPath();
    ctx.arc(t.x + 7, t.y + 9, t.radius + 2, 0, Math.PI * 2);
    ctx.fill();

    // Draw stacked rings slight offset up-left for height feel
    for (let i = 0; i < t.height; i++) {
      const ox = t.x - i * 1.4;
      const oy = t.y - i * 2.2;
      ctx.fillStyle = i === t.height - 1 ? '#292623' : '#1E1B19';
      ctx.beginPath();
      ctx.arc(ox, oy, t.radius, 0, Math.PI * 2);
      ctx.fill();

      // Dusty tire tread shoulder
      ctx.strokeStyle = i === t.height - 1 ? '#45403B' : '#2E2A26';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ox, oy, t.radius - 3.5, 0, Math.PI * 2);
      ctx.stroke();

      // Inner hollow rim hole
      ctx.fillStyle = '#4A3929';
      ctx.beginPath();
      ctx.arc(ox, oy, t.radius * 0.42, 0, Math.PI * 2);
      ctx.fill();

      // Painted safety highlight on tall center stacks
      if (i === t.height - 1 && t.radius >= 26) {
        ctx.strokeStyle = '#C9BFA9';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.arc(ox, oy, t.radius - 1.5, t.rot, t.rot + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  private drawHayBale(ctx: CanvasRenderingContext2D, b: HayBale): void {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);

    // Shadow
    ctx.fillStyle = 'rgba(30, 19, 8, 0.34)';
    ctx.fillRect(-b.w / 2 + 5, -b.h / 2 + 6, b.w, b.h);

    // Bale body
    ctx.fillStyle = '#C9A24E';
    ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);

    // Top sun-bleached highlight
    ctx.fillStyle = '#DBBA6B';
    ctx.fillRect(-b.w / 2 + 2, -b.h / 2 + 2, b.w - 4, b.h * 0.55);

    // Straw texture lines
    ctx.strokeStyle = 'rgba(132, 92, 32, 0.45)';
    ctx.lineWidth = 1.4;
    for (let i = -b.w / 2 + 6; i < b.w / 2 - 4; i += 7) {
      ctx.beginPath();
      ctx.moveTo(i, -b.h / 2 + 2);
      ctx.lineTo(i + 2, b.h / 2 - 2);
      ctx.stroke();
    }

    // Twine binding straps
    ctx.strokeStyle = '#6E502B';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-b.w * 0.28, -b.h / 2);
    ctx.lineTo(-b.w * 0.28, b.h / 2);
    ctx.moveTo(b.w * 0.28, -b.h / 2);
    ctx.lineTo(b.w * 0.28, b.h / 2);
    ctx.stroke();

    ctx.strokeStyle = '#876329';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);

    ctx.restore();
  }

  private drawPowerUp(ctx: CanvasRenderingContext2D, pu: PowerUp): void {
    const bob = Math.sin(this.elapsedTime * 4.2 + pu.bobOffset) * 2.5;
    const scale = 1 + Math.sin(this.elapsedTime * 4.2 + pu.bobOffset) * 0.05;
    const expireFade = pu.age > pu.maxAge - 3 ? Math.max(0.25, Math.abs(Math.sin(this.elapsedTime * 12))) : 1;

    ctx.save();
    ctx.globalAlpha = expireFade;
    ctx.translate(pu.x, pu.y);

    // Ground shadow
    ctx.fillStyle = 'rgba(28, 17, 8, 0.36)';
    ctx.beginPath();
    ctx.ellipse(4, 6, 18, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, bob);
    ctx.scale(scale, scale);

    // Painted vintage ground crate badge (no neon glow!)
    const ringColor = pu.type === 'repair' ? '#4C8A44' : pu.type === 'bumper' ? '#B98A28' : '#C44729';
    ctx.fillStyle = '#2B241E';
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#E8DEC8';
    ctx.beginPath();
    ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
    ctx.fill();

    if (pu.type === 'repair') {
      // Bold green repair cross + tiny wrench silhouette
      ctx.fillStyle = '#3C7A35';
      ctx.fillRect(-3.5, -8.5, 7, 17);
      ctx.fillRect(-8.5, -3.5, 17, 7);
    } else if (pu.type === 'bumper') {
      // Heavy steel bullbar shield icon
      ctx.fillStyle = '#3B3632';
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(8.5, -5);
      ctx.lineTo(7, 4.5);
      ctx.lineTo(0, 9.5);
      ctx.lineTo(-7, 4.5);
      ctx.lineTo(-8.5, -5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#D9A73A';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(5.5, -3.2);
      ctx.lineTo(4.6, 3);
      ctx.lineTo(0, 6.2);
      ctx.lineTo(-4.6, 3);
      ctx.lineTo(-5.5, -3.2);
      ctx.closePath();
      ctx.fill();
    } else {
      // Vintage red/amber Nitro Jerrycan
      ctx.fillStyle = '#B83622';
      ctx.fillRect(-6.5, -5.5, 13, 13.5);
      ctx.fillStyle = '#2B241E';
      ctx.fillRect(-5, -9, 10, 3.5);
      ctx.strokeStyle = '#F2C14E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-3.5, -2);
      ctx.lineTo(3.5, 5);
      ctx.moveTo(3.5, -2);
      ctx.lineTo(-3.5, 5);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawCar(ctx: CanvasRenderingContext2D, car: Car): void {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.alive ? car.angle : car.wreckAngle);

    const hl = car.length / 2; // 29
    const hw = car.width / 2; // 15

    // Directional sunset shadow offset (rotated back into world offset)
    ctx.save();
    ctx.rotate(-(car.alive ? car.angle : car.wreckAngle));
    ctx.translate(6, 8);
    ctx.rotate(car.alive ? car.angle : car.wreckAngle);
    ctx.fillStyle = 'rgba(22, 13, 6, 0.44)';
    ctx.beginPath();
    ctx.roundRect(-hl - 1, -hw - 1, car.length + 2, car.width + 2, 6);
    ctx.fill();
    ctx.restore();

    // Heavy Bumper bullbar aura indicator (subtle brass ring on floor, no neon!)
    if (car.alive && car.shieldTimer > 0) {
      const pulse = car.shieldTimer < 2.5 ? 0.4 + Math.abs(Math.sin(this.elapsedTime * 14)) * 0.5 : 0.78;
      ctx.strokeStyle = `rgba(224, 178, 72, ${pulse})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, hl + 9, hw + 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4 rubber wheels (front pair pivots with steering!)
    const drawWheel = (wx: number, wy: number, angle: number) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(angle);
      ctx.fillStyle = '#1E1B19';
      ctx.beginPath();
      ctx.roundRect(-6, -3.5, 12, 7, 2);
      ctx.fill();
      ctx.restore();
    };
    drawWheel(16, -hw - 1.2, car.alive ? car.steerAngle : 0.25);
    drawWheel(16, hw + 1.2, car.alive ? car.steerAngle : -0.15);
    drawWheel(-16, -hw - 1.2, 0);
    drawWheel(-16, hw + 1.2, 0);

    // Main weathered muscle car chassis body
    const bodyColor = !car.alive ? '#2D2723' : car.hitFlash > 0.2 ? '#F5E7CE' : car.livery.body;
    const roofColor = !car.alive ? '#211C19' : car.hitFlash > 0.2 ? '#F5E7CE' : car.livery.roof;
    const hoodColor = !car.alive ? '#241F1B' : car.hitFlash > 0.2 ? '#F5E7CE' : car.livery.hood;

    // Steel bumpers
    ctx.fillStyle = !car.alive ? '#38302B' : '#969086';
    ctx.fillRect(hl - 2, -hw + 1, 5, car.width - 2);
    ctx.fillRect(-hl - 3, -hw + 1, 5, car.width - 2);

    // Main hull
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.roundRect(-hl, -hw, car.length, car.width, 5);
    ctx.fill();

    // Subtle dark trim border
    ctx.strokeStyle = '#1F1A16';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Hood panel
    ctx.fillStyle = hoodColor;
    ctx.fillRect(4, -hw + 2.5, hl - 7, car.width - 5);

    // Livery stripes & markings
    if (car.alive && car.hitFlash <= 0.2) {
      const st = car.livery.stripe;
      ctx.fillStyle = st;
      if (car.livery.stripeStyle === 'center') {
        ctx.fillRect(-hl + 2, -4, car.length - 4, 8);
      } else if (car.livery.stripeStyle === 'twin') {
        ctx.fillRect(-hl + 2, -6.5, car.length - 4, 4.2);
        ctx.fillRect(-hl + 2, 2.3, car.length - 4, 4.2);
      } else if (car.livery.stripeStyle === 'side') {
        ctx.fillRect(-hl + 4, -hw + 1.5, car.length - 8, 3.2);
        ctx.fillRect(-hl + 4, hw - 4.7, car.length - 8, 3.2);
      } else if (car.livery.stripeStyle === 'hoodpatch') {
        ctx.fillRect(7, -hw + 5, 16, car.width - 10);
      } else if (car.livery.stripeStyle === 'star') {
        ctx.save();
        ctx.translate(15, 0);
        ctx.fillStyle = st;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const a1 = (k * 2 * Math.PI) / 5 - Math.PI / 2;
          const a2 = a1 + Math.PI / 5;
          ctx.lineTo(Math.cos(a1) * 6.5, Math.sin(a1) * 6.5);
          ctx.lineTo(Math.cos(a2) * 2.8, Math.sin(a2) * 2.8);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Windshields (dark smoked glass with diagonal dust glare)
    ctx.fillStyle = !car.alive ? '#1A1614' : '#263038';
    ctx.beginPath();
    ctx.roundRect(-2, -hw + 3.5, 9.5, car.width - 7, 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-19.5, -hw + 4, 6.5, car.width - 8, 2);
    ctx.fill();

    // Roof cabin
    ctx.fillStyle = roofColor;
    ctx.beginPath();
    ctx.roundRect(-14, -hw + 4, 15, car.width - 8, 2.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Painted derby number on roof
    if (car.alive && car.hitFlash <= 0.2) {
      ctx.save();
      ctx.translate(-6.5, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = car.livery.id === 'whiteStripes' ? '#2A2520' : '#F4ECE0';
      ctx.font = '800 10px "Barlow", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(car.livery.number, 0, 0.5);
      ctx.restore();
    }

    // Hood blower scoop on muscle cars (iconic demolition derby look!)
    ctx.fillStyle = !car.alive ? '#1A1614' : '#403B36';
    ctx.fillRect(11, -4.2, 10, 8.4);
    ctx.fillStyle = '#1E1B18';
    ctx.fillRect(19, -3.2, 2.2, 6.4);

    // Subtle sun-lit west highlight along chassis edge
    if (car.alive) {
      ctx.fillStyle = 'rgba(255, 226, 178, 0.16)';
      ctx.fillRect(-hl + 3, -hw + 1, car.length - 6, 3.5);
    }

    // Damage dents & cracks when below 70% HP
    const hpRatio = car.hp / car.maxHp;
    if (hpRatio < 0.7) {
      ctx.strokeStyle = 'rgba(22, 16, 12, 0.7)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(8, -8);
      ctx.lineTo(14, -4);
      ctx.lineTo(12, 2);
      if (hpRatio < 0.45) {
        ctx.moveTo(-12, 8);
        ctx.lineTo(-4, 5);
        ctx.moveTo(2, -10);
        ctx.lineTo(6, -3);
      }
      ctx.stroke();
    }

    // Heavy riveted steel cowcatcher bumper when Shield power-up active!
    if (car.alive && car.shieldTimer > 0) {
      ctx.fillStyle = '#4B4845';
      ctx.strokeStyle = '#C99E3C';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(hl - 1, -hw - 3);
      ctx.lineTo(hl + 9, -hw + 3);
      ctx.lineTo(hl + 11, 0);
      ctx.lineTo(hl + 9, hw - 3);
      ctx.lineTo(hl - 1, hw + 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Diagonal reinforcement ribs
      ctx.strokeStyle = '#8F8A82';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(hl + 1, -6);
      ctx.lineTo(hl + 8, -4);
      ctx.moveTo(hl + 1, 6);
      ctx.lineTo(hl + 8, 4);
      ctx.stroke();
    }

    // Headlights (warm golden halogen lenses)
    if (car.alive) {
      ctx.fillStyle = '#EFE0B8';
      ctx.fillRect(hl - 1.5, -hw + 2.5, 2.5, 5);
      ctx.fillRect(hl - 1.5, hw - 7.5, 2.5, 5);
    }

    // Red brake lights (bright glow when braking / drifting / reversing)
    if (car.alive) {
      const lit = car.braking || car.reversing || car.drifting;
      if (lit) {
        ctx.fillStyle = 'rgba(220, 42, 32, 0.45)';
        ctx.beginPath();
        ctx.arc(-hl - 2, -hw + 4.5, 8.5, 0, Math.PI * 2);
        ctx.arc(-hl - 2, hw - 4.5, 8.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = lit ? '#FF3A28' : '#7A1E18';
      ctx.fillRect(-hl - 1.2, -hw + 2.2, 2.5, 5.5);
      ctx.fillRect(-hl - 1.2, hw - 7.7, 2.5, 5.5);
    }

    ctx.restore();

    // Compact world-space HP bar above damaged cars (clean, no pill clutter)
    if (car.alive && (car.isPlayer || car.hp < car.maxHp)) {
      const barW = car.isPlayer ? 42 : 36;
      const barH = 4.5;
      const bx = car.x - barW / 2;
      const by = car.y - 31;
      const ratio = clamp(car.hp / car.maxHp, 0, 1);

      ctx.fillStyle = 'rgba(22, 16, 12, 0.72)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = car.isPlayer
        ? ratio > 0.45 ? '#E09D3E' : '#D9432F'
        : ratio > 0.45 ? '#D4CEC0' : '#D9432F';
      ctx.fillRect(bx, by, barW * ratio, barH);
    }

    // Tiny subtle player marker chevron when surrounded in heavy smoke
    if (car.isPlayer && car.alive && this.phase === 'playing') {
      ctx.save();
      ctx.fillStyle = '#F5C451';
      ctx.strokeStyle = '#241B14';
      ctx.lineWidth = 1.5;
      const py = car.y - 39;
      ctx.beginPath();
      ctx.moveTo(car.x, py + 5);
      ctx.lineTo(car.x - 5, py - 2);
      ctx.lineTo(car.x + 5, py - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawParticlesByLayer(ctx: CanvasRenderingContext2D, layer: 'low' | 'high'): void {
    for (const p of this.particles) {
      const isLow = p.kind === 'dust' || p.kind === 'smoke';
      if ((layer === 'low') !== isLow) continue;

      const t = p.life / p.maxLife;
      const alpha = p.alpha * (1 - t);
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.kind === 'dust' || p.kind === 'smoke' || p.kind === 'darkSmoke' || p.kind === 'fire') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0.5, p.size), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.strokeStyle = t < 0.35 ? p.color : p.color2 || p.color;
        ctx.lineWidth = Math.max(1, p.size * (1 - t * 0.6));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-p.size * 3.4, 0);
        ctx.lineTo(p.size * 2.2, 0);
        ctx.stroke();
      } else if (p.kind === 'debris') {
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.7, -p.size * 0.45, p.size * 1.4, p.size * 0.9);
        ctx.strokeStyle = '#1D1814';
        ctx.lineWidth = 1;
        ctx.strokeRect(-p.size * 0.7, -p.size * 0.45, p.size * 1.4, p.size * 0.9);
      } else if (p.kind === 'tire') {
        ctx.strokeStyle = '#1C1917';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'straw') {
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size, -1.2, p.size * 2, 2.4);
      } else if (p.kind === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, 7 * (1 - t));
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawPopups(ctx: CanvasRenderingContext2D): void {
    for (const pop of this.popups) {
      const t = pop.life / pop.maxLife;
      const popIn = t < 0.14 ? 0.55 + (t / 0.14) * 0.6 : t < 0.25 ? 1.15 - ((t - 0.14) / 0.11) * 0.15 : 1;
      const alpha = t < 0.68 ? 1 : Math.max(0, 1 - (t - 0.68) / 0.32);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.scale(pop.scale * popIn, pop.scale * popIn);

      ctx.font = '900 30px "Big Shoulders Display", Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#221811';
      ctx.lineJoin = 'round';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);

      if (pop.subtext) {
        ctx.font = '700 15px "Barlow", system-ui, sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeText(pop.subtext, 0, 21);
        ctx.fillStyle = '#F5ECE0';
        ctx.fillText(pop.subtext, 0, 21);
      }

      ctx.restore();
    }
  }

  private drawOffscreenIndicators(ctx: CanvasRenderingContext2D): void {
    const pad = 34;
    const topPad = 78;
    const botPad = this.isTouchLayout ? 148 : 34;
    const halfW = this.viewW / 2 - pad;
    const halfH = this.viewH / 2;

    for (const car of this.cars) {
      if (car.isPlayer || !car.alive) continue;
      const sx = (car.x - this.camX) * this.camZoom + this.viewW / 2;
      const sy = (car.y - this.camY) * this.camZoom + this.viewH / 2;

      if (sx > 24 && sx < this.viewW - 24 && sy > topPad && sy < this.viewH - botPad) {
        continue;
      }

      const ang = Math.atan2(sy - this.viewH / 2, sx - this.viewW / 2);
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);

      let ix = this.viewW / 2 + cos * halfW;
      let iy = this.viewH / 2 + sin * halfH;
      ix = clamp(ix, pad, this.viewW - pad);
      iy = clamp(iy, topPad, this.viewH - botPad);

      ctx.save();
      ctx.translate(ix, iy);
      ctx.rotate(ang);
      ctx.fillStyle = car.livery.body;
      ctx.strokeStyle = '#1E1610';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-7, -7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private emitHud(): void {
    const player = this.getPlayer();
    const speedMph = player && player.alive ? Math.round(Math.hypot(player.vx, player.vy) * 0.24) : 0;
    this.onHudUpdate({
      phase: this.phase,
      hp: player ? Math.ceil(player.hp) : 0,
      maxHp: player ? player.maxHp : 100,
      turbo: player ? Math.round(player.turbo) : 0,
      maxTurbo: player ? player.maxTurbo : 100,
      shieldTime: player ? Math.max(0, player.shieldTimer) : 0,
      isBoosting: Boolean(player && player.isBoosting),
      drifting: Boolean(player && player.drifting),
      multiplier: this.multiplier,
      comboTimer: this.comboDecay,
      carsRemaining: this.getAliveEnemies().length,
      totalEnemies: BOT_LIVERIES.length,
      wave: this.wave,
      score: this.score,
      highScore: this.highScore,
      isNewBest: this.isNewBest,
      kills: this.kills,
      maxCombo: this.maxCombo,
      damageDealt: this.damageDealt,
      speedMph,
      muted: this.sound.isMuted(),
    });
  }
}
