import * as THREE from 'three';
import { ELEMENTS } from './elements';
import { ElementId, StancePose } from './types';

export interface ClothNode {
  pivot: THREE.Group;
  angleX: number;
  velX: number;
  angleZ: number;
  velZ: number;
  restX: number;
  restZ: number;
  stiffness: number;
  damping: number;
  windScale: number;
}

export interface ClothChain {
  nodes: ClothNode[];
  phaseOffset: number;
}

export interface MartialRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  hipGroup: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftWrist: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightWrist: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightAnkle: THREE.Group;
  clothChains: ClothChain[];
  auraRing: THREE.Mesh;
  contactShadow: THREE.Mesh;
  emissiveMats: THREE.MeshStandardMaterial[];
  armorMats: THREE.MeshStandardMaterial[];
}

export interface RigAnimInput {
  dt: number;
  elapsed: number;
  x: number;
  y: number;
  z: number;
  groundY: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  yawRate: number;
  alive: boolean;
  element: ElementId;
  actionPhase: 'idle' | 'move' | 'dash' | 'windup' | 'release' | 'recovery' | 'hit' | 'ko';
  phaseProgress: number;
  activeStance: StancePose;
  specialMeter: number;
  hitFlashTimer: number;
  landSquashTimer: number;
  gustForce: number;
  isFlying: boolean;
  airFlipTimer: number;
}

interface NinjaOutfitPalette {
  tunic: number;
  vestAccent: number;
  trouser: number;
  mask: number;
  trim: number;
  clothPrimary: number;
  clothSecondary: number;
  hair: number;
  skin: number;
  metalness: number;
  roughness: number;
  isChrome?: boolean;
}

const NINJA_PALETTES: Record<ElementId, NinjaOutfitPalette> = {
  earth: {
    tunic: 0x5c3a21,       // Deep earthen brown
    vestAccent: 0x4d5d2b,  // Olive tactical vest
    trouser: 0x3b2c1e,     // Rugged brown trousers
    mask: 0x2c2017,
    trim: 0xd97706,        // Gold-amber armor
    clothPrimary: 0x65783a,
    clothSecondary: 0xca8a04,
    hair: 0x1c140e,
    skin: 0xd2ab8e,
    metalness: 0.42,
    roughness: 0.56,
  },
  water: {
    tunic: 0x0c4a6e,       // Ocean blue
    vestAccent: 0x0ea5e9,  // Aqua
    trouser: 0x0f2540,
    mask: 0x0b2239,
    trim: 0xe2e8f0,        // Silver-white trim
    clothPrimary: 0x38bdf8,
    clothSecondary: 0xf1f5f9,
    hair: 0x0f172a,
    skin: 0xd0ac92,
    metalness: 0.45,
    roughness: 0.42,
  },
  fire: {
    tunic: 0x18181b,       // Charcoal black
    vestAccent: 0x991b1b,  // Crimson red
    trouser: 0x141417,
    mask: 0x111113,
    trim: 0xf97316,        // Ember-orange gear
    clothPrimary: 0xdc2626,
    clothSecondary: 0xfb923c,
    hair: 0x171111,
    skin: 0xd4ad92,
    metalness: 0.52,
    roughness: 0.42,
  },
  air: {
    tunic: 0xf1f5f9,       // Crisp white
    vestAccent: 0x94a3b8,  // Light-gray nomad robe
    trouser: 0xdbeafe,
    mask: 0xe2e8f0,
    trim: 0x38bdf8,        // Sky-cyan accents
    clothPrimary: 0x7dd3fc,
    clothSecondary: 0xf8fafc,
    hair: 0x334155,
    skin: 0xdab69a,
    metalness: 0.25,
    roughness: 0.52,
  },
  light: {
    tunic: 0xf8fafc,       // Radiant white
    vestAccent: 0xe2e8f0,
    trouser: 0xf1f5f9,
    mask: 0xf8fafc,
    trim: 0xfacc15,        // Bright gold
    clothPrimary: 0xfde047,
    clothSecondary: 0xffffff,
    hair: 0xfef08a,
    skin: 0xdcc0aa,
    metalness: 0.78,
    roughness: 0.24,
  },
  mirror: {
    tunic: 0x111827,       // Obsidian
    vestAccent: 0x334155,
    trouser: 0x0f172a,
    mask: 0x18181b,
    trim: 0xe2e8f0,        // Reflective chrome
    clothPrimary: 0xcbd5e1,
    clothSecondary: 0xf8fafc,
    hair: 0x94a3b8,
    skin: 0xd4b9a6,
    metalness: 0.92,
    roughness: 0.12,
    isChrome: true,
  },
  blood: {
    tunic: 0x450a0a,       // Dark maroon
    vestAccent: 0x2b0909,
    trouser: 0x220709,
    mask: 0x1f0608,
    trim: 0xdc2626,        // Crimson trim
    clothPrimary: 0x991b1b,
    clothSecondary: 0xef4444,
    hair: 0x180909,
    skin: 0xc9a89a,
    metalness: 0.5,
    roughness: 0.42,
  },
};

