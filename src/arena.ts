import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildMartialRig, MartialRig, updateMartialRigAnimation } from './characterRig';
import { ELEMENTS } from './elements';
import { ArenaNetworkManager } from './network';
import { soundEngine } from './sound';
import {
  AbilityDef,
  AbilitySlotKey,
  ArenaTheme,
  CalloutBanner,
  DamagePopup,
  ElementId,
  FighterHUDState,
  GameMode,
  HUDState,
  MatchResult,
  PlayerInputState,
  QualitySetting,
  RoomPlayerInfo,
  StancePose,
} from './types';

// Pooled math helpers outside the render loop (zero per-frame GC)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _dummyObj = new THREE.Object3D();
const _colA = new THREE.Color();

const ARENA_RADIUS = 58;

interface BoulderDef {
  x: number;
  z: number;
  radius: number;
  height: number;
  seed: number;
}

// Exactly 3 large natural rock boulders spaced far apart across the massive open grassy field
const BOULDERS: BoulderDef[] = [
  { x: -24, z: -15, radius: 3.6, height: 4.9, seed: 1.1 },
  { x: 25, z: -10, radius: 4.1, height: 5.5, seed: 2.7 },
  { x: -3, z: 24, radius: 3.8, height: 5.1, seed: 4.3 },
];

export function groundHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // Keep central carved stone duel circle flat & crisp, blending smoothly into rolling meadow
  const centerBlend = THREE.MathUtils.clamp((r - 17.5) / 6.5, 0, 1);
  let h =
    (Math.sin(x * 0.042) * Math.cos(z * 0.042) * 0.45 +
      Math.sin(x * 0.09 + 1.2) * Math.sin(z * 0.08) * 0.14) *
    centerBlend;

  // Natural distant hills/mountains rising outside the playable field
  if (r > ARENA_RADIUS + 4) {
    const rim = r - (ARENA_RADIUS + 4);
    h +=
      Math.min(18, rim * 0.28) +
      Math.sin(x * 0.065) * Math.cos(z * 0.065) * 2.4;
  }
  return h;
}

type FighterActionPhase = 'idle' | 'move' | 'dash' | 'windup' | 'release' | 'recovery' | 'hit' | 'ko';

interface FighterActor {
  id: string;
  name: string;
  element: ElementId;
  team: 0 | 1;
  isLocal: boolean;
  isAI: boolean;
  peerId?: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  prevYaw: number;
  yawRate: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  specialMeter: number;
  alive: boolean;
  cooldowns: Record<AbilitySlotKey, number>;
  actionPhase: FighterActionPhase;
  actionTimer: number;
  actionDuration: number;
  pendingAbility: AbilityDef | null;
  pendingAimDir: THREE.Vector3;
  activeStance: StancePose;
  tetheredBy: string | null;
  tetherTimer: number;
  hitFlashTimer: number;
  wasAirborne: boolean;
  landSquashTimer: number;
  gustForce: number;
  isFlying: boolean;
  canDoubleJump: boolean;
  airFlipTimer: number;
  flyTrailTimer: number;
  prevJumpPressed: boolean;
  flurryShotsLeft: number;
  flurryTick: number;
  aiThinkTimer: number;
  aiStrafeDir: number;
  aiFlyTimer: number;
  remoteTargetX: number;
  remoteTargetY: number;
  remoteTargetZ: number;
  remoteTargetYaw: number;
  rig: MartialRig;
}

interface ActiveProjectile {
  id: number;
  ownerId: string;
  team: 0 | 1;
  element: ElementId;
  ability: AbilityDef;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  dir: THREE.Vector3;
  radius: number;
  damage: number;
  age: number;
  maxAge: number;
  isBoomerang: boolean;
  boomerangReturn: boolean;
  isLaunchedWall: boolean;
  reflectedCount: number;
  hitIds: Set<string>;
}

interface ActiveBarrier {
  id: number;
  ownerId: string;
  team: 0 | 1;
  element: ElementId;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  width: number;
  height: number;
  hp: number;
  age: number;
  maxAge: number;
  isReflective: boolean;
  isIce: boolean;
}

interface ActiveGroundLine {
  id: number;
  ownerId: string;
  team: 0 | 1;
  element: ElementId;
  ability: AbilityDef;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  spawnedCount: number;
  totalSpikes: number;
  timer: number;
  hitIds: Set<string>;
}

interface ActiveOrbitSet {
  ownerId: string;
  boulders: THREE.Mesh[];
  angle: number;
  shotsLeft: number;
  fireTimer: number;
}

interface ActiveDecoy {
  id: number;
  ownerId: string;
  team: 0 | 1;
  rig: MartialRig;
  pos: THREE.Vector3;
  yaw: number;
  age: number;
  maxAge: number;
  shootTimer: number;
}

interface ActiveParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
  startScale: number;
  endScale: number;
  spinSpeed: number;
  baseOpacity: number;
}

