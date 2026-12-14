import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  LogOut,
  Move,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ELEMENTS } from './elements';
import {
  AbilitySlotKey,
  CustomHUDLayout,
  HUDState,
  HUDWidgetConfig,
  HUDWidgetId,
  QualitySetting,
} from './types';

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
  onChangeSensitivity: (val: number) => void;
  onRematch: () => void;
  onExitToMenu: () => void;
}

const SLOTS: AbilitySlotKey[] = ['LMB', 'SHIFT', 'E', 'Q', 'R', 'TAB'];
const HUD_STORAGE_KEY = 'elemental_arena_hud_layout_v1';

const WIDGET_LABELS: Record<HUDWidgetId, string> = {
  joystick: 'Joystick',
  attacks: 'Attacks',
  jumpFly: 'Jump / Fly',
  vitals: 'Player Info',
  topBar: 'Match Bar',
};

export function createPresetLayout(preset: 'mobile' | 'desktop'): CustomHUDLayout {
  if (preset === 'mobile') {
    return {
      widgets: {
        topBar: { xPct: 40, yPct: 6, scale: 0.72, opacity: 0.92, visible: true },
        vitals: { xPct: 16, yPct: 16, scale: 0.7, opacity: 0.88, visible: true },
        joystick: { xPct: 13, yPct: 77, scale: 0.82, opacity: 0.9, visible: true },
        attacks: { xPct: 84, yPct: 75, scale: 0.78, opacity: 0.94, visible: true },
        jumpFly: { xPct: 91, yPct: 46, scale: 0.78, opacity: 0.92, visible: true },
      },
      nameplateScale: 0.7,
      showSelfNameplate: false,
      attackArcLayout: 'arc',
      cameraSensitivity: 1.35,
    };
  }
  return {
    widgets: {
      topBar: { xPct: 50, yPct: 5.5, scale: 0.95, opacity: 0.95, visible: true },
      vitals: { xPct: 12, yPct: 88, scale: 0.92, opacity: 0.94, visible: true },
      joystick: { xPct: 12, yPct: 72, scale: 0.92, opacity: 0.9, visible: true },
      attacks: { xPct: 84, yPct: 84, scale: 0.92, opacity: 0.96, visible: true },
      jumpFly: { xPct: 91, yPct: 58, scale: 0.9, opacity: 0.92, visible: true },
    },
    nameplateScale: 0.88,
    showSelfNameplate: false,
    attackArcLayout: 'grid',
    cameraSensitivity: 1.0,
  };
}