function createClothChain(
  parent: THREE.Object3D,
  attachPos: THREE.Vector3,
  segCount: number,
  segLen: number,
  topWidth: number,
  bottomWidth: number,
  material: THREE.Material,
  restX: number,
  restZ: number,
  stiffness: number,
  windScale: number,
  phaseOffset: number,
): ClothChain {
  const nodes: ClothNode[] = [];
  let currentParent = parent;

  for (let i = 0; i < segCount; i++) {
    const pivot = new THREE.Group();
    if (i === 0) {
      pivot.position.copy(attachPos);
    } else {
      pivot.position.set(0, -segLen * 0.9, 0);
    }
    currentParent.add(pivot);

    const t0 = i / segCount;
    const t1 = (i + 1) / segCount;
    const wTop = THREE.MathUtils.lerp(topWidth, bottomWidth, t0);
    const wBot = THREE.MathUtils.lerp(topWidth, bottomWidth, t1);

    // Smooth tapered ribbon segment instead of sharp box
    const segGeo = new THREE.CylinderGeometry(wTop * 0.5, wBot * 0.5, segLen, 6, 1, false);
    segGeo.scale(1.0, 1.0, 0.16);
    const segMesh = new THREE.Mesh(segGeo, material);
    segMesh.position.y = -segLen * 0.5;
    segMesh.castShadow = false;
    pivot.add(segMesh);

    const segRestX = i === 0 ? restX : 0.04;
    const segRestZ = i === 0 ? restZ : 0;
    pivot.rotation.set(segRestX, 0, segRestZ);

    nodes.push({
      pivot,
      angleX: segRestX,
      velX: 0,
      angleZ: segRestZ,
      velZ: 0,
      restX: segRestX,
      restZ: segRestZ,
      stiffness: stiffness * (1 - i * 0.09),
      damping: 6.2,
      windScale,
    });
    currentParent = pivot;
  }

  return { nodes, phaseOffset };
}