interface ActiveRing {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

interface ActiveBeam {
  mesh: THREE.Group;
  age: number;
  maxAge: number;
}

interface ActiveTether {
  casterId: string;
  targetId: string;
  mesh: THREE.Mesh;
  timer: number;
}

interface ActiveFlashLight {
  light: THREE.PointLight;
  age: number;
  maxAge: number;
  baseIntensity: number;
}

interface ActiveBattleScar {
  mesh: THREE.Object3D;
  mats: THREE.Material[];
  baseY: number;
  sinkDepth: number;
  age: number;
  holdSec: number;
  fadeSec: number;
}

interface WorldDamagePopup {
  id: number;
  value: number | string;
  worldPos: THREE.Vector3;
  color: string;
  isBig: boolean;
  isClash?: boolean;
  age: number;
}

export interface ArenaEngineConfig {
  mountEl: HTMLElement;
  mode: GameMode;
  arenaTheme: ArenaTheme;
  quality: QualitySetting;
  localElement: ElementId;
  localName: string;
  network: ArenaNetworkManager | null;
  roomPlayers: RoomPlayerInfo[];
  onHUDUpdate: (hud: HUDState) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createProceduralGrassTexture(theme: ArenaTheme, maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle =
    theme === 'ruins' ? '#3f6b31' : theme === 'citadel' ? '#253c3d' : '#4a5429';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 6200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 1 + Math.random() * 3.5;
    if (theme === 'ruins') {
      ctx.fillStyle =
        Math.random() > 0.45
          ? 'rgba(110, 158, 72, 0.34)'
          : Math.random() > 0.2
          ? 'rgba(42, 74, 30, 0.32)'
          : 'rgba(120, 95, 62, 0.16)';
    } else if (theme === 'citadel') {
      ctx.fillStyle =
        Math.random() > 0.5 ? 'rgba(68, 108, 108, 0.28)' : 'rgba(20, 38, 44, 0.32)';
    } else {
      ctx.fillStyle =
        Math.random() > 0.4 ? 'rgba(114, 122, 56, 0.28)' : 'rgba(66, 54, 32, 0.26)';
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle grass blade strokes
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.strokeStyle =
      theme === 'ruins'
        ? 'rgba(134, 185, 86, 0.25)'
        : theme === 'citadel'
        ? 'rgba(94, 148, 148, 0.22)'
        : 'rgba(148, 145, 72, 0.22)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 3, y - 5 - Math.random() * 5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createBoulderTexture(maxAniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#6c655d';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(25,20,16,0.14)';
    ctx.beginPath();
    ctx.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createScarTexture(element: ElementId): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  if (element === 'fire') {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 118);
    grad.addColorStop(0, 'rgba(15, 10, 8, 0.94)');
    grad.addColorStop(0.45, 'rgba(42, 20, 10, 0.78)');
    grad.addColorStop(0.75, 'rgba(234, 88, 12, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();

    // Glowing ember cracks
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(a) * 48, 128 + Math.sin(a) * 48);
      ctx.lineTo(128 + Math.cos(a + 0.16) * 86, 128 + Math.sin(a + 0.16) * 86);
      ctx.stroke();
    }
  } else if (element === 'water') {
    const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 118);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
    grad.addColorStop(0.55, 'rgba(14, 165, 233, 0.55)');
    grad.addColorStop(0.82, 'rgba(224, 242, 254, 0.45)');
    grad.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(224, 242, 254, 0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(128, 128, 72, 0, Math.PI * 2);
    ctx.stroke();
  } else if (element === 'earth') {
    const grad = ctx.createRadialGradient(128, 128, 15, 128, 128, 118);
    grad.addColorStop(0, 'rgba(56, 38, 22, 0.92)');
    grad.addColorStop(0.55, 'rgba(92, 62, 34, 0.72)');
    grad.addColorStop(1, 'rgba(92, 62, 34, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 120, 0, Math.PI * 2);
    ctx.fill();

    // Jagged soil fissures
    ctx.strokeStyle = 'rgba(24, 16, 10, 0.88)';
    ctx.lineWidth = 3.2;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(a) * 52, 128 + Math.sin(a) * 52);
      ctx.lineTo(128 + Math.cos(a - 0.14) * 98, 128 + Math.sin(a - 0.14) * 98);
      ctx.stroke();
    }
  } else if (element === 'air') {
    const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 118);
    grad.addColorStop(0, 'rgba(248, 250, 252, 0.18)');
    grad.addColorStop(0.65, 'rgba(186, 230, 253, 0.42)');
    grad.addColorStop(0.85, 'rgba(241, 245, 249, 0.35)');
    grad.addColorStop(1, 'rgba(241, 245, 249, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 118, 0, Math.PI * 2);
    ctx.fill();
  } else if (element === 'light') {
    const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 118);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.82)');
    grad.addColorStop(0.5, 'rgba(250, 204, 21, 0.48)');
    grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 118, 0, Math.PI * 2);
    ctx.fill();
  } else if (element === 'mirror') {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 115);
    grad.addColorStop(0, 'rgba(248, 250, 252, 0.65)');
    grad.addColorStop(0.6, 'rgba(148, 163, 184, 0.45)');
    grad.addColorStop(1, 'rgba(148, 163, 184, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 115, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const grad = ctx.createRadialGradient(128, 128, 14, 128, 128, 116);
    grad.addColorStop(0, 'rgba(69, 10, 10, 0.85)');
    grad.addColorStop(0.6, 'rgba(220, 38, 38, 0.55)');
    grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(128, 128, 116, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ArenaEngine {
  private config: ArenaEngineConfig;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private fighters: FighterActor[] = [];
  private projectiles: ActiveProjectile[] = [];
  private barriers: ActiveBarrier[] = [];
  private groundLines: ActiveGroundLine[] = [];
  private orbitSets: ActiveOrbitSet[] = [];
  private decoys: ActiveDecoy[] = [];
  private particles: ActiveParticle[] = [];
  private rings: ActiveRing[] = [];
  private beams: ActiveBeam[] = [];
  private tethers: ActiveTether[] = [];
  private flashLights: ActiveFlashLight[] = [];
  private battleScars: ActiveBattleScar[] = [];

  // Wind-driven grass & atmospheric motes
  private grassMesh: THREE.InstancedMesh | null = null;
  private grassUniforms = {
    uTime: { value: 0 },
    uGustOrigin: { value: new THREE.Vector3(0, 0, 0) },
    uGustStrength: { value: 0 },
  };
  private ambientMotes: THREE.Points | null = null;
  private floatingMonoliths: Array<{ mesh: THREE.Object3D; baseY: number; phase: number }> = [];

  private worldPopups: WorldDamagePopup[] = [];
  private calloutBanners: Array<CalloutBanner & { age: number }> = [];
  private nextId = 1;

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  // Match flow state
  private countdownSec = 3.2;
  private countdownFlareTimer = 0;
  private lastCountdownBeep = 4;
  private matchRunning = false;
  private matchEnded = false;
  private matchElapsed = 0;
  private endResult: MatchResult | null = null;
  private koSlowMoTimer = 0;
  private koCameraAngle = 0;
  private hitStopTimer = 0;
  private cameraShakeVec = new THREE.Vector3();
  private localDamageDealt = 0;
  private clashesTriggered = 0;

  // Input state
  private keys = new Set<string>();
  private pointerLocked = false;
  private camYaw = Math.PI;
  private camPitch = 0.22;
  private camSensitivity = 1.15;
  private lastMouseX: number | null = null;
  private lastMouseY: number | null = null;
  private camCurrentPos = new THREE.Vector3(0, 6, 20);
  private camLookTarget = new THREE.Vector3(0, 2.0, 0);
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchFlyHeld = false;
  private localCastQueue: AbilitySlotKey[] = [];
  private localJumpQueued = false;
  private remoteInputs = new Map<string, PlayerInputState>();
  private netSyncTimer = 0;
  private hudEmitTimer = 0;

  // Shared procedural assets
  private shadowTex: THREE.CanvasTexture;
  private scarTextures: Record<ElementId, THREE.CanvasTexture>;
  private sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private sharedSphereGeo = new THREE.SphereGeometry(0.5, 14, 14);
  private sharedConeGeo = new THREE.ConeGeometry(0.5, 1.4, 7);
  private sharedRockGeo = new THREE.DodecahedronGeometry(0.55, 0);
  private sharedRingGeo = new THREE.RingGeometry(0.65, 1.0, 32);
  private sharedScarGeo = new THREE.PlaneGeometry(1, 1);

  private quality: QualitySetting;
  private lastTouchTime = 0;
  private onTouchStartWindowBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onMouseDownBound: (e: MouseEvent) => void;
  private onMouseMoveBound: (e: MouseEvent) => void;
  private onPointerLockChangeBound: () => void;

  constructor(config: ArenaEngineConfig) {
    this.config = config;
    this.quality = config.quality;
    this.isSoftwareGl = detectSoftwareGl();

    const width = config.mountEl.clientWidth || window.innerWidth;
    const height = config.mountEl.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.quality !== 'battery',
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    config.mountEl.innerHTML = '';
    config.mountEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // Wide Free Fire / PUBG-style field of view
    this.camera = new THREE.PerspectiveCamera(68, width / height, 0.1, 320);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.42,
        0.34,
        0.86,
      );
      this.composer.addPass(this.bloomPass);
    }

    this.shadowTex = createRadialShadowTexture();
    this.scarTextures = {
      earth: createScarTexture('earth'),
      water: createScarTexture('water'),
      air: createScarTexture('air'),
      fire: createScarTexture('fire'),
      light: createScarTexture('light'),
      mirror: createScarTexture('mirror'),
      blood: createScarTexture('blood'),
    };

    this.buildOpenFieldArena(config.arenaTheme);
    this.setQuality(this.quality);
    this.spawnMatchActors();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.onTouchStartWindowBound = () => {
      this.lastTouchTime = performance.now();
    };
    this.onContextLostBound = (e: Event) => e.preventDefault();
    this.onResizeBound = () => this.handleResize();
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onMouseDownBound = (e) => this.handleMouseDown(e);
    this.onMouseMoveBound = (e) => this.handleMouseMove(e);
    this.onPointerLockChangeBound = () => {
      this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    };

    window.addEventListener('touchstart', this.onTouchStartWindowBound, { passive: true });
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);

    this.clock.start();
    this.tick();
  }

  public setQuality(q: QualitySetting) {
    this.quality = q;
    if (this.bloomPass) {
      this.bloomPass.enabled = q === 'high' && !this.isSoftwareGl;
    }
    const shadowsOn = !this.isSoftwareGl && q !== 'battery';
    this.renderer.shadowMap.enabled = shadowsOn;
    if (this.keyLight) {
      this.keyLight.castShadow = shadowsOn;
    }
    if (this.grassMesh) {
      this.grassMesh.visible = q !== 'battery';
    }
    if (this.ambientMotes) {
      this.ambientMotes.visible = q !== 'battery';
    }
    const dpr = this.isSoftwareGl
      ? 1
      : q === 'high'
      ? Math.min(window.devicePixelRatio, 2)
      : q === 'medium'
      ? Math.min(window.devicePixelRatio, 1.4)
      : 1;
    this.renderer.setPixelRatio(dpr);
  }

  public setTouchMove(mx: number, mz: number) {
    this.touchMoveX = mx;
    this.touchMoveZ = mz;
  }

  public setTouchFly(held: boolean) {
    this.touchFlyHeld = held;
  }

  public setCameraSensitivity(mult: number) {
    this.camSensitivity = THREE.MathUtils.clamp(mult, 0.4, 3.2);
  }

  public adjustCameraLook(dx: number, dy: number) {
    // Smooth acceleration for quick 360-degree flicks + full vertical up/down range
    const speed = Math.hypot(dx, dy);
    const accel = 1 + Math.min(1.45, speed * 0.042);
    const sens = 0.0068 * this.camSensitivity * accel;
    this.camYaw -= dx * sens;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens * 0.88, -1.32, 1.32);
  }

  public triggerAbility(slot: AbilitySlotKey) {
    soundEngine.unlock();
    if (!this.matchRunning || this.matchEnded) return;
    this.localCastQueue.push(slot);
  }

  public triggerJump() {
    soundEngine.unlock();
    if (!this.matchRunning || this.matchEnded) return;
    this.localJumpQueued = true;
  }

  public rematch() {
    for (const p of this.projectiles) this.scene.remove(p.mesh);
    this.projectiles = [];
    for (const b of this.barriers) this.scene.remove(b.mesh);
    this.barriers = [];
    this.groundLines = [];
    for (const o of this.orbitSets) {
      for (const m of o.boulders) this.scene.remove(m);
    }
    this.orbitSets = [];
    for (const d of this.decoys) this.scene.remove(d.rig.root);
    this.decoys = [];
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.particles = [];
    for (const r of this.rings) this.scene.remove(r.mesh);
    this.rings = [];
    for (const bm of this.beams) this.scene.remove(bm.mesh);
    this.beams = [];
    for (const t of this.tethers) this.scene.remove(t.mesh);
    this.tethers = [];
    for (const fl of this.flashLights) this.scene.remove(fl.light);
    this.flashLights = [];
    for (const sc of this.battleScars) {
      this.scene.remove(sc.mesh);
      sc.mats.forEach((m) => m.dispose());
    }
    this.battleScars = [];
    for (const f of this.fighters) this.scene.remove(f.rig.root);
    this.fighters = [];

    this.worldPopups = [];
    this.calloutBanners = [];
    this.countdownSec = 3.2;
    this.lastCountdownBeep = 4;
    this.matchRunning = false;
    this.matchEnded = false;
    this.matchElapsed = 0;
    this.endResult = null;
    this.koSlowMoTimer = 0;
    this.hitStopTimer = 0;
    this.cameraShakeVec.set(0, 0, 0);
    this.localDamageDealt = 0;
    this.clashesTriggered = 0;

    this.spawnMatchActors();
  }

  public handleNetworkPacket(fromPeerId: string, packet: { type: string; [key: string]: unknown }) {
    if (packet.type === 'input') {
      this.remoteInputs.set(fromPeerId, packet.input as PlayerInputState);
    } else if (packet.type === 'snapshot' && this.config.network && !this.config.network.isHost) {
      const snap = packet as unknown as {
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
          action: FighterActionPhase;
          tethered: boolean;
          alive: boolean;
        }>;
      };
      for (const sf of snap.fighters) {
        const actor = this.fighters.find((f) => f.id === sf.id);
        if (!actor) continue;
        actor.remoteTargetX = sf.x;
        actor.remoteTargetY = sf.y;
        actor.remoteTargetZ = sf.z;
        actor.remoteTargetYaw = sf.yaw;
        if (sf.hp < actor.hp) {
          actor.hitFlashTimer = 0.18;
        }
        actor.hp = sf.hp;
        actor.stamina = sf.stamina;
        actor.specialMeter = sf.meter;
        actor.actionPhase = sf.action;
        actor.tetheredBy = sf.tethered ? 'remote' : null;
        actor.alive = sf.alive;
      }
    } else if (packet.type === 'event') {
      const ev = packet as unknown as { eventName: string; payload: Record<string, unknown> };
      if (ev.eventName === 'callout') {
        this.pushCallout(
          String(ev.payload.text),
          String(ev.payload.color || '#ffffff'),
          ev.payload.subtext ? String(ev.payload.subtext) : undefined,
        );
      } else if (ev.eventName === 'damage') {
        this.pushDamagePopup(
          Number(ev.payload.value),
          new THREE.Vector3(Number(ev.payload.x), Number(ev.payload.y), Number(ev.payload.z)),
          String(ev.payload.color || '#ffffff'),
          Boolean(ev.payload.isBig),
          Boolean(ev.payload.isClash),
        );
        soundEngine.playHit(Boolean(ev.payload.isBig));
      } else if (ev.eventName === 'clash') {
        soundEngine.playClash();
        this.spawnBurstParticles(
          new THREE.Vector3(Number(ev.payload.x), Number(ev.payload.y), Number(ev.payload.z)),
          '#ffffff',
          24,
          14,
        );
      } else if (ev.eventName === 'rematch') {
        this.rematch();
      } else if (ev.eventName === 'cast' && this.config.network && !this.config.network.isHost) {
        const fighter = this.fighters.find((f) => f.id === String(ev.payload.fighterId));
        const slot = String(ev.payload.slot) as AbilitySlotKey;
        if (fighter) {
          const ability = this.resolveSlotAbility(fighter, slot);
          if (ability) {
            fighter.activeStance = ability.stance;
            fighter.cooldowns[slot] = ability.cooldown;
            fighter.pendingAimDir
              .set(
                Number(ev.payload.dirX || 0),
                Number(ev.payload.dirY || 0),
                Number(ev.payload.dirZ || -1),
              )
              .normalize();
            soundEngine.playCast(fighter.element, ability.stance, ability.tier === 'big');
            this.executeAbilityRelease(fighter, ability);
          }
        }
      } else if (ev.eventName === 'match_end' && this.config.network && !this.config.network.isHost) {
        const winnerTeam = (Number(ev.payload.winnerTeam) === 1 ? 1 : 0) as 0 | 1;
        const local = this.fighters.find((f) => f.isLocal);
        const localWon = local ? local.team === winnerTeam : winnerTeam === 0;
        this.matchEnded = true;
        this.koSlowMoTimer = 2.2;
        this.koCameraAngle = this.camYaw;
        soundEngine.playMatchEnd(localWon);
        this.endResult = {
          winnerTeam,
          localWon,
          damageDealt: Number(ev.payload.damageDealt || 0),
          clashesTriggered: Number(ev.payload.clashesTriggered || 0),
          durationSec: Number(ev.payload.durationSec || this.matchElapsed),
          koFinishMove: String(ev.payload.koFinishMove || 'ELEMENTAL FINISHER'),
        };
      }
    }
  }

  private buildOpenFieldArena(theme: ArenaTheme) {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const skyColors: Record<ArenaTheme, number> = {
      ruins: 0x87c5eb,     // Open sunlit meadow blue sky
      citadel: 0x283655,   // Cool twilight sky
      volcanic: 0x7c4338,  // Warm sunset amber sky
    };
    const skyCol = skyColors[theme];
    this.scene.background = new THREE.Color(skyCol);
    this.scene.fog = new THREE.FogExp2(skyCol, theme === 'ruins' ? 0.0048 : 0.0058);

    // Three-point outdoor sunlight + cool sky fill + crisp silhouette rim light
    const hemi = new THREE.HemisphereLight(
      theme === 'ruins' ? 0xe0f2fe : theme === 'citadel' ? 0x93c5fd : 0xfed7aa,
      theme === 'ruins' ? 0x3b5e2b : theme === 'citadel' ? 0x1e293b : 0x451a03,
      theme === 'ruins' ? 0.92 : 0.78,
    );
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(
      theme === 'ruins' ? 0xfff5db : theme === 'citadel' ? 0xc7d2fe : 0xffedd5,
      theme === 'ruins' ? 1.85 : 1.65,
    );
    keyLight.position.set(36, 56, 30);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 6;
    keyLight.shadow.camera.far = 160;
    const d = 58;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.025;
    this.keyLight = keyLight;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(
      theme === 'volcanic' ? 0xfb923c : 0x93c5fd,
      0.78,
    );
    rimLight.position.set(-38, 24, -40);
    this.scene.add(rimLight);

    // Massive continuous rolling open grass field ("khula maidan")
    const terrainGeo = new THREE.PlaneGeometry(340, 340, 96, 96);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      posAttr.setY(i, groundHeightAt(x, z));
    }
    terrainGeo.computeVertexNormals();

    const grassTex = createProceduralGrassTexture(theme, maxAniso);
    const terrainMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      roughness: 0.92,
      metalness: 0.02,
    });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);

    // Carved Ancient Stone Duel Circle at Center (0, 0) surrounded by the huge open meadow
    const stoneCanvas = document.createElement('canvas');
    stoneCanvas.width = 512;
    stoneCanvas.height = 512;
    const sctx = stoneCanvas.getContext('2d')!;
    sctx.fillStyle = theme === 'citadel' ? '#566270' : theme === 'volcanic' ? '#6d5c52' : '#857d72';
    sctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2400; i++) {
      sctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(20,16,12,0.1)';
      sctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
    }
    sctx.strokeStyle = 'rgba(28, 24, 20, 0.45)';
    sctx.lineWidth = 2.5;
    for (const rad of [65, 130, 195, 246]) {
      sctx.beginPath();
      sctx.arc(256, 256, rad, 0, Math.PI * 2);
      sctx.stroke();
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      sctx.beginPath();
      sctx.moveTo(256 + Math.cos(a) * 65, 256 + Math.sin(a) * 65);
      sctx.lineTo(256 + Math.cos(a) * 246, 256 + Math.sin(a) * 246);
      sctx.stroke();
    }
    const stoneTex = new THREE.CanvasTexture(stoneCanvas);
    stoneTex.colorSpace = THREE.SRGBColorSpace;
    stoneTex.anisotropy = maxAniso;

    const duelRingMat = new THREE.MeshStandardMaterial({
      map: stoneTex,
      roughness: 0.86,
      metalness: 0.06,
    });
    const duelPlatform = new THREE.Mesh(new THREE.CylinderGeometry(19.5, 20.4, 0.34, 48), duelRingMat);
    duelPlatform.position.set(0, -0.06, 0);
    duelPlatform.receiveShadow = true;
    this.scene.add(duelPlatform);

    const centerSeal = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 0.18, 32), duelRingMat);
    centerSeal.position.set(0, 0.1, 0);
    centerSeal.receiveShadow = true;
    this.scene.add(centerSeal);

    // Subtle natural boundary stone/wildflower perimeter line at edge of playable zone (r = ARENA_RADIUS)
    const borderMat = new THREE.MeshStandardMaterial({
      color: theme === 'ruins' ? 0x65a30d : theme === 'citadel' ? 0x38bdf8 : 0xea580c,
      transparent: true,
      opacity: 0.25,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const boundaryRing = new THREE.Mesh(
      new THREE.RingGeometry(ARENA_RADIUS - 0.35, ARENA_RADIUS + 0.15, 96),
      borderMat,
    );
    boundaryRing.rotation.x = -Math.PI / 2;
    boundaryRing.position.y = 0.25;
    this.scene.add(boundaryRing);

    // Two slowly levitating ancient monolith stones high above the outer field (like Flow Elements sky boulders)
    const skyRockMat = new THREE.MeshStandardMaterial({
      color: theme === 'citadel' ? 0x475569 : 0x736355,
      roughness: 0.9,
      flatShading: true,
    });
    const monolithDefs = [
      { x: -34, y: 18, z: -32, s: 3.6, phase: 0.2 },
      { x: 36, y: 21, z: -26, s: 4.1, phase: 2.1 },
    ];
    for (const md of monolithDefs) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(md.s, 0), skyRockMat);
      m.scale.set(0.85, 1.45, 0.85);
      m.position.set(md.x, md.y, md.z);
      m.rotation.set(0.2, md.phase, 0.1);
      this.scene.add(m);
      this.floatingMonoliths.push({ mesh: m, baseY: md.y, phase: md.phase });
    }

    // Only 3 Large Sculpted Natural Rock Boulders spaced far apart for tactical cover
    const boulderTex = createBoulderTexture(maxAniso);
    const rockMat = new THREE.MeshStandardMaterial({
      map: boulderTex,
      color: theme === 'volcanic' ? 0x574e4a : theme === 'citadel' ? 0x64748b : 0x78716c,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: theme === 'ruins' ? 0x4d7c0f : theme === 'citadel' ? 0x334155 : 0x713f12,
      roughness: 0.92,
    });

    for (const b of BOULDERS) {
      const gy = groundHeightAt(b.x, b.z);
      const group = new THREE.Group();
      group.position.set(b.x, gy, b.z);

      // Ground contact shadow beneath boulder
      const bShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(b.radius * 3.1, b.radius * 3.1),
        new THREE.MeshBasicMaterial({
          map: this.shadowTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.52,
        }),
      );
      bShadow.rotation.x = -Math.PI / 2;
      bShadow.position.y = 0.04;
      group.add(bShadow);

      // Primary sculpted boulder mass
      const mainMass = new THREE.Mesh(new THREE.DodecahedronGeometry(b.radius, 1), rockMat);
      mainMass.scale.set(1.05, (b.height / b.radius) * 0.65, 0.95);
      mainMass.position.y = b.height * 0.38;
      mainMass.rotation.set(b.seed * 0.4, b.seed, b.seed * 0.2);
      mainMass.castShadow = true;
      mainMass.receiveShadow = true;
      group.add(mainMass);

      // Secondary rocky shoulder outcrops
      for (let s = 0; s < 3; s++) {
        const ang = b.seed + (s * Math.PI * 2) / 3;
        const subR = b.radius * 0.56;
        const sub = new THREE.Mesh(new THREE.DodecahedronGeometry(subR, 0), rockMat);
        sub.position.set(Math.cos(ang) * b.radius * 0.65, subR * 0.52, Math.sin(ang) * b.radius * 0.65);
        sub.scale.set(1.1, 0.85, 1.0);
        sub.rotation.set(s * 0.7, ang, 0.2);
        sub.castShadow = true;
        sub.receiveShadow = true;
        group.add(sub);
      }

      // Mossy cap accent
      const moss = new THREE.Mesh(new THREE.DodecahedronGeometry(b.radius * 0.52, 0), mossMat);
      moss.position.set(0.25, b.height * 0.68, -0.2);
      moss.scale.set(1.2, 0.35, 1.0);
      group.add(moss);

      this.scene.add(group);
    }

    // Wind-Swaying Grass Tufts across the huge open field (reacting dynamically to gusts!)
    const grassCount = 1350;
    const bladeGeo = new THREE.ConeGeometry(0.11, 0.62, 3);
    bladeGeo.translate(0, 0.31, 0);
    const grassMat = new THREE.MeshStandardMaterial({
      color: theme === 'ruins' ? 0x5c943e : theme === 'citadel' ? 0x3b656e : 0x6b7034,
      roughness: 0.86,
    });
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.grassUniforms.uTime;
      shader.uniforms.uGustOrigin = this.grassUniforms.uGustOrigin;
      shader.uniforms.uGustStrength = this.grassUniforms.uGustStrength;
      shader.vertexShader =
        `
        uniform float uTime;
        uniform vec3 uGustOrigin;
        uniform float uGustStrength;
        ` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          float tipWeight = clamp(position.y / 0.62, 0.0, 1.0);
          vec4 instWorld = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sway = sin(uTime * 2.2 + instWorld.x * 0.35 + instWorld.z * 0.28) * 0.14;
          transformed.x += sway * tipWeight;
          transformed.z += cos(uTime * 1.9 + instWorld.z * 0.38) * 0.1 * tipWeight;
          if (uGustStrength > 0.01) {
            vec2 away = instWorld.xz - uGustOrigin.xz;
            float dist = length(away) + 0.001;
            float falloff = smoothstep(16.0, 0.0, dist);
            vec2 push = (away / dist) * falloff * uGustStrength * tipWeight;
            transformed.x += push.x;
            transformed.z += push.y;
          }
        #endif
        `,
      );
    };

    const grassInst = new THREE.InstancedMesh(bladeGeo, grassMat, grassCount);
    let placed = 0;
    for (let i = 0; i < grassCount * 2 && placed < grassCount; i++) {
      const angle = (i * 2.39996) % (Math.PI * 2);
      const rad = Math.sqrt((i + 1) / (grassCount * 2)) * (ARENA_RADIUS + 18);
      const gx = Math.cos(angle) * rad + Math.sin(i * 1.7) * 0.9;
      const gz = Math.sin(angle) * rad + Math.cos(i * 1.3) * 0.9;

      // Skip inside the central stone duel circle & the 3 rock boulders
      if (Math.hypot(gx, gz) < 20.5) continue;
      if (BOULDERS.some((b) => Math.hypot(gx - b.x, gz - b.z) < b.radius + 1.2)) continue;

      const gy = groundHeightAt(gx, gz);
      _dummyObj.position.set(gx, gy, gz);
      _dummyObj.rotation.set(0, angle + (i % 7), 0);
      const s = 0.72 + ((i * 29) % 10) * 0.055;
      _dummyObj.scale.set(s, s * (0.82 + (i % 4) * 0.16), s);
      _dummyObj.updateMatrix();
      grassInst.setMatrixAt(placed, _dummyObj.matrix);

      _colA
        .setHex(theme === 'ruins' ? 0x5c943e : theme === 'citadel' ? 0x3b656e : 0x6b7034)
        .offsetHSL(0, 0, ((placed % 5) - 2) * 0.045);
      grassInst.setColorAt(placed, _colA);
      placed++;
    }
    grassInst.count = placed;
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.computeBoundingSphere();
    this.grassMesh = grassInst;
    this.scene.add(grassInst);

    // Subtle atmospheric breeze motes / sunlit pollen
    const moteCount = 180;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * (ARENA_RADIUS + 10);
      motePos[i * 3] = Math.cos(a) * r;
      motePos[i * 3 + 1] = 0.4 + Math.random() * 10.0;
      motePos[i * 3 + 2] = Math.sin(a) * r;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: theme === 'volcanic' ? 0xfed7aa : theme === 'citadel' ? 0xbae6fd : 0xfef9c3,
      size: 0.17,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.ambientMotes = new THREE.Points(moteGeo, moteMat);
    this.scene.add(this.ambientMotes);

    // Distant Mountain Horizon Peaks & Outer Tree Line (far beyond the playable field)
    const mountainMat = new THREE.MeshStandardMaterial({
      color: theme === 'ruins' ? 0x526478 : theme === 'citadel' ? 0x263147 : 0x5c3e36,
      roughness: 0.95,
      flatShading: true,
    });
    const mountainInst = new THREE.InstancedMesh(new THREE.ConeGeometry(18, 32, 6), mountainMat, 28);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const dist = 112 + (i % 3) * 16;
      const mx = Math.cos(a) * dist;
      const mz = Math.sin(a) * dist;
      const s = 0.9 + ((i * 31) % 10) * 0.11;
      _dummyObj.position.set(mx, 10 * s, mz);
      _dummyObj.rotation.set(0, a + i * 0.3, 0);
      _dummyObj.scale.set(s * 1.4, s * (0.9 + (i % 3) * 0.28), s * 1.2);
      _dummyObj.updateMatrix();
      mountainInst.setMatrixAt(i, _dummyObj.matrix);
    }
    mountainInst.instanceMatrix.needsUpdate = true;
    mountainInst.computeBoundingSphere();
    this.scene.add(mountainInst);

    const treeCount = 42;
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x452b1a, roughness: 0.92 });
    const crownMat = new THREE.MeshStandardMaterial({
      color: theme === 'ruins' ? 0x2f6028 : theme === 'citadel' ? 0x1e3f45 : 0x524c22,
      roughness: 0.88,
      flatShading: true,
    });
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.26, 0.45, 3.4, 6), trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(2.0, 6.4, 7), crownMat, treeCount);
    for (let i = 0; i < treeCount; i++) {
      const a = (i / treeCount) * Math.PI * 2 + (i % 2) * 0.08;
      const dist = ARENA_RADIUS + 14 + ((i * 19) % 22);
      const tx = Math.cos(a) * dist;
      const tz = Math.sin(a) * dist;
      const ty = groundHeightAt(tx, tz);
      const s = 0.85 + ((i * 23) % 10) * 0.045;

      _dummyObj.position.set(tx, ty + 1.6 * s, tz);
      _dummyObj.rotation.set(0, a, 0);
      _dummyObj.scale.setScalar(s);
      _dummyObj.updateMatrix();
      trunks.setMatrixAt(i, _dummyObj.matrix);

      _dummyObj.position.set(tx, ty + 4.7 * s, tz);
      _dummyObj.updateMatrix();
      crowns.setMatrixAt(i, _dummyObj.matrix);

      _colA
        .setHex(theme === 'ruins' ? 0x2f6028 : theme === 'citadel' ? 0x1e3f45 : 0x524c22)
        .offsetHSL(0, 0, ((i % 5) - 2) * 0.03);
      crowns.setColorAt(i, _colA);
    }
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    this.scene.add(trunks);
    this.scene.add(crowns);
  }

  private spawnMatchActors() {
    const { mode, localElement, localName, roomPlayers, network } = this.config;
    const allElements: ElementId[] = ['earth', 'water', 'air', 'fire', 'light', 'mirror', 'blood'];

    const pickBotElement = (exclude: ElementId[]): ElementId => {
      const pool = allElements.filter((e) => !exclude.includes(e));
      return pool[Math.floor(Math.random() * pool.length)] || 'fire';
    };

    const roster: Array<{
      id: string;
      name: string;
      element: ElementId;
      team: 0 | 1;
      isLocal: boolean;
      isAI: boolean;
      peerId?: string;
    }> = [];

    if (network && roomPlayers.length > 0) {
      for (const rp of roomPlayers) {
        roster.push({
          id: rp.peerId,
          name: rp.name,
          element: rp.element,
          team: rp.team,
          isLocal: rp.peerId === network.localPeerId,
          isAI: false,
          peerId: rp.peerId,
        });
      }
      const perTeam = mode === '1v1' ? 1 : 2;
      const used = roster.map((r) => r.element);
      for (const team of [0, 1] as const) {
        while (roster.filter((r) => r.team === team).length < perTeam) {
          const el = pickBotElement(used);
          used.push(el);
          roster.push({
            id: `bot-${team}-${roster.length}`,
            name: ELEMENTS[el].defaultCodename,
            element: el,
            team,
            isLocal: false,
            isAI: true,
          });
        }
      }
    } else {
      const used: ElementId[] = [localElement];
      roster.push({
        id: 'local-player',
        name: localName.trim().toUpperCase() || ELEMENTS[localElement].defaultCodename,
        element: localElement,
        team: 0,
        isLocal: true,
        isAI: false,
      });

      if (mode === '2v2') {
        const allyEl = pickBotElement(used);
        used.push(allyEl);
        roster.push({
          id: 'ally-bot',
          name: ELEMENTS[allyEl].defaultCodename,
          element: allyEl,
          team: 0,
          isLocal: false,
          isAI: true,
        });
      }

      const enemyCount = mode === '1v1' ? 1 : 2;
      for (let i = 0; i < enemyCount; i++) {
        const enemyEl = pickBotElement(used);
        used.push(enemyEl);
        roster.push({
          id: `enemy-bot-${i}`,
          name: ELEMENTS[enemyEl].defaultCodename,
          element: enemyEl,
          team: 1,
          isLocal: false,
          isAI: true,
        });
      }
    }

    const team0Spawns = [new THREE.Vector3(-6, 0, 22), new THREE.Vector3(8, 0, 24)];
    const team1Spawns = [new THREE.Vector3(6, 0, -22), new THREE.Vector3(-8, 0, -24)];
    let t0Idx = 0;
    let t1Idx = 0;

    for (const r of roster) {
      const sp = r.team === 0 ? team0Spawns[t0Idx++ % 2] : team1Spawns[t1Idx++ % 2];
      const cfg = ELEMENTS[r.element];
      const yaw = r.team === 0 ? Math.PI : 0;
      const rig = buildMartialRig(this.scene, this.shadowTex, r.element, r.team);
      const gy = groundHeightAt(sp.x, sp.z);
      rig.root.position.set(sp.x, gy, sp.z);
      rig.root.rotation.y = yaw;

      this.fighters.push({
        id: r.id,
        name: r.name,
        element: r.element,
        team: r.team,
        isLocal: r.isLocal,
        isAI: r.isAI,
        peerId: r.peerId,
        x: sp.x,
        y: gy,
        z: sp.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw,
        prevYaw: yaw,
        yawRate: 0,
        hp: cfg.maxHp,
        maxHp: cfg.maxHp,
        stamina: 100,
        maxStamina: 100,
        specialMeter: 0,
        alive: true,
        cooldowns: { LMB: 0, SHIFT: 0, E: 0, Q: 0, R: 0, TAB: 0 },
        actionPhase: 'idle',
        actionTimer: 0,
        actionDuration: 0.1,
        pendingAbility: null,
        pendingAimDir: new THREE.Vector3(0, 0, r.team === 0 ? -1 : 1),
        activeStance: 'earth_flick',
        tetheredBy: null,
        tetherTimer: 0,
        hitFlashTimer: 0,
        wasAirborne: false,
        landSquashTimer: 0,
        gustForce: 0,
        isFlying: false,
        canDoubleJump: true,
        airFlipTimer: 0,
        flyTrailTimer: 0,
        prevJumpPressed: false,
        flurryShotsLeft: 0,
        flurryTick: 0,
        aiThinkTimer: 0.25,
        aiStrafeDir: Math.random() > 0.5 ? 1 : -1,
        aiFlyTimer: 0,
        remoteTargetX: sp.x,
        remoteTargetY: gy,
        remoteTargetZ: sp.z,
        remoteTargetYaw: yaw,
        rig,
      });

      if (r.isLocal) {
        this.camYaw = yaw;
        this.camCurrentPos.set(sp.x, gy + 5.8, sp.z + 13);
      }
    }
  }

  private handleResize() {
    if (this.disposed) return;
    const w = this.config.mountEl.clientWidth || window.innerWidth;
    const h = this.config.mountEl.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.resolution.set(w, h);
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
    const wasDown = this.keys.has(e.code);
    this.keys.add(e.code);
    if (!this.matchRunning || this.matchEnded) return;
    if (e.code === 'Space' && !wasDown) this.localJumpQueued = true;
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !wasDown) this.triggerAbility('SHIFT');
    if (e.code === 'KeyE' && !wasDown) this.triggerAbility('E');
    if (e.code === 'KeyQ' && !wasDown) this.triggerAbility('Q');
    if (e.code === 'KeyR' && !wasDown) this.triggerAbility('R');
    if (e.code === 'Tab' && !wasDown) this.triggerAbility('TAB');
  }

  private handleKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
  }

  private handleMouseDown(e: MouseEvent) {
    soundEngine.unlock();
    if (e.button !== 0) return;
    // Ignore synthetic mousedown events generated after mobile touch taps
    if (this.lastTouchTime > 0 && performance.now() - this.lastTouchTime < 750) {
      return;
    }
    const isTouch = 'ontouchstart' in window && navigator.maxTouchPoints > 0;
    if (!isTouch && !this.pointerLocked && this.renderer.domElement.requestPointerLock) {
      try {
        this.renderer.domElement.requestPointerLock();
      } catch {
        // ignore pointer lock rejection
      }
    }
    this.triggerAbility('LMB');
  }

  private handleMouseMove(e: MouseEvent) {
    if (this.pointerLocked || (e.buttons & 7) !== 0) {
      let dx = e.movementX;
      let dy = e.movementY;
      if (dx === 0 && dy === 0 && this.lastMouseX !== null && this.lastMouseY !== null) {
        dx = e.clientX - this.lastMouseX;
        dy = e.clientY - this.lastMouseY;
      }
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      const sens = 0.0032 * this.camSensitivity;
      this.camYaw -= dx * sens;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens * 0.9, -1.32, 1.32);
    } else {
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  }

  private getLocalInput(): PlayerInputState {
    let mx = this.touchMoveX;
    let mz = this.touchMoveZ;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;

    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }

    const castQueue = [...this.localCastQueue];
    this.localCastQueue.length = 0;
    const jump = this.localJumpQueued;
    this.localJumpQueued = false;
    const flyHeld = this.keys.has('Space') || this.touchFlyHeld;

    return {
      moveX: mx,
      moveZ: mz,
      yaw: this.camYaw,
      pitch: this.camPitch,
      jump,
      flyHeld,
      castQueue,
    };
  }

  private triggerWindGust(pos: THREE.Vector3, strength: number) {
    this.grassUniforms.uGustOrigin.value.copy(pos);
    this.grassUniforms.uGustStrength.value = Math.max(this.grassUniforms.uGustStrength.value, strength);
    for (const f of this.fighters) {
      const dist = Math.hypot(f.x - pos.x, f.z - pos.z);
      if (dist < 16) {
        f.gustForce = Math.max(f.gustForce, strength * (1 - dist / 16));
      }
    }
  }

  private spawnTransientLight(pos: THREE.Vector3, color: string, intensity: number, distance = 14, maxAge = 0.32) {
    if (this.quality !== 'high' || this.isSoftwareGl || this.flashLights.length > 5) return;
    const light = new THREE.PointLight(color, intensity, distance, 2);
    light.position.copy(pos);
    this.scene.add(light);
    this.flashLights.push({ light, age: 0, maxAge, baseIntensity: intensity });
  }

  // Real-time temporary battle scar decals & self-healing rock formations (auto-restore in 4–6s)
  private spawnBattleScar(pos: THREE.Vector3, element: ElementId, scale = 3.2, withTempRocks = false) {
    if (this.battleScars.length > 36) {
      const oldest = this.battleScars.shift();
      if (oldest) {
        this.scene.remove(oldest.mesh);
        oldest.mats.forEach((m) => m.dispose());
      }
    }

    const gy = groundHeightAt(pos.x, pos.z);
    const scarGroup = new THREE.Group();
    scarGroup.position.set(pos.x, gy + 0.04, pos.z);

    const decalMat = new THREE.MeshStandardMaterial({
      map: this.scarTextures[element],
      transparent: true,
      opacity: element === 'air' ? 0.65 : 0.88,
      depthWrite: false,
      roughness: element === 'water' ? 0.12 : 0.9,
      metalness: element === 'mirror' ? 0.8 : 0.05,
      emissive: element === 'fire' ? new THREE.Color(0x9a3412) : element === 'light' ? new THREE.Color(0xfacc15) : new THREE.Color(0x000000),
      emissiveIntensity: element === 'fire' ? 0.45 : element === 'light' ? 0.35 : 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    const decal = new THREE.Mesh(this.sharedScarGeo, decalMat);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = Math.random() * Math.PI * 2;
    decal.scale.setScalar(scale);
    scarGroup.add(decal);

    const mats: THREE.Material[] = [decalMat];
    let sinkDepth = 0;

    if (withTempRocks && (element === 'earth' || element === 'water')) {
      sinkDepth = 1.65;
      const chunkMat = new THREE.MeshStandardMaterial({
        color: element === 'water' ? 0xbae6fd : 0x6b4c35,
        emissive: element === 'water' ? 0x0284c7 : 0x000000,
        emissiveIntensity: element === 'water' ? 0.35 : 0,
        roughness: element === 'water' ? 0.12 : 0.9,
        flatShading: true,
        transparent: true,
        opacity: element === 'water' ? 0.82 : 1.0,
      });
      mats.push(chunkMat);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + Math.random() * 0.5;
        const spire = new THREE.Mesh(this.sharedConeGeo, chunkMat);
        spire.position.set(Math.cos(a) * scale * 0.24, 0.55, Math.sin(a) * scale * 0.24);
        spire.scale.set(0.65, 1.15 - k * 0.12, 0.65);
        spire.rotation.set((Math.random() - 0.5) * 0.35, a, (Math.random() - 0.5) * 0.35);
        spire.castShadow = true;
        scarGroup.add(spire);
      }
    }

    this.scene.add(scarGroup);
    this.battleScars.push({
      mesh: scarGroup,
      mats,
      baseY: gy + 0.04,
      sinkDepth,
      age: 0,
      holdSec: 3.4 + Math.random() * 0.8,
      fadeSec: 1.6,
    });
  }

  private updateBattleScars(dt: number) {
    for (let i = this.battleScars.length - 1; i >= 0; i--) {
      const sc = this.battleScars[i];
      sc.age += dt;
      if (sc.age >= sc.holdSec + sc.fadeSec) {
        this.scene.remove(sc.mesh);
        sc.mats.forEach((m) => m.dispose());
        this.battleScars.splice(i, 1);
        continue;
      }
      if (sc.age > sc.holdSec) {
        const k = (sc.age - sc.holdSec) / sc.fadeSec;
        const inv = Math.max(0, 1 - k);
        for (const m of sc.mats) {
          const mat = m as THREE.MeshStandardMaterial;
          mat.opacity = inv * 0.88;
          if (mat.emissiveIntensity > 0) {
            mat.emissiveIntensity *= inv;
          }
        }
        if (sc.sinkDepth > 0) {
          sc.mesh.position.y = sc.baseY - sc.sinkDepth * k;
        }
      }
    }
  }

  private tick = () => {
    if (this.disposed) return;

    let rawDt = Math.min(0.05, this.clock.getDelta());
    if (rawDt <= 0) rawDt = 0.016;

    // Micro hit-stop on heavy 30+ damage impacts
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt;
      rawDt *= 0.1;
    }

    if (!this.matchRunning && !this.matchEnded) {
      this.countdownSec -= rawDt;
      this.countdownFlareTimer -= rawDt;
      if (this.countdownFlareTimer <= 0) {
        this.countdownFlareTimer = 0.16;
        for (const f of this.fighters) {
          const cfg = ELEMENTS[f.element];
          const ang = this.countdownSec * 4.2 + Math.random() * 0.7;
          const flarePos = new THREE.Vector3(f.x + Math.cos(ang) * 2.1, f.y + 0.28, f.z + Math.sin(ang) * 2.1);
          this.spawnBurstParticles(flarePos, cfg.primaryColor, 2, 3.8);
          this.spawnBurstParticles(flarePos, cfg.secondaryColor, 1, 3.0);
        }
      }
      const ceilVal = Math.ceil(this.countdownSec);
      if (ceilVal < this.lastCountdownBeep && ceilVal >= 1 && ceilVal <= 3) {
        this.lastCountdownBeep = ceilVal;
        soundEngine.playCountdown(false);
      }
      if (this.countdownSec <= 0.4) {
        this.matchRunning = true;
        soundEngine.playCountdown(true);
        this.pushCallout('FIGHT!', '#fbbf24', 'OPEN BATTLEFIELD · FLY & BEND');
      }
    }

    for (const fm of this.floatingMonoliths) {
      fm.mesh.position.y = fm.baseY + Math.sin(this.matchElapsed * 0.8 + fm.phase) * 0.95;
      fm.mesh.rotation.y += rawDt * 0.08;
    }

    let simDt = rawDt;
    if (this.matchEnded && this.koSlowMoTimer > 0) {
      this.koSlowMoTimer -= rawDt;
      simDt *= 0.25;
    }

    if (this.matchRunning && !this.matchEnded) {
      this.matchElapsed += simDt;
    }

    // Update grass wind shader & ambient motes
    this.grassUniforms.uTime.value += rawDt;
    this.grassUniforms.uGustStrength.value = THREE.MathUtils.damp(this.grassUniforms.uGustStrength.value, 0, 5, rawDt);
    if (this.ambientMotes && this.ambientMotes.visible) {
      const posAttr = this.ambientMotes.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let px = posAttr.getX(i) + Math.sin(this.matchElapsed + i) * 0.45 * rawDt;
        let py = posAttr.getY(i) + (0.28 + (i % 3) * 0.15) * rawDt;
        if (py > 10.5) py = 0.4;
        if (px > ARENA_RADIUS + 10) px = -ARENA_RADIUS;
        posAttr.setXY(i, px, py);
      }
      posAttr.needsUpdate = true;
    }

    const localFighter = this.fighters.find((f) => f.isLocal);
    const localInput = this.getLocalInput();

    if (this.config.network && !this.config.network.isHost) {
      this.netSyncTimer += rawDt;
      if (this.netSyncTimer >= 0.033 || localInput.castQueue.length > 0 || localInput.jump) {
        this.netSyncTimer = 0;
        this.config.network.sendToHost({ type: 'input', input: localInput });
      }
      for (const f of this.fighters) {
        for (const k of ['LMB', 'SHIFT', 'E', 'Q', 'R', 'TAB'] as AbilitySlotKey[]) {
          if (f.cooldowns[k] > 0) f.cooldowns[k] = Math.max(0, f.cooldowns[k] - rawDt);
        }
        if (f.hitFlashTimer > 0) f.hitFlashTimer = Math.max(0, f.hitFlashTimer - rawDt);
        if (f.landSquashTimer > 0) f.landSquashTimer = Math.max(0, f.landSquashTimer - rawDt);
        if (f.gustForce > 0) f.gustForce = Math.max(0, f.gustForce - rawDt * 2.5);
        if (f.airFlipTimer > 0) f.airFlipTimer = Math.max(0, f.airFlipTimer - rawDt);

        const prevX = f.x;
        const prevZ = f.z;
        f.prevYaw = f.yaw;
        f.x = THREE.MathUtils.damp(f.x, f.remoteTargetX, 16, rawDt);
        f.y = THREE.MathUtils.damp(f.y, f.remoteTargetY, 16, rawDt);
        f.z = THREE.MathUtils.damp(f.z, f.remoteTargetZ, 16, rawDt);
        f.vx = (f.x - prevX) / Math.max(0.008, rawDt);
        f.vz = (f.z - prevZ) / Math.max(0.008, rawDt);
        f.isFlying = f.y > groundHeightAt(f.x, f.z) + 1.8;
        f.yaw = this.dampAngle(f.yaw, f.remoteTargetYaw, 16, rawDt);
        f.yawRate = (f.yaw - f.prevYaw) / Math.max(0.008, rawDt);
        f.rig.root.position.set(f.x, f.y, f.z);
        f.rig.root.rotation.y = f.yaw;
      }
    } else {
      for (const f of this.fighters) {
        if (!f.alive) continue;
        if (f.isLocal) {
          this.simulateFighter(f, localInput, simDt);
        } else if (f.isAI) {
          const aiInput = this.computeAIInput(f, simDt);
          this.simulateFighter(f, aiInput, simDt);
        } else if (f.peerId) {
          const rem = this.remoteInputs.get(f.peerId) || {
            moveX: 0,
            moveZ: 0,
            yaw: f.yaw,
            pitch: 0.24,
            jump: false,
            flyHeld: false,
            castQueue: [],
          };
          this.simulateFighter(f, rem, simDt);
          rem.castQueue = [];
          rem.jump = false;
        }
      }

      if (this.config.network && this.config.network.isHost) {
        this.netSyncTimer += rawDt;
        if (this.netSyncTimer >= 0.04) {
          this.netSyncTimer = 0;
          this.config.network.broadcast({
            type: 'snapshot',
            time: this.matchElapsed,
            fighters: this.fighters.map((f) => ({
              id: f.id,
              x: f.x,
              y: f.y,
              z: f.z,
              yaw: f.yaw,
              hp: f.hp,
              stamina: f.stamina,
              meter: f.specialMeter,
              action: f.actionPhase,
              tethered: f.tetheredBy !== null,
              alive: f.alive,
            })),
          });
        }
      }
    }

    this.updateGroundLines(simDt);
    this.updateOrbitSets(simDt);
    this.updateDecoys(simDt);
    this.updateBarriers(simDt);
    this.updateProjectiles(simDt);
    this.updateTethers(simDt);
    this.updateParticlesAndRings(simDt);
    this.updateBattleScars(simDt);

    for (const f of this.fighters) {
      const gy = groundHeightAt(f.x, f.z);
      const progress = f.actionDuration > 0 ? 1 - f.actionTimer / f.actionDuration : 1;
      updateMartialRigAnimation(f.rig, {
        dt: rawDt,
        elapsed: this.matchElapsed + this.countdownSec,
        x: f.x,
        y: f.y,
        z: f.z,
        groundY: gy,
        vx: f.vx,
        vy: f.vy,
        vz: f.vz,
        yaw: f.yaw,
        yawRate: f.yawRate,
        alive: f.alive,
        element: f.element,
        actionPhase: f.actionPhase,
        phaseProgress: progress,
        activeStance: f.activeStance,
        specialMeter: f.specialMeter,
        hitFlashTimer: f.hitFlashTimer,
        landSquashTimer: f.landSquashTimer,
        gustForce: f.gustForce,
        isFlying: f.isFlying,
        airFlipTimer: f.airFlipTimer,
      });
    }

    this.updateCamera(localFighter, rawDt);

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.032) {
      const elapsedHudDt = this.hudEmitTimer;
      this.hudEmitTimer = 0;
      this.emitHUD(elapsedHudDt);
    }

    if (this.composer && !this.isSoftwareGl && this.quality === 'high') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void) {
    try {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } catch {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private dampAngle(current: number, target: number, lambda: number, dt: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  private simulateFighter(f: FighterActor, input: PlayerInputState, dt: number) {
    const cfg = ELEMENTS[f.element];
    f.prevYaw = f.yaw;

    for (const k of ['LMB', 'SHIFT', 'E', 'Q', 'R', 'TAB'] as AbilitySlotKey[]) {
      if (f.cooldowns[k] > 0) f.cooldowns[k] = Math.max(0, f.cooldowns[k] - dt);
    }
    if (!f.isFlying) {
      f.stamina = Math.min(f.maxStamina, f.stamina + cfg.staminaRegen * dt);
    }
    if (f.hitFlashTimer > 0) f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
    if (f.landSquashTimer > 0) f.landSquashTimer = Math.max(0, f.landSquashTimer - dt);
    if (f.gustForce > 0) f.gustForce = Math.max(0, f.gustForce - dt * 2.5);
    if (f.airFlipTimer > 0) f.airFlipTimer = Math.max(0, f.airFlipTimer - dt);

    if (this.matchRunning && !this.matchEnded) {
      f.specialMeter = Math.min(100, f.specialMeter + 3.2 * dt);
    }

    if (f.tetheredBy) {
      f.tetherTimer -= dt;
      const caster = this.fighters.find((o) => o.id === f.tetheredBy);
      if (caster && caster.alive && f.tetherTimer > 0) {
        _v1.set(caster.x - f.x, 0, caster.z - f.z);
        const dist = _v1.length();
        if (dist > 2.2) {
          _v1.normalize().multiplyScalar(6.5 * dt);
          f.x += _v1.x;
          f.z += _v1.z;
        }
      } else {
        f.tetheredBy = null;
        f.tetherTimer = 0;
      }
    }

    if (f.flurryShotsLeft > 0) {
      f.flurryTick -= dt;
      if (f.flurryTick <= 0) {
        f.flurryShotsLeft--;
        f.flurryTick = 0.11;
        const dir = f.pendingAimDir.clone().normalize();
        f.vx = dir.x * 29;
        f.vz = dir.z * 29;
        this.spawnBurstParticles(new THREE.Vector3(f.x, f.y + 1.1, f.z), cfg.primaryColor, 9, 10);
        this.spawnRing(new THREE.Vector3(f.x, f.y + 1.0, f.z), cfg.secondaryColor, 0.35, 2.4, 0.24);
        this.triggerWindGust(new THREE.Vector3(f.x, f.y, f.z), 1.4);
        this.checkMeleeArcHit(f, dir, 5.2, 10, 7, ELEMENTS.air.abilities.R);
      }
    }

    // 3-phase keyframe action state machine
    if (f.actionPhase === 'windup') {
      f.actionTimer -= dt;
      if (f.actionTimer <= 0 && f.pendingAbility) {
        const ab = f.pendingAbility;
        f.pendingAbility = null;
        this.executeAbilityRelease(f, ab);
        f.actionPhase = 'release';
        f.actionDuration = 0.16;
        f.actionTimer = 0.16;
      }
    } else if (f.actionPhase === 'release') {
      f.actionTimer -= dt;
      if (f.actionTimer <= 0) {
        f.actionPhase = 'recovery';
        f.actionDuration = 0.14;
        f.actionTimer = 0.14;
      }
    } else if (f.actionPhase === 'recovery' || f.actionPhase === 'dash' || f.actionPhase === 'hit') {
      f.actionTimer -= dt;
      if (f.actionTimer <= 0) {
        f.actionPhase = 'idle';
      }
    }

    if (this.matchRunning && !this.matchEnded && input.castQueue.length > 0) {
      for (const slot of input.castQueue) {
        if (f.tetheredBy && (slot === 'SHIFT' || slot === 'TAB') && f.stamina >= 12) {
          f.stamina -= 12;
          f.tetheredBy = null;
          f.tetherTimer = 0;
          for (let ti = this.tethers.length - 1; ti >= 0; ti--) {
            if (this.tethers[ti].targetId === f.id) {
              this.scene.remove(this.tethers[ti].mesh);
              this.tethers[ti].mesh.geometry.dispose();
              (this.tethers[ti].mesh.material as THREE.Material).dispose();
              this.tethers.splice(ti, 1);
            }
          }
          soundEngine.playBrokeFree();
          this.pushCallout('BROKE FREE', '#38bdf8', `${f.name} SNAPPED THE TETHER`);
          this.spawnRing(new THREE.Vector3(f.x, f.y + 1.0, f.z), '#bae6fd', 0.4, 3.6, 0.35);
          this.spawnBurstParticles(new THREE.Vector3(f.x, f.y + 1.1, f.z), '#e0f2fe', 16, 11);
        }

        // Allow SHIFT dash/escape to cancel windup/release/recovery anytime, and attacks to chain out of recovery/dash/late-release
        const canDashCancel =
          slot === 'SHIFT' &&
          f.actionPhase !== 'dash' &&
          f.actionPhase !== 'hit' &&
          f.actionPhase !== 'ko';
        const canComboChain =
          f.actionPhase === 'idle' ||
          f.actionPhase === 'move' ||
          f.actionPhase === 'recovery' ||
          f.actionPhase === 'dash' ||
          (f.actionPhase === 'release' && f.actionTimer <= 0.09);

        if (canDashCancel || canComboChain) {
          const ability = this.resolveSlotAbility(f, slot);
          if (
            ability &&
            f.cooldowns[slot] <= 0 &&
            f.stamina >= ability.staminaCost &&
            f.specialMeter >= ability.meterCost
          ) {
            f.stamina -= ability.staminaCost;
            if (ability.meterCost > 0) f.specialMeter = Math.max(0, f.specialMeter - ability.meterCost);
            f.cooldowns[slot] = ability.cooldown;
            f.yaw = input.yaw;
            const cosP = Math.cos(input.pitch);
            f.pendingAimDir
              .set(
                -Math.sin(input.yaw) * cosP,
                -Math.sin(input.pitch) * 0.92,
                -Math.cos(input.yaw) * cosP,
              )
              .normalize();
            f.pendingAbility = ability;
            f.activeStance = ability.stance;
            f.actionPhase = 'windup';
            f.actionDuration = Math.max(0.035, ability.windupSec);
            f.actionTimer = f.actionDuration;
            soundEngine.playCast(f.element, ability.stance, ability.tier === 'big');

            // Windup elemental chakra gather ring & hand sparks
            const chargePos = new THREE.Vector3(
              f.x + f.pendingAimDir.x * 0.65,
              f.y + 1.28,
              f.z + f.pendingAimDir.z * 0.65,
            );
            this.spawnRing(new THREE.Vector3(f.x, f.y + 0.16, f.z), cfg.primaryColor, 0.28, 2.2, 0.22);
            this.spawnBurstParticles(chargePos, cfg.secondaryColor, ability.tier === 'big' ? 10 : 5, 4.5);
            if (slot === 'SHIFT') break;
          }
        }
      }
    }

    const gY = groundHeightAt(f.x, f.z);
    const airborne = f.y > gY + 0.16;

    // Allow full movement steering & jumping simultaneously while casting/recovering so mobile multi-touch never locks movement!
    const canSteer = f.actionPhase !== 'dash' && f.actionPhase !== 'hit' && f.actionPhase !== 'ko';
    if (canSteer && this.matchRunning) {
      const slowMult = (f.tetheredBy ? 0.62 : 1) * (f.actionPhase === 'windup' ? 0.85 : 1);
      const airBoost = f.isFlying ? 1.22 : 1.0;
      const moveSpeed = cfg.moveSpeed * slowMult * airBoost;
      const forwardX = -Math.sin(input.yaw);
      const forwardZ = -Math.cos(input.yaw);
      const rightX = Math.cos(input.yaw);
      const rightZ = -Math.sin(input.yaw);

      const wishX = forwardX * -input.moveZ + rightX * input.moveX;
      const wishZ = forwardZ * -input.moveZ + rightZ * input.moveX;
      const wishLen = Math.hypot(wishX, wishZ);

      if (wishLen > 0.05) {
        const nx = wishX / wishLen;
        const nz = wishZ / wishLen;
        f.vx = THREE.MathUtils.damp(f.vx, nx * moveSpeed, f.isFlying ? 9 : 13, dt);
        f.vz = THREE.MathUtils.damp(f.vz, nz * moveSpeed, f.isFlying ? 9 : 13, dt);
        if (f.actionPhase === 'idle') f.actionPhase = 'move';
      } else {
        f.vx = THREE.MathUtils.damp(f.vx, 0, f.isFlying ? 6 : 13, dt);
        f.vz = THREE.MathUtils.damp(f.vz, 0, f.isFlying ? 6 : 13, dt);
        if (f.actionPhase === 'move') f.actionPhase = 'idle';
      }

      f.yaw = this.dampAngle(f.yaw, input.yaw, 14, dt);

      // Ground Jump -> Mid-Air Double Jump Flip -> Aerial Flight/Glide
      if (input.jump && !airborne) {
        f.vy = 11.4;
        f.canDoubleJump = true;
        this.spawnBurstParticles(new THREE.Vector3(f.x, gY + 0.1, f.z), '#cbd5e1', 6, 5);
        this.spawnRing(new THREE.Vector3(f.x, gY + 0.1, f.z), cfg.primaryColor, 0.3, 1.8, 0.25);
      } else if (input.jump && airborne && f.canDoubleJump && f.stamina >= 10) {
        f.canDoubleJump = false;
        f.isFlying = true;
        f.stamina -= 10;
        f.vy = 10.2;
        f.airFlipTimer = 0.42;
        this.spawnRing(new THREE.Vector3(f.x, f.y + 0.3, f.z), cfg.primaryColor, 0.35, 2.4, 0.28);
        this.spawnBurstParticles(new THREE.Vector3(f.x, f.y + 0.2, f.z), cfg.secondaryColor, 10, 8);
      }
    } else {
      f.vx = THREE.MathUtils.damp(f.vx, 0, 6, dt);
      f.vz = THREE.MathUtils.damp(f.vz, 0, 6, dt);
    }

    // Aerial Flight / Hover-Glide physics when holding Space (or touch Fly) mid-air
    const maxFlightAlt = gY + 14.5;
    if (this.matchRunning && airborne && input.flyHeld && f.stamina > 2 && !f.tetheredBy) {
      f.isFlying = true;
      f.stamina = Math.max(0, f.stamina - 12.5 * dt);
      const targetRise = f.y < maxFlightAlt ? 4.4 : 0.2;
      f.vy = THREE.MathUtils.damp(f.vy, targetRise, 7, dt);
    } else if (f.isFlying && airborne && f.vy < 0 && f.stamina > 2) {
      // Gentle aerial glide descent until touching down
      f.vy = Math.max(-3.6, f.vy - 9 * dt);
    } else {
      if (!airborne) f.isFlying = false;
      f.vy -= 24 * dt;
    }

    // Volumetric jet-propulsion elemental stream + trailing smoke during dashes & flight
    if ((f.isFlying || f.actionPhase === 'dash') && this.matchRunning) {
      f.flyTrailTimer -= dt;
      if (f.flyTrailTimer <= 0) {
        f.flyTrailTimer = f.actionPhase === 'dash' ? 0.032 : 0.052;
        const jetPos = new THREE.Vector3(f.x, f.y + (f.actionPhase === 'dash' ? 0.42 : 0.14), f.z);
        this.spawnBurstParticles(jetPos, cfg.secondaryColor, f.actionPhase === 'dash' ? 3 : 2, 4.2);
        this.spawnBurstParticles(jetPos, cfg.primaryColor, f.actionPhase === 'dash' ? 3 : 1, 3.4);
        this.spawnBurstParticles(jetPos, '#3f3f46', f.actionPhase === 'dash' ? 2 : 1, 2.6);
      }
    }

    // Yaw velocity for cloth whip & banking
    let dyaw = f.yaw - f.prevYaw;
    if (dyaw > Math.PI) dyaw -= Math.PI * 2;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    f.yawRate = dyaw / Math.max(0.008, dt);

    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.z += f.vz * dt;

    const floorY = groundHeightAt(f.x, f.z);
    if (f.y <= floorY) {
      if (f.wasAirborne && f.vy < -5.2) {
        f.landSquashTimer = 0.18;
        this.spawnBurstParticles(new THREE.Vector3(f.x, floorY + 0.12, f.z), '#a8a29e', 7, 5.5);
      }
      f.y = floorY;
      f.vy = 0;
      f.wasAirborne = false;
      f.isFlying = false;
      f.canDoubleJump = true;
    } else if (f.y > floorY + 0.25) {
      f.wasAirborne = true;
    }

    // Collision against the 3 natural rock boulders (unless flying cleanly over top)
    for (const b of BOULDERS) {
      const boulderTop = groundHeightAt(b.x, b.z) + b.height;
      if (f.y > boulderTop - 0.35) continue;
      const dx = f.x - b.x;
      const dz = f.z - b.z;
      const dist = Math.hypot(dx, dz);
      const minDist = b.radius + 0.72;
      if (dist < minDist && dist > 0.001) {
        f.x = b.x + (dx / dist) * minDist;
        f.z = b.z + (dz / dist) * minDist;
      }
    }

    const r = Math.hypot(f.x, f.z);
    if (r > ARENA_RADIUS - 1.0) {
      const s = (ARENA_RADIUS - 1.0) / r;
      f.x *= s;
      f.z *= s;
    }

    f.rig.root.position.set(f.x, f.y, f.z);
    f.rig.root.rotation.y = f.yaw;
  }

  private resolveSlotAbility(f: FighterActor, slot: AbilitySlotKey): AbilityDef {
    const cfg = ELEMENTS[f.element];
    if (slot === 'TAB') {
      return cfg.tabFollowup;
    }
    return cfg.abilities[slot];
  }

  private executeAbilityRelease(f: FighterActor, ability: AbilityDef) {
    const cfg = ELEMENTS[f.element];
    const dir = f.pendingAimDir.clone().normalize();
    const flatDir = new THREE.Vector3(dir.x, 0, dir.z).normalize();
    if (flatDir.lengthSq() < 0.01) flatDir.set(0, 0, -1);

    const floorY = groundHeightAt(f.x, f.z);
    const isAirCast = f.y > floorY + 2.2;

    if (this.config.network?.isHost) {
      this.config.network.broadcast({
        type: 'event',
        eventName: 'cast',
        payload: {
          fighterId: f.id,
          slot: ability.slot,
          dirX: dir.x,
          dirY: dir.y,
          dirZ: dir.z,
        },
      });
    }

    if (ability.tier !== 'small' || ability.id === 'air_mach') {
      this.pushCallout(ability.callout, cfg.primaryColor, f.name);
      if (this.config.network?.isHost) {
        this.config.network.broadcast({
          type: 'event',
          eventName: 'callout',
          payload: { text: ability.callout, color: cfg.primaryColor, subtext: f.name },
        });
      }
    }

    // Launch raised barrier forward on TAB
    if (ability.slot === 'TAB' && (f.element === 'earth' || f.element === 'water' || f.element === 'mirror')) {
      const wallIdx = this.barriers.findIndex((b) => b.ownerId === f.id);
      if (wallIdx >= 0) {
        const wall = this.barriers[wallIdx];
        this.barriers.splice(wallIdx, 1);
        this.launchWallAsProjectile(f, wall, dir, ability);
        return;
      }
    }

    const spawnPos = new THREE.Vector3(f.x + dir.x * 1.15, f.y + 1.25 + dir.y * 0.4, f.z + dir.z * 1.15);

    if (f.isLocal && ability.tier === 'big') {
      this.cameraShakeVec.addScaledVector(flatDir, -0.35);
    }

    switch (ability.style) {
      case 'melee_dash': {
        f.actionPhase = 'dash';
        f.actionDuration = 0.24;
        f.actionTimer = 0.24;
        if (isAirCast) {
          // Full 3D aerial dash + acrobatic flip
          f.vx = dir.x * ability.speed;
          f.vy = Math.max(-14, dir.y * ability.speed * 0.72 + 2.5);
          f.vz = dir.z * ability.speed;
          f.airFlipTimer = 0.42;
        } else {
          f.vx = flatDir.x * ability.speed;
          f.vz = flatDir.z * ability.speed;
          if (ability.id === 'fire_dash' || ability.id === 'air_glide' || ability.id === 'light_step') {
            f.vy = Math.max(f.vy, 4.2);
          }
        }
        this.spawnBurstParticles(new THREE.Vector3(f.x, f.y + 0.5, f.z), cfg.secondaryColor, 12, 11);
        this.spawnBurstParticles(new THREE.Vector3(f.x, f.y + 0.6, f.z), cfg.primaryColor, 14, 10);
        this.spawnBurstParticles(new THREE.Vector3(f.x, f.y + 0.5, f.z), '#3f3f46', 8, 7);
        this.spawnRing(new THREE.Vector3(f.x, f.y + 0.9, f.z), cfg.secondaryColor, 0.35, 3.2, 0.28);
        this.triggerWindGust(new THREE.Vector3(f.x, f.y, f.z), 1.5);

        if (ability.id === 'air_thousand') {
          f.flurryShotsLeft = 3;
          f.flurryTick = 0.02;
        } else if (ability.damage > 0) {
          this.checkMeleeArcHit(f, flatDir, 5.2, ability.damage, ability.knockback, ability);
          this.spawnProjectile(f, spawnPos, dir, ability, 0.58);
        }
        break;
      }

      case 'projectile':
      case 'boomerang': {
        this.spawnProjectile(f, spawnPos, dir, ability, ability.tier === 'big' ? 0.95 : 0.48);
        this.spawnBurstParticles(spawnPos, cfg.secondaryColor, 8, 7);
        if (ability.tier !== 'small' || ability.style === 'boomerang') {
          this.spawnSpinKickRibbon(f, dir, cfg.primaryColor, cfg.secondaryColor);
        }
        this.spawnTransientLight(spawnPos, cfg.primaryColor, 2.6, 12, 0.22);
        break;
      }

      case 'ground_line': {
        const startGround = new THREE.Vector3(
          f.x + flatDir.x * 2.0,
          groundHeightAt(f.x + flatDir.x * 2.0, f.z + flatDir.z * 2.0),
          f.z + flatDir.z * 2.0,
        );
        this.groundLines.push({
          id: this.nextId++,
          ownerId: f.id,
          team: f.team,
          element: f.element,
          ability,
          origin: startGround,
          dir: flatDir.clone(),
          spawnedCount: 0,
          totalSpikes: 8,
          timer: 0,
          hitIds: new Set(),
        });
        break;
      }

      case 'barrier': {
        const wallPos = new THREE.Vector3(
          f.x + flatDir.x * 3.0,
          groundHeightAt(f.x + flatDir.x * 3.0, f.z + flatDir.z * 3.0),
          f.z + flatDir.z * 3.0,
        );
        const wallGroup = this.buildBarrierMesh(f.element, flatDir);
        wallGroup.position.copy(wallPos);
        this.scene.add(wallGroup);
        this.barriers.push({
          id: this.nextId++,
          ownerId: f.id,
          team: f.team,
          element: f.element,
          mesh: wallGroup,
          pos: wallPos,
          dir: flatDir.clone(),
          width: 4.1,
          height: 2.9,
          hp: 95,
          age: 0,
          maxAge: 6.0,
          isReflective: f.element === 'mirror',
          isIce: f.element === 'water',
        });
        this.spawnRing(wallPos.clone().add(new THREE.Vector3(0, 0.2, 0)), cfg.primaryColor, 0.6, 3.8, 0.35);
        this.spawnBurstParticles(wallPos.clone().add(new THREE.Vector3(0, 0.6, 0)), cfg.primaryColor, 18, 9);
        this.spawnBattleScar(wallPos, f.element, 4.4, false);
        break;
      }

      case 'wave_area': {
        if (ability.id === 'fire_phoenix') {
          if (isAirCast) {
            // Diving phoenix strike from the sky!
            f.vx = dir.x * 30;
            f.vy = Math.min(-6, dir.y * 28);
            f.vz = dir.z * 30;
            f.airFlipTimer = 0.42;
          } else {
            f.vx = flatDir.x * 27;
            f.vz = flatDir.z * 27;
            f.vy = 6.8;
          }
        }
        this.spawnWaveVisualAndHit(f, spawnPos, dir, flatDir, ability, isAirCast);
        break;
      }

      case 'beam': {
        this.fireSolarBeam(f, spawnPos, dir, ability);
        break;
      }

      case 'orbit_barrage': {
        this.spawnOrbitBarrage(f, ability, dir);
        break;
      }

      case 'decoy': {
        const decoyPos = new THREE.Vector3(
          f.x + flatDir.x * 2.4,
          groundHeightAt(f.x + flatDir.x * 2.4, f.z + flatDir.z * 2.4),
          f.z + flatDir.z * 2.4,
        );
        const rig = buildMartialRig(this.scene, this.shadowTex, 'mirror', f.team, true);
        rig.root.position.copy(decoyPos);
        rig.root.rotation.y = f.yaw;
        this.decoys.push({
          id: this.nextId++,
          ownerId: f.id,
          team: f.team,
          rig,
          pos: decoyPos,
          yaw: f.yaw,
          age: 0,
          maxAge: 4.5,
          shootTimer: 0.9,
        });
        this.spawnRing(decoyPos.clone().add(new THREE.Vector3(0, 1, 0)), '#e2e8f0', 0.4, 2.5, 0.35);
        break;
      }

      case 'tether': {
        this.spawnProjectile(f, spawnPos, dir, ability, 0.6);
        break;
      }
    }
  }

  private launchWallAsProjectile(f: FighterActor, wall: ActiveBarrier, dir: THREE.Vector3, ability: AbilityDef) {
    this.scene.remove(wall.mesh);
    const mesh = this.buildBarrierMesh(f.element, dir);
    mesh.scale.set(0.88, 0.88, 0.88);
    const startPos = wall.pos.clone().add(new THREE.Vector3(0, 1.15, 0));
    mesh.position.copy(startPos);
    this.scene.add(mesh);

    this.projectiles.push({
      id: this.nextId++,
      ownerId: f.id,
      team: f.team,
      element: f.element,
      ability,
      mesh,
      pos: startPos,
      vel: dir.clone().multiplyScalar(ability.speed),
      dir: dir.clone(),
      radius: 1.8,
      damage: ability.damage,
      age: 0,
      maxAge: 1.4,
      isBoomerang: false,
      boomerangReturn: false,
      isLaunchedWall: true,
      reflectedCount: 0,
      hitIds: new Set(),
    });
    this.spawnBurstParticles(startPos, ELEMENTS[f.element].primaryColor, 18, 11);
    this.triggerWindGust(startPos, 1.6);
  }

  private buildBarrierMesh(element: ElementId, dir: THREE.Vector3): THREE.Group {
    const group = new THREE.Group();
    const flatYaw = Math.atan2(dir.x, dir.z);
    group.rotation.y = flatYaw;

    if (element === 'earth') {
      // Rich brown earthen stone wall slabs
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.9, flatShading: true });
      const amberTrimMat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        emissive: 0x92400e,
        emissiveIntensity: 0.25,
        roughness: 0.55,
      });
      for (let i = -2; i <= 2; i++) {
        const h = 2.05 + (2 - Math.abs(i)) * 0.48;
        const slab = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 0), rockMat);
        slab.scale.set(0.82, h * 0.88, 0.72);
        slab.position.set(i * 0.78, h * 0.45, (i % 2) * 0.1);
        slab.rotation.z = i * -0.06;
        slab.castShadow = true;
        slab.receiveShadow = true;
        group.add(slab);
      }
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.14, 0.72), amberTrimMat);
      ridge.position.y = 1.35;
      group.add(ridge);
    } else if (element === 'water') {
      // Jagged translucent cyan-blue crystalline ice wall
      const iceMat = new THREE.MeshPhysicalMaterial({
        color: 0x7dd3fc,
        emissive: 0x0284c7,
        emissiveIntensity: 0.42,
        roughness: 0.08,
        metalness: 0.08,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.78,
      });
      for (let i = -3; i <= 3; i++) {
        const h = 2.8 - Math.abs(i) * 0.28;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.44, h, 5), iceMat);
        spike.position.set(i * 0.56, h * 0.5, (i % 2) * 0.12);
        spike.rotation.z = i * -0.09;
        spike.rotation.x = (i % 2 === 0 ? 1 : -1) * 0.08;
        group.add(spike);
      }
    } else {
      // Sleek silver reflective chrome mirror barrier
      const frameMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.16, metalness: 0.94 });
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xf8fafc,
        emissive: 0x94a3b8,
        emissiveIntensity: 0.35,
        roughness: 0.04,
        metalness: 0.96,
        clearcoat: 1.0,
        iridescence: 0.85,
        transparent: true,
        opacity: 0.76,
      });
      const pane = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.7, 0.14), glassMat);
      pane.position.y = 1.45;
      group.add(pane);
      const topFrame = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.16, 0.26), frameMat);
      topFrame.position.y = 2.8;
      group.add(topFrame);
      const baseFrame = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.2, 0.32), frameMat);
      baseFrame.position.y = 0.1;
      group.add(baseFrame);
    }
    return group;
  }

  private spawnProjectile(
    owner: FighterActor,
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    ability: AbilityDef,
    radius: number,
  ) {
    const cfg = ELEMENTS[owner.element];
    const group = new THREE.Group();
    group.position.copy(pos);

    const coreMat = new THREE.MeshStandardMaterial({
      color: cfg.secondaryColor,
      emissive: cfg.emissiveColor,
      emissiveIntensity: ability.tier === 'big' ? 1.85 : 1.35,
      roughness: 0.2,
      metalness: 0.18,
    });

    if (owner.element === 'earth') {
      // Rich brown craggy boulder projectile
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(radius * (ability.tier === 'big' ? 1.25 : 0.85), 0),
        new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.9, flatShading: true }),
      );
      rock.castShadow = true;
      group.add(rock);
    } else if (ability.style === 'boomerang') {
      // Semi-transparent crisp white & pale-cyan curving wind blade
      const blade = new THREE.Mesh(
        new THREE.TorusGeometry(1.1, 0.12, 6, 22, Math.PI * 1.25),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.78 }),
      );
      blade.rotation.x = Math.PI / 2;
      group.add(blade);
      const innerArc = new THREE.Mesh(
        new THREE.TorusGeometry(0.8, 0.08, 6, 18, Math.PI * 1.1),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
      );
      innerArc.rotation.x = Math.PI / 2;
      group.add(innerArc);
    } else if (owner.element === 'air') {
      // Crisp semi-transparent white-cyan wind blade
      const windOrb = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 1.15, 0.11, 6, 18),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.8 }),
      );
      group.add(windOrb);
      const windCore = new THREE.Mesh(
        this.sharedSphereGeo,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 }),
      );
      windCore.scale.setScalar(radius * 0.9);
      group.add(windCore);
    } else if (owner.element === 'water') {
      // Shimmering translucent ocean-blue water orb + foam wake
      const waterMat = new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        emissive: 0x0369a1,
        emissiveIntensity: 0.65,
        roughness: 0.08,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.82,
      });
      const orb = new THREE.Mesh(this.sharedSphereGeo, waterMat);
      orb.scale.setScalar(radius * 1.55);
      group.add(orb);
      const foam = new THREE.Mesh(
        new THREE.ConeGeometry(radius * 0.65, radius * 2.5, 10),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.55 }),
      );
      foam.rotation.x = -Math.PI / 2;
      foam.position.z = -radius * 1.1;
      group.add(foam);
    } else if (owner.element === 'fire') {
      // Bright glowing yellow-orange-red fireball
      const inner = new THREE.Mesh(
        this.sharedSphereGeo,
        new THREE.MeshBasicMaterial({ color: 0xfef08a }),
      );
      inner.scale.setScalar(radius * 1.15);
      group.add(inner);
      const outer = new THREE.Mesh(
        this.sharedSphereGeo,
        new THREE.MeshStandardMaterial({
          color: 0xf97316,
          emissive: 0xef4444,
          emissiveIntensity: 1.9,
          transparent: true,
          opacity: 0.78,
        }),
      );
      outer.scale.setScalar(radius * 1.68);
      group.add(outer);
    } else if (owner.element === 'mirror') {
      const shard = new THREE.Mesh(
        new THREE.ConeGeometry(radius * 0.62, radius * 2.4, 4),
        new THREE.MeshPhysicalMaterial({
          color: 0xf8fafc,
          metalness: 0.95,
          roughness: 0.08,
          clearcoat: 1.0,
        }),
      );
      shard.rotation.x = Math.PI / 2;
      group.add(shard);
    } else if (owner.element === 'light') {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.3, 8), coreMat);
      bolt.rotation.x = Math.PI / 2;
      group.add(bolt);
    } else {
      const orb = new THREE.Mesh(this.sharedSphereGeo, coreMat);
      orb.scale.setScalar(radius * 1.45);
      group.add(orb);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.95, 0.08, 6, 18),
        new THREE.MeshBasicMaterial({ color: cfg.primaryColor, transparent: true, opacity: 0.78 }),
      );
      group.add(halo);
    }

    group.lookAt(pos.clone().add(dir));
    this.scene.add(group);

    this.projectiles.push({
      id: this.nextId++,
      ownerId: owner.id,
      team: owner.team,
      element: owner.element,
      ability,
      mesh: group,
      pos: pos.clone(),
      vel: dir.clone().multiplyScalar(ability.speed),
      dir: dir.clone(),
      radius,
      damage: ability.damage,
      age: 0,
      maxAge: ability.range / Math.max(10, ability.speed) + (ability.style === 'boomerang' ? 0.95 : 0.15),
      isBoomerang: ability.style === 'boomerang',
      boomerangReturn: false,
      isLaunchedWall: false,
      reflectedCount: 0,
      hitIds: new Set(),
    });
  }

  private spawnWaveVisualAndHit(
    f: FighterActor,
    origin: THREE.Vector3,
    aimDir: THREE.Vector3,
    flatDir: THREE.Vector3,
    ability: AbilityDef,
    isAirCast: boolean,
  ) {
    const cfg = ELEMENTS[f.element];
    const isBig = ability.tier === 'big';
    const radius = (isBig ? 7.8 : ability.tier === 'utility' ? 4.8 : 6.2) + (isAirCast ? 1.8 : 0);

    const groundImpactPos = new THREE.Vector3(
      f.x + flatDir.x * (isAirCast ? 4.0 : 2.5),
      groundHeightAt(f.x + flatDir.x * 2.5, f.z + flatDir.z * 2.5),
      f.z + flatDir.z * (isAirCast ? 4.0 : 2.5),
    );

    this.spawnRing(origin.clone().setY(f.y + 0.6), cfg.primaryColor, 0.5, radius, isBig ? 0.55 : 0.38);
    this.spawnSpinKickRibbon(f, aimDir, cfg.primaryColor, cfg.secondaryColor, isBig ? 1.35 : 1.05);
    this.spawnBurstParticles(origin, cfg.secondaryColor, isBig ? 14 : 8, isBig ? 14 : 10);
    this.spawnBurstParticles(origin, cfg.primaryColor, isBig ? 26 : 16, isBig ? 14 : 10);
    this.spawnBurstParticles(origin, '#3f3f46', isBig ? 14 : 7, 9);
    this.triggerWindGust(origin, isBig ? 2.4 : 1.5);
    this.spawnTransientLight(origin, cfg.primaryColor, isBig ? 5.5 : 3.2, 18, 0.38);
    this.spawnBattleScar(groundImpactPos, f.element, isBig ? 5.6 : 3.8, f.element === 'earth');

    if (ability.id === 'fire_phoenix') {
      const wingMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xfef08a,
        emissiveIntensity: 2.2,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
      });
      const phoenix = new THREE.Group();
      phoenix.position.set(f.x, f.y + 1.4, f.z);
      phoenix.lookAt(f.x + aimDir.x, f.y + 1.4 + aimDir.y, f.z + aimDir.z);
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 1.5), wingMat);
        wing.position.set(s * 1.75, 0.35, -0.25);
        wing.rotation.z = s * 0.28;
        wing.rotation.y = s * -0.35;
        phoenix.add(wing);
        const featherTip = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.2, 5), wingMat);
        featherTip.rotation.z = s * -1.1;
        featherTip.position.set(s * 3.1, 0.65, -0.5);
        phoenix.add(featherTip);
      }
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.65, 2.4, 8), wingMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0.1, 1.3);
      phoenix.add(beak);
      this.scene.add(phoenix);
      this.beams.push({ mesh: phoenix, age: 0, maxAge: 0.56 });
    } else if (ability.id === 'water_tidal' || ability.id === 'water_whip') {
      const waveGroup = new THREE.Group();
      waveGroup.position.copy(origin).setY(f.y + 1.05);
      waveGroup.lookAt(origin.x + flatDir.x, f.y + 1.05, origin.z + flatDir.z);
      const crest = new THREE.Mesh(
        new THREE.CylinderGeometry(3.2, 3.8, 2.5, 20, 1, true, -Math.PI * 0.38, Math.PI * 0.76),
        new THREE.MeshPhysicalMaterial({
          color: 0x0ea5e9,
          emissive: 0x0284c7,
          emissiveIntensity: 0.65,
          roughness: 0.08,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
        }),
      );
      waveGroup.add(crest);
      const foamArc = new THREE.Mesh(
        new THREE.TorusGeometry(3.35, 0.16, 6, 20, Math.PI * 0.8),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.85 }),
      );
      foamArc.rotation.x = Math.PI / 2;
      foamArc.rotation.z = -Math.PI * 0.4;
      foamArc.position.y = 1.15;
      waveGroup.add(foamArc);
      this.scene.add(waveGroup);
      this.beams.push({ mesh: waveGroup, age: 0, maxAge: 0.52 });
    } else if (ability.id === 'air_palm_gale' || ability.id === 'air_updraft' || ability.id === 'air_thousand') {
      const windGroup = new THREE.Group();
      windGroup.position.copy(origin);
      windGroup.lookAt(origin.clone().add(aimDir));
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.6, 5.2, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
        }),
      );
      cone.rotation.x = -Math.PI / 2;
      windGroup.add(cone);
      for (let r = 0; r < 2; r++) {
        const vortex = new THREE.Mesh(
          new THREE.TorusGeometry(1.15 + r * 0.75, 0.08, 6, 20),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 }),
        );
        vortex.position.z = 1.0 + r * 1.4;
        windGroup.add(vortex);
      }
      this.scene.add(windGroup);
      this.beams.push({ mesh: windGroup, age: 0, maxAge: 0.44 });
    } else if (ability.id === 'mirror_shatter' || ability.id === 'light_flash' || ability.id === 'blood_rupture') {
      const burstGroup = new THREE.Group();
      burstGroup.position.set(f.x, f.y + 1.1, f.z);
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        const arc = new THREE.Mesh(
          new THREE.TorusGeometry(2.4, 0.09, 6, 16, Math.PI * 0.45),
          new THREE.MeshBasicMaterial({ color: cfg.primaryColor, transparent: true, opacity: 0.85 }),
        );
        arc.rotation.set(Math.PI / 2 + (k % 2 === 0 ? 0.35 : -0.35), 0, ang);
        burstGroup.add(arc);
      }
      this.scene.add(burstGroup);
      this.beams.push({ mesh: burstGroup, age: 0, maxAge: 0.42 });
    }

    if (ability.range > 12) {
      this.spawnProjectile(f, origin, aimDir, ability, isBig ? 1.45 : 1.05);
    }

    this.checkMeleeArcHit(f, flatDir, radius, ability.damage, ability.knockback, ability);
  }

  private spawnSpinKickRibbon(
    f: FighterActor,
    dir: THREE.Vector3,
    primaryHex: string,
    secondaryHex: string,
    scaleMult = 1.0,
  ) {
    const ribbonGroup = new THREE.Group();
    ribbonGroup.position.set(f.x, f.y + 1.15, f.z);
    ribbonGroup.lookAt(f.x + dir.x, f.y + 1.15 + dir.y, f.z + dir.z);

    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(2.3 * scaleMult, 0.16 * scaleMult, 7, 26, Math.PI * 1.25),
      new THREE.MeshBasicMaterial({ color: primaryHex, transparent: true, opacity: 0.88 }),
    );
    outer.rotation.set(Math.PI * 0.42, 0.25, -Math.PI * 0.55);
    ribbonGroup.add(outer);

    const core = new THREE.Mesh(
      new THREE.TorusGeometry(2.22 * scaleMult, 0.08 * scaleMult, 6, 24, Math.PI * 1.1),
      new THREE.MeshBasicMaterial({ color: secondaryHex, transparent: true, opacity: 0.95 }),
    );
    core.rotation.copy(outer.rotation);
    ribbonGroup.add(core);

    this.scene.add(ribbonGroup);
    this.beams.push({ mesh: ribbonGroup, age: 0, maxAge: 0.34 });
  }

  private fireSolarBeam(f: FighterActor, origin: THREE.Vector3, dir: THREE.Vector3, ability: AbilityDef) {
    const length = ability.range;
    const beamGroup = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const haloMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xfacc15,
      emissiveIntensity: 2.3,
      transparent: true,
      opacity: 0.68,
    });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, length, 8), coreMat);
    core.rotation.x = Math.PI / 2;
    core.position.z = length * 0.5;
    const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, length, 10), haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.z = length * 0.5;
    beamGroup.add(core, halo);
    beamGroup.position.copy(origin);
    beamGroup.lookAt(origin.clone().add(dir));
    this.scene.add(beamGroup);
    this.beams.push({ mesh: beamGroup, age: 0, maxAge: 0.38 });
    this.spawnTransientLight(origin.clone().addScaledVector(dir, 6), '#fde047', 6.5, 22, 0.32);

    // If beam aims into ground, leave a golden solar scar
    if (dir.y < -0.08) {
      const steps = Math.min(length, 32);
      for (let s = 2; s <= steps; s += 2) {
        const px = origin.x + dir.x * s;
        const py = origin.y + dir.y * s;
        const pz = origin.z + dir.z * s;
        if (py <= groundHeightAt(px, pz) + 0.3) {
          this.spawnBattleScar(new THREE.Vector3(px, py, pz), 'light', 3.8, false);
          break;
        }
      }
    }

    for (const target of this.fighters) {
      if (!target.alive || target.team === f.team) continue;
      _v1.set(target.x - origin.x, target.y + 1.1 - origin.y, target.z - origin.z);
      const proj = _v1.dot(dir);
      if (proj >= 0 && proj <= length) {
        _v2.copy(dir).multiplyScalar(proj).add(origin);
        const perpDist = _v2.distanceTo(_v3.set(target.x, target.y + 1.1, target.z));
        if (perpDist <= 1.55) {
          this.applyDamage(f, target, ability.damage, dir, ability.knockback, ability);
        }
      }
    }
  }

  private spawnOrbitBarrage(f: FighterActor, ability: AbilityDef, aimDir: THREE.Vector3) {
    const boulders: THREE.Mesh[] = [];
    const mat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.9, flatShading: true });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(this.sharedRockGeo, mat);
      m.scale.setScalar(1.05);
      this.scene.add(m);
      boulders.push(m);
    }
    this.orbitSets.push({
      ownerId: f.id,
      boulders,
      angle: 0,
      shotsLeft: 4,
      fireTimer: 0.25,
    });
    const spawnPos = new THREE.Vector3(f.x + aimDir.x * 1.4, f.y + 1.35, f.z + aimDir.z * 1.4);
    this.spawnProjectile(f, spawnPos, aimDir, ability, 1.15);
    this.spawnRing(new THREE.Vector3(f.x, f.y + 0.15, f.z), '#d97706', 0.6, 4.8, 0.4);
  }

  private checkMeleeArcHit(
    attacker: FighterActor,
    dir: THREE.Vector3,
    range: number,
    damage: number,
    knockback: number,
    ability: AbilityDef,
  ) {
    for (const target of this.fighters) {
      if (!target.alive || target.team === attacker.team) continue;
      const dx = target.x - attacker.x;
      const dy = Math.abs(target.y - attacker.y);
      const dz = target.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range && dy < 6.5) {
        const dot = dist < 0.1 ? 1 : (dx * dir.x + dz * dir.z) / dist;
        if (dot > 0.1 || ability.tier === 'utility' || ability.tier === 'big') {
          _v1.set(dx, 0, dz).normalize();
          this.applyDamage(attacker, target, damage, _v1, knockback, ability);
        }
      }
    }
  }

  private updateGroundLines(dt: number) {
    for (let i = this.groundLines.length - 1; i >= 0; i--) {
      const gl = this.groundLines[i];
      gl.timer -= dt;
      if (gl.timer <= 0 && gl.spawnedCount < gl.totalSpikes) {
        gl.timer = 0.05;
        const stepDist = 2.6 * gl.spawnedCount;
        const px = gl.origin.x + gl.dir.x * stepDist;
        const pz = gl.origin.z + gl.dir.z * stepDist;
        const py = groundHeightAt(px, pz);

        const cfg = ELEMENTS[gl.element];
        const spikeMat = new THREE.MeshStandardMaterial({
          color: gl.element === 'water' ? 0xbae6fd : gl.element === 'blood' ? 0xdc2626 : 0x6b4c35,
          emissive: gl.element === 'earth' ? 0x000000 : cfg.emissiveColor,
          emissiveIntensity: gl.element === 'earth' ? 0 : 0.6,
          roughness: gl.element === 'water' ? 0.12 : 0.9,
          flatShading: true,
          transparent: gl.element === 'water',
          opacity: gl.element === 'water' ? 0.82 : 1.0,
        });

        for (let k = 0; k < 2; k++) {
          const spike = new THREE.Mesh(this.sharedConeGeo, spikeMat);
          spike.position.set(px + (k - 0.5) * 0.55, py + 0.95, pz + (k - 0.5) * 0.35);
          spike.scale.set(1.25 - k * 0.25, 2.0 - k * 0.35, 1.25 - k * 0.25);
          spike.rotation.set((Math.random() - 0.5) * 0.32, Math.random() * Math.PI, (Math.random() - 0.5) * 0.32);
          spike.castShadow = true;
          this.scene.add(spike);

          this.particles.push({
            mesh: spike,
            vel: new THREE.Vector3(0, 1.6, 0),
            age: 0,
            maxAge: 0.72,
            gravity: 4.5,
            startScale: 1.3 - k * 0.25,
            endScale: 0.05,
            spinSpeed: 0,
            baseOpacity: gl.element === 'water' ? 0.82 : 1.0,
          });
        }

        // Leave self-healing battle scar on every 2nd spike along the line
        if (gl.spawnedCount % 2 === 0) {
          this.spawnBattleScar(new THREE.Vector3(px, py, pz), gl.element, 3.0, gl.element === 'earth');
        }

        this.spawnBurstParticles(new THREE.Vector3(px, py + 0.4, pz), cfg.primaryColor, 6, 8);
        if (gl.element === 'earth') {
          // Dirt clods & brown dust clouds
          this.spawnBurstParticles(new THREE.Vector3(px, py + 0.25, pz), '#5c3a21', 5, 9, true);
        }

        const owner = this.fighters.find((f) => f.id === gl.ownerId);
        if (owner) {
          for (const target of this.fighters) {
            if (!target.alive || target.team === gl.team || gl.hitIds.has(target.id)) continue;
            if (Math.hypot(target.x - px, target.z - pz) <= 2.35 && Math.abs(target.y - py) < 3.0) {
              gl.hitIds.add(target.id);
              this.applyDamage(owner, target, gl.ability.damage, gl.dir, gl.ability.knockback, gl.ability);
            }
          }
        }
        gl.spawnedCount++;
      }
      if (gl.spawnedCount >= gl.totalSpikes) {
        this.groundLines.splice(i, 1);
      }
    }
  }

  private updateOrbitSets(dt: number) {
    for (let i = this.orbitSets.length - 1; i >= 0; i--) {
      const os = this.orbitSets[i];
      const owner = this.fighters.find((f) => f.id === os.ownerId);
      if (!owner || !owner.alive || os.boulders.length === 0) {
        for (const m of os.boulders) this.scene.remove(m);
        this.orbitSets.splice(i, 1);
        continue;
      }

      os.angle += dt * 4.6;
      os.fireTimer -= dt;

      for (let b = 0; b < os.boulders.length; b++) {
        const a = os.angle + (b * Math.PI * 2) / os.boulders.length;
        os.boulders[b].position.set(
          owner.x + Math.cos(a) * 1.95,
          owner.y + 1.55 + Math.sin(os.angle * 2 + b) * 0.25,
          owner.z + Math.sin(a) * 1.95,
        );
        os.boulders[b].rotation.x += dt * 3;
        os.boulders[b].rotation.y += dt * 2;
      }

      if (os.fireTimer <= 0 && os.shotsLeft > 0) {
        os.fireTimer = 0.26;
        os.shotsLeft--;
        const launched = os.boulders.pop();
        if (launched) {
          const origin = launched.position.clone();
          this.scene.remove(launched);
          const aim = owner.pendingAimDir.clone().normalize();
          const chipAbility: AbilityDef = {
            ...ELEMENTS.earth.abilities.LMB,
            damage: 12,
            speed: 42,
            knockback: 5,
          };
          this.spawnProjectile(owner, origin, aim, chipAbility, 0.45);
        }
      }
    }
  }

  private updateDecoys(dt: number) {
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.age += dt;
      d.shootTimer -= dt;

      let nearest: FighterActor | null = null;
      let bestDist = 999;
      for (const f of this.fighters) {
        if (!f.alive || f.team === d.team) continue;
        const dist = Math.hypot(f.x - d.pos.x, f.z - d.pos.z);
        if (dist < bestDist) {
          bestDist = dist;
          nearest = f;
        }
      }

      let mvx = 0;
      let mvz = 0;
      if (nearest) {
        _v1.set(nearest.x - d.pos.x, nearest.y - d.pos.y, nearest.z - d.pos.z).normalize();
        d.yaw = Math.atan2(-_v1.x, -_v1.z);
        if (bestDist > 6) {
          mvx = _v1.x * 6.5;
          mvz = _v1.z * 6.5;
          d.pos.x += mvx * dt;
          d.pos.z += mvz * dt;
          d.pos.y = groundHeightAt(d.pos.x, d.pos.z);
        }
        if (d.shootTimer <= 0) {
          d.shootTimer = 1.15;
          const owner = this.fighters.find((f) => f.id === d.ownerId);
          if (owner) {
            this.spawnProjectile(
              owner,
              d.pos.clone().add(new THREE.Vector3(0, 1.25, 0)),
              _v1.clone(),
              ELEMENTS.mirror.abilities.LMB,
              0.4,
            );
          }
        }
      }

      d.rig.root.position.copy(d.pos);
      d.rig.root.rotation.y = d.yaw;
      updateMartialRigAnimation(d.rig, {
        dt,
        elapsed: this.matchElapsed + d.age,
        x: d.pos.x,
        y: d.pos.y,
        z: d.pos.z,
        groundY: d.pos.y,
        vx: mvx,
        vy: 0,
        vz: mvz,
        yaw: d.yaw,
        yawRate: 0,
        alive: true,
        element: 'mirror',
        actionPhase: Math.hypot(mvx, mvz) > 0.5 ? 'move' : 'idle',
        phaseProgress: 1,
        activeStance: 'mirror_shard',
        specialMeter: 0,
        hitFlashTimer: 0,
        landSquashTimer: 0,
        gustForce: 0,
        isFlying: false,
        airFlipTimer: 0,
      });

      if (d.age >= d.maxAge) {
        this.spawnBurstParticles(d.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), '#e2e8f0', 16, 10);
        this.scene.remove(d.rig.root);
        this.decoys.splice(i, 1);
      }
    }
  }

  private updateBarriers(dt: number) {
    for (let i = this.barriers.length - 1; i >= 0; i--) {
      const b = this.barriers[i];
      b.age += dt;
      if (b.age >= b.maxAge || b.hp <= 0) {
        this.spawnBurstParticles(b.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), ELEMENTS[b.element].primaryColor, 16, 9);
        this.scene.remove(b.mesh);
        this.barriers.splice(i, 1);
      }
    }
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;

      if (p.isBoomerang) {
        if (!p.boomerangReturn && p.age > p.maxAge * 0.42) {
          p.boomerangReturn = true;
          p.hitIds.clear();
        }
        if (p.boomerangReturn) {
          const owner = this.fighters.find((f) => f.id === p.ownerId);
          if (owner) {
            _v1.set(owner.x - p.pos.x, owner.y + 1.2 - p.pos.y, owner.z - p.pos.z).normalize();
            p.vel.lerp(_v1.multiplyScalar(p.ability.speed), dt * 6.5);
          }
        } else {
          p.vel.x += -p.dir.z * 22 * dt;
          p.vel.z += p.dir.x * 22 * dt;
        }
        p.mesh.rotation.y += dt * 18;
      } else if (p.isLaunchedWall) {
        if (Math.random() < 0.7) {
          this.spawnBurstParticles(
            p.pos,
            p.element === 'earth' ? '#6b4c35' : ELEMENTS[p.element].primaryColor,
            2,
            7,
            p.element === 'earth',
          );
        }
      }

      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      if (Math.random() < 0.65) {
        this.spawnBurstParticles(p.pos, ELEMENTS[p.element].primaryColor, 1, 2.5);
        if (p.element === 'fire' && Math.random() < 0.45) {
          this.spawnBurstParticles(p.pos, '#3f3f46', 1, 2.0);
        }
      }

      let removed = false;

      // Mid-air projectile clashes
      for (let j = i - 1; j >= 0; j--) {
        const other = this.projectiles[j];
        if (other.team === p.team) continue;
        if (p.pos.distanceTo(other.pos) <= p.radius + other.radius + 0.55) {
          const clashPos = p.pos.clone().lerp(other.pos, 0.5);
          this.triggerElementalClash(p, other, clashPos);
          this.scene.remove(p.mesh);
          this.scene.remove(other.mesh);
          this.projectiles.splice(i, 1);
          this.projectiles.splice(j, 1);
          i = Math.min(i, this.projectiles.length);
          removed = true;
          break;
        }
      }
      if (removed) continue;

      // Barriers (Reflective Mirror or Solid Earth/Ice)
      for (const b of this.barriers) {
        if (b.team === p.team) continue;
        const dist = p.pos.distanceTo(_v1.set(b.pos.x, b.pos.y + 1.2, b.pos.z));
        if (dist <= b.width * 0.55 + p.radius) {
          if (b.isReflective && p.reflectedCount < 2) {
            p.reflectedCount++;
            p.team = b.team;
            p.ownerId = b.ownerId;
            p.vel.negate().multiplyScalar(1.22);
            p.dir.negate();
            p.hitIds.clear();
            p.age = 0;
            soundEngine.playReflect();
            this.pushCallout('REFLECTED!', '#e2e8f0');
            this.spawnRing(p.pos, '#f8fafc', 0.3, 2.5, 0.32);
            this.spawnBurstParticles(p.pos, '#f8fafc', 12, 9);
          } else {
            b.hp -= p.damage;
            this.spawnBurstParticles(p.pos, ELEMENTS[b.element].primaryColor, 12, 8);
            this.scene.remove(p.mesh);
            this.projectiles.splice(i, 1);
            removed = true;
          }
          break;
        }
      }
      if (removed) continue;

      // Decoys
      for (let dIdx = this.decoys.length - 1; dIdx >= 0; dIdx--) {
        const dec = this.decoys[dIdx];
        if (dec.team === p.team) continue;
        if (p.pos.distanceTo(_v1.set(dec.pos.x, dec.pos.y + 1.1, dec.pos.z)) <= p.radius + 0.9) {
          this.spawnBurstParticles(dec.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), '#e2e8f0', 18, 11);
          this.scene.remove(dec.rig.root);
          this.decoys.splice(dIdx, 1);
          this.scene.remove(p.mesh);
          this.projectiles.splice(i, 1);
          removed = true;
          break;
        }
      }
      if (removed) continue;

      // Fighters
      const owner = this.fighters.find((f) => f.id === p.ownerId);
      for (const target of this.fighters) {
        if (!target.alive || target.team === p.team || p.hitIds.has(target.id)) continue;
        const dist = p.pos.distanceTo(_v1.set(target.x, target.y + 1.15, target.z));
        if (dist <= p.radius + 0.95) {
          p.hitIds.add(target.id);
          if (owner) {
            if (p.ability.style === 'tether') {
              this.applyBloodTether(owner, target, p.ability);
            } else {
              this.applyDamage(owner, target, p.damage, p.dir, p.ability.knockback, p.ability);
            }
          }
          if (!p.isBoomerang) {
            this.spawnBurstParticles(p.pos, ELEMENTS[p.element].secondaryColor, 14, 10);
            this.scene.remove(p.mesh);
            this.projectiles.splice(i, 1);
            removed = true;
            break;
          }
        }
      }
      if (removed) continue;

      // Natural boulders & ground impact -> spawn temporary battle scar
      let hitBoulder = false;
      for (const b of BOULDERS) {
        const bTop = groundHeightAt(b.x, b.z) + b.height;
        if (Math.hypot(p.pos.x - b.x, p.pos.z - b.z) <= b.radius + p.radius * 0.5 && p.pos.y < bTop) {
          hitBoulder = true;
          break;
        }
      }
      const floorY = groundHeightAt(p.pos.x, p.pos.z);
      const hitGround = p.pos.y <= floorY + 0.12;
      if (hitBoulder || hitGround || p.age >= p.maxAge) {
        if (hitGround || hitBoulder) {
          this.spawnBattleScar(
            new THREE.Vector3(p.pos.x, floorY, p.pos.z),
            p.element,
            p.ability.tier === 'big' ? 4.6 : 2.8,
            p.element === 'earth' && p.ability.tier !== 'small',
          );
          if (p.element === 'earth') {
            this.spawnBurstParticles(p.pos, '#6b4c35', 9, 8, true);
          }
        }
        this.spawnBurstParticles(p.pos, ELEMENTS[p.element].primaryColor, 9, 7);
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private triggerElementalClash(a: ActiveProjectile, b: ActiveProjectile, pos: THREE.Vector3) {
    this.clashesTriggered++;
    soundEngine.playClash();
    this.hitStopTimer = 0.065;
    this.cameraShakeVec.set((Math.random() - 0.5) * 0.7, 0.45, (Math.random() - 0.5) * 0.7);
    this.triggerWindGust(pos, 2.5);

    const pair = [a.element, b.element].sort().join('+');
    let clashLabel = 'ELEMENTAL CLASH!';
    let clashColor = '#fbbf24';
    if (pair === 'air+fire') {
      clashLabel = 'INFERNO CLASH!';
      clashColor = '#fb923c';
    } else if (pair === 'fire+water') {
      clashLabel = 'STEAM DETONATION!';
      clashColor = '#bae6fd';
    } else if (pair === 'light+mirror') {
      clashLabel = 'PRISM OVERLOAD!';
      clashColor = '#f8fafc';
    } else if (pair === 'earth+water') {
      clashLabel = 'SEISMIC SURGE!';
      clashColor = '#d97706';
    }

    this.pushCallout(clashLabel, clashColor, `${ELEMENTS[a.element].name} × ${ELEMENTS[b.element].name}`);
    this.pushDamagePopup('CLASH!', pos, clashColor, true, true);
    this.spawnRing(pos, clashColor, 0.5, 6.8, 0.45);
    this.spawnBurstParticles(pos, clashColor, 28, 16);
    this.spawnBurstParticles(pos, '#ffffff', 14, 13);
    this.spawnTransientLight(pos, clashColor, 7, 22, 0.4);
    this.spawnBattleScar(pos, a.element, 4.4, false);

    if (this.config.network?.isHost) {
      this.config.network.broadcast({
        type: 'event',
        eventName: 'clash',
        payload: { x: pos.x, y: pos.y, z: pos.z },
      });
      this.config.network.broadcast({
        type: 'event',
        eventName: 'callout',
        payload: { text: clashLabel, color: clashColor, subtext: `${ELEMENTS[a.element].name} × ${ELEMENTS[b.element].name}` },
      });
    }
  }

  private applyBloodTether(caster: FighterActor, target: FighterActor, ability: AbilityDef) {
    this.applyDamage(caster, target, ability.damage, new THREE.Vector3(0, 0, 0), 0, ability);
    target.tetheredBy = caster.id;
    target.tetherTimer = 1.25;

    const tetherMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x991b1b,
      emissiveIntensity: 1.5,
      transparent: true,
      opacity: 0.92,
    });
    const tetherMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1, 8), tetherMat);
    this.scene.add(tetherMesh);
    this.tethers.push({
      casterId: caster.id,
      targetId: target.id,
      mesh: tetherMesh,
      timer: 1.25,
    });
  }

  private updateTethers(dt: number) {
    for (let i = this.tethers.length - 1; i >= 0; i--) {
      const t = this.tethers[i];
      t.timer -= dt;
      const caster = this.fighters.find((f) => f.id === t.casterId);
      const target = this.fighters.find((f) => f.id === t.targetId);
      if (!caster || !target || !caster.alive || !target.alive || !target.tetheredBy || t.timer <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        this.tethers.splice(i, 1);
        continue;
      }

      _v1.set(caster.x, caster.y + 1.15, caster.z);
      _v2.set(target.x, target.y + 1.15, target.z);
      const dist = _v1.distanceTo(_v2);
      t.mesh.position.copy(_v1).lerp(_v2, 0.5);
      t.mesh.scale.set(1 + Math.sin(this.matchElapsed * 20) * 0.25, dist, 1 + Math.sin(this.matchElapsed * 20) * 0.25);
      t.mesh.lookAt(_v2);
      t.mesh.rotateX(Math.PI / 2);
    }
  }

  private applyDamage(
    attacker: FighterActor,
    target: FighterActor,
    rawDamage: number,
    dir: THREE.Vector3,
    knockback: number,
    ability: AbilityDef,
  ) {
    if (!target.alive || this.matchEnded) return;
    if (this.config.network && !this.config.network.isHost) return;
    const targetCfg = ELEMENTS[target.element];
    const dmg = Math.max(1, Math.round(rawDamage * (1 - targetCfg.armor)));
    target.hp = Math.max(0, target.hp - dmg);
    target.hitFlashTimer = 0.18;

    attacker.specialMeter = Math.min(100, attacker.specialMeter + (ability.meterCost > 0 ? 0 : dmg * 0.85));
    target.specialMeter = Math.min(100, target.specialMeter + dmg * 0.7);
    if (attacker.isLocal) this.localDamageDealt += dmg;

    if (knockback > 0) {
      target.vx += dir.x * knockback;
      target.vz += dir.z * knockback;
      if (knockback >= 12) target.vy = Math.max(target.vy, 5.4);
    }

    const isBig = dmg >= 26 || ability.tier === 'big';
    soundEngine.playHit(isBig);
    if (isBig) {
      this.hitStopTimer = 0.06;
      this.cameraShakeVec.set(dir.x * 0.55, 0.32, dir.z * 0.55);
      this.spawnRing(new THREE.Vector3(target.x, target.y + 1.1, target.z), ELEMENTS[attacker.element].primaryColor, 0.4, 3.8, 0.32);
    } else if (attacker.isLocal || target.isLocal) {
      this.cameraShakeVec.addScaledVector(dir, 0.22);
    }

    const popupPos = new THREE.Vector3(target.x, target.y + 2.3, target.z);
    const col = ELEMENTS[attacker.element].primaryColor;
    this.pushDamagePopup(dmg, popupPos, col, isBig);

    if (this.config.network?.isHost) {
      this.config.network.broadcast({
        type: 'event',
        eventName: 'damage',
        payload: { value: dmg, x: popupPos.x, y: popupPos.y, z: popupPos.z, color: col, isBig },
      });
    }

    if (target.hp <= 0) {
      target.alive = false;
      target.actionPhase = 'ko';
      this.spawnBurstParticles(new THREE.Vector3(target.x, target.y + 1.2, target.z), ELEMENTS[target.element].primaryColor, 34, 16);
      this.checkMatchVictory(ability.callout);
    }
  }

  private checkMatchVictory(koMove: string) {
    if (this.matchEnded) return;
    const team0Alive = this.fighters.some((f) => f.team === 0 && f.alive);
    const team1Alive = this.fighters.some((f) => f.team === 1 && f.alive);
    if (!team0Alive || !team1Alive) {
      const winnerTeam: 0 | 1 = team0Alive ? 0 : 1;
      const local = this.fighters.find((f) => f.isLocal);
      const localWon = local ? local.team === winnerTeam : winnerTeam === 0;
      this.matchEnded = true;
      this.koSlowMoTimer = 2.2;
      this.koCameraAngle = this.camYaw;
      soundEngine.playMatchEnd(localWon);
      this.endResult = {
        winnerTeam,
        localWon,
        damageDealt: this.localDamageDealt,
        clashesTriggered: this.clashesTriggered,
        durationSec: this.matchElapsed,
        koFinishMove: koMove,
      };
      if (this.config.network?.isHost) {
        this.config.network.broadcast({
          type: 'event',
          eventName: 'match_end',
          payload: {
            winnerTeam,
            damageDealt: this.localDamageDealt,
            clashesTriggered: this.clashesTriggered,
            durationSec: this.matchElapsed,
            koFinishMove: koMove,
          },
        });
      }
    }
  }

  private computeAIInput(bot: FighterActor, dt: number): PlayerInputState {
    bot.aiThinkTimer -= dt;
    if (bot.aiThinkTimer <= 0) {
      bot.aiThinkTimer = 0.3 + Math.random() * 0.45;
      if (Math.random() < 0.35) bot.aiStrafeDir *= -1;
      if (bot.aiFlyTimer <= 0 && Math.random() < 0.14 && bot.stamina > 55) {
        bot.aiFlyTimer = 1.6 + Math.random() * 1.4;
      }
    }

    let target: FighterActor | null = null;
    let bestDist = 999;
    for (const f of this.fighters) {
      if (!f.alive || f.team === bot.team) continue;
      const d = Math.hypot(f.x - bot.x, f.z - bot.z);
      if (d < bestDist) {
        bestDist = d;
        target = f;
      }
    }

    const castQueue: AbilitySlotKey[] = [];
    let moveX = bot.aiStrafeDir * 0.65;
    let moveZ = 0;
    let yaw = bot.yaw;
    let pitch = 0.12;
    let jump = false;
    let flyHeld = false;

    if (bot.aiFlyTimer > 0 && bot.stamina > 25) {
      bot.aiFlyTimer -= dt;
      if (bot.y <= groundHeightAt(bot.x, bot.z) + 0.2) jump = true;
      flyHeld = true;
    }

    if (target) {
      const dx = target.x - bot.x;
      const dy = target.y - bot.y;
      const dz = target.z - bot.z;
      yaw = Math.atan2(-dx, -dz);
      pitch = THREE.MathUtils.clamp(-Math.atan2(dy, Math.max(1, bestDist)), -0.35, 0.85);

      const idealDist = bot.element === 'air' ? 11 : bot.element === 'light' ? 22 : 16;
      if (bestDist > idealDist + 3) moveZ = -0.9;
      else if (bestDist < idealDist - 4) moveZ = 0.75;

      if (bot.tetheredBy && bot.stamina >= 15) {
        castQueue.push('SHIFT');
      }

      const incoming = this.projectiles.some(
        (p) => p.team !== bot.team && Math.hypot(p.pos.x - bot.x, p.pos.z - bot.z) < 8.5,
      );
      if (incoming) {
        if ((bot.element === 'earth' || bot.element === 'mirror') && bot.cooldowns.Q <= 0) {
          castQueue.push('Q');
        } else if (bot.element === 'water' && bot.cooldowns.E <= 0) {
          castQueue.push('E');
        } else if (bot.cooldowns.SHIFT <= 0 && Math.random() < 0.5) {
          castQueue.push('SHIFT');
        }
      }

      const hasWall = this.barriers.some((b) => b.ownerId === bot.id && b.age > 0.75);
      if (hasWall && bot.cooldowns.TAB <= 0 && bestDist < 28) {
        castQueue.push('TAB');
      }

      if (castQueue.length === 0) {
        const cfg = ELEMENTS[bot.element];
        if (
          bot.cooldowns.R <= 0 &&
          bot.stamina >= cfg.abilities.R.staminaCost &&
          bot.specialMeter >= cfg.abilities.R.meterCost &&
          bestDist < cfg.abilities.R.range * 0.85
        ) {
          castQueue.push('R');
        } else if (
          bot.cooldowns.Q <= 0 &&
          bot.stamina >= cfg.abilities.Q.staminaCost &&
          bot.specialMeter >= cfg.abilities.Q.meterCost &&
          bestDist < 28
        ) {
          castQueue.push('Q');
        } else if (bot.cooldowns.E <= 0 && bot.stamina >= cfg.abilities.E.staminaCost && bestDist < 28) {
          castQueue.push('E');
        } else if (bot.cooldowns.LMB <= 0 && bot.stamina >= cfg.abilities.LMB.staminaCost && bestDist < 38) {
          castQueue.push('LMB');
        }
      }
    }

    return { moveX, moveZ, yaw, pitch, jump, flyHeld, castQueue };
  }

  private spawnBurstParticles(pos: THREE.Vector3, color: string, count: number, speed: number, isRock = false) {
    const cap = this.quality === 'high' ? 220 : this.quality === 'medium' ? 120 : 60;
    if (this.particles.length > cap) return;
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: isRock ? 0x000000 : color,
      emissiveIntensity: isRock ? 0 : 0.72,
      roughness: isRock ? 0.92 : 0.35,
      flatShading: isRock,
      transparent: !isRock,
      opacity: 0.9,
    });
    const geo = isRock ? this.sharedRockGeo : this.sharedSphereGeo;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pos);
      const s = isRock ? 0.2 + Math.random() * 0.22 : 0.14 + Math.random() * 0.18;
      m.scale.setScalar(s);
      m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * speed,
          Math.random() * speed * 0.7,
          (Math.random() - 0.5) * speed,
        ),
        age: 0,
        maxAge: 0.36 + Math.random() * 0.32,
        gravity: isRock ? 18 : 11,
        startScale: s,
        endScale: 0.02,
        spinSpeed: isRock ? 8 : 4,
        baseOpacity: 0.9,
      });
    }
  }

  private spawnRing(pos: THREE.Vector3, color: string, startScale: number, endScale: number, maxAge: number) {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const m = new THREE.Mesh(this.sharedRingGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.copy(pos);
    m.scale.setScalar(startScale);
    this.scene.add(m);
    this.rings.push({ mesh: m, age: 0, maxAge, startScale, endScale });
  }

  private updateParticlesAndRings(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      const k = p.age / p.maxAge;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * p.spinSpeed;
      p.mesh.rotation.y += dt * (p.spinSpeed * 0.8);
      p.mesh.scale.setScalar(THREE.MathUtils.lerp(p.startScale, p.endScale, k));
      const mat = p.mesh.material as THREE.Material & { opacity?: number };
      if (mat && 'opacity' in mat && mat.transparent) {
        mat.opacity = (1 - k) * p.baseOpacity;
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.scene.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const k = r.age / r.maxAge;
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startScale, r.endScale, k));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.85;
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.scene.remove(b.mesh);
        this.beams.splice(i, 1);
      } else {
        const k = b.age / b.maxAge;
        b.mesh.scale.set(1 - k * 0.4, 1 - k * 0.4, 1);
      }
    }

    for (let i = this.flashLights.length - 1; i >= 0; i--) {
      const fl = this.flashLights[i];
      fl.age += dt;
      if (fl.age >= fl.maxAge) {
        this.scene.remove(fl.light);
        this.flashLights.splice(i, 1);
      } else {
        fl.light.intensity = fl.baseIntensity * (1 - fl.age / fl.maxAge);
      }
    }
  }

  private updateCamera(local: FighterActor | undefined, dt: number) {
    if (this.matchEnded && this.fighters.length > 0) {
      const focus = this.fighters.find((f) => !f.alive) || this.fighters[0];
      this.koCameraAngle += dt * 0.65;
      _v1.set(
        focus.x + Math.sin(this.koCameraAngle) * 8.5,
        focus.y + 3.8,
        focus.z + Math.cos(this.koCameraAngle) * 8.5,
      );
      this.camCurrentPos.x = THREE.MathUtils.damp(this.camCurrentPos.x, _v1.x, 5, dt);
      this.camCurrentPos.y = THREE.MathUtils.damp(this.camCurrentPos.y, _v1.y, 5, dt);
      this.camCurrentPos.z = THREE.MathUtils.damp(this.camCurrentPos.z, _v1.z, 5, dt);
      this.camLookTarget.set(focus.x, focus.y + 1.2, focus.z);
      this.camera.position.copy(this.camCurrentPos);
      this.camera.lookAt(this.camLookTarget);
      return;
    }

    if (!local) return;

    // Full 360-degree + Up/Down Free Fire / PUBG over-the-shoulder spherical camera
    const cosP = Math.cos(this.camPitch);
    const sinP = Math.sin(this.camPitch);
    const baseDist = local.actionPhase === 'dash' ? 11.4 : local.isFlying ? 11.2 : 10.2;

    // Pull camera smoothly closer when looking steeply up so it never snags on the ground
    const groundPull = this.camPitch < -0.25 ? Math.max(0.45, 1 + (this.camPitch + 0.25) * 0.48) : 1;
    const camDist = baseDist * groundPull;

    const shoulderOffset = 0.72;
    const rightX = Math.cos(this.camYaw) * shoulderOffset;
    const rightZ = -Math.sin(this.camYaw) * shoulderOffset;

    const pivotY = local.y + 1.65;
    const desiredX = local.x + Math.sin(this.camYaw) * cosP * camDist + rightX;
    const desiredZ = local.z + Math.cos(this.camYaw) * cosP * camDist + rightZ;
    const minGround = groundHeightAt(desiredX, desiredZ) + 0.65;
    const desiredY = Math.max(minGround, pivotY + sinP * camDist);

    this.camCurrentPos.x = THREE.MathUtils.damp(this.camCurrentPos.x, desiredX, 16, dt);
    this.camCurrentPos.y = THREE.MathUtils.damp(this.camCurrentPos.y, desiredY, 16, dt);
    this.camCurrentPos.z = THREE.MathUtils.damp(this.camCurrentPos.z, desiredZ, 16, dt);

    const targetFov = local.actionPhase === 'dash' || local.isFlying ? 75 : 68;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 10, dt);
      this.camera.updateProjectionMatrix();
    }

    this.cameraShakeVec.x = THREE.MathUtils.damp(this.cameraShakeVec.x, 0, 14, dt);
    this.cameraShakeVec.y = THREE.MathUtils.damp(this.cameraShakeVec.y, 0, 14, dt);
    this.cameraShakeVec.z = THREE.MathUtils.damp(this.cameraShakeVec.z, 0, 14, dt);

    this.camera.position.set(
      this.camCurrentPos.x + this.cameraShakeVec.x,
      this.camCurrentPos.y + this.cameraShakeVec.y,
      this.camCurrentPos.z + this.cameraShakeVec.z,
    );

    const aimDist = 18;
    const lookAheadX = local.x - Math.sin(this.camYaw) * cosP * aimDist + rightX * 0.5;
    const lookAheadZ = local.z - Math.cos(this.camYaw) * cosP * aimDist + rightZ * 0.5;
    const lookAheadY = pivotY - sinP * aimDist;

    this.camLookTarget.x = THREE.MathUtils.damp(this.camLookTarget.x, lookAheadX, 20, dt);
    this.camLookTarget.y = THREE.MathUtils.damp(this.camLookTarget.y, lookAheadY, 20, dt);
    this.camLookTarget.z = THREE.MathUtils.damp(this.camLookTarget.z, lookAheadZ, 20, dt);
    this.camera.lookAt(this.camLookTarget);
  }

  private pushDamagePopup(value: number | string, worldPos: THREE.Vector3, color: string, isBig: boolean, isClash = false) {
    this.worldPopups.push({
      id: this.nextId++,
      value,
      worldPos: worldPos.clone(),
      color,
      isBig,
      isClash,
      age: 0,
    });
  }

  private pushCallout(text: string, color: string, subtext?: string) {
    this.calloutBanners.push({
      id: this.nextId++,
      text,
      subtext,
      color,
      age: 0,
    });
    if (this.calloutBanners.length > 3) {
      this.calloutBanners.shift();
    }
  }

  private emitHUD(dt: number) {
    const w = this.config.mountEl.clientWidth || window.innerWidth;
    const h = this.config.mountEl.clientHeight || window.innerHeight;

    for (let i = this.worldPopups.length - 1; i >= 0; i--) {
      this.worldPopups[i].age += dt;
      this.worldPopups[i].worldPos.y += dt * 1.4;
      if (this.worldPopups[i].age > 0.85) this.worldPopups.splice(i, 1);
    }
    for (let i = this.calloutBanners.length - 1; i >= 0; i--) {
      this.calloutBanners[i].age += dt;
      if (this.calloutBanners[i].age > 1.35) this.calloutBanners.splice(i, 1);
    }

    const fighterHUDs: FighterHUDState[] = this.fighters.map((f) => {
      const cfg = ELEMENTS[f.element];
      _projVec.set(f.x, f.y + 2.45, f.z);
      _projVec.project(this.camera);
      const onScreen = _projVec.z < 1 && _projVec.x > -1.05 && _projVec.x < 1.05 && _projVec.y > -1.05 && _projVec.y < 1.05;
      const sx = (_projVec.x * 0.5 + 0.5) * w;
      const sy = (-_projVec.y * 0.5 + 0.5) * h;

      const hasWall = this.barriers.some((b) => b.ownerId === f.id);
      let tabReadyLabel: string | null = null;
      if (f.tetheredBy) tabReadyLabel = 'BREAK FREE';
      else if (hasWall) tabReadyLabel = cfg.tabFollowup.name.toUpperCase();

      return {
        id: f.id,
        name: f.name,
        element: f.element,
        team: f.team,
        isLocal: f.isLocal,
        isAI: f.isAI,
        hp: Math.ceil(f.hp),
        maxHp: f.maxHp,
        stamina: f.stamina,
        maxStamina: f.maxStamina,
        specialMeter: f.specialMeter,
        cooldowns: { ...f.cooldowns },
        maxCooldowns: {
          LMB: cfg.abilities.LMB.cooldown,
          SHIFT: cfg.abilities.SHIFT.cooldown,
          E: cfg.abilities.E.cooldown,
          Q: cfg.abilities.Q.cooldown,
          R: cfg.abilities.R.cooldown,
          TAB: cfg.tabFollowup.cooldown,
        },
        tabReadyLabel,
        isTethered: f.tetheredBy !== null,
        isFlying: f.isFlying,
        alive: f.alive,
        screenX: sx,
        screenY: sy,
        visibleOnScreen: onScreen && f.alive,
      };
    });

    const damagePopups: DamagePopup[] = [];
    for (const wp of this.worldPopups) {
      _projVec.copy(wp.worldPos).project(this.camera);
      if (_projVec.z < 1) {
        damagePopups.push({
          id: wp.id,
          value: wp.value,
          screenX: (_projVec.x * 0.5 + 0.5) * w,
          screenY: (-_projVec.y * 0.5 + 0.5) * h,
          color: wp.color,
          isBig: wp.isBig,
          isClash: wp.isClash,
        });
      }
    }

    let countdownText: string | null = null;
    if (!this.matchRunning && !this.matchEnded) {
      const c = Math.ceil(this.countdownSec);
      countdownText = c >= 1 ? String(c) : 'FIGHT!';
    } else if (this.matchRunning && this.matchElapsed < 0.75) {
      countdownText = 'FIGHT!';
    }

    this.config.onHUDUpdate({
      countdownText,
      matchTimerSec: this.matchElapsed,
      fighters: fighterHUDs,
      localFighter: fighterHUDs.find((f) => f.isLocal) || null,
      damagePopups,
      callouts: this.calloutBanners.map((c) => ({
        id: c.id,
        text: c.text,
        subtext: c.subtext,
        color: c.color,
      })),
      result: this.endResult,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('touchstart', this.onTouchStartWindowBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);

    if (document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }

    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material.dispose();
        }
      }
    });

    this.shadowTex.dispose();
    Object.values(this.scarTextures).forEach((t) => t.dispose());
    this.sharedBoxGeo.dispose();
    this.sharedSphereGeo.dispose();
    this.sharedConeGeo.dispose();
    this.sharedRockGeo.dispose();
    this.sharedRingGeo.dispose();
    this.sharedScarGeo.dispose();
    if (this.envRT) this.envRT.dispose();
    if (this.composer) this.composer.dispose();
    this.renderer.dispose();
    this.config.mountEl.innerHTML = '';
  }
}