function loadSavedHUDLayout(isMobile: boolean): CustomHUDLayout {
  const fallback = createPresetLayout(isMobile ? 'mobile' : 'desktop');
  try {
    const raw = localStorage.getItem(HUD_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CustomHUDLayout>;
    if (!parsed || !parsed.widgets) return fallback;
    return {
      widgets: {
        topBar: { ...fallback.widgets.topBar, ...parsed.widgets.topBar },
        vitals: { ...fallback.widgets.vitals, ...parsed.widgets.vitals },
        joystick: { ...fallback.widgets.joystick, ...parsed.widgets.joystick },
        attacks: { ...fallback.widgets.attacks, ...parsed.widgets.attacks },
        jumpFly: { ...fallback.widgets.jumpFly, ...parsed.widgets.jumpFly },
      },
      nameplateScale: typeof parsed.nameplateScale === 'number' ? parsed.nameplateScale : fallback.nameplateScale,
      showSelfNameplate:
        typeof parsed.showSelfNameplate === 'boolean' ? parsed.showSelfNameplate : fallback.showSelfNameplate,
      attackArcLayout: parsed.attackArcLayout === 'grid' || parsed.attackArcLayout === 'arc'
        ? parsed.attackArcLayout
        : fallback.attackArcLayout,
      cameraSensitivity:
        typeof parsed.cameraSensitivity === 'number' ? parsed.cameraSensitivity : fallback.cameraSensitivity,
    };
  } catch {
    return fallback;
  }
}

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
  onChangeSensitivity,
  onRematch,
  onExitToMenu,
}) => {
  const isInitialMobile =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 900);

  const [touchMode, setTouchMode] = useState(isInitialMobile);
  const [editingHud, setEditingHud] = useState(false);
  const [selectedWidget, setSelectedWidget] = useState<HUDWidgetId | 'names'>('attacks');
  const [layout, setLayout] = useState<CustomHUDLayout>(() => loadSavedHUDLayout(isInitialMobile));
  const [stickOffset, setStickOffset] = useState({ x: 0, y: 0 });
  const sensitivityCbRef = useRef(onChangeSensitivity);
  sensitivityCbRef.current = onChangeSensitivity;

  // Multi-touch independent identifiers so Move + Look + Jump + Attack work simultaneously
  const stickTouchId = useRef<number | null>(null);
  const stickOrigin = useRef({ x: 0, y: 0 });
  const lookTouchId = useRef<number | null>(null);
  const lookPrev = useRef({ x: 0, y: 0 });
  const flyTouchId = useRef<number | null>(null);

  // Dragging state for HUD customizer
  const dragRef = useRef<{
    widget: HUDWidgetId;
    startClientX: number;
    startClientY: number;
    startXPct: number;
    startYPct: number;
  } | null>(null);

  useEffect(() => {
    const hasTouch =
      'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 900;
    setTouchMode(hasTouch);
  }, []);

  useEffect(() => {
    sensitivityCbRef.current(layout.cameraSensitivity);
  }, [layout.cameraSensitivity]);

  useEffect(() => {
    try {
      localStorage.setItem(HUD_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // ignore storage quota errors
    }
  }, [layout]);

  const updateWidget = (id: HUDWidgetId, patch: Partial<HUDWidgetConfig>) => {
    setLayout((prev) => ({
      ...prev,
      widgets: {
        ...prev.widgets,
        [id]: { ...prev.widgets[id], ...patch },
      },
    }));
  };

  const beginDragWidget = (id: HUDWidgetId, e: React.PointerEvent) => {
    if (!editingHud) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedWidget(id);
    const w = layout.widgets[id];
    dragRef.current = {
      widget: id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXPct: w.xPct,
      startYPct: w.yPct,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDragWidget = (e: React.PointerEvent) => {
    if (!editingHud || !dragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const dxPct = ((e.clientX - dragRef.current.startClientX) / vw) * 100;
    const dyPct = ((e.clientY - dragRef.current.startClientY) / vh) * 100;
    updateWidget(dragRef.current.widget, {
      xPct: Math.max(4, Math.min(96, dragRef.current.startXPct + dxPct)),
      yPct: Math.max(4, Math.min(96, dragRef.current.startYPct + dyPct)),
    });
  };

  const endDragWidget = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
  };

  const local = hud.localFighter;
  const localCfg = local ? ELEMENTS[local.element] : null;
  const meterPct = local ? Math.round(local.specialMeter) : 0;

  const wTop = layout.widgets.topBar;
  const wVitals = layout.widgets.vitals;
  const wJoy = layout.widgets.joystick;
  const wAtk = layout.widgets.attacks;
  const wJump = layout.widgets.jumpFly;

  const renderAbilityButton = (slot: AbilitySlotKey, sizeClass = 'h-12 w-12 sm:h-14 sm:w-14', hideLabel = false) => {
    if (!local || !localCfg) return null;
    const ab = slot === 'TAB' ? localCfg.tabFollowup : localCfg.abilities[slot];
    const cd = local.cooldowns[slot] || 0;
    const maxCd = local.maxCooldowns[slot] || 1;
    const pct = cd > 0 ? Math.min(1, cd / maxCd) : 0;
    const meterBlocked = ab.meterCost > 0 && local.specialMeter < ab.meterCost;
    const tabHighlight = slot === 'TAB' && local.tabReadyLabel !== null;
    const label = slot === 'TAB' && local.tabReadyLabel ? local.tabReadyLabel : ab.name;
    const shortSlot = slot === 'LMB' ? 'ATK' : slot === 'SHIFT' ? 'DASH' : slot;

    const radius = 25;
    const circ = 2 * Math.PI * radius;
    const dashOffset = circ * (1 - pct);

    return (
      <button
        key={slot}
        type="button"
        onTouchStart={(e) => {
          if (editingHud) return;
          e.preventDefault();
          e.stopPropagation();
          onTriggerAbility(slot);
        }}
        onMouseDown={(e) => {
          if (editingHud) return;
          e.stopPropagation();
          onTriggerAbility(slot);
        }}
        className={`group relative flex flex-col items-center touch-none select-none cursor-pointer transition-transform active:scale-90 ${
          meterBlocked ? 'opacity-45' : 'opacity-100'
        }`}
      >
        <div
          className={`relative flex ${sizeClass} items-center justify-center rounded-full border-2 bg-[#0b0f17]/90 shadow-lg ${
            tabHighlight
              ? 'border-amber-400'
              : slot === 'SHIFT'
              ? 'border-sky-400/60'
              : cd > 0
              ? 'border-slate-700'
              : 'border-white/30 group-hover:border-white/65'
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
            <span className="font-mono-num text-[10px] font-bold text-white">
              {cd > 0 ? cd.toFixed(1) : shortSlot}
            </span>
            {ab.damage > 0 && (
              <span
                className="font-mono-num text-[9px] font-semibold mt-0.5"
                style={{ color: localCfg.primaryColor }}
              >
                {ab.damage}
              </span>
            )}
          </div>
        </div>
        {!hideLabel && (
          <span className="mt-0.5 max-w-[58px] truncate rounded bg-black/70 px-1 py-0.5 text-[9px] font-medium text-slate-200">
            {label}
          </span>
        )}
      </button>
    );
  };

  // Arc coordinates around bottom-right thumb anchor
  const arcCoords: Record<AbilitySlotKey, { x: number; y: number; size: string }> = {
    LMB: { x: 0, y: 0, size: 'h-16 w-16' },
    SHIFT: { x: -86, y: 12, size: 'h-12 w-12' },
    E: { x: -82, y: -48, size: 'h-12 w-12' },
    Q: { x: -42, y: -90, size: 'h-12 w-12' },
    R: { x: 18, y: -96, size: 'h-13 w-13' },
    TAB: { x: -136, y: -12, size: 'h-11 w-11' },
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden touch-none select-none">
      {/* 0. Full-Screen Multi-Touch Camera Aim/Rotation Layer (anywhere not covered by buttons!) */}
      {!editingHud && !hud.result && (
        <div
          className="pointer-events-auto fixed inset-0 z-0 touch-none"
          onTouchStart={(e) => {
            if (!touchMode) setTouchMode(true);
            for (let i = 0; i < e.changedTouches.length; i++) {
              const t = e.changedTouches[i];
              if (lookTouchId.current === null) {
                lookTouchId.current = t.identifier;
                lookPrev.current = { x: t.clientX, y: t.clientY };
                break;
              }
            }
          }}
          onTouchMove={(e) => {
            if (lookTouchId.current === null) return;
            for (let i = 0; i < e.changedTouches.length; i++) {
              const t = e.changedTouches[i];
              if (t.identifier === lookTouchId.current) {
                e.preventDefault();
                const dx = t.clientX - lookPrev.current.x;
                const dy = t.clientY - lookPrev.current.y;
                onTouchLook(dx * 1.35, dy * 1.15);
                lookPrev.current = { x: t.clientX, y: t.clientY };
                break;
              }
            }
          }}
          onTouchEnd={(e) => {
            for (let i = 0; i < e.changedTouches.length; i++) {
              if (e.changedTouches[i].identifier === lookTouchId.current) {
                lookTouchId.current = null;
              }
            }
          }}
          onTouchCancel={(e) => {
            for (let i = 0; i < e.changedTouches.length; i++) {
              if (e.changedTouches[i].identifier === lookTouchId.current) {
                lookTouchId.current = null;
              }
            }
          }}
        />
      )}

      {/* 0.5 Free Fire / PUBG Dynamic Center Aim Crosshair Reticle */}
      {!editingHud && !hud.result && hud.countdownText === null && local && localCfg && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex items-center justify-center"
        >
          <div className="relative h-7 w-7 flex items-center justify-center drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            <span
              className="h-1 w-1 rounded-full bg-white"
              style={{ boxShadow: `0 0 6px ${localCfg.primaryColor}` }}
            />
            <span
              className="absolute top-0 left-1/2 -translate-x-1/2 w-[1.5px] h-1.5 rounded-full"
              style={{ backgroundColor: localCfg.primaryColor }}
            />
            <span
              className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] h-1.5 rounded-full"
              style={{ backgroundColor: localCfg.primaryColor }}
            />
            <span
              className="absolute left-0 top-1/2 -translate-y-1/2 h-[1.5px] w-1.5 rounded-full"
              style={{ backgroundColor: localCfg.primaryColor }}
            />
            <span
              className="absolute right-0 top-1/2 -translate-y-1/2 h-[1.5px] w-1.5 rounded-full"
              style={{ backgroundColor: localCfg.primaryColor }}
            />
          </div>
        </div>
      )}

      {/* 1. Floating 3D-Projected Overhead Fighter Bars & Names (scalable & optionally hidden for local player) */}
      {hud.fighters.map((f) => {
        if (!f.visibleOnScreen) return null;
        if (f.isLocal && !layout.showSelfNameplate) return null;
        const cfg = ELEMENTS[f.element];
        const hpPct = Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100));
        return (
          <div
            key={f.id}
            style={{
              left: `${f.screenX}px`,
              top: `${f.screenY}px`,
              transform: `translate(-50%, -100%) scale(${layout.nameplateScale})`,
              transformOrigin: 'bottom center',
            }}
            className="absolute z-10 flex flex-col items-center gap-0.5 pointer-events-none"
          >
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/65 border border-white/15">
              <span
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: cfg.primaryColor }}
              />
              <span className="font-display text-[10px] font-bold tracking-wider text-white whitespace-nowrap">
                {f.name}
              </span>
              {f.isTethered && (
                <span className="text-[9px] font-bold text-red-400 whitespace-nowrap">
                  TETHERED
                </span>
              )}
            </div>
            <div className="h-1.5 w-20 overflow-hidden rounded-full border border-black/80 bg-slate-900/90">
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
          className={`damage-popup absolute z-10 font-display font-bold drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] ${
            p.isClash
              ? 'text-xl sm:text-2xl tracking-wider'
              : p.isBig
              ? 'text-2xl sm:text-3xl'
              : 'text-lg sm:text-xl'
          }`}
        >
          {p.value}
        </div>
      ))}

      {/* 3. Customizable Top Match Bar & Special Meter */}
      {(wTop.visible || editingHud) && (
        <div
          onPointerDown={(e) => beginDragWidget('topBar', e)}
          onPointerMove={moveDragWidget}
          onPointerUp={endDragWidget}
          onPointerCancel={endDragWidget}
          style={{
            left: `${wTop.xPct}%`,
            top: `${wTop.yPct}%`,
            opacity: editingHud && !wTop.visible ? 0.35 : wTop.opacity,
            transform: `translate(-50%, -50%) scale(${wTop.scale})`,
          }}
          className={`absolute z-20 flex flex-col items-center gap-1 ${
            editingHud
              ? `pointer-events-auto cursor-move rounded-xl p-1 border-2 border-dashed ${
                  selectedWidget === 'topBar' ? 'border-amber-400 bg-amber-500/10' : 'border-white/40'
                }`
              : ''
          }`}
        >
          <div className="flex items-center gap-3 rounded-xl border border-white/15 bg-[#0d1320]/90 px-3 py-1.5 shadow-lg whitespace-nowrap">
            <div className="flex items-center gap-1.5">
              <span className="font-mono-num text-xs font-bold text-emerald-400">
                {hud.fighters.filter((f) => f.team === 0 && f.alive).length}
              </span>
              <span className="text-slate-500 text-xs">v</span>
              <span className="font-mono-num text-xs font-bold text-rose-400">
                {hud.fighters.filter((f) => f.team === 1 && f.alive).length}
              </span>
            </div>

            <div className="h-3.5 w-px bg-white/15" />

            <div className="font-mono-num text-xs font-bold text-white">
              {formatTime(hud.matchTimerSec)}
            </div>

            <div className="h-3.5 w-px bg-white/15" />

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-semibold tracking-wide text-rose-300">
                SPECIAL
              </span>
              <div className="relative h-2 w-20 sm:w-28 overflow-hidden rounded-full bg-slate-800 border border-white/10">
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
              <span className="font-mono-num text-[11px] font-bold text-white w-8 text-right">
                {meterPct}%
              </span>
            </div>
          </div>
          {editingHud && (
            <span className="flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
              <Move className="w-3 h-3" /> Match Bar
            </span>
          )}
        </div>
      )}

      {/* Combat Callout Banners (Fixed neatly below top edge so they never block gameplay) */}
      <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1">
        {hud.callouts.map((c) => (
          <div
            key={c.id}
            className="callout-banner flex items-center gap-2 rounded-lg border border-white/15 bg-[#0b0f17]/88 px-3 py-0.5 shadow-xl"
          >
            <span
              className="font-display text-xs sm:text-sm font-bold tracking-wider"
              style={{ color: c.color }}
            >
              {c.text}
            </span>
            {c.subtext && (
              <span className="text-[10px] font-medium text-slate-300">· {c.subtext}</span>
            )}
          </div>
        ))}
      </div>

      {/* 4. Top-Right Utility Controls (Customize HUD, Touch Toggle, Quality, Mute, Exit) */}
      <div className="pointer-events-auto absolute top-2.5 right-2.5 z-30 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setEditingHud((v) => !v)}
          title="Customize HUD Layout, Sizes & Names"
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
            editingHud
              ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
              : 'border-white/15 bg-[#0d1320]/90 text-slate-200 hover:text-white'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-amber-300" />
          <span className="hidden sm:inline">{editingHud ? 'Editing HUD' : 'HUD'}</span>
        </button>

        <button
          type="button"
          onClick={() => setTouchMode((v) => !v)}
          title="Toggle On-Screen Touch Controls"
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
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
          className="flex items-center gap-1 rounded-lg border border-white/15 bg-[#0d1320]/90 px-2 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          <span className="hidden md:inline">
            {quality === 'high' ? 'High' : quality === 'medium' ? 'Med' : 'Low'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label="Toggle Mute"
          className="rounded-lg border border-white/15 bg-[#0d1320]/90 p-1.5 text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={onExitToMenu}
          className="flex items-center gap-1 rounded-lg border border-white/15 bg-[#0d1320]/90 px-2 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-rose-950/80 hover:border-rose-400/40 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Menu</span>
        </button>
      </div>

      {/* 5. Customizable Player Info / Vitals Card */}
      {local && localCfg && (wVitals.visible || editingHud) && (
        <div
          onPointerDown={(e) => beginDragWidget('vitals', e)}
          onPointerMove={moveDragWidget}
          onPointerUp={endDragWidget}
          onPointerCancel={endDragWidget}
          style={{
            left: `${wVitals.xPct}%`,
            top: `${wVitals.yPct}%`,
            opacity: editingHud && !wVitals.visible ? 0.35 : wVitals.opacity,
            transform: `translate(-50%, -50%) scale(${wVitals.scale})`,
          }}
          className={`absolute z-20 flex flex-col gap-1 rounded-xl border border-white/15 bg-[#0d1320]/90 px-3 py-2 shadow-lg min-w-[165px] ${
            editingHud
              ? `pointer-events-auto cursor-move border-2 border-dashed ${
                  selectedWidget === 'vitals' ? 'border-amber-400' : 'border-white/40'
                }`
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-xs font-bold tracking-wide text-white">
                {local.name}
              </span>
              {local.isFlying && (
                <span className="rounded bg-sky-500/20 border border-sky-400/40 px-1 py-0.5 text-[9px] font-bold tracking-wider text-sky-300">
                  FLY
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold tracking-wide" style={{ color: localCfg.primaryColor }}>
              {localCfg.name}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-400 transition-all duration-100"
                style={{ width: `${Math.max(0, (local.hp / local.maxHp) * 100)}%` }}
              />
            </div>
            <span className="font-mono-num text-[11px] font-bold text-white w-8 text-right">
              {local.hp}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-amber-400 transition-all duration-75"
                style={{ width: `${Math.max(0, (local.stamina / local.maxStamina) * 100)}%` }}
              />
            </div>
            <span className="font-mono-num text-[9px] text-slate-400 w-8 text-right">
              {Math.round(local.stamina)}
            </span>
          </div>
          {local.isTethered && (
            <div className="text-[10px] font-bold text-rose-400">
              TETHERED — Press DASH / TAB!
            </div>
          )}
          {editingHud && (
            <span className="text-[9px] font-bold text-amber-300 text-center">Player Info</span>
          )}
        </div>
      )}

      {/* 6. Customizable Attack Buttons Cluster (Radial Thumb Arc OR Compact Grid) */}
      {local && localCfg && (wAtk.visible || editingHud) && (
        <div
          onPointerDown={(e) => beginDragWidget('attacks', e)}
          onPointerMove={moveDragWidget}
          onPointerUp={endDragWidget}
          onPointerCancel={endDragWidget}
          style={{
            left: `${wAtk.xPct}%`,
            top: `${wAtk.yPct}%`,
            opacity: editingHud && !wAtk.visible ? 0.35 : wAtk.opacity,
            transform: `translate(-50%, -50%) scale(${wAtk.scale})`,
          }}
          className={`pointer-events-auto absolute z-20 touch-none ${
            editingHud
              ? `cursor-move rounded-2xl p-2 border-2 border-dashed ${
                  selectedWidget === 'attacks' ? 'border-amber-400 bg-amber-500/10' : 'border-white/40'
                }`
              : ''
          }`}
        >
          {layout.attackArcLayout === 'arc' ? (
            <div className="relative h-44 w-52">
              {SLOTS.map((slot) => {
                const pos = arcCoords[slot];
                return (
                  <div
                    key={slot}
                    style={{
                      right: `${16 - pos.x}px`,
                      bottom: `${8 - pos.y}px`,
                    }}
                    className="absolute"
                  >
                    {renderAbilityButton(slot, pos.size, touchMode && slot !== 'LMB')}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {SLOTS.map((slot) => renderAbilityButton(slot, 'h-12 w-12 sm:h-14 sm:w-14', false))}
            </div>
          )}
          {editingHud && (
            <div className="mt-1 text-center text-[10px] font-bold text-amber-300">
              Attack Buttons
            </div>
          )}
        </div>
      )}

      {/* 7. Customizable Left Movement Virtual Joystick */}
      {(touchMode || editingHud) && !hud.result && (wJoy.visible || editingHud) && (
        <div
          onPointerDown={(e) => beginDragWidget('joystick', e)}
          onPointerMove={moveDragWidget}
          onPointerUp={endDragWidget}
          onPointerCancel={endDragWidget}
          style={{
            left: `${wJoy.xPct}%`,
            top: `${wJoy.yPct}%`,
            opacity: editingHud && !wJoy.visible ? 0.35 : wJoy.opacity,
            transform: `translate(-50%, -50%) scale(${wJoy.scale})`,
          }}
          className={`pointer-events-auto absolute z-20 touch-none ${
            editingHud
              ? `cursor-move rounded-full p-1.5 border-2 border-dashed ${
                  selectedWidget === 'joystick' ? 'border-amber-400 bg-amber-500/10' : 'border-white/40'
                }`
              : ''
          }`}
        >
          <div
            className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-white/25 bg-black/40 touch-none"
            onTouchStart={(e) => {
              if (editingHud) return;
              e.preventDefault();
              e.stopPropagation();
              const t = e.changedTouches[0];
              stickTouchId.current = t.identifier;
              const rect = e.currentTarget.getBoundingClientRect();
              stickOrigin.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
            }}
            onTouchMove={(e) => {
              if (editingHud) return;
              for (let i = 0; i < e.changedTouches.length; i++) {
                const t = e.changedTouches[i];
                if (t.identifier === stickTouchId.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  const dx = t.clientX - stickOrigin.current.x;
                  const dy = t.clientY - stickOrigin.current.y;
                  const maxR = 38;
                  const dist = Math.hypot(dx, dy);
                  const clamped = dist > maxR ? maxR / dist : 1;
                  const nx = dx * clamped;
                  const ny = dy * clamped;
                  setStickOffset({ x: nx, y: ny });
                  onTouchMove(nx / maxR, ny / maxR);
                  break;
                }
              }
            }}
            onTouchEnd={(e) => {
              for (let i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === stickTouchId.current) {
                  stickTouchId.current = null;
                  setStickOffset({ x: 0, y: 0 });
                  onTouchMove(0, 0);
                  break;
                }
              }
            }}
            onTouchCancel={(e) => {
              for (let i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === stickTouchId.current) {
                  stickTouchId.current = null;
                  setStickOffset({ x: 0, y: 0 });
                  onTouchMove(0, 0);
                  break;
                }
              }
            }}
          >
            <div
              style={{ transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)` }}
              className="h-10 w-10 rounded-full border border-white/60 bg-white/30 pointer-events-none"
            />
          </div>
          {editingHud && (
            <div className="mt-1 text-center text-[10px] font-bold text-amber-300">Joystick</div>
          )}
        </div>
      )}

      {/* 8. Customizable Jump / Fly Touch Button */}
      {(touchMode || editingHud) && !hud.result && (wJump.visible || editingHud) && (
        <div
          onPointerDown={(e) => beginDragWidget('jumpFly', e)}
          onPointerMove={moveDragWidget}
          onPointerUp={endDragWidget}
          onPointerCancel={endDragWidget}
          style={{
            left: `${wJump.xPct}%`,
            top: `${wJump.yPct}%`,
            opacity: editingHud && !wJump.visible ? 0.35 : wJump.opacity,
            transform: `translate(-50%, -50%) scale(${wJump.scale})`,
          }}
          className={`pointer-events-auto absolute z-20 touch-none ${
            editingHud
              ? `cursor-move rounded-xl p-1 border-2 border-dashed ${
                  selectedWidget === 'jumpFly' ? 'border-amber-400 bg-amber-500/10' : 'border-white/40'
                }`
              : ''
          }`}
        >
          <button
            type="button"
            onTouchStart={(e) => {
              if (editingHud) return;
              e.preventDefault();
              e.stopPropagation();
              const t = e.changedTouches[0];
              flyTouchId.current = t.identifier;
              onTriggerJump();
              onTouchFly(true);
            }}
            onTouchEnd={(e) => {
              for (let i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === flyTouchId.current) {
                  flyTouchId.current = null;
                  onTouchFly(false);
                  break;
                }
              }
            }}
            onTouchCancel={(e) => {
              for (let i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === flyTouchId.current) {
                  flyTouchId.current = null;
                  onTouchFly(false);
                  break;
                }
              }
            }}
            onMouseDown={(e) => {
              if (editingHud || touchMode) return;
              e.stopPropagation();
              onTriggerJump();
              onTouchFly(true);
            }}
            onMouseUp={() => {
              if (!touchMode) onTouchFly(false);
            }}
            className={`flex h-12 w-20 items-center justify-center rounded-full border-2 text-[11px] font-bold transition-colors active:scale-95 touch-none select-none ${
              local?.isFlying
                ? 'border-sky-400 bg-sky-500/35 text-sky-200'
                : 'border-white/30 bg-[#0d1320]/90 text-white'
            }`}
          >
            JUMP / FLY
          </button>
          {editingHud && (
            <div className="mt-0.5 text-center text-[10px] font-bold text-amber-300">Jump/Fly</div>
          )}
        </div>
      )}

      {/* 9. Interactive Custom HUD Editor Inspector Panel */}
      {editingHud && (
        <div
          onTouchStart={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed top-14 left-1/2 -translate-x-1/2 z-50 w-[92vw] max-w-md rounded-2xl border border-amber-400/40 bg-[#0b101b]/95 p-3.5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <span className="font-display text-xs font-bold tracking-wider text-amber-300">
              CUSTOM HUD · DRAG ANY CONTROL
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLayout(createPresetLayout('mobile'))}
                className="rounded-lg border border-white/15 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                Phone Preset
              </button>
              <button
                type="button"
                onClick={() => setLayout(createPresetLayout('desktop'))}
                className="rounded-lg border border-white/15 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setEditingHud(false)}
                className="flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" /> Done
              </button>
            </div>
          </div>

          {/* Element Selector Tabs */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {(['attacks', 'joystick', 'jumpFly', 'vitals', 'topBar'] as HUDWidgetId[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedWidget(id)}
                className={`rounded-lg px-2 py-1 text-[10px] font-bold cursor-pointer transition-colors ${
                  selectedWidget === id
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {WIDGET_LABELS[id]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedWidget('names')}
              className={`rounded-lg px-2 py-1 text-[10px] font-bold cursor-pointer transition-colors ${
                selectedWidget === 'names'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Names & Aim
            </button>
          </div>

          {/* Sliders for Selected Control or Overhead Names & Aim Sensitivity */}
          {selectedWidget === 'names' ? (
            <div className="mt-3 flex flex-col gap-2.5 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-300 font-medium">Aim / Camera Speed</span>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.1}
                  value={layout.cameraSensitivity}
                  onChange={(e) =>
                    setLayout((p) => ({ ...p, cameraSensitivity: Number(e.target.value) }))
                  }
                  className="w-36 accent-amber-400"
                />
                <span className="font-mono-num text-[11px] text-amber-300 w-9 text-right">
                  {layout.cameraSensitivity.toFixed(1)}x
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-300 font-medium">Overhead Name Size</span>
                <input
                  type="range"
                  min={0.45}
                  max={1.3}
                  step={0.05}
                  value={layout.nameplateScale}
                  onChange={(e) =>
                    setLayout((p) => ({ ...p, nameplateScale: Number(e.target.value) }))
                  }
                  className="w-36 accent-amber-400"
                />
                <span className="font-mono-num text-[11px] text-amber-300 w-9 text-right">
                  {Math.round(layout.nameplateScale * 100)}%
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300 font-medium">Show My Overhead Name</span>
                <button
                  type="button"
                  onClick={() =>
                    setLayout((p) => ({ ...p, showSelfNameplate: !p.showSelfNameplate }))
                  }
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    layout.showSelfNameplate
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-800 text-slate-300'
                  }`}
                >
                  {layout.showSelfNameplate ? 'Shown' : 'Hidden'}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-300 font-medium">Size</span>
                <input
                  type="range"
                  min={0.5}
                  max={1.4}
                  step={0.04}
                  value={layout.widgets[selectedWidget].scale}
                  onChange={(e) =>
                    updateWidget(selectedWidget, { scale: Number(e.target.value) })
                  }
                  className="w-40 accent-amber-400"
                />
                <span className="font-mono-num text-[11px] text-amber-300 w-9 text-right">
                  {Math.round(layout.widgets[selectedWidget].scale * 100)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-300 font-medium">Opacity</span>
                <input
                  type="range"
                  min={0.3}
                  max={1}
                  step={0.05}
                  value={layout.widgets[selectedWidget].opacity}
                  onChange={(e) =>
                    updateWidget(selectedWidget, { opacity: Number(e.target.value) })
                  }
                  className="w-40 accent-amber-400"
                />
                <span className="font-mono-num text-[11px] text-amber-300 w-9 text-right">
                  {Math.round(layout.widgets[selectedWidget].opacity * 100)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() =>
                    updateWidget(selectedWidget, {
                      visible: !layout.widgets[selectedWidget].visible,
                    })
                  }
                  className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 cursor-pointer"
                >
                  {layout.widgets[selectedWidget].visible ? (
                    <>
                      <Eye className="w-3.5 h-3.5 text-emerald-400" /> Visible
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5 text-rose-400" /> Hidden
                    </>
                  )}
                </button>

                {selectedWidget === 'attacks' && (
                  <button
                    type="button"
                    onClick={() =>
                      setLayout((p) => ({
                        ...p,
                        attackArcLayout: p.attackArcLayout === 'arc' ? 'grid' : 'arc',
                      }))
                    }
                    className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-bold text-sky-200 cursor-pointer"
                  >
                    Style: {layout.attackArcLayout === 'arc' ? 'Thumb Arc' : 'Compact Grid'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 10. Countdown Overlay (3 - 2 - 1 - FIGHT) */}
      {hud.countdownText && (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-30">
          <div className="font-display text-6xl sm:text-8xl font-bold tracking-widest text-amber-300 drop-shadow-[0_4px_24px_rgba(0,0,0,0.9)]">
            {hud.countdownText}
          </div>
        </div>
      )}

      {/* 11. Victory / Defeat Match End Overlay */}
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