export function buildMartialRig(
  scene: THREE.Scene,
  shadowTex: THREE.CanvasTexture,
  element: ElementId,
  team: 0 | 1,
  isDecoy = false,
): MartialRig {
  const cfg = ELEMENTS[element];
  const pal = NINJA_PALETTES[element];
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const emissiveMats: THREE.MeshStandardMaterial[] = [];
  const armorMats: THREE.MeshStandardMaterial[] = [];
  const clothChains: ClothChain[] = [];

  const fabricMat = new THREE.MeshPhysicalMaterial({
    color: pal.tunic,
    roughness: 0.78,
    metalness: 0.04,
    sheen: 0.45,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(pal.clothPrimary),
    transparent: isDecoy,
    opacity: isDecoy ? 0.58 : 1,
  });

  const vestMat = new THREE.MeshPhysicalMaterial({
    color: pal.vestAccent,
    roughness: 0.62,
    metalness: 0.1,
    sheen: 0.35,
    transparent: isDecoy,
    opacity: isDecoy ? 0.58 : 1,
  });

  const trouserMat = new THREE.MeshStandardMaterial({
    color: pal.trouser,
    roughness: 0.82,
    metalness: 0.05,
    transparent: isDecoy,
    opacity: isDecoy ? 0.54 : 1,
  });

  const maskMat = new THREE.MeshStandardMaterial({
    color: pal.mask,
    roughness: 0.84,
    metalness: 0.05,
    transparent: isDecoy,
    opacity: isDecoy ? 0.58 : 1,
  });

  const trimMat: THREE.MeshStandardMaterial = pal.isChrome
    ? new THREE.MeshPhysicalMaterial({
        color: pal.trim,
        roughness: pal.roughness,
        metalness: pal.metalness,
        iridescence: 0.85,
        iridescenceIOR: 1.4,
        clearcoat: 1.0,
        transparent: isDecoy,
        opacity: isDecoy ? 0.68 : 1,
      })
    : new THREE.MeshStandardMaterial({
        color: pal.trim,
        roughness: pal.roughness,
        metalness: pal.metalness,
        transparent: isDecoy,
        opacity: isDecoy ? 0.68 : 1,
      });
  armorMats.push(trimMat);

  const skinMat = new THREE.MeshStandardMaterial({
    color: pal.skin,
    roughness: 0.58,
    metalness: 0.02,
    transparent: isDecoy,
    opacity: isDecoy ? 0.52 : 1,
  });

  const clothMatA = new THREE.MeshPhysicalMaterial({
    color: pal.clothPrimary,
    emissive: element === 'light' ? pal.clothPrimary : cfg.emissiveColor,
    emissiveIntensity: element === 'light' ? 0.28 : 0.08,
    roughness: 0.62,
    sheen: 0.5,
    side: THREE.DoubleSide,
    transparent: isDecoy,
    opacity: isDecoy ? 0.6 : 1,
  });

  const clothMatB = new THREE.MeshPhysicalMaterial({
    color: pal.clothSecondary,
    emissive: cfg.emissiveColor,
    emissiveIntensity: 0.1,
    roughness: 0.58,
    sheen: 0.45,
    side: THREE.DoubleSide,
    transparent: isDecoy,
    opacity: isDecoy ? 0.6 : 1,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: pal.hair,
    roughness: 0.64,
    metalness: 0.08,
    transparent: isDecoy,
    opacity: isDecoy ? 0.58 : 1,
  });

  const glowMat = new THREE.MeshStandardMaterial({
    color: cfg.secondaryColor,
    emissive: cfg.emissiveColor,
    emissiveIntensity: element === 'blood' ? 0.35 : isDecoy ? 1.4 : 1.0,
    roughness: 0.2,
    metalness: 0.25,
    transparent: isDecoy,
    opacity: isDecoy ? 0.78 : 1,
  });
  emissiveMats.push(glowMat);

  // 1. Contact Shadow
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.3, 2.3),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: isDecoy ? 0.2 : 0.48,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  // 2. Subtle Team & Element Ground Aura Ring
  const auraMat = new THREE.MeshBasicMaterial({
    color: team === 0 ? cfg.primaryColor : '#fb7185',
    transparent: true,
    opacity: element === 'blood' ? 0.12 : isDecoy ? 0.24 : 0.36,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const auraRing = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.86, 40), auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.04;
  root.add(auraRing);

  // 3. Anatomically Proportioned Hips & Ninja Waist Sash
  const hipGroup = new THREE.Group();
  hipGroup.position.y = 0.98;
  bodyPivot.add(hipGroup);

  const pelvis = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.185, 0.12, 8, 16),
    trouserMat,
  );
  pelvis.scale.set(1.12, 1.0, 0.85);
  pelvis.castShadow = !isDecoy;
  hipGroup.add(pelvis);

  // Wrapped ninja obi waist sash + scroll/kunai pouch
  const obiBelt = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.228, 0.14, 18), clothMatA);
  obiBelt.scale.set(1.06, 1.0, 0.86);
  obiBelt.position.y = 0.08;
  hipGroup.add(obiBelt);

  const beltEmblem = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 12), trimMat);
  beltEmblem.rotation.x = Math.PI / 2;
  beltEmblem.position.set(0, 0.08, 0.195);
  hipGroup.add(beltEmblem);

  // Side shinobi pouch on right hip
  const pouch = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.08, 6, 10), maskMat);
  pouch.position.set(0.22, 0.02, -0.02);
  pouch.rotation.z = -0.15;
  hipGroup.add(pouch);

  // Flowing side waist sashes & rear ninja tunic split coat-tails
  const isFlowing = element === 'air' || element === 'water';
  const sashLen = isFlowing ? 0.28 : 0.22;
  for (const s of [-1, 1] as const) {
    clothChains.push(
      createClothChain(
        hipGroup,
        new THREE.Vector3(s * 0.21, 0.03, -0.06),
        4,
        sashLen,
        0.15,
        0.07,
        clothMatB,
        0.2,
        s * 0.08,
        44,
        1.25,
        s === -1 ? 0.3 : 1.7,
      ),
    );
  }
  // Rear tunic hem flap
  clothChains.push(
    createClothChain(
      hipGroup,
      new THREE.Vector3(0, 0.03, -0.19),
      3,
      0.21,
      0.34,
      0.22,
      vestMat,
      0.22,
      0,
      48,
      1.15,
      0.9,
    ),
  );

  // 4. Sculpted Muscular Shinobi Torso, Crossed Lapel Vest & Ninja Scarf
  const torso = new THREE.Group();
  torso.position.y = 0.11;
  hipGroup.add(torso);

  // Smooth anatomical torso Lathe profile (narrow athletic waist -> broad ribcage -> shoulders)
  const torsoPts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.185, 0.02),
    new THREE.Vector2(0.195, 0.16),
    new THREE.Vector2(0.255, 0.36),
    new THREE.Vector2(0.275, 0.5),
    new THREE.Vector2(0.22, 0.6),
    new THREE.Vector2(0.1, 0.64),
    new THREE.Vector2(0.01, 0.65),
  ];
  const chestMesh = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 18), fabricMat);
  chestMesh.scale.set(1.06, 1.0, 0.78);
  chestMesh.castShadow = !isDecoy;
  torso.add(chestMesh);

  // Fitted Shinobi Chest Vest / Crossed Collar Overlay
  const vestPts = [
    new THREE.Vector2(0.192, 0.09),
    new THREE.Vector2(0.205, 0.22),
    new THREE.Vector2(0.264, 0.41),
    new THREE.Vector2(0.278, 0.52),
    new THREE.Vector2(0.205, 0.6),
  ];
  const vestMesh = new THREE.Mesh(new THREE.LatheGeometry(vestPts, 18), vestMat);
  vestMesh.scale.set(1.07, 1.0, 0.8);
  vestMesh.castShadow = !isDecoy;
  torso.add(vestMesh);

  // Crossed Shinobi V-straps & shoulder harness trim
  for (const s of [-1, 1] as const) {
    const strap = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.38, 6, 10), trimMat);
    strap.position.set(s * 0.08, 0.4, 0.175);
    strap.rotation.z = s * 0.38;
    strap.rotation.x = -0.14;
    torso.add(strap);
  }

  // Element emblem medallion on upper chest
  const chestSeal = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.025, 16), glowMat);
  chestSeal.rotation.x = Math.PI / 2;
  chestSeal.position.set(0, 0.44, 0.215);
  torso.add(chestSeal);

  // Wrapped Ninja Neck Scarf / Cowl Collar
  const scarfCollar = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.068, 12, 22), clothMatA);
  scarfCollar.rotation.x = Math.PI / 2 + 0.08;
  scarfCollar.position.set(0, 0.62, 0.01);
  torso.add(scarfCollar);

  // Long Flowing Ninja Scarf Tail
  const scarfSegs = element === 'air' || element === 'fire' ? 6 : 5;
  const scarfLen = element === 'air' ? 0.26 : 0.22;
  clothChains.push(
    createClothChain(
      torso,
      new THREE.Vector3(0.03, 0.58, -0.18),
      scarfSegs,
      scarfLen,
      0.24,
      0.1,
      clothMatA,
      0.32,
      0.04,
      36,
      1.5,
      0,
    ),
  );

  // 5. Smooth Human Head, Shinobi Face Mask, Forehead Protector & Trailing Headband Tails
  const head = new THREE.Group();
  head.position.set(0, 0.66, 0.01);
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.09, 0.12, 14), skinMat);
  neck.position.y = 0.04;
  head.add(neck);

  // Smooth anatomical cranium + jaw
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.178, 20, 16), skinMat);
  cranium.position.y = 0.22;
  cranium.scale.set(0.92, 1.06, 0.98);
  cranium.castShadow = !isDecoy;
  head.add(cranium);

  // Wrapped Shinobi Face Mask covering lower face (nose bridge, cheeks, jaw)
  const faceMask = new THREE.Mesh(
    new THREE.SphereGeometry(0.184, 18, 14, 0, Math.PI * 2, Math.PI * 0.46, Math.PI * 0.54),
    maskMat,
  );
  faceMask.position.set(0, 0.215, 0.008);
  faceMask.scale.set(0.94, 1.06, 1.02);
  head.add(faceMask);

  // Expressive sharp eyes + subtle brow shadow
  for (const s of [-1, 1] as const) {
    const eyeBg = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.032, 4, 8), new THREE.MeshBasicMaterial({ color: 0x0f172a }));
    eyeBg.rotation.z = Math.PI / 2 + s * -0.18;
    eyeBg.position.set(s * 0.058, 0.242, 0.165);
    head.add(eyeBg);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), glowMat);
    iris.position.set(s * 0.056, 0.242, 0.174);
    head.add(iris);
  }

  // Ninja Forehead Protector Headband (cloth wrap + curved brushed-metal plate)
  const headbandWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.182, 0.068, 20), clothMatA);
  headbandWrap.scale.set(0.95, 1.0, 1.02);
  headbandWrap.position.y = 0.305;
  head.add(headbandWrap);

  const metalPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.188, 0.188, 0.056, 12, 1, false, -0.45, 0.9),
    trimMat,
  );
  metalPlate.position.set(0, 0.305, 0.008);
  head.add(metalPlate);

  const plateCrest = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 8), glowMat);
  plateCrest.position.set(0, 0.305, 0.193);
  head.add(plateCrest);

  // Smooth Sculpted Hair Crown + Swept Shinobi Hair Locks
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.188, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
    hairMat,
  );
  hairCrown.position.set(0, 0.25, -0.015);
  hairCrown.scale.set(0.96, 1.05, 1.04);
  head.add(hairCrown);

  // Layered spiky/swept hair locks framing the headband (natural anime/action silhouette)
  const lockAngles = [-0.85, -0.45, 0, 0.45, 0.85, -1.35, 1.35];
  for (let i = 0; i < lockAngles.length; i++) {
    const a = lockAngles[i];
    const lock = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.16, 7), hairMat);
    lock.position.set(Math.sin(a) * 0.13, 0.37, -Math.cos(a) * 0.11 - 0.03);
    lock.rotation.x = -0.55 - (i % 2) * 0.2;
    lock.rotation.z = -Math.sin(a) * 0.45;
    head.add(lock);
  }

  // Dual Trailing Ninja Headband Cloth Tails (flowing dynamically!)
  for (const s of [-1, 1] as const) {
    clothChains.push(
      createClothChain(
        head,
        new THREE.Vector3(s * 0.045, 0.295, -0.18),
        4,
        0.17,
        0.065,
        0.025,
        clothMatA,
        0.26,
        s * 0.12,
        42,
        1.45,
        0.6 + s * 0.4,
      ),
    );
  }

  // 6. Smooth Organic Arms (Deltoid -> Capsule Upper Arm -> Elbow -> Forearm + Shinobi Bracer -> Gloved Hand)
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.31, 0.54, 0);
    torso.add(shoulder);

    // Smooth rounded shoulder pad / deltoid guard
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), fabricMat);
    deltoid.scale.set(1.05, 1.1, 0.95);
    shoulder.add(deltoid);

    const shoulderGuard = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      trimMat,
    );
    shoulderGuard.rotation.z = side * -0.55;
    shoulderGuard.position.set(side * 0.015, 0.02, 0);
    shoulderGuard.castShadow = !isDecoy;
    shoulder.add(shoulderGuard);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.18, 8, 12), fabricMat);
    upperArm.position.y = -0.14;
    upperArm.castShadow = !isDecoy;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.28, 0);
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 10), fabricMat);
    elbow.add(elbowJoint);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.16, 8, 12), skinMat);
    forearm.position.y = -0.12;
    forearm.castShadow = !isDecoy;
    elbow.add(forearm);

    // Wrapped shinobi forearm bracer (tapered organic sleeve)
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.17, 12), trimMat);
    bracer.position.y = -0.15;
    elbow.add(bracer);

    const wrist = new THREE.Group();
    wrist.position.set(0, -0.25, 0);
    elbow.add(wrist);

    // Sculpted fingerless ninja glove + thumb silhouette (zero boxy cube!)
    const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.055, 6, 10), maskMat);
    palm.scale.set(0.85, 1.0, 1.15);
    palm.position.y = -0.04;
    wrist.add(palm);

    const knuckleBand = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.012, 6, 12), glowMat);
    knuckleBand.rotation.x = Math.PI / 2;
    knuckleBand.position.y = -0.05;
    wrist.add(knuckleBand);

    // Flowing arm ribbons for Water & Air ninjas
    if (element === 'water' || element === 'air') {
      clothChains.push(
        createClothChain(
          elbow,
          new THREE.Vector3(side * 0.055, -0.18, -0.03),
          3,
          0.16,
          0.07,
          0.025,
          clothMatB,
          0.22,
          side * 0.12,
          46,
          1.35,
          side + 2.1,
        ),
      );
    }

    return { shoulder, elbow, wrist };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // 7. Smooth Organic Legs (Hip -> Flexible Combat Trousers -> Knee Pad -> Wrapped Shin Guard -> Tabi Boot)
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.135, -0.05, 0);
    hipGroup.add(hip);

    // Tapered shinobi trouser leg (smooth Lathe profile)
    const thighPts = [
      new THREE.Vector2(0.068, -0.42),
      new THREE.Vector2(0.092, -0.26),
      new THREE.Vector2(0.115, -0.12),
      new THREE.Vector2(0.105, 0.0),
    ];
    const thigh = new THREE.Mesh(new THREE.LatheGeometry(thighPts, 14), trouserMat);
    thigh.castShadow = !isDecoy;
    hip.add(thigh);

    // Thigh wrap strap (classic shinobi detail)
    if (side === 1) {
      const thighStrap = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.016, 6, 14), clothMatA);
      thighStrap.rotation.x = Math.PI / 2;
      thighStrap.position.y = -0.17;
      hip.add(thighStrap);
    }

    const knee = new THREE.Group();
    knee.position.set(0, -0.43, 0);
    hip.add(knee);

    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), trouserMat);
    knee.add(kneeJoint);

    const kneeGuard = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.045, 6, 10), trimMat);
    kneeGuard.position.set(0, 0.01, 0.045);
    knee.add(kneeGuard);

    // Calf + wrapped shinobi shin guard
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.26, 8, 12), maskMat);
    calf.position.y = -0.19;
    calf.castShadow = !isDecoy;
    knee.add(calf);

    const shinPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.052, 0.24, 12, 1, false, -0.8, 1.6), trimMat);
    shinPlate.position.set(0, -0.19, 0.012);
    knee.add(shinPlate);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.39, 0);
    knee.add(ankle);

    // Contoured Ninja Tabi Boot (smooth capsule sole + toe, zero box!)
    const bootUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.13, 8, 12), maskMat);
    bootUpper.rotation.x = Math.PI / 2;
    bootUpper.position.set(0, -0.045, 0.05);
    bootUpper.castShadow = !isDecoy;
    ankle.add(bootUpper);

    const bootToeTrim = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), trimMat);
    bootToeTrim.scale.set(1.0, 0.65, 1.15);
    bootToeTrim.position.set(0, -0.055, 0.115);
    ankle.add(bootToeTrim);

    return { hip, knee, ankle };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  scene.add(root);

  return {
    root,
    bodyPivot,
    hipGroup,
    torso,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    leftWrist: leftArm.wrist,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    rightWrist: rightArm.wrist,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftAnkle: leftLeg.ankle,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightAnkle: rightLeg.ankle,
    clothChains,
    auraRing,
    contactShadow,
    emissiveMats,
    armorMats,
  };
}

