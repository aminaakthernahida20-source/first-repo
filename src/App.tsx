import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Shield, Trophy, Volume2, VolumeX, Flame } from 'lucide-react';
import { DriftWreckEngine } from './game/engine';
import type { HudSnapshot, InputState } from './game/types';
import { TouchControls } from './components/TouchControls';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  hp: 100,
  maxHp: 100,
  turbo: 55,
  maxTurbo: 100,
  shieldTime: 0,
  isBoosting: false,
  drifting: false,
  multiplier: 1,
  comboTimer: 0,
  carsRemaining: 6,
  totalEnemies: 6,
  wave: 1,
  score: 0,
  highScore: 0,
  isNewBest: false,
  kills: 0,
  maxCombo: 1,
  damageDealt: 0,
  speedMph: 0,
  muted: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<DriftWreckEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  // Detect phone/tablet/touch environment for ergonomic on-screen pedals
  useEffect(() => {
    const checkTouch = () => {
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const narrow = window.innerWidth <= 920;
      const touchPoints = navigator.maxTouchPoints > 0;
      const next = coarse || narrow || touchPoints;
      setIsTouchDevice(next);
      engineRef.current?.setTouchLayout(next);
    };
    checkTouch();
    window.addEventListener('resize', checkTouch);
    return () => window.removeEventListener('resize', checkTouch);
  }, []);

  // Initialize HTML5 Canvas game engine
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new DriftWreckEngine(canvas, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    engine.startLoop();

    const handleResize = () => engine.resize();
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Keyboard controls (WASD / Arrow keys / Spacebar / Shift / R / M)
  useEffect(() => {
    const keys = new Set<string>();

    const syncKeys = () => {
      const eng = engineRef.current;
      if (!eng) return;
      const left = keys.has('ArrowLeft') || keys.has('KeyA');
      const right = keys.has('ArrowRight') || keys.has('KeyD');
      const gas = keys.has('ArrowUp') || keys.has('KeyW');
      const brake = keys.has('ArrowDown') || keys.has('KeyS');
      const boost = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight');
      eng.setInput({
        useAnalogSteer: false,
        left,
        right,
        gas,
        brake,
        boost,
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      engineRef.current?.sound.unlock();

      if (e.code === 'KeyM' && !e.repeat) {
        engineRef.current?.toggleMute();
        return;
      }
      if (e.code === 'KeyR' && !e.repeat) {
        if (hud.phase === 'gameover' || hud.phase === 'victory') {
          engineRef.current?.startNewGame();
          return;
        }
      }
      if (e.code === 'Enter' && !e.repeat && hud.phase === 'title') {
        engineRef.current?.startNewGame();
        return;
      }

      if (
        (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') &&
        !e.repeat
      ) {
        engineRef.current?.triggerBoostTap();
      }

      keys.add(e.code);
      syncKeys();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
      syncKeys();
    };

    const onBlur = () => {
      keys.clear();
      syncKeys();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [hud.phase]);

  const handleTouchInput = useCallback((partial: Partial<InputState>) => {
    engineRef.current?.setInput(partial);
  }, []);

  const handleBoostTap = useCallback(() => {
    engineRef.current?.triggerBoostTap();
  }, []);

  const handleUnlockAudio = useCallback(() => {
    engineRef.current?.sound.unlock();
  }, []);

  const handleStart = () => {
    engineRef.current?.startNewGame();
  };

  const handleNextWave = () => {
    engineRef.current?.startNextWave();
  };

  const handleToggleMute = () => {
    engineRef.current?.toggleMute();
  };

  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const turboPct = Math.max(0, Math.min(100, (hud.turbo / hud.maxTurbo) * 100));
  const turboReady = hud.turbo >= 24;

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#2b2118] text-[#f3eadb]">
      {/* Full-viewport 60fps HTML5 game canvas */}
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        style={{ touchAction: 'none' }}
      />

      {/* Audio toggle (always accessible, 44x44 touch hitbox) */}
      <button
        type="button"
        onClick={handleToggleMute}
        aria-label={hud.muted ? 'Unmute sound' : 'Mute sound'}
        className="fixed top-2.5 right-2.5 z-40 flex h-11 w-11 items-center justify-center rounded-lg border border-[#786147]/70 bg-[#211912]/80 text-[#efe3cd] transition-colors hover:bg-[#31251b] active:scale-95"
        style={{ top: 'max(10px, env(safe-area-inset-top))' }}
      >
        {hud.muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
      </button>

      {/* ACTIVE PLAY HUD — compact rugged top bar (<= 64px on mobile) */}
      {hud.phase === 'playing' && (
        <header
          className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between gap-2 px-3 pr-14 sm:px-5 sm:pr-16"
          style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
        >
          {/* Left: HP & Turbo/Ram gauges */}
          <div className="flex flex-col gap-1.5 rounded-lg border border-[#6e5841]/65 bg-[#1e1711]/78 px-2.5 py-1.5 sm:px-3 sm:py-2 min-w-[144px] sm:min-w-[196px]">
            {/* HP bar */}
            <div className="flex items-center gap-2">
              <span className="font-display w-9 text-xs font-bold tracking-wider text-[#d9c7ab]">
                HP
              </span>
              <div className="relative h-2.5 flex-1 overflow-hidden rounded-[2px] bg-[#140f0b] ring-1 ring-[#574534]">
                <div
                  className={`h-full transition-all duration-100 ${
                    hpPct > 45 ? 'bg-[#d99138]' : hpPct > 22 ? 'bg-[#cf5b2d]' : 'bg-[#bf2d24]'
                  }`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
              <span className="font-display tabular-nums w-7 text-right text-sm font-extrabold leading-none text-[#f4ead9]">
                {hud.hp}
              </span>
            </div>

            {/* Turbo / Ram bar */}
            <div className="flex items-center gap-2">
              <span className="font-display flex w-9 items-center gap-0.5 text-xs font-bold tracking-wider text-[#e8a84b]">
                <Flame className="h-3 w-3 shrink-0" />
                RAM
              </span>
              <div className="relative h-2.5 flex-1 overflow-hidden rounded-[2px] bg-[#140f0b] ring-1 ring-[#574534]">
                <div
                  className={`h-full transition-all duration-75 ${
                    hud.isBoosting
                      ? 'bg-[#ffe07d]'
                      : turboReady
                      ? 'bg-[#e87f24]'
                      : 'bg-[#6b5946]'
                  }`}
                  style={{ width: `${turboPct}%` }}
                />
                {/* Ready threshold tick */}
                <div className="absolute inset-y-0 left-[24%] w-px bg-[#f4ead9]/45" />
              </div>
              <span className="font-display tabular-nums w-7 text-right text-sm font-extrabold leading-none text-[#f0ba60]">
                {hud.turbo}
              </span>
            </div>

            {hud.shieldTime > 0 && (
              <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-[#e8c35f]">
                <Shield className="h-3 w-3" />
                <span>ARMOR {hud.shieldTime.toFixed(1)}s</span>
              </div>
            )}
          </div>

          {/* Right: Wave, Cars Left, Combo & Score */}
          <div className="flex flex-col items-end gap-1 rounded-lg border border-[#6e5841]/65 bg-[#1e1711]/78 px-2.5 py-1.5 sm:px-3.5 sm:py-2">
            <div className="flex items-baseline gap-2.5 sm:gap-4">
              <div className="text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#cbb799]">
                  Left
                </div>
                <div className="font-display tabular-nums text-xl sm:text-2xl font-black leading-none text-[#f4ead9]">
                  {hud.carsRemaining}
                </div>
              </div>
              <div className="h-6 w-px bg-[#5c4936]/70" />
              <div className="hidden sm:block text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#cbb799]">
                  Wave
                </div>
                <div className="font-display tabular-nums text-2xl font-black leading-none text-[#e8b458]">
                  {hud.wave}
                </div>
              </div>
              <div className="hidden sm:block h-6 w-px bg-[#5c4936]/70" />
              <div className="text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#cbb799]">
                  Score
                </div>
                <div className="font-display tabular-nums text-xl sm:text-2xl font-black leading-none text-[#f4ead9]">
                  {hud.score.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Drift multiplier indicator with smooth decay bar */}
            {hud.multiplier > 1 && (
              <div className="flex items-center gap-2 pt-0.5">
                <span className="font-display text-sm font-black tracking-wide text-[#f2be4c]">
                  DRIFT x{hud.multiplier}
                </span>
                <div className="h-1.5 w-14 overflow-hidden rounded-[1px] bg-[#140f0b]">
                  <div
                    className="h-full bg-[#e8a135]"
                    style={{ width: `${Math.max(0, Math.min(100, hud.comboTimer * 100))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </header>
      )}

      {/* Subtle desktop key legend when playing without touch */}
      {hud.phase === 'playing' && !isTouchDevice && (
        <div className="pointer-events-none fixed bottom-3 left-1/2 z-20 -translate-x-1/2 text-xs font-semibold tracking-wide text-[#efe2cb]/75 drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
          WASD / Arrows Drive &middot; Space Boost Ram &middot; Down Brake Drift
        </div>
      )}

      {/* ERGONOMIC MOBILE / TOUCH CONTROLS */}
      {hud.phase === 'playing' && isTouchDevice && (
        <TouchControls
          turbo={hud.turbo}
          maxTurbo={hud.maxTurbo}
          isBoosting={hud.isBoosting}
          onInput={handleTouchInput}
          onBoostTap={handleBoostTap}
          onUnlockAudio={handleUnlockAudio}
        />
      )}

      {/* TITLE OVERLAY over live AI demolition battle */}
      {hud.phase === 'title' && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-gradient-to-b from-[#21170e]/50 via-[#1d140c]/42 to-[#1c130b]/72 px-6 text-center">
          <div className="flex max-w-xl flex-col items-center">
            <h1 className="font-display text-[clamp(3.6rem,11vw,6.8rem)] font-black leading-[0.86] tracking-[0.02em] text-[#f5ebd9] drop-shadow-[0_6px_18px_rgba(0,0,0,0.75)]">
              DRIFT <span className="text-[#e2832e]">&amp;</span> WRECK
            </h1>
            <p className="mt-3 text-sm sm:text-base font-semibold tracking-[0.16em] uppercase text-[#e7d6ba] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]">
              Dirt Arena Demolition Derby
            </p>

            <button
              type="button"
              onClick={handleStart}
              className="mt-7 min-h-[54px] min-w-[210px] rounded-lg border-2 border-[#f2be68] bg-[#c45620] px-10 py-3 font-display text-3xl font-black tracking-[0.08em] text-[#fff6e5] shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition-transform hover:bg-[#d66227] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be68]"
            >
              PLAY
            </button>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-sm font-semibold text-[#e6d6bc]/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
              <span className="tabular-nums">
                Best {hud.highScore.toLocaleString()}
              </span>
              <span aria-hidden="true">&middot;</span>
              <span>Side/Rear Hits 2x</span>
              <span aria-hidden="true">&middot;</span>
              <span>{isTouchDevice ? 'Slide Steering + Touch Pedals' : 'WASD / Arrows · Space Ram'}</span>
            </div>
          </div>
        </div>
      )}

      {/* VICTORY / GAME OVER OVERLAY */}
      {(hud.phase === 'gameover' || hud.phase === 'victory') && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#18110b]/68 px-5 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-xl border border-[#8a6f50]/75 bg-[#241b14]/94 px-6 py-6 text-center shadow-[0_18px_48px_rgba(0,0,0,0.65)]">
            <h2
              className={`font-display text-5xl font-black leading-none tracking-wide ${
                hud.phase === 'victory' ? 'text-[#f0bc54]' : 'text-[#e0563a]'
              }`}
            >
              {hud.phase === 'victory' ? 'ARENA CLEARED' : 'WRECKED'}
            </h2>
            <p className="mt-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#cbb697]">
              Wave {hud.wave}
              {hud.isNewBest && (
                <>
                  {' '}
                  &middot; <span className="text-[#f0bc54]">New High Score</span>
                </>
              )}
            </p>

            <div className="mt-5 grid grid-cols-2 gap-y-3 border-y border-[#5c4835]/70 py-4 text-center">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#bda98c]">
                  Score
                </div>
                <div className="font-display tabular-nums text-3xl font-black leading-tight text-[#f5ebd9]">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#bda98c]">
                  Best
                </div>
                <div className="font-display tabular-nums flex items-center justify-center gap-1 text-3xl font-black leading-tight text-[#e8b458]">
                  <Trophy className="h-5 w-5" />
                  {hud.highScore.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#bda98c]">
                  Wrecks
                </div>
                <div className="font-display tabular-nums text-2xl font-bold leading-tight text-[#efe3cd]">
                  {hud.kills}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#bda98c]">
                  Max Drift
                </div>
                <div className="font-display tabular-nums text-2xl font-bold leading-tight text-[#efe3cd]">
                  x{hud.maxCombo}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              {hud.phase === 'victory' && (
                <button
                  type="button"
                  onClick={handleNextWave}
                  className="flex min-h-[48px] flex-1 items-center justify-center rounded-lg border-2 border-[#f2be68] bg-[#c45620] px-5 font-display text-2xl font-black tracking-wide text-[#fff6e5] transition-transform hover:bg-[#d66227] active:scale-95"
                >
                  NEXT WAVE
                </button>
              )}
              <button
                type="button"
                onClick={handleStart}
                className={`flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg border px-5 font-display text-2xl font-black tracking-wide transition-transform active:scale-95 ${
                  hud.phase === 'victory'
                    ? 'border-[#8a6f50] bg-[#36291e] text-[#f3e6cf] hover:bg-[#443426]'
                    : 'border-2 border-[#f2be68] bg-[#c45620] text-[#fff6e5] hover:bg-[#d66227]'
                }`}
              >
                <RotateCcw className="h-5 w-5" />
                PLAY AGAIN
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
