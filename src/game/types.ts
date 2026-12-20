export type GamePhase = 'title' | 'playing' | 'victory' | 'gameover';

export type PowerUpType = 'repair' | 'bumper' | 'nitro';

export interface InputState {
  left: boolean;
  right: boolean;
  gas: boolean;
  brake: boolean;
  boost: boolean;
  steerAnalog: number; // -1..1 for smooth touch slide steering
  useAnalogSteer: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  turbo: number;
  maxTurbo: number;
  shieldTime: number;
  isBoosting: boolean;
  drifting: boolean;
  multiplier: number;
  comboTimer: number; // 0..1 normalized
  carsRemaining: number;
  totalEnemies: number;
  wave: number;
  score: number;
  highScore: number;
  isNewBest: boolean;
  kills: number;
  maxCombo: number;
  damageDealt: number;
  speedMph: number;
  muted: boolean;
}

export interface CarLivery {
  id: string;
  name: string;
  number: string;
  body: string;
  roof: string;
  hood: string;
  stripe: string;
  stripeStyle: 'none' | 'center' | 'twin' | 'side' | 'star' | 'hoodpatch';
  accent: string;
  style: 'brawler' | 'drifter' | 'flanker' | 'tank' | 'interceptor' | 'wildcat';
}

export interface Car {
  id: string;
  isPlayer: boolean;
  livery: CarLivery;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angularVel: number;
  steerAngle: number;
  length: number;
  width: number;
  radius: number;
  hp: number;
  maxHp: number;
  turbo: number;
  maxTurbo: number;
  alive: boolean;
  drifting: boolean;
  driftIntensity: number;
  driftTime: number;
  isBoosting: boolean;
  boostTimer: number;
  boostCooldown: number;
  shieldTimer: number;
  hitFlash: number;
  spinTimer: number;
  braking: boolean;
  reversing: boolean;
  smokeAcc: number;
  fireAcc: number;
  lastLeftWheelX: number;
  lastLeftWheelY: number;
  lastRightWheelX: number;
  lastRightWheelY: number;
  hasPrevWheels: boolean;
  lastAttackerId: string | null;
  lastHitTime: number;
  // AI fields
  aiTargetId: string | null;
  aiThinkTimer: number;
  aiDodgeTimer: number;
  aiDodgeDir: number;
  aiStuckTimer: number;
  aiReverseTimer: number;
  aiPreferredDist: number;
  aiAggression: number;
  aiDriftBias: number;
  waveBoost: number;
  // Wreck visual
  wreckAngle: number;
  wreckFireTime: number;
  dentSeed: number;
}

export interface PowerUp {
  id: number;
  type: PowerUpType;
  x: number;
  y: number;
  radius: number;
  age: number;
  maxAge: number;
  bobOffset: number;
}

export interface TireStack {
  x: number;
  y: number;
  radius: number;
  height: number; // 1-3 stacked
  rot: number;
}

export interface HayBale {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  intact: number; // 0..1
  hitCooldown: number;
  vx: number;
  vy: number;
  angVel: number;
  homeX: number;
  homeY: number;
}

export type ParticleKind = 'dust' | 'smoke' | 'darkSmoke' | 'spark' | 'fire' | 'debris' | 'straw' | 'ring' | 'tire';

export interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  grow: number;
  life: number;
  maxLife: number;
  color: string;
  color2?: string;
  alpha: number;
  rot: number;
  vRot: number;
  drag: number;
}

export interface Popup {
  text: string;
  subtext?: string;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  scale: number;
}
