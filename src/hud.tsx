import React, { useEffect, useRef, useState } from 'react';
import { LogOut, RotateCcw, Smartphone, Volume2, VolumeX, Sparkles } from 'lucide-react';
import { ELEMENTS } from './elements';
import { AbilitySlotKey, HUDState, QualitySetting } from './types';

interface ArenaHUDProps {
  hud: HUDState;
  quality: QualitySetting;
  muted: boolean;
  onToggleQuality: () => void;
  onToggleMute: () => void;
  onTriggerAbility: (slot: AbilitySlotKey) => void;
  onTriggerJump: () => void;
  onTouchFly: (held: boolean) => void;
  onTouchMove: (mx: number, mz: number) => void;
  onTouchLook: (dx: number, dy: number) => void;
  onRematch: () => void;
  onExitToMenu: () => void;
}

const SLOTS: AbilitySlotKey[] = ['LMB', 'SHIFT', 'E', 'Q', 'R', 'TAB'];

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const ArenaHUD: React.FC<ArenaHUDProps> = ({
  hud,
  quality,
  muted,
  onToggleQuality,
  onToggleMute,
  onTriggerAbility,
  onTriggerJump,
  onTouchFly,
  onTouchMove,
  onTouchLook,
  onRematch,
  onExitToMenu,
}) => {
  const [touchMode, setTouchMode] = useState(false);
  const [stickOffset, setStickOffset] = useState({ x: 0, y: 0 });
  const stickTouchId = useRef<number | null>(null);
  const stickOrigin = useRef({ x: 0, y: 0 });
  const lookTouchId = useRef<number | null>(null);
  const lookPrev = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const hasTouch =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 900;
    setTouchMode(hasTouch);
  }, []);

  const local = hud.localFighter;
  const localCfg = local ? ELEMENTS[local.element] : null;
  const meterPct = local ? Math.round(local.specialMeter) : 0;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {/* 1. Floating 3D-Projected Overhead Fighter Bars & Names */}
      {hud.fighters.map((f) => {
        if (!f.visibleOnScreen) return null;
        const cfg = ELEMENTS[f.element];
        const hpPct = Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100));
        return (
          <div
            key={f.id}
            style={{
              left: `${f.screenX}px`,
              top: `${f.screenY}px`,
              transform: 'translate(-50%, -100%)',
            }}
            className="absolute flex flex-col items-center gap-1"
          >
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/70 border border-white/15">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: cfg.primaryColor }}
              />
              <span className="font-display text-[11px] font-bold tracking-wider text-white whitespace-nowrap">
                {f.name}
              </span>
              {f.isTethered && (
                <span className="text-[10px] font-bold text-red-400 whitespace-nowrap">
                  TETHERED
                </span>
              )}
            </div>
            <div className="h-2 w-24 overflow-hidden rounded-full border border-black/80 bg-slate-900/90">
              <div
                className="h-full transition-all duration-100"
                style={{
                  width: `${hpPct}%`,
                  backgroundColor: f.team === 0 ? '#34d399' : '#f43f5e',
                }}
              />
            </div>
          </div>
        );
      })}

      {/* 2. Floating Upward Damage Popups */}
      {hud.damagePopups.map((p) => (
        <div
          key={p.id}
          style={{
            left: `${p.screenX}px`,
            top: `${p.screenY}px`,
            color: p.color,
          }}
          className={`damage-popup absolute font-display font-bold drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] ${
            p.isClash
              ? 'text-2xl tracking-wider'
              : p.isBig
              ? 'text-3xl'
              : 'text-xl'
          }`}
        >
          {p.value}
        </div>
      ))}

      {/* 3. Top-Center Special / Blood Meter & Match Timer */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-4 rounded-xl border border-white/15 bg-[#0d1320]/90 px-4 py-2 shadow-lg">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-400">TEAM</span>
            <span className="font-mono-num text-sm font-bold text-emerald-400">
              {hud.fighters.filter((f) => f.team === 0 && f.alive).length}
            </span>
            <span className="text-slate-500">/</span>
            <span className="font-mono-num text-sm font-bold text-rose-400">
              {hud.fighters.filter((f) => f.team === 1 && f.alive).length}
            </span>
          </div>

          <div className="h-4 w-px bg-white/15" />

          <div className="font-mono-num text-sm font-bold text-white">
            {formatTime(hud.matchTimerSec)}
          </div>

          <div className="h-4 w-px bg-white/15" />

          {/* Special / Blood Meter Gauge */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold tracking-wide text-rose-300 whitespace-nowrap">
              SPECIAL METER
            </span>
            <div className="relative h-2.5 w-28 sm:w-36 overflow-hidden rounded-full bg-slate-800 border border-white/10">
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${meterPct}%`,
                  background:
                    meterPct >= 100
                      ? 'linear-gradient(90deg, #ef4444, #f59e0b)'
                      : 'linear-gradient(90deg, #991b1b, #ef4444)',
                }}
              />
            </div>
            <span className="font-mono-num text-xs font-bold text-white w-9 text-right">
              {meterPct}%
            </span>
          </div>
        </div>

        {/* Crisp Combat Callout Banners */}
        <div className="flex flex-col items-center gap-1 mt-1">
          {hud.callouts.map((c) => (
            <div
              key={c.id}
              className="callout-banner flex items-center gap-2 rounded-lg border border-white/15 bg-[#0b0f17]/90 px-4 py-1 shadow-xl"
            >
              <span
                className="font-display text-sm sm:text-base font-bold tracking-wider"
                style={{ color: c.color }}
              >
                {c.text}
              </span>
              {c.subtext && (
                <span className="text-[11px] font-medium text-slate-300">· {c.subtext}</span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 4. Top-Right Utility Controls (Quality, Mute, Touch Toggle, Exit) */}
      <div className="pointer-events-auto absolute top-3 right-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setTouchMode((v) => !v)}
          title="Toggle On-Screen Touch Controls"
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            touchMode
              ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
              : 'border-white/15 bg-[#0d1320]/90 text-slate-300 hover:text-white'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Touch</span>
        </button>

        <button
          type="button"
          onClick={onToggleQuality}
          title="Cycle Graphics Quality"
          className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0d1320]/90 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          <span className="hidden sm:inline">
            {quality === 'high' ? 'High' : quality === 'medium' ? 'Medium' : 'Battery Saver'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label="Toggle Mute"
          className="rounded-lg border border-white/15 bg-[#0d1320]/90 p-1.5 text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onExitToMenu}
          className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0d1320]/90 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-rose-950/80 hover:border-rose-400/40 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Menu</span>
        </button>
      </div>

      {/* 5. Bottom-Left Local Fighter Vitals (Health & Stamina) */}
      {local && localCfg && (
        <div className="absolute bottom-4 left-4 flex flex-col gap-1.5 rounded-xl border border-white/15 bg-[#0d1320]/90 px-4 py-3 shadow-lg min-w-[210px]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-bold tracking-wide text-white">
                {local.name}
              </span>
              {local.isFlying && (
                <span className="rounded bg-sky-500/20 border border-sky-400/40 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-sky-300">
                  FLYING
                </span>
              )}
            </div>
            <span
              className="text-xs font-bold tracking-wide"
              style={{ color: localCfg.primaryColor }}
            >
              {localCfg.name}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-400 transition-all duration-100"
                style={{ width: `${Math.max(0, (local.hp / local.maxHp) * 100)}%` }}
              />
            </div>
            <span className="font-mono-num text-xs font-bold text-white w-12 text-right">
              {local.hp}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-amber-400 transition-all duration-75"
                style={{ width: `${Math.max(0, (local.stamina / local.maxStamina) * 100)}%` }}
              />
            </div>
            <span className="font-mono-num text-[10px] text-slate-400 w-12 text-right">
              STA {Math.round(local.stamina)}
            </span>
          </div>
          {local.isTethered && (
            <div className="mt-0.5 text-[11px] font-bold text-rose-400">
              TETHERED — Press SHIFT or TAB to Break Free!
            </div>
          )}
        </div>
      )}

      {/* 6. Bottom-Right Radial Ability Cooldown Slots */}
      {local && localCfg && (
        <div className="pointer-events-auto absolute bottom-4 right-4 flex flex-wrap items-end justify-end gap-2.5 max-w-[440px]">
          {SLOTS.map((slot) => {
            const ab = slot === 'TAB' ? localCfg.tabFollowup : localCfg.abilities[slot];
            const cd = local.cooldowns[slot] || 0;
            const maxCd = local.maxCooldowns[slot] || 1;
            const pct = cd > 0 ? Math.min(1, cd / maxCd) : 0;
            const meterBlocked = ab.meterCost > 0 && local.specialMeter < ab.meterCost;
            const tabHighlight = slot === 'TAB' && local.tabReadyLabel !== null;
            const label = slot === 'TAB' && local.tabReadyLabel ? local.tabReadyLabel : ab.name;

            const radius = 25;
            const circ = 2 * Math.PI * radius;
            const dashOffset = circ * (1 - pct);

            return (
              <button
                key={slot}
                type="button"
                onClick={() => onTriggerAbility(slot)}
                className={`group relative flex flex-col items-center cursor-pointer transition-transform active:scale-95 ${
                  meterBlocked ? 'opacity-50' : 'opacity-100'
                }`}
              >
                <div
                  className={`relative flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full border-2 bg-[#0b0f17]/95 shadow-lg ${
                    tabHighlight
                      ? 'border-amber-400'
                      : cd > 0
                      ? 'border-slate-700'
                      : 'border-white/25 group-hover:border-white/60'
                  }`}
                >
                  <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 60 60">
                    <circle
                      cx="30"
                      cy="30"
                      r={radius}
                      fill="none"
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="3.5"
                    />
                    {cd > 0 && (
                      <circle
                        cx="30"
                        cy="30"
                        r={radius}
                        fill="none"
                        stroke={localCfg.primaryColor}
                        strokeWidth="3.5"
                        strokeDasharray={circ}
                        strokeDashoffset={dashOffset}
                      />
                    )}
                  </svg>

                  <div className="flex flex-col items-center leading-none">
                    <span className="font-mono-num text-[11px] font-bold text-white">
                      {cd > 0 ? cd.toFixed(1) : slot}
                    </span>
                    {ab.damage > 0 && (
                      <span
                        className="font-mono-num text-[10px] font-semibold mt-0.5"
                        style={{ color: localCfg.primaryColor }}
                      >
                        {ab.damage}
                      </span>
                    )}
                  </div>
                </div>
                <span className="mt-1 max-w-[72px] truncate rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-slate-200">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* 7. Responsive On-Screen Touch Controls (Virtual Stick + Look Drag + Jump) */}
      {touchMode && !hud.result && (
        <>
          {/* Left Virtual Movement Joystick */}
          <div
            className="pointer-events-auto absolute bottom-28 left-5 flex h-28 w-28 items-center justify-center rounded-full border-2 border-white/20 bg-black/45"
            onTouchStart={(e) => {
              const t = e.changedTouches[0];
              stickTouchId.current = t.identifier;
              const rect = e.currentTarget.getBoundingClientRect();
              stickOrigin.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
            }}
            onTouchMove={(e) => {
              for (let i = 0; i < e.changedTouches.length; i++) {
                const t = e.changedTouches[i];
                if (t.identifier === stickTouchId.current) {
                  const dx = t.clientX - stickOrigin.current.x;
                  const dy = t.clientY - stickOrigin.current.y;
                  const maxR = 42;
                  const dist = Math.hypot(dx, dy);
                  const clamped = dist > maxR ? maxR / dist : 1;
                  const nx = dx * clamped;
                  const ny = dy * clamped;
                  setStickOffset({ x: nx, y: ny });
                  onTouchMove(nx / maxR, ny / maxR);
                }
              }
            }}
            onTouchEnd={() => {
              stickTouchId.current = null;
              setStickOffset({ x: 0, y: 0 });
              onTouchMove(0, 0);
            }}
          >
            <div
              style={{ transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)` }}
              className="h-11 w-11 rounded-full border border-white/50 bg-white/30"
            />
          </div>

          {/* Right Aim-Look Zone + Jump Button */}
          <div
            className="pointer-events-auto absolute right-4 top-20 bottom-32 w-44"
            onTouchStart={(e) => {
              const t = e.changedTouches[0];
              lookTouchId.current = t.identifier;
              lookPrev.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchMove={(e) => {
              for (let i = 0; i < e.changedTouches.length; i++) {
                const t = e.changedTouches[i];
                if (t.identifier === lookTouchId.current) {
                  onTouchLook(t.clientX - lookPrev.current.x, t.clientY - lookPrev.current.y);
                  lookPrev.current = { x: t.clientX, y: t.clientY };
                }
              }
            }}
            onTouchEnd={() => {
              lookTouchId.current = null;
            }}
          />

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onTriggerJump();
              onTouchFly(true);
            }}
            onPointerUp={() => onTouchFly(false)}
            onPointerCancel={() => onTouchFly(false)}
            onPointerLeave={() => onTouchFly(false)}
            className={`pointer-events-auto absolute bottom-28 right-6 flex h-12 w-24 items-center justify-center rounded-xl border text-xs font-bold transition-colors active:scale-95 select-none ${
              local?.isFlying
                ? 'border-sky-400 bg-sky-500/30 text-sky-200'
                : 'border-white/25 bg-[#0d1320]/90 text-white'
            }`}
          >
            JUMP / FLY
          </button>
        </>
      )}

      {/* 8. Countdown Overlay (3 - 2 - 1 - FIGHT) */}
      {hud.countdownText && (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
          <div className="font-display text-6xl sm:text-8xl font-bold tracking-widest text-amber-300 drop-shadow-[0_4px_24px_rgba(0,0,0,0.9)]">
            {hud.countdownText}
          </div>
        </div>
      )}

      {/* 9. Victory / Defeat Match End Overlay */}
      {hud.result && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-7 text-center shadow-2xl">
            <p className="text-xs font-semibold tracking-widest text-slate-400">
              MATCH COMPLETE · {formatTime(hud.result.durationSec)}
            </p>
            <h2
              className={`mt-2 font-display text-5xl font-bold tracking-wider ${
                hud.result.localWon ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {hud.result.localWon ? 'VICTORY' : 'DEFEAT'}
            </h2>
            <p className="mt-2 text-xs text-slate-300">
              Deciding Strike: <strong className="text-amber-300">{hud.result.koFinishMove}</strong>
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-900/90 p-4">
              <div>
                <div className="text-[11px] text-slate-400">Damage Dealt</div>
                <div className="font-mono-num text-2xl font-bold text-white">
                  {hud.result.damageDealt}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Elemental Clashes</div>
                <div className="font-mono-num text-2xl font-bold text-amber-300">
                  {hud.result.clashesTriggered}
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onRematch}
                className="flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3 text-sm font-bold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                REMATCH
              </button>
              <button
                type="button"
                onClick={onExitToMenu}
                className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-6 py-3 text-sm font-semibold text-white hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                MENU
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
