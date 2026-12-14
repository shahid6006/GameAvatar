import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Flame,
  Mountain,
  Droplets,
  Wind,
  Sun,
  Sparkles,
  HeartPulse,
  Swords,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  Bot,
} from 'lucide-react';
import { ArenaEngine } from './arena';
import {
  InstallGameModal,
  InstallHeaderButton,
  OfflineBadge,
  usePWAInstall,
} from './components/InstallPrompt';
import { ARENA_THEMES, ELEMENT_LIST, ELEMENTS } from './elements';
import { ArenaHUD } from './hud';
import { ArenaNetworkManager } from './network';
import { soundEngine } from './sound';
import {
  ArenaTheme,
  ElementId,
  GameMode,
  HUDState,
  MatchPhase,
  QualitySetting,
  RoomPlayerInfo,
} from './types';

function ElementGlyph({ id, className }: { id: ElementId; className?: string }) {
  switch (id) {
    case 'earth':
      return <Mountain className={className} />;
    case 'water':
      return <Droplets className={className} />;
    case 'air':
      return <Wind className={className} />;
    case 'fire':
      return <Flame className={className} />;
    case 'light':
      return <Sun className={className} />;
    case 'mirror':
      return <Sparkles className={className} />;
    case 'blood':
      return <HeartPulse className={className} />;
  }
}

const INITIAL_HUD: HUDState = {
  countdownText: '3',
  matchTimerSec: 0,
  fighters: [],
  localFighter: null,
  damagePopups: [],
  callouts: [],
  result: null,
};