export function updateMartialRigAnimation(rig: MartialRig, s: RigAnimInput) {
  const { dt, elapsed } = s;

  // Hit-flash & Blood meter-gated glow + heightened elemental aura during windup/release
  const isBlood = s.element === 'blood';
  const bloodActive = isBlood && s.specialMeter >= 80;
  const castingBoost = s.actionPhase === 'windup' ? 0.95 : s.actionPhase === 'release' ? 1.45 : s.actionPhase === 'dash' ? 0.7 : 0;
  for (const mat of rig.emissiveMats) {
    const baseEmissive = isBlood ? (bloodActive ? 1.55 + Math.sin(elapsed * 8) * 0.45 : 0.3) : 1.0;
    mat.emissiveIntensity =
      s.hitFlashTimer > 0 ? 3.2 : (s.specialMeter >= 100 ? 1.8 : baseEmissive) + castingBoost;
  }
  for (const mat of rig.armorMats) {
    if (s.hitFlashTimer > 0) {
      mat.emissive.setHex(0xffffff);
      mat.emissiveIntensity = 0.6;
    } else {
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
    }
  }

  if (!s.alive) {
    rig.bodyPivot.rotation.x = THREE.MathUtils.damp(rig.bodyPivot.rotation.x, -Math.PI * 0.48, 8, dt);
    rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, -0.48, 8, dt);
    rig.auraRing.visible = false;
    return;
  }

  rig.auraRing.visible = true;
  const auraMat = rig.auraRing.material as THREE.MeshBasicMaterial;
  if (isBlood) {
    auraMat.opacity = s.specialMeter >= 100 ? 0.52 + Math.sin(elapsed * 7) * 0.14 : s.specialMeter >= 80 ? 0.26 : 0.08;
  } else {
    auraMat.opacity = s.actionPhase === 'windup' || s.actionPhase === 'release' || s.isFlying ? 0.66 : 0.34;
  }
  rig.auraRing.rotation.z += dt * (s.actionPhase === 'windup' || s.actionPhase === 'release' || s.isFlying ? 5.2 : 1.2);
  const auraScale = s.actionPhase === 'windup' ? 1.38 : s.actionPhase === 'release' ? 1.48 : s.isFlying ? 1.24 : 1.0;
  rig.auraRing.scale.setScalar(THREE.MathUtils.damp(rig.auraRing.scale.x, auraScale, 14, dt));

  const cosY = Math.cos(s.yaw);
  const sinY = Math.sin(s.yaw);
  const localForwardSpeed = -(s.vx * sinY + s.vz * cosY);
  const localRightSpeed = s.vx * cosY - s.vz * sinY;
  const speed = Math.hypot(s.vx, s.vz);
  const heightAboveGround = Math.max(0, s.y - s.groundY);
  const airborne = heightAboveGround > 0.18;

  let bodyY = 0;
  let bodyPitchX = 0;
  let bodyYawSpin = 0;
  let bodyBankZ = THREE.MathUtils.clamp(-localRightSpeed * 0.028 - s.yawRate * 0.045, -0.35, 0.35);
  let hipYaw = 0;
  let torsoLeanX = 0;
  let torsoYaw = 0;
  let headPitch = 0;
  let lShX = 0.12;
  let lShZ = 0.16;
  let lElX = -0.38;
  let rShX = 0.12;
  let rShZ = -0.16;
  let rElX = -0.38;
  let lHipX = 0;
  let rHipX = 0;
  let lKneeX = 0.12;
  let rKneeX = 0.12;
  let lAnkX = 0;
  let rAnkX = 0;

  const p = THREE.MathUtils.clamp(s.phaseProgress, 0, 1);

  if (s.actionPhase === 'windup' || s.actionPhase === 'release' || s.actionPhase === 'recovery') {
    const isWindup = s.actionPhase === 'windup';
    const isRelease = s.actionPhase === 'release';
    const ease = isWindup ? p : isRelease ? 1 : 1 - p;

    switch (s.activeStance) {
      case 'earth_brace':
      case 'earth_slam': {
        // Low horse-stance gather -> explosive seismic ground smash
        bodyY = isWindup ? -0.26 : isRelease ? -0.28 : -0.08;
        lHipX = -0.58 * ease;
        rHipX = -0.58 * ease;
        lKneeX = 0.98 * ease;
        rKneeX = 0.98 * ease;
        hipYaw = isWindup ? 0.32 : -0.24 * ease;
        torsoLeanX = isWindup ? -0.22 : 0.62 * ease;
        torsoYaw = isWindup ? 0.25 : -0.32 * ease;
        headPitch = isWindup ? 0.1 : -0.35 * ease;
        lShX = isWindup ? -2.45 * p : -0.45 * ease;
        rShX = isWindup ? -2.45 * p : -0.45 * ease;
        lShZ = isWindup ? 0.45 : 0.26;
        rShZ = isWindup ? -0.45 : -0.26;
        lElX = isWindup ? -0.65 : -0.15;
        rElX = isWindup ? -0.65 : -0.15;
        break;
      }

      case 'earth_flick':
      case 'fire_jab':
      case 'air_jab': {
        // Snappy martial arts coiled backfist -> lightning straight lunge punch
        bodyY = -0.11 * ease;
        hipYaw = isWindup ? -0.38 : 0.44 * ease;
        lHipX = isWindup ? -0.15 : -0.48 * ease;
        rHipX = isWindup ? 0.22 : 0.42 * ease;
        lKneeX = isWindup ? 0.35 : 0.68 * ease;
        rKneeX = isWindup ? 0.42 : 0.18;
        if (isWindup) {
          torsoYaw = 0.85 * p;
          torsoLeanX = -0.12;
          rShX = 0.65;
          rElX = -1.92;
          lShX = -0.95;
          lElX = -1.25;
        } else {
          torsoYaw = -0.82 * ease;
          torsoLeanX = 0.42 * ease;
          headPitch = -0.24 * ease;
          rShX = -1.72 * ease;
          rElX = -0.04;
          lShX = 0.55 * ease;
          lElX = -1.25;
        }
        break;
      }

      case 'air_palm':
      case 'water_tidal': {
        // Coiled twin-palm gather at waist -> explosive full-body Bending Wave thrust
        bodyY = isWindup ? -0.18 : -0.14 * ease;
        hipYaw = isWindup ? 0.45 : -0.35 * ease;
        lHipX = -0.44 * ease;
        rHipX = 0.36 * ease;
        lKneeX = 0.66 * ease;
        if (isWindup) {
          torsoYaw = -0.85 * p;
          torsoLeanX = -0.16;
          lShX = 0.45;
          rShX = 0.52;
          lElX = -1.65;
          rElX = -1.65;
        } else {
          bodyYawSpin = isRelease ? 0.25 * (1 - p) : 0;
          torsoYaw = 0.62 * ease;
          torsoLeanX = 0.46 * ease;
          headPitch = -0.28 * ease;
          lShX = -1.62 * ease;
          rShX = -1.64 * ease;
          lShZ = 0.16;
          rShZ = -0.16;
          lElX = -0.05;
          rElX = -0.05;
        }
        break;
      }

      case 'air_sling':
      case 'mirror_shard': {
        // Wide sweeping spinning crescent-slash
        bodyYawSpin = isWindup ? -0.55 * p : isRelease ? Math.PI * 1.45 * p : 0;
        torsoYaw = isWindup ? 0.92 : -0.96 * ease;
        torsoLeanX = 0.28 * ease;
        rShZ = isWindup ? -1.45 : -0.85 * ease;
        rShX = isWindup ? 0.42 : -1.58 * ease;
        rElX = isWindup ? -0.95 : -0.06;
        lShZ = 0.55 * ease;
        break;
      }

      case 'air_flurry':
      case 'fire_phoenix': {
        // Spinning aerial hurricane kick & soaring phoenix dive!
        bodyYawSpin = (isRelease || s.actionPhase === 'recovery') ? elapsed * 14 : -0.6 * p;
        torsoLeanX = 0.64 * ease;
        headPitch = -0.36 * ease;
        lShZ = 1.45 * ease;
        rShZ = -1.45 * ease;
        lShX = -1.15 + Math.sin(elapsed * 28) * 0.75;
        rShX = -1.15 - Math.sin(elapsed * 28) * 0.75;
        lHipX = -0.78 * ease; // Extended roundhouse / hurricane kick leg!
        lKneeX = 0.14;
        rHipX = 0.38 * ease;
        rKneeX = 0.65 * ease;
        break;
      }

      case 'water_whip':
      case 'water_frost': {
        // Flowing Tai-Chi spiral arc -> crisp upward / downward wave whip
        bodyY = isWindup ? 0.08 : -0.2 * ease;
        bodyYawSpin = isWindup ? 0.4 * p : -0.45 * ease;
        torsoYaw = isWindup ? 0.55 : -0.62 * ease;
        lShX = isWindup ? -1.95 : -0.82 * ease;
        rShX = isWindup ? -1.65 : -1.05 * ease;
        lShZ = isWindup ? 0.62 : -0.24;
        rShZ = isWindup ? -0.62 : 0.24;
        lElX = isWindup ? -0.7 : -0.18;
        rElX = isWindup ? -0.7 : -0.18;
        lKneeX = isWindup ? 0.22 : 0.62 * ease;
        rKneeX = isWindup ? 0.22 : 0.62 * ease;
        break;
      }

      case 'light_pulse':
      case 'light_lance':
      case 'blood_tether': {
        // Focused shinobi dual-seal aim -> piercing beam / tether projection
        torsoLeanX = 0.24 * ease;
        torsoYaw = isWindup ? -0.35 * p : 0.12 * ease;
        lShX = (isWindup ? -1.05 : -1.62) * ease;
        rShX = (isWindup ? -1.05 : -1.62) * ease;
        lShZ = isWindup ? -0.34 : -0.08;
        rShZ = isWindup ? 0.34 : 0.08;
        lElX = isWindup ? -1.45 : -0.05;
        rElX = isWindup ? -1.45 : -0.05;
        lHipX = -0.28 * ease;
        rHipX = 0.24 * ease;
        lKneeX = 0.42 * ease;
        break;
      }

      case 'mirror_guard': {
        // Crossed shinobi parry guard -> parting prism sweep
        bodyY = -0.1 * ease;
        lShX = -1.45 * ease;
        rShX = -1.45 * ease;
        lShZ = isWindup ? -0.55 : 0.85 * ease;
        rShZ = isWindup ? 0.55 : -0.85 * ease;
        lElX = isWindup ? -1.35 : -0.25;
        rElX = isWindup ? -1.35 : -0.25;
        break;
      }

      case 'mirror_shatter':
      case 'light_flash':
      case 'blood_rupture': {
        // Coiled inward crouch -> explosive 360-degree radial chakra burst!
        bodyY = isWindup ? -0.28 : 0.24 * ease;
        bodyYawSpin = isRelease ? Math.PI * 2 * p : 0;
        torsoLeanX = isWindup ? 0.52 : -0.34 * ease;
        lShZ = isWindup ? -0.28 : 1.72 * ease;
        rShZ = isWindup ? 0.28 : -1.72 * ease;
        lShX = isWindup ? -1.1 : -0.38;
        rShX = isWindup ? -1.1 : -0.38;
        lHipX = isWindup ? -0.4 : 0.18;
        rHipX = isWindup ? -0.4 : 0.18;
        break;
      }

      case 'wall_launch': {
        // Deep front kick / heavy double-palm launch strike!
        bodyY = -0.14 * ease;
        torsoLeanX = isWindup ? -0.18 : 0.42 * ease;
        rHipX = isWindup ? 0.35 : -1.18 * ease;
        rKneeX = isWindup ? 0.95 : 0.12;
        lShX = -1.62 * ease;
        rShX = -1.62 * ease;
        lElX = -0.1;
        rElX = -0.1;
        break;
      }

      default: {
        torsoLeanX = 0.38 * ease;
        rShX = -1.52 * ease;
        break;
      }
    }
  } else if (s.actionPhase === 'dash') {
    // Classic shinobi aerodynamic sprint/dash + swept arms
    torsoLeanX = 0.68;
    headPitch = -0.42;
    lShX = 0.92;
    rShX = 0.92;
    lShZ = 0.26;
    rShZ = -0.26;
    lHipX = -0.52;
    rHipX = 0.44;
    lKneeX = 0.48;
    rKneeX = 0.22;
  } else if (s.isFlying) {
    // Smooth ninja aerial flight / sky glide pose
    const movingAir = speed > 2.2;
    torsoLeanX = movingAir ? 0.56 : 0.16;
    headPitch = movingAir ? -0.38 : -0.05;
    lShX = movingAir ? 0.78 : -0.35;
    rShX = movingAir ? 0.78 : -0.35;
    lShZ = movingAir ? 0.42 : 0.68;
    rShZ = movingAir ? -0.42 : -0.68;
    lElX = movingAir ? -0.25 : -0.65;
    rElX = movingAir ? -0.25 : -0.65;
    lHipX = movingAir ? -0.15 : -0.35;
    rHipX = movingAir ? -0.42 : -0.55;
    lKneeX = movingAir ? 0.35 : 0.75;
    rKneeX = movingAir ? 0.75 : 0.95;
    bodyY = Math.sin(elapsed * 4.5) * 0.06;
  } else if (airborne) {
    const rising = s.vy > 0;
    torsoLeanX = rising ? 0.2 : 0.28;
    headPitch = -0.15;
    lHipX = rising ? -0.78 : -0.35;
    rHipX = rising ? -0.22 : -0.48;
    lKneeX = rising ? 1.18 : 0.58;
    rKneeX = rising ? 0.48 : 0.74;
    lShX = rising ? -1.05 : -0.35;
    rShX = rising ? 0.42 : -0.35;
    lShZ = 0.42;
    rShZ = -0.42;
  } else if (speed > 0.9) {
    // Fluid shinobi sprint stride with natural hip/torso counter-rotation & swept arms at high speed
    const speedRatio = THREE.MathUtils.clamp(speed / 11.2, 0.25, 1.35);
    const freq = 9.4 * (0.65 + speedRatio * 0.42);
    const stride = Math.sin(elapsed * freq);
    const strideCos = Math.cos(elapsed * freq);

    torsoLeanX = 0.16 + speedRatio * 0.26;
    headPitch = -torsoLeanX * 0.72;
    bodyY = Math.abs(strideCos) * 0.07 - 0.04;

    hipYaw = stride * 0.16 * speedRatio;
    torsoYaw = -stride * 0.22 * speedRatio;

    lHipX = stride * 0.74 * speedRatio;
    rHipX = -stride * 0.74 * speedRatio;
    lKneeX = Math.max(0.08, -strideCos * 0.82 * speedRatio + 0.22);
    rKneeX = Math.max(0.08, strideCos * 0.82 * speedRatio + 0.22);
    lAnkX = -lKneeX * 0.25;
    rAnkX = -rKneeX * 0.25;

    // Ninja arm swing transitioning into swept sprint arms at full speed
    const sprintSweep = THREE.MathUtils.clamp((speedRatio - 0.7) * 1.4, 0, 1);
    lShX = THREE.MathUtils.lerp(-stride * 0.65 * speedRatio - 0.12, 0.78, sprintSweep);
    rShX = THREE.MathUtils.lerp(stride * 0.65 * speedRatio - 0.12, 0.78, sprintSweep);
    lElX = THREE.MathUtils.lerp(-0.88 - Math.max(0, stride) * 0.32, -0.35, sprintSweep);
    rElX = THREE.MathUtils.lerp(-0.88 - Math.max(0, -stride) * 0.32, -0.35, sprintSweep);
  } else {
    // Organic Ninja Breathing Idle Stance (relaxed martial guard)
    const breathe = Math.sin(elapsed * 2.4 + s.yaw) * 0.028;
    bodyY = breathe - 0.04;
    hipYaw = -0.22;
    torsoYaw = 0.22;
    lHipX = -0.22;
    rHipX = 0.14;
    lKneeX = 0.32;
    rKneeX = 0.22;
    lShX = -0.52 + breathe * 0.5;
    rShX = -0.68 - breathe * 0.5;
    lShZ = 0.22;
    rShZ = -0.2;
    lElX = -1.05;
    rElX = -1.18;
  }

  // Acrobatic Aerial Front-Flip rotation when dashing/leaping in air
  if (s.airFlipTimer > 0) {
    const flipProg = 1 - s.airFlipTimer / 0.42;
    bodyPitchX = flipProg * Math.PI * 2;
    lHipX = -0.95;
    rHipX = -0.95;
    lKneeX = 1.45;
    rKneeX = 1.45;
  }

  // Landing squash & recovery knee-bend
  if (s.landSquashTimer > 0) {
    const k = s.landSquashTimer / 0.18;
    bodyY -= 0.22 * k;
    lHipX -= 0.35 * k;
    rHipX -= 0.35 * k;
    lKneeX += 0.68 * k;
    rKneeX += 0.68 * k;
    torsoLeanX += 0.2 * k;
  }

  const dampK = 19;
  rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, bodyY, dampK, dt);
  rig.bodyPivot.rotation.x = s.airFlipTimer > 0 ? bodyPitchX : THREE.MathUtils.damp(rig.bodyPivot.rotation.x, 0, dampK, dt);
  rig.bodyPivot.rotation.y =
    bodyYawSpin !== 0 ? bodyYawSpin : THREE.MathUtils.damp(rig.bodyPivot.rotation.y, 0, 14, dt);
  rig.bodyPivot.rotation.z = THREE.MathUtils.damp(rig.bodyPivot.rotation.z, bodyBankZ, 12, dt);

  rig.hipGroup.rotation.y = THREE.MathUtils.damp(rig.hipGroup.rotation.y, hipYaw, dampK, dt);
  rig.torso.rotation.x = THREE.MathUtils.damp(rig.torso.rotation.x, torsoLeanX, dampK, dt);
  rig.torso.rotation.y = THREE.MathUtils.damp(rig.torso.rotation.y, torsoYaw, dampK, dt);
  rig.head.rotation.x = THREE.MathUtils.damp(rig.head.rotation.x, headPitch, dampK, dt);

  rig.leftShoulder.rotation.x = THREE.MathUtils.damp(rig.leftShoulder.rotation.x, lShX, dampK, dt);
  rig.leftShoulder.rotation.z = THREE.MathUtils.damp(rig.leftShoulder.rotation.z, lShZ, dampK, dt);
  rig.leftElbow.rotation.x = THREE.MathUtils.damp(rig.leftElbow.rotation.x, lElX, dampK, dt);

  rig.rightShoulder.rotation.x = THREE.MathUtils.damp(rig.rightShoulder.rotation.x, rShX, dampK, dt);
  rig.rightShoulder.rotation.z = THREE.MathUtils.damp(rig.rightShoulder.rotation.z, rShZ, dampK, dt);
  rig.rightElbow.rotation.x = THREE.MathUtils.damp(rig.rightElbow.rotation.x, rElX, dampK, dt);

  rig.leftHip.rotation.x = THREE.MathUtils.damp(rig.leftHip.rotation.x, lHipX, dampK, dt);
  rig.rightHip.rotation.x = THREE.MathUtils.damp(rig.rightHip.rotation.x, rHipX, dampK, dt);
  rig.leftKnee.rotation.x = THREE.MathUtils.damp(rig.leftKnee.rotation.x, lKneeX, dampK, dt);
  rig.rightKnee.rotation.x = THREE.MathUtils.damp(rig.rightKnee.rotation.x, rKneeX, dampK, dt);
  rig.leftAnkle.rotation.x = THREE.MathUtils.damp(rig.leftAnkle.rotation.x, lAnkX, dampK, dt);
  rig.rightAnkle.rotation.x = THREE.MathUtils.damp(rig.rightAnkle.rotation.x, rAnkX, dampK, dt);

  // Secondary Spring-Damper Physics for Headband Tails, Scarf & Tunic Sashes
  const clampedDt = Math.min(0.035, dt);
  for (const chain of rig.clothChains) {
    let parentLagX = 0;
    let parentLagZ = 0;
    for (let i = 0; i < chain.nodes.length; i++) {
      const node = chain.nodes[i];
      const wave = Math.sin(elapsed * (6.2 + speed * 0.45) - i * 0.85 + chain.phaseOffset);
      const gust = s.gustForce * node.windScale;

      const dragBack =
        Math.max(0, localForwardSpeed * 0.08) +
        (s.actionPhase === 'dash' ? 0.6 : s.isFlying ? 0.38 : 0);
      const liftUp = -s.vy * 0.048;
      const targetX =
        node.restX +
        dragBack * (0.36 + i * 0.13) +
        liftUp * 0.48 +
        (0.09 + speed * 0.016 + gust * 0.28) * wave +
        parentLagX * 0.35;

      const targetZ =
        node.restZ +
        (-localRightSpeed * 0.045 - s.yawRate * 0.085) * (0.4 + i * 0.15) +
        Math.cos(elapsed * 4.8 - i * 0.7 + chain.phaseOffset) * (0.06 + speed * 0.012 + gust * 0.22) +
        parentLagZ * 0.3;

      const accelX = (targetX - node.angleX) * node.stiffness - node.velX * node.damping;
      const accelZ = (targetZ - node.angleZ) * node.stiffness - node.velZ * node.damping;

      node.velX += accelX * clampedDt;
      node.velZ += accelZ * clampedDt;
      node.angleX = THREE.MathUtils.clamp(node.angleX + node.velX * clampedDt, -0.45, 1.42);
      node.angleZ = THREE.MathUtils.clamp(node.angleZ + node.velZ * clampedDt, -0.95, 0.95);

      node.pivot.rotation.x = node.angleX;
      node.pivot.rotation.z = node.angleZ;

      parentLagX = node.angleX - node.restX;
      parentLagZ = node.angleZ - node.restZ;
    }
  }

  // Ground contact shadow stays anchored on terrain below ninja
  rig.contactShadow.position.y = -heightAboveGround + 0.03;
  (rig.contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
    0.08,
    0.48 - heightAboveGround * 0.045,
  );
}
