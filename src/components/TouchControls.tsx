import React, { useCallback, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import type { InputState } from '../game/types';

interface TouchControlsProps {
  turbo: number;
  maxTurbo: number;
  isBoosting: boolean;
  onInput: (partial: Partial<InputState>) => void;
  onBoostTap: () => void;
  onUnlockAudio: () => void;
}

export function TouchControls({
  turbo,
  maxTurbo,
  isBoosting,
  onInput,
  onBoostTap,
  onUnlockAudio,
}: TouchControlsProps) {
  const steerPointerId = useRef<number | null>(null);
  const steerPadRef = useRef<HTMLDivElement | null>(null);

  const [steerVisual, setSteerVisual] = useState(0); // -1..1
  const [gasActive, setGasActive] = useState(false);
  const [brakeActive, setBrakeActive] = useState(false);
  const [boostActive, setBoostActive] = useState(false);

  const applySteerFromClientX = useCallback(
    (clientX: number) => {
      const el = steerPadRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const rel = ((clientX - rect.left) / rect.width) * 2 - 1; // -1..1
      // Generous deadzone in center, snappy full lock by 72% reach
      const clamped = Math.max(-1, Math.min(1, rel * 1.45));
      const finalVal = Math.abs(clamped) < 0.14 ? 0 : clamped;
      setSteerVisual(finalVal);
      onInput({
        useAnalogSteer: true,
        steerAnalog: finalVal,
        left: finalVal < -0.2,
        right: finalVal > 0.2,
      });
    },
    [onInput]
  );

  const handleSteerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onUnlockAudio();
    if (steerPointerId.current !== null) return;
    steerPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    applySteerFromClientX(e.clientX);
  };

  const handleSteerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (steerPointerId.current !== e.pointerId) return;
    e.preventDefault();
    applySteerFromClientX(e.clientX);
  };

  const handleSteerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (steerPointerId.current !== e.pointerId) return;
    steerPointerId.current = null;
    setSteerVisual(0);
    onInput({ useAnalogSteer: false, steerAnalog: 0, left: false, right: false });
  };

  const handleGasDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onUnlockAudio();
    e.currentTarget.setPointerCapture(e.pointerId);
    setGasActive(true);
    onInput({ gas: true });
  };

  const handleGasUp = () => {
    setGasActive(false);
    onInput({ gas: false });
  };

  const handleBrakeDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onUnlockAudio();
    e.currentTarget.setPointerCapture(e.pointerId);
    setBrakeActive(true);
    onInput({ brake: true });
  };

  const handleBrakeUp = () => {
    setBrakeActive(false);
    onInput({ brake: false });
  };

  const handleBoostDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onUnlockAudio();
    e.currentTarget.setPointerCapture(e.pointerId);
    setBoostActive(true);
    onBoostTap();
    onInput({ boost: true });
  };

  const handleBoostUp = () => {
    setBoostActive(false);
    onInput({ boost: false });
  };

  const turboPct = Math.max(0, Math.min(1, turbo / maxTurbo));
  const boostReady = turbo >= 24;
  const ringR = 30;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = ringCirc * (1 - turboPct);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-4 sm:px-6"
      style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}
    >
      {/* Left thumb zone: Continuous slide-steering pad */}
      <div
        ref={steerPadRef}
        onPointerDown={handleSteerDown}
        onPointerMove={handleSteerMove}
        onPointerUp={handleSteerUp}
        onPointerCancel={handleSteerUp}
        className="pointer-events-auto relative flex h-[76px] w-[166px] sm:h-[82px] sm:w-[192px] [@media(max-height:500px)]:h-[64px] [@media(max-height:500px)]:w-[162px] items-center justify-between overflow-hidden rounded-2xl border border-[#8a7052]/60 bg-[#1e1711]/70 backdrop-blur-[2px] shadow-[0_6px_18px_rgba(0,0,0,0.42)]"
        style={{ touchAction: 'none' }}
        aria-label="Steering pad"
      >
        {/* Subtle tactile thumb knob */}
        <div
          className="pointer-events-none absolute top-1/2 left-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#d4c2a3]/30 bg-[#3a2d21]/55"
          style={{
            transform: `translate(calc(-50% + ${steerVisual * 44}px), -50%)`,
          }}
        />
        <div
          className={`flex h-full w-1/2 items-center justify-center transition-colors ${
            steerVisual < -0.18 ? 'bg-[#d97828]/35 text-[#f7e7c8]' : 'text-[#e8d9c0]/80'
          }`}
        >
          <ChevronLeft className="h-9 w-9" strokeWidth={2.6} />
        </div>
        <div className="h-10 w-px bg-[#8a7052]/40" />
        <div
          className={`flex h-full w-1/2 items-center justify-center transition-colors ${
            steerVisual > 0.18 ? 'bg-[#d97828]/35 text-[#f7e7c8]' : 'text-[#e8d9c0]/80'
          }`}
        >
          <ChevronRight className="h-9 w-9" strokeWidth={2.6} />
        </div>
      </div>

      {/* Right thumb zone: Boost ring above, Brake/Drift + Gas pedals below */}
      <div className="pointer-events-auto flex flex-col items-end gap-2.5 [@media(max-height:500px)]:gap-1.5">
        {/* Turbo Ram button with radial charge indicator */}
        <button
          type="button"
          data-active={boostActive}
          onPointerDown={handleBoostDown}
          onPointerUp={handleBoostUp}
          onPointerCancel={handleBoostUp}
          className={`touch-btn relative flex h-[70px] w-[70px] [@media(max-height:500px)]:h-[58px] [@media(max-height:500px)]:w-[58px] items-center justify-center rounded-full border-2 shadow-[0_6px_18px_rgba(0,0,0,0.45)] ${
            isBoosting
              ? 'border-[#ffbd52] bg-[#b8431b]/92 text-[#fff4d8]'
              : boostReady
              ? 'border-[#d9842b]/85 bg-[#291d14]/82 text-[#f6c465]'
              : 'border-[#6d5944]/60 bg-[#1e1711]/68 text-[#a89882]'
          }`}
          aria-label="Turbo Ram Boost"
        >
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            viewBox="0 0 70 70"
          >
            <circle
              cx="35"
              cy="35"
              r={ringR}
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="4"
            />
            <circle
              cx="35"
              cy="35"
              r={ringR}
              fill="none"
              stroke={isBoosting ? '#ffe285' : boostReady ? '#e88b2e' : '#85705a'}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={ringCirc}
              strokeDashoffset={ringOffset}
            />
          </svg>
          <div className="flex flex-col items-center leading-none">
            <Flame className="h-5 w-5 [@media(max-height:500px)]:h-4 [@media(max-height:500px)]:w-4" strokeWidth={2.4} />
            <span className="font-display mt-0.5 text-[15px] [@media(max-height:500px)]:text-[13px] font-black tracking-wide">
              RAM
            </span>
          </div>
        </button>

        {/* Pedals row */}
        <div className="flex items-end gap-2.5 [@media(max-height:500px)]:gap-2">
          <button
            type="button"
            data-active={brakeActive}
            onPointerDown={handleBrakeDown}
            onPointerUp={handleBrakeUp}
            onPointerCancel={handleBrakeUp}
            className={`touch-btn flex h-[62px] w-[66px] [@media(max-height:500px)]:h-[52px] [@media(max-height:500px)]:w-[58px] flex-col items-center justify-center rounded-xl border text-center shadow-[0_6px_16px_rgba(0,0,0,0.42)] ${
              brakeActive
                ? 'border-[#d6543e] bg-[#9c2f21]/88 text-[#fff0e6]'
                : 'border-[#8a7052]/60 bg-[#1e1711]/72 text-[#e8d9c0]/90'
            }`}
            aria-label="Brake and drift"
          >
            <span className="font-display text-lg [@media(max-height:500px)]:text-base font-extrabold leading-none tracking-wide">
              BRK
            </span>
            <span className="mt-0.5 text-[10px] font-semibold tracking-wider text-[#d9c8ae]/70">
              DRIFT
            </span>
          </button>

          <button
            type="button"
            data-active={gasActive}
            onPointerDown={handleGasDown}
            onPointerUp={handleGasUp}
            onPointerCancel={handleGasUp}
            className={`touch-btn flex h-[78px] w-[82px] [@media(max-height:500px)]:h-[64px] [@media(max-height:500px)]:w-[74px] flex-col items-center justify-center rounded-2xl border-2 text-center shadow-[0_6px_18px_rgba(0,0,0,0.46)] ${
              gasActive
                ? 'border-[#f0ab4a] bg-[#bf6022]/90 text-[#fff5e2]'
                : 'border-[#a68358]/75 bg-[#292017]/80 text-[#f3e6cf]'
            }`}
            aria-label="Gas pedal"
          >
            <span className="font-display text-2xl [@media(max-height:500px)]:text-xl font-black leading-none tracking-wide">
              GAS
            </span>
            <span className="mt-1 h-1 w-9 rounded-sm bg-current opacity-40" />
          </button>
        </div>
      </div>
    </div>
  );
}
