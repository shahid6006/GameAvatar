export type ElementId =
  | 'earth'
  | 'water'
  | 'air'
  | 'fire'
  | 'light'
  | 'mirror'
  | 'blood';

export type GameMode = '1v1' | '2v2';

export type ArenaTheme = 'ruins' | 'citadel' | 'volcanic';

export type QualitySetting = 'high' | 'medium' | 'battery';

export type MatchPhase = 'menu' | 'lobby' | 'countdown' | 'fighting' | 'ended';

export type AbilitySlotKey = 'LMB' | 'SHIFT' | 'E' | 'Q' | 'R' | 'TAB';

export type DamageTier = 'small' | 'medium' | 'big' | 'utility';

export type AttackStyle =
  | 'projectile'
  | 'ground_line'
  | 'melee_dash'
  | 'wave_area'
  | 'barrier'
  | 'decoy'
  | 'beam'
  | 'tether'
  | 'orbit_barrage'
  | 'boomerang';

export type StancePose =
  | 'earth_flick'
  | 'earth_brace'
  | 'earth_slam'
  | 'water_whip'
  | 'water_frost'
  | 'water_tidal'
  | 'air_jab'
  | 'air_palm'
  | 'air_sling'
  | 'air_flurry'
  | 'fire_jab'
  | 'fire_dash'
  | 'fire_phoenix'
  | 'light_pulse'
  | 'light_flash'
  | 'light_lance'
  | 'mirror_shard'
  | 'mirror_guard'
  | 'mirror_shatter'
  | 'blood_pulse'
  | 'blood_tether'
  | 'blood_rupture'
  | 'dash_glide'
  | 'wall_launch';

export interface AbilityDef {
  slot: AbilitySlotKey;
  id: string;
  name: string;
  callout: string;
  tier: DamageTier;
  damage: number;
  cooldown: number;
  staminaCost: number;
  meterCost: number; // 0-100; Blood abilities gate via Special Meter
  style: AttackStyle;
  stance: StancePose;
  windupSec: number;
  recoverySec: number;
  range: number;
  speed: number;
  knockback: number;
  description: string;
}

export interface ElementConfig {
  id: ElementId;
  name: string;
  title: string;
  defaultCodename: string;
  tagline: string;
  maxHp: number;
  moveSpeed: number;
  armor: number; // Damage reduction multiplier (e.g. 0.14 = 14% DR)
  staminaRegen: number;
  primaryColor: string;
  secondaryColor: string;
  emissiveColor: string;
  robeColor: string;
  scarfColor: string;
  abilities: Record<Exclude<AbilitySlotKey, 'TAB'>, AbilityDef>;
  tabFollowup: AbilityDef;
}

export interface FighterHUDState {
  id: string;
  name: string;
  element: ElementId;
  team: 0 | 1;
  isLocal: boolean;
  isAI: boolean;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  specialMeter: number;
  cooldowns: Record<AbilitySlotKey, number>;
  maxCooldowns: Record<AbilitySlotKey, number>;
  tabReadyLabel: string | null;
  isTethered: boolean;
  isFlying: boolean;
  alive: boolean;
  screenX: number;
  screenY: number;
  visibleOnScreen: boolean;
}

export interface DamagePopup {
  id: number;
  value: number | string;
  screenX: number;
  screenY: number;
  color: string;
  isBig: boolean;
  isClash?: boolean;
}

export interface CalloutBanner {
  id: number;
  text: string;
  subtext?: string;
  color: string;
}

export interface MatchResult {
  winnerTeam: 0 | 1;
  localWon: boolean;
  damageDealt: number;
  clashesTriggered: number;
  durationSec: number;
  koFinishMove: string;
}

export interface HUDState {
  countdownText: string | null;
  matchTimerSec: number;
  fighters: FighterHUDState[];
  localFighter: FighterHUDState | null;
  damagePopups: DamagePopup[];
  callouts: CalloutBanner[];
  result: MatchResult | null;
}

export interface PlayerInputState {
  moveX: number; // -1..1
  moveZ: number; // -1..1
  yaw: number;
  pitch: number;
  jump: boolean;
  flyHeld: boolean;
  castQueue: AbilitySlotKey[];
}

export interface RoomPlayerInfo {
  peerId: string;
  name: string;
  element: ElementId;
  team: 0 | 1;
  isHost: boolean;
}

export type NetPacket =
  | { type: 'join_info'; name: string; element: ElementId }
  | { type: 'lobby_state'; mode: GameMode; arena: ArenaTheme; players: RoomPlayerInfo[] }
  | { type: 'start_match'; mode: GameMode; arena: ArenaTheme; players: RoomPlayerInfo[] }
  | { type: 'input'; input: PlayerInputState }
  | {
      type: 'snapshot';
      time: number;
      fighters: Array<{
        id: string;
        x: number;
        y: number;
        z: number;
        yaw: number;
        hp: number;
        stamina: number;
        meter: number;
        action: string;
        tethered: boolean;
        alive: boolean;
      }>;
    }
  | {
      type: 'event';
      eventName: 'callout' | 'damage' | 'clash' | 'ko' | 'rematch' | 'cast' | 'match_end';
      payload: Record<string, unknown>;
    };

export type HUDWidgetId = 'joystick' | 'attacks' | 'jumpFly' | 'vitals' | 'topBar';

export interface HUDWidgetConfig {
  xPct: number;
  yPct: number;
  scale: number;
  opacity: number;
  visible: boolean;
}

export interface CustomHUDLayout {
  widgets: Record<HUDWidgetId, HUDWidgetConfig>;
  nameplateScale: number;
  showSelfNameplate: boolean;
  attackArcLayout: 'arc' | 'grid';
  cameraSensitivity: number;
}