export default function App() {
  const [phase, setPhase] = useState<MatchPhase>('menu');
  const [mode, setMode] = useState<GameMode>('1v1');
  const [arenaTheme, setArenaTheme] = useState<ArenaTheme>('ruins');
  const [selectedElement, setSelectedElement] = useState<ElementId>('earth');
  const [playerName, setPlayerName] = useState('VANGUARD');
  const [quality, setQuality] = useState<QualitySetting>('high');
  const [muted, setMuted] = useState(false);

  // Multiplayer WebRTC PeerJS state
  const [roomInput, setRoomInput] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [netStatus, setNetStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [netMessage, setNetMessage] = useState('');
  const [roomPlayers, setRoomPlayers] = useState<RoomPlayerInfo[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);

  // PWA install state
  const pwa = usePWAInstall();
  const [forceInstallModal, setForceInstallModal] = useState(false);

  // Arena Engine refs
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ArenaEngine | null>(null);
  const networkRef = useRef<ArenaNetworkManager | null>(null);
  const savedSensitivityRef = useRef<number | null>(null);
  const [hud, setHud] = useState<HUDState>(INITIAL_HUD);

  const selectedCfg = ELEMENTS[selectedElement];

  // Keep player codename synced if user hasn't customized it
  const handleSelectElement = (id: ElementId) => {
    setSelectedElement(id);
    const isDefault = ELEMENT_LIST.some((el) => el.defaultCodename === playerName);
    if (isDefault || !playerName.trim()) {
      setPlayerName(ELEMENTS[id].defaultCodename);
    }
    if (networkRef.current && networkRef.current.roomCode) {
      if (networkRef.current.isHost) {
        networkRef.current.updateHostLobbyConfig(id, mode, arenaTheme, playerName);
      } else {
        networkRef.current.updateGuestSelection(id, playerName);
      }
    }
  };

  useEffect(() => {
    if (networkRef.current && networkRef.current.roomCode && networkRef.current.isHost) {
      networkRef.current.updateHostLobbyConfig(selectedElement, mode, arenaTheme, playerName);
    }
  }, [mode, arenaTheme, selectedElement, playerName]);

  const ensureNetwork = useCallback(() => {
    if (!networkRef.current) {
      networkRef.current = new ArenaNetworkManager({
        onStatusChange: (status, msg) => {
          setNetStatus(status);
          setNetMessage(msg || '');
        },
        onLobbyUpdate: (m, a, players) => {
          setMode(m);
          setArenaTheme(a);
          setRoomPlayers(players);
        },
        onMatchStart: (m, a, players) => {
          setMode(m);
          setArenaTheme(a);
          setRoomPlayers(players);
          setPhase('fighting');
        },
        onPacket: (fromPeerId, packet) => {
          engineRef.current?.handleNetworkPacket(fromPeerId, packet);
        },
      });
    }
    return networkRef.current;
  }, []);

  const handleHostRoom = () => {
    soundEngine.unlock();
    const net = ensureNetwork();
    const code = net.hostRoom(playerName, selectedElement, mode, arenaTheme);
    setRoomCode(code);
  };

  const handleJoinRoom = () => {
    soundEngine.unlock();
    const net = ensureNetwork();
    setRoomCode(roomInput.trim().toUpperCase());
    net.joinRoom(roomInput, playerName, selectedElement);
  };

  const handleLeaveRoom = () => {
    networkRef.current?.disconnect();
    setRoomCode('');
    setRoomPlayers([]);
    setNetStatus('idle');
    setNetMessage('');
  };

  const handleStartMatch = () => {
    soundEngine.unlock();
    if (networkRef.current && networkRef.current.roomCode && networkRef.current.isHost) {
      networkRef.current.broadcastStartMatch();
    } else {
      setRoomPlayers([]);
      setPhase('fighting');
    }
  };

  // Mount & clean up Three.js ArenaEngine when entering 'fighting' phase
  useEffect(() => {
    if (phase !== 'fighting' || !canvasMountRef.current) return;

    const engine = new ArenaEngine({
      mountEl: canvasMountRef.current,
      mode,
      arenaTheme,
      quality,
      localElement: selectedElement,
      localName: playerName,
      network: networkRef.current && networkRef.current.roomCode ? networkRef.current : null,
      roomPlayers,
      onHUDUpdate: (nextHud) => setHud(nextHud),
    });
    engineRef.current = engine;
    if (savedSensitivityRef.current !== null) {
      engine.setCameraSensitivity(savedSensitivityRef.current);
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Sync quality & mute toggles live
  useEffect(() => {
    engineRef.current?.setQuality(quality);
  }, [quality]);

  useEffect(() => {
    soundEngine.muted = muted;
  }, [muted]);

  // Clean up network on unmount
  useEffect(() => {
    return () => {
      networkRef.current?.disconnect();
    };
  }, []);

  const handleToggleQuality = () => {
    setQuality((q) => (q === 'high' ? 'medium' : q === 'medium' ? 'battery' : 'high'));
  };

  const handleToggleMute = () => {
    setMuted((m) => !m);
  };

  const handleRematch = () => {
    if (networkRef.current?.isHost) {
      networkRef.current.broadcast({ type: 'event', eventName: 'rematch', payload: {} });
    }
    engineRef.current?.rematch();
  };

  const handleExitToMenu = () => {
    setPhase('menu');
    setHud(INITIAL_HUD);
  };

  const handleChangeSensitivity = useCallback((mult: number) => {
    savedSensitivityRef.current = mult;
    engineRef.current?.setCameraSensitivity(mult);
  }, []);

  if (phase === 'fighting') {
    return (
      <div className="fixed inset-0 bg-[#0b0f17] overflow-hidden touch-none select-none">
        {/* Isolated empty mount container for WebGLRenderer */}
        <div ref={canvasMountRef} className="w-full h-full touch-none" />
        <ArenaHUD
          hud={hud}
          quality={quality}
          muted={muted}
          onToggleQuality={handleToggleQuality}
          onToggleMute={handleToggleMute}
          onTriggerAbility={(slot) => engineRef.current?.triggerAbility(slot)}
          onTriggerJump={() => engineRef.current?.triggerJump()}
          onTouchFly={(held) => engineRef.current?.setTouchFly(held)}
          onTouchMove={(mx, mz) => engineRef.current?.setTouchMove(mx, mz)}
          onTouchLook={(dx, dy) => engineRef.current?.adjustCameraLook(dx, dy)}
          onChangeSensitivity={handleChangeSensitivity}
          onRematch={handleRematch}
          onExitToMenu={handleExitToMenu}
        />
        <OfflineBadge isOnline={pwa.isOnline} />
      </div>
    );
  }

  return (
    <div className="h-full w-full overflow-y-auto touch-pan-y bg-[#0b0f17] text-slate-100">
      {/* Top Bar */}
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-4 border-b border-slate-800/80 px-5 py-4">
        <div className="flex items-center gap-3">
          <img
            src="/icon.svg"
            alt="Elemental Arena Emblem"
            className="h-9 w-9 rounded-lg border border-slate-700"
          />
          <h1 className="font-display text-xl font-bold tracking-wider text-white whitespace-nowrap">
            ELEMENTAL ARENA
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleQuality}
            title="Cycle Graphics Quality"
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            {quality === 'high'
              ? 'Graphics: High'
              : quality === 'medium'
              ? 'Graphics: Medium'
              : 'Graphics: Battery Saver'}
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label="Toggle Sound"
            className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <InstallHeaderButton
            isInstalled={pwa.isInstalled}
            canPromptNative={pwa.canPromptNative}
            isIOS={pwa.isIOS}
            onTriggerNative={pwa.triggerInstall}
            onOpenGuide={() => setForceInstallModal(true)}
          />
        </div>
      </header>

      {/* Main Selection Grid */}
      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-5 py-6 lg:grid-cols-12">
        {/* Left Column: Element Roster & Ability Breakdown (7 cols) */}
        <section className="flex flex-col gap-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold tracking-wide text-white">
                Select Your Element
              </h2>
              <p className="text-xs text-slate-400">
                7 distinct martial kits · 15 Small · 22 Medium · 30 Big damage tiers
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="codename" className="text-xs text-slate-400">
                Fighter Name
              </label>
              <input
                id="codename"
                type="text"
                maxLength={14}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value.toUpperCase())}
                className="w-36 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-display text-xs font-bold tracking-wider text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          {/* 7 Elements Selector */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">
            {ELEMENT_LIST.map((el) => {
              const active = el.id === selectedElement;
              return (
                <button
                  key={el.id}
                  type="button"
                  onClick={() => handleSelectElement(el.id)}
                  style={{
                    borderColor: active ? el.primaryColor : undefined,
                  }}
                  className={`flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition-all cursor-pointer ${
                    active
                      ? 'bg-slate-800/90 shadow-lg'
                      : 'border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: `${el.primaryColor}20`,
                      color: el.primaryColor,
                    }}
                  >
                    <ElementGlyph id={el.id} className="w-5 h-5" />
                  </div>
                  <span className="font-display text-xs font-bold tracking-wider text-white">
                    {el.name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected Element Detail & Moveset */}
          <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3.5">
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: `${selectedCfg.primaryColor}22`,
                    color: selectedCfg.primaryColor,
                  }}
                >
                  <ElementGlyph id={selectedCfg.id} className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-xl font-bold tracking-wide text-white">
                      {selectedCfg.name} — {selectedCfg.title}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">{selectedCfg.tagline}</p>
                </div>
              </div>

              <div className="flex items-center gap-5 text-xs">
                <div>
                  <span className="text-slate-400">HP</span>
                  <div className="font-mono-num text-base font-bold text-emerald-400">
                    {selectedCfg.maxHp}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400">Speed</span>
                  <div className="font-mono-num text-base font-bold text-sky-400">
                    {selectedCfg.moveSpeed.toFixed(1)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400">Armor</span>
                  <div className="font-mono-num text-base font-bold text-amber-300">
                    {Math.round(selectedCfg.armor * 100)}%
                  </div>
                </div>
              </div>
            </div>

            {/* Moveset Grid */}
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(['LMB', 'SHIFT', 'E', 'Q', 'R'] as const).map((slot) => {
                const ab = selectedCfg.abilities[slot];
                return (
                  <div
                    key={slot}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-800/90 bg-slate-900/75 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          {slot}
                        </span>
                        <span className="font-display text-sm font-bold text-white truncate">
                          {ab.name}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400 leading-snug">
                        {ab.description}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {ab.damage > 0 ? (
                        <div
                          className="font-mono-num text-sm font-bold"
                          style={{ color: selectedCfg.primaryColor }}
                        >
                          {ab.damage} DMG
                        </div>
                      ) : (
                        <div className="font-mono-num text-xs font-semibold text-slate-400">
                          MOBILITY
                        </div>
                      )}
                      {ab.meterCost > 0 && (
                        <div className="text-[10px] font-semibold text-rose-400">
                          {ab.meterCost}% METER
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* TAB Follow-Up Slot */}
              <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-950/20 p-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      TAB
                    </span>
                    <span className="font-display text-sm font-bold text-white truncate">
                      {selectedCfg.tabFollowup.name}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-300 leading-snug">
                    {selectedCfg.tabFollowup.description}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-mono-num text-sm font-bold text-amber-300">
                    {selectedCfg.tabFollowup.damage} DMG
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: Mode, Arena, Multiplayer & Launch CTA (5 cols) */}
        <section className="flex flex-col gap-5 lg:col-span-5">
          {/* Mode & Arena */}
          <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 flex flex-col gap-4">
            <div>
              <span className="text-xs font-semibold text-slate-400">Battle Format</span>
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode('1v1')}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-bold transition-colors cursor-pointer ${
                    mode === '1v1'
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <Swords className="w-4 h-4" />
                  1v1 DUEL
                </button>
                <button
                  type="button"
                  onClick={() => setMode('2v2')}
                  className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-bold transition-colors cursor-pointer ${
                    mode === '2v2'
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  2v2 TEAM ARENA
                </button>
              </div>
            </div>

            <div>
              <span className="text-xs font-semibold text-slate-400">Arena Stage</span>
              <div className="mt-2 flex flex-col gap-2">
                {ARENA_THEMES.map((theme) => {
                  const active = arenaTheme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => setArenaTheme(theme.id)}
                      className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-amber-400 bg-slate-800/90'
                          : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="font-display text-sm font-bold text-white">
                          {theme.name}
                        </div>
                        <div className="text-[11px] text-slate-400">{theme.subtitle}</div>
                      </div>
                      <span
                        className="h-3.5 w-3.5 rounded-full shrink-0 border border-white/25"
                        style={{ backgroundColor: theme.accent }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Multiplayer (PeerJS WebRTC Room Codes) + AI Practice */}
          <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wifi className="w-4 h-4 text-sky-400" />
                <h3 className="font-display text-sm font-bold tracking-wide text-white">
                  Peer-to-Peer Room (Optional)
                </h3>
              </div>
              <span className="flex items-center gap-1 text-[11px] text-slate-400">
                <Bot className="w-3.5 h-3.5" />
                AI fills empty slots
              </span>
            </div>

            {!roomCode ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleHostRoom}
                    disabled={!pwa.isOnline}
                    className="flex-1 rounded-xl border border-sky-500/40 bg-sky-500/15 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    Create Room Code
                  </button>
                  <div className="flex flex-1 gap-1.5">
                    <input
                      type="text"
                      placeholder="CODE"
                      maxLength={6}
                      value={roomInput}
                      onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono-num text-xs font-bold text-white uppercase focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleJoinRoom}
                      disabled={!pwa.isOnline || !roomInput.trim()}
                      className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      Join
                    </button>
                  </div>
                </div>
                {netMessage && (
                  <p className="text-xs text-amber-300">{netMessage}</p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] text-slate-400">Room Code</div>
                    <div className="font-mono-num text-lg font-bold tracking-widest text-sky-300">
                      {roomCode}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(roomCode).catch(() => {});
                        setCopiedCode(true);
                        window.setTimeout(() => setCopiedCode(false), 1500);
                      }}
                      className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedCode ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={handleLeaveRoom}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      Leave
                    </button>
                  </div>
                </div>

                <div className="text-xs text-slate-300">
                  {netMessage || `Status: ${netStatus}`}
                </div>

                {roomPlayers.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {roomPlayers.map((rp) => (
                      <div
                        key={rp.peerId}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs"
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: ELEMENTS[rp.element].primaryColor }}
                        />
                        <span className="font-semibold text-white">{rp.name}</span>
                        <span className="text-slate-400">· T{rp.team + 1}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary Launch CTA + Controls Summary */}
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={handleStartMatch}
              disabled={Boolean(roomCode && !networkRef.current?.isHost)}
              className="w-full rounded-2xl bg-amber-500 py-4 font-display text-lg font-bold tracking-wider text-slate-950 shadow-lg hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {roomCode
                ? networkRef.current?.isHost
                  ? `START ${mode} ROOM MATCH`
                  : 'WAITING FOR HOST TO START...'
                : `ENTER ${mode} ARENA VS AI`}
            </button>

            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 px-4 py-3 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <span>Move: WASD / Stick</span>
              <span>·</span>
              <span>Aim: Mouse / Swipe Screen</span>
              <span>·</span>
              <span>Jump / Fly: Space (Hold)</span>
              <span>·</span>
              <span>Custom HUD: Top-Right HUD Button</span>
            </div>
          </div>
        </section>
      </main>

      <InstallGameModal
        forceOpen={forceInstallModal}
        onCloseForce={() => setForceInstallModal(false)}
        isInstalled={pwa.isInstalled}
        canPromptNative={pwa.canPromptNative}
        isIOS={pwa.isIOS}
        onTriggerNative={pwa.triggerInstall}
      />
      <OfflineBadge isOnline={pwa.isOnline} />
    </div>
  );
}
