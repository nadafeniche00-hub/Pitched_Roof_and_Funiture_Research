import * as THREE from "./vendor/three.module.js";

// Deterministic river centerline z(x) and half-width
export function getRiverCenterZ(x) {
  if (x > 128) return 1000; // Inland Maâmora — no river
  return Math.sin(x * 0.016) * 8.5 - (x > 55 ? (x - 55) * 0.12 : 0);
}

export function getRiverHalfWidth(x) {
  if (x < -48) return 140; // Open Atlantic Ocean
  if (x > 122) return 0;
  const t = Math.max(0, Math.min(1, (x + 48) / 170));
  return 24 * (1 - t * 0.55);
}

export function isSandbar(x, z) {
  const rc = getRiverCenterZ(x);
  return x >= -58 && x <= -34 && Math.abs(z - rc) < 26;
}

export function getTerrainHeight(x, z) {
  // Open Atlantic west of x = -54
  if (x < -58) return -5.5;

  const rc = getRiverCenterZ(x);
  const rw = getRiverHalfWidth(x);
  const distRiver = Math.abs(z - rc);

  // Bab El Mrissa ancient Marinid canal entering Salé (x: 26..42, z: -40..-14)
  if (x > 26 && x < 42 && z < rc && z > -42) {
    const canalDist = Math.abs(x - 34);
    if (canalDist < 5.2) return -1.4;
  }

  // Smooth transition from ocean to coast around x = -58..-42
  const oceanBlend = THREE.MathUtils.smoothstep(x, -58, -40);

  // Riverbed carve
  if (x <= 122 && distRiver < rw + 6) {
    const bankT = THREE.MathUtils.smoothstep(distRiver, rw - 3, rw + 6);
    const bedDepth = isSandbar(x, z) ? -1.05 : -4.2;
    const landH = _landHeight(x, z) * oceanBlend;
    return THREE.MathUtils.lerp(bedDepth, landH, bankT);
  }

  return THREE.MathUtils.lerp(-5.0, _landHeight(x, z), oceanBlend);
}

function _landHeight(x, z) {
  // Base organic coastal undulations
  let h =
    4.2 +
    Math.sin(x * 0.025) * 1.4 +
    Math.cos(z * 0.03) * 1.3 +
    Math.sin((x + z) * 0.015) * 1.2;

  // Kasbah of the Udayas dramatic cliff plateau (south bank, near mouth)
  const dk = Math.hypot((x + 26) / 24, (z - 38) / 18);
  if (dk < 1.35) {
    const k = 1 - THREE.MathUtils.smoothstep(dk, 0.55, 1.35);
    h = Math.max(h, 4.5 + k * 8.4);
  }

  // Rabat harbor quay ramp down to Bou Regreg (easy shore boarding)
  const dq = Math.hypot((x - 4) / 14, (z - 22) / 11);
  if (dq < 1.0) {
    const q = 1 - THREE.MathUtils.smoothstep(dq, 0.25, 1.0);
    h = THREE.MathUtils.lerp(h, 1.8, q);
  }

  // Hassan Tower hill (SE Rabat)
  const dh = Math.hypot((x - 62) / 24, (z - 54) / 22);
  if (dh < 1.25) {
    const k = 1 - THREE.MathUtils.smoothstep(dh, 0.45, 1.25);
    h = Math.max(h, 5.0 + k * 7.2);
  }

  // Borj Adoumoue & Salé Medina gentle rise (North bank)
  const ds = Math.hypot((x - 10) / 48, (z + 52) / 34);
  if (ds < 1.25) {
    const k = 1 - THREE.MathUtils.smoothstep(ds, 0.35, 1.25);
    h = Math.max(h, 4.5 + k * 4.6);
  }

  // Maâmora Forest rolling cork-oak hills (East)
  if (x > 105) {
    const m = THREE.MathUtils.smoothstep(x, 105, 155);
    const rolling = 7.5 + Math.sin(x * 0.045) * 2.4 + Math.cos(z * 0.05) * 2.1;
    h = THREE.MathUtils.lerp(h, rolling, m);
  }

  return Math.max(0.9, h);
}

// ---------- Material Helpers ----------
function flatMat(color, roughness = 0.85, metalness = 0.05) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });
}

function emissiveMat(color, intensity = 1.8) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.3,
  });
}

// ---------- Procedural Stylized Builders ----------
export function buildWorld(scene) {
  const world = {
    modernGroup: new THREE.Group(),
    historicalGroup: new THREE.Group(),
    maamouraGroup: new THREE.Group(),
    beaconGroups: {},
    springs: [],
    waterMesh: null,
    waterBasePos: null,
    sandbarGlow: null,
    xebec: null,
    galleon: null,
    player: null,
    returnPortal: null,
    aqueductTrail: [],
    visionMeshes: [],
  };

  scene.add(world.modernGroup);
  scene.add(world.historicalGroup);
  scene.add(world.maamouraGroup);

  // 1. Stylized Vertex-Colored Terrain Mesh
  const terrainW = 420;
  const terrainD = 260;
  const segX = 140;
  const segZ = 92;
  const tGeo = new THREE.PlaneGeometry(terrainW, terrainD, segX, segZ);
  tGeo.rotateX(-Math.PI / 2);
  tGeo.translate(65, 0, 0); // Span x: -145..275, z: -130..130

  const pos = tGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cSand = new THREE.Color(0xe6c88a);
  const cOchre = new THREE.Color(0xc88d52);
  const cRock = new THREE.Color(0x9b683e);
  const cGrass = new THREE.Color(0x558c44);
  const cForest = new THREE.Color(0x2d6733);
  const cBed = new THREE.Color(0x2d6472);
  const cBar = new THREE.Color(0x88c7b8);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    if (y < 0.0) {
      tmp.copy(isSandbar(x, z) ? cBar : cBed);
    } else if (y < 2.2) {
      tmp.copy(cSand);
    } else if (x > 118) {
      // Maâmora cork-oak woodland floor
      tmp.copy(y > 9.5 ? cForest : cGrass);
    } else if (y > 9.2 && z > 15 && x < 20) {
      // Kasbah ochre cliff rock
      tmp.copy(cRock);
    } else if (y > 6.5) {
      tmp.copy(cOchre).lerp(cGrass, 0.25);
    } else {
      tmp.copy(cSand).lerp(cOchre, 0.55);
    }

    // Subtle painterly jitter
    const jitter = (Math.sin(x * 0.7 + z * 0.5) * 0.03);
    colors[i * 3] = Math.min(1, Math.max(0, tmp.r + jitter));
    colors[i * 3 + 1] = Math.min(1, Math.max(0, tmp.g + jitter));
    colors[i * 3 + 2] = Math.min(1, Math.max(0, tmp.b + jitter));
  }
  tGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  tGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
  });
  const terrainMesh = new THREE.Mesh(tGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // 2. Animated Stylized Sea of Thieves Water Plane
  const wGeo = new THREE.PlaneGeometry(460, 290, 96, 64);
  wGeo.rotateX(-Math.PI / 2);
  wGeo.translate(45, 0, 0);
  const wMat = new THREE.MeshStandardMaterial({
    color: 0x1693a5,
    emissive: 0x063544,
    emissiveIntensity: 0.35,
    roughness: 0.22,
    metalness: 0.18,
    transparent: true,
    opacity: 0.88,
    flatShading: true,
  });
  const waterMesh = new THREE.Mesh(wGeo, wMat);
  waterMesh.position.y = 0;
  scene.add(waterMesh);
  world.waterMesh = waterMesh;
  world.waterBasePos = Float32Array.from(wGeo.attributes.position.array);

  // Subtle glowing turquoise ring marking shallow sandbar La Barre
  const barRing = new THREE.Mesh(
    new THREE.RingGeometry(10, 18, 28),
    new THREE.MeshBasicMaterial({
      color: 0x6ef3df,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    })
  );
  barRing.rotation.x = -Math.PI / 2;
  barRing.position.set(-46, 0.22, 0);
  scene.add(barRing);
  world.sandbarGlow = barRing;

  // 3. Build Landmarks
  const mSandstone = flatMat(0xd4a36a);
  const mOchreWall = flatMat(0xc48b4e);
  const mRedStone = flatMat(0xb96747);
  const mWhite = flatMat(0xf4f2eb);
  const mBlue = flatMat(0x2c6ec4);
  const mTerracotta = flatMat(0xaf5338);
  const mGold = flatMat(0xe5b84b, 0.35, 0.65);
  const mWood = flatMat(0x6b4226);
  const mDarkWood = flatMat(0x462a18);
  const mRedFlag = flatMat(0xc92b2b);
  const mGlass = new THREE.MeshStandardMaterial({
    color: 0x86c8e8,
    roughness: 0.15,
    metalness: 0.7,
  });

  // Helper to ground an object
  const placeOnGround = (obj, x, z, yOffset = 0) => {
    obj.position.set(x, getTerrainHeight(x, z) + yOffset, z);
    return obj;
  };

  // --- KASBAH OF THE UDAYAS (South cliff, Rabat) ---
  const kasbah = new THREE.Group();
  // Outer rampart walls
  const kWall1 = new THREE.Mesh(new THREE.BoxGeometry(34, 7, 3), mOchreWall);
  kWall1.position.set(0, 3.2, -11);
  kasbah.add(kWall1);
  const kWall2 = new THREE.Mesh(new THREE.BoxGeometry(3, 7, 24), mOchreWall);
  kWall2.position.set(-16, 3.2, 0);
  kasbah.add(kWall2);
  // Crenellations
  for (let i = -15; i <= 15; i += 4) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.5, 3.2), mSandstone);
    m.position.set(i, 7.2, -11);
    kasbah.add(m);
  }
  // White & blue Andalusian medina cluster inside Kasbah
  const kasbahHouses = [
    [-8, 0, 6, 5.5, 5],
    [-1, 2, 5.5, 6.2, 5.5],
    [6, -1, 6, 5.0, 5],
    [11, 5, 5, 4.6, 5.5],
    [-10, 8, 5.5, 4.8, 5],
    [1, 9, 6.5, 5.2, 5],
  ];
  kasbahHouses.forEach(([hx, hz, w, h, d]) => {
    const base = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.42, d), mBlue);
    base.position.set(hx, h * 0.21, hz);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, h * 0.58, d * 0.98), mWhite);
    top.position.set(hx, h * 0.71, hz);
    kasbah.add(base, top);
  });
  // Corner watchtower
  const kTower = new THREE.Mesh(new THREE.BoxGeometry(6, 12, 6), mSandstone);
  kTower.position.set(-14, 6, -10);
  kasbah.add(kTower);
  placeOnGround(kasbah, -26, 37, -0.8);
  scene.add(kasbah);

  // --- HASSAN TOWER (SE Rabat) ---
  const hassan = new THREE.Group();
  const hBase = new THREE.Mesh(new THREE.BoxGeometry(22, 2.5, 22), mSandstone);
  hBase.position.y = 1.2;
  const hTower = new THREE.Mesh(new THREE.BoxGeometry(7.2, 26, 7.2), mRedStone);
  hTower.position.set(0, 14, 0);
  const hCap = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.4, 7.8), mSandstone);
  hCap.position.set(0, 27.3, 0);
  hassan.add(hBase, hTower, hCap);
  // Iconic column stubs
  for (let cx = -8; cx <= 8; cx += 4) {
    for (let cz = -8; cz <= 8; cz += 4) {
      if (Math.abs(cx) < 4 && Math.abs(cz) < 4) continue;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 3.4, 7), mSandstone);
      col.position.set(cx, 3.6, cz);
      hassan.add(col);
    }
  }
  placeOnGround(hassan, 62, 54, -0.5);
  scene.add(hassan);

  // --- BORJ ADOUMOUE / SKALA OF SALÉ (North Atlantic corner) ---
  const borj = new THREE.Group();
  const bBody = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 9, 8.5, 8), mOchreWall);
  bBody.position.y = 4.2;
  const bRim = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 1.5, 8), mSandstone);
  bRim.position.y = 8.8;
  borj.add(bBody, bRim);
  // Brass cannons pointing west toward the Atlantic
  for (let a = -0.7; a <= 0.7; a += 0.7) {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 3.6, 8), mGold);
    can.rotation.z = Math.PI / 2;
    can.rotation.y = a;
    can.position.set(-7.5, 8.6, a * 4.5);
    borj.add(can);
  }
  // Proud Salé Corsair Flag
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 9, 6), mWood);
  pole.position.set(0, 13, 0);
  const flag = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.4, 0.15), mRedFlag);
  flag.position.set(2.2, 16.2, 0);
  borj.add(pole, flag);
  placeOnGround(borj, -30, -34, -0.5);
  scene.add(borj);

  // --- BAB EL MRISSA (Marinid Fortified Water Gate, Salé) ---
  const bab = new THREE.Group();
  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(5.5, 13.5, 7), mSandstone);
  leftPillar.position.set(-6.5, 6.7, 0);
  const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(5.5, 13.5, 7), mSandstone);
  rightPillar.position.set(6.5, 6.7, 0);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(19, 4.5, 7.2), mOchreWall);
  lintel.position.set(0, 12.6, 0);
  // Decorative arch ring
  const arch = new THREE.Mesh(new THREE.TorusGeometry(4.6, 1.0, 8, 16, Math.PI), mRedStone);
  arch.position.set(0, 6.5, 3.4);
  bab.add(leftPillar, rightPillar, lintel, arch);
  bab.position.set(34, 0.2, -32);
  scene.add(bab);

  // --- SALÉ MEDINA, GREAT MOSQUE & FENNICH QUARTER ---
  const medina = new THREE.Group();
  // Great Mosque Minaret
  const gBase = new THREE.Mesh(new THREE.BoxGeometry(14, 5.5, 14), mWhite);
  gBase.position.set(-12, 2.7, -14);
  const gMinaret = new THREE.Mesh(new THREE.BoxGeometry(4.2, 19, 4.2), mSandstone);
  gMinaret.position.set(-12, 9.5, -14);
  const gFinial = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), mGold);
  gFinial.position.set(-12, 20.2, -14);
  medina.add(gBase, gMinaret, gFinial);

  // Clustered whitewashed Salé medina houses & walls
  const medinaSeeds = [
    [-26, -6, 6, 4.5, 6],
    [-19, -2, 5.5, 5, 5.5],
    [-8, -4, 6, 5.2, 6],
    [0, -10, 7, 5.8, 6],
    [8, -14, 6, 4.8, 5.5],
    [14, -4, 5.5, 4.5, 5],
    [-22, -20, 6, 5.2, 5],
    [-2, -22, 6.5, 5, 6],
    [10, -24, 6, 5.5, 5],
    [22, -16, 6, 4.8, 5.5],
  ];
  medinaSeeds.forEach(([mx, mz, w, h, d], idx) => {
    const house = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      idx % 3 === 0 ? mSandstone : mWhite
    );
    house.position.set(mx, h * 0.5, mz);
    medina.add(house);
  });

  // Fennich Quarter Arch & Banner (Post-Corsair Diplomacy Landmark)
  const fArch = new THREE.Mesh(new THREE.BoxGeometry(9, 7, 3), mSandstone);
  fArch.position.set(16, 3.5, -10);
  const fFlag = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.8, 0.15), mGold);
  fFlag.position.set(16, 8.6, -10);
  medina.add(fArch, fFlag);

  placeOnGround(medina, 10, -48, -1.0);
  scene.add(medina);

  // --- MODERN RABAT-SALÉ LANDMARKS (Era 0 & Post-Victory!) ---
  // Hassan II Bridge spanning Bou Regreg
  const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(10, 1.5, 48), flatMat(0xdce3ec));
  bridgeDeck.position.set(12, 7.5, 0);
  const bPylon1 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 14, 2.2), flatMat(0xf0f4f8));
  bPylon1.position.set(12, 7, -14);
  const bPylon2 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 14, 2.2), flatMat(0xf0f4f8));
  bPylon2.position.set(12, 7, 14);
  world.modernGroup.add(bridgeDeck, bPylon1, bPylon2);

  // Mohammed VI Tower gleaming on the eastern Salé riverbank
  const m6Tower = new THREE.Mesh(new THREE.BoxGeometry(7, 44, 5), mGlass);
  m6Tower.position.set(78, 22, -26);
  m6Tower.rotation.y = 0.25;
  world.modernGroup.add(m6Tower);

  // Modern white marina yachts near mouth
  for (let i = 0; i < 4; i++) {
    const yacht = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.2, 1.8), mWhite);
    yacht.position.set(-14 + i * 7, 0.7, -15);
    world.modernGroup.add(yacht);
  }

  // --- ANCIENT AQUEDUCT OF SALÉ (Marching east toward Maâmora!) ---
  for (let i = 0; i < 12; i++) {
    const ax = 58 + i * 9.5;
    const az = -36 + i * 1.1;
    const ay = getTerrainHeight(ax, az);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(2.4, 9.5, 2.8), mSandstone);
    pier.position.set(ax, ay + 4.2, az);
    const topSpan = new THREE.Mesh(new THREE.BoxGeometry(9.8, 2.0, 2.6), mOchreWall);
    topSpan.position.set(ax + 4.7, ay + 8.6, az + 0.5);
    world.historicalGroup.add(pier, topSpan);

    // Subtle glowing emerald water-line guide for Chrono-Vision
    const guide = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 8, 8),
      emissiveMat(0x44f08e, 1.6)
    );
    guide.position.set(ax + 4.7, ay + 10.6, az + 0.5);
    guide.visible = false;
    scene.add(guide);
    world.aqueductTrail.push(guide);
    world.visionMeshes.push(guide);
  }

  // --- MAÂMORA CORK-OAK FOREST (Final Level!) ---
  const mBark = flatMat(0x6e3f24);
  const mLeaf1 = flatMat(0x286e34);
  const mLeaf2 = flatMat(0x3a8a3e);
  const mMoss = flatMat(0x4d7343);

  // Deterministic pseudo-random cork-oak placement (avoiding spring glades)
  const springCoords = [
    { x: 185, z: -26, name: "Aïn Barka — Western Spring" },
    { x: 214, z: 18, name: "Aïn Al-Ghabah — Cork-Oak Spring" },
    { x: 232, z: -14, name: "Aïn Maâmora — Heart of the Forest" },
  ];

  for (let i = 0; i < 105; i++) {
    const fx = 148 + ((i * 73) % 108);
    const fz = -74 + ((i * 97) % 142);
    // Leave clearings around springs and final portal
    if (springCoords.some((s) => Math.hypot(fx - s.x, fz - s.z) < 11)) continue;
    if (Math.hypot(fx - 246, fz - 2) < 14) continue;

    const tree = new THREE.Group();
    const scale = 0.85 + ((i * 19) % 10) * 0.06;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 5.2, 6), mBark);
    trunk.position.y = 2.6;
    const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(3.5, 0), i % 2 ? mLeaf1 : mLeaf2);
    crown1.position.set(0, 6.2, 0);
    crown1.scale.set(1.2, 0.85, 1.1);
    const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.4, 0), mLeaf2);
    crown2.position.set(1.6, 5.3, -1.0);
    tree.add(trunk, crown1, crown2);
    tree.scale.setScalar(scale);
    placeOnGround(tree, fx, fz, -0.3);
    world.maamouraGroup.add(tree);
  }

  // Build the 3 Hidden Freshwater Springs of Maâmora
  springCoords.forEach((sc, idx) => {
    const g = new THREE.Group();
    const basin = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.95, 7, 14), mMoss);
    basin.rotation.x = Math.PI / 2;
    basin.position.y = 0.5;
    const pool = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 3.8, 0.4, 14),
      emissiveMat(0x28b8d6, 0.5)
    );
    pool.position.y = 0.35;
    const jet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 1.8, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0x62f5ff, transparent: true, opacity: 0.72 })
    );
    jet.position.y = 6.2;
    jet.visible = false;

    const hintBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 34, 8),
      new THREE.MeshBasicMaterial({ color: 0x44f08e, transparent: true, opacity: 0.45 })
    );
    hintBeam.position.y = 17;
    hintBeam.visible = false;
    world.visionMeshes.push(hintBeam);

    g.add(basin, pool, jet, hintBeam);
    placeOnGround(g, sc.x, sc.z, 0.1);
    scene.add(g);
    world.springs.push({
      id: `spring_${idx}`,
      name: sc.name,
      x: sc.x,
      z: sc.z,
      group: g,
      pool,
      jet,
      hintBeam,
      awakened: false,
    });
  });

  // Final Maâmora Water-Source Shrine & Return Portal
  const portal = new THREE.Group();
  const pRing = new THREE.Mesh(
    new THREE.TorusGeometry(5.5, 0.7, 10, 24),
    emissiveMat(0x4de8ff, 2.2)
  );
  pRing.position.y = 6.2;
  const pCore = new THREE.Mesh(
    new THREE.CircleGeometry(4.9, 20),
    new THREE.MeshBasicMaterial({
      color: 0x44f08e,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
    })
  );
  pCore.position.y = 6.2;
  const pPedestal = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 7.2, 1.6, 8), mSandstone);
  pPedestal.position.y = 0.8;
  portal.add(pPedestal, pRing, pCore);
  placeOnGround(portal, 246, 2, 0);
  portal.visible = false;
  scene.add(portal);
  world.returnPortal = portal;

  // --- PLAYABLE RAÏS FENNICH CORSAIR XEBEC ---
  const xebec = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.8, 10.5), mWood);
  hull.position.y = 0.7;
  const prow = new THREE.Mesh(new THREE.ConeGeometry(2.1, 4.2, 4), mDarkWood);
  prow.rotation.x = Math.PI / 2;
  prow.rotation.y = Math.PI / 4;
  prow.position.set(0, 0.85, 7.0);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.3, 9.5), mSandstone);
  deck.position.y = 1.65;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 9.5, 6), mDarkWood);
  mast.position.set(0, 6.0, 0.8);
  // Iconic triangular lateen sail!
  const sailGeo = new THREE.BufferGeometry();
  sailGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([0, 10.2, 4.4, 0, 2.5, -3.5, 0.35, 3.2, 4.8]),
      3
    )
  );
  sailGeo.computeVertexNormals();
  const sail = new THREE.Mesh(
    sailGeo,
    new THREE.MeshStandardMaterial({ color: 0xfaf0dc, side: THREE.DoubleSide, roughness: 0.8 })
  );
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.2, 5.2), mRedFlag);
  stripe.position.set(0.18, 4.8, 0.6);
  const sFlag = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 2.4), mRedFlag);
  sFlag.position.set(0, 10.4, -0.5);
  xebec.add(hull, prow, deck, mast, sail, stripe, sFlag);
  xebec.position.set(-4, 0.2, 12); // Anchored near Rabat quay ready to board
  scene.add(xebec);
  world.xebec = xebec;

  // --- PATROLLING EUROPEAN GALLEON (Corsair Era Obstacle outside La Barre!) ---
  const galleon = new THREE.Group();
  const gHull = new THREE.Mesh(new THREE.BoxGeometry(7, 4.2, 16), mDarkWood);
  gHull.position.y = 1.8;
  const gMast1 = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 14, 6), mWood);
  gMast1.position.set(0, 9, 2);
  const gSail1 = new THREE.Mesh(new THREE.BoxGeometry(9.5, 6.2, 0.35), flatMat(0xdcd4c0));
  gSail1.position.set(0, 10, 2.3);
  const gSail2 = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.8, 0.35), flatMat(0xdcd4c0));
  gSail2.position.set(0, 9, -4.2);
  galleon.add(gHull, gMast1, gSail1, gSail2);
  galleon.position.set(-76, 0.2, 0);
  galleon.visible = false;
  scene.add(galleon);
  world.galleon = galleon;

  // --- PLAYABLE ASSASSIN'S CREED-INSPIRED TIME TRAVELER ---
  const player = new THREE.Group();
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 1.3, 8), flatMat(0x233447));
  legs.position.y = 0.65;
  const tunic = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.68, 1.5, 8), mWhite);
  tunic.position.y = 1.75;
  const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.28, 8), mRedFlag);
  sash.position.y = 1.35;
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.9, 8), mBlue);
  hood.position.y = 2.8;
  const cape = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.14), mBlue);
  cape.position.set(0, 1.85, -0.45);
  cape.rotation.x = 0.18;
  player.add(legs, tunic, sash, hood, cape);
  player.userData.cape = cape;
  placeOnGround(player, -22, 34, 0.1);
  scene.add(player);
  world.player = player;

  // Helper to spawn a glowing objective beacon pillar
  world.createBeacon = (id, x, z, colorHex, yOverride = null) => {
    const g = new THREE.Group();
    const y = yOverride !== null ? yOverride : Math.max(0.4, getTerrainHeight(x, z));
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.5, 0),
      emissiveMat(colorHex, 2.0)
    );
    orb.position.y = 2.6;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.55, 42, 8),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.42 })
    );
    beam.position.y = 21;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 3.1, 20),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.35;
    g.add(orb, beam, ring);
    g.position.set(x, y, z);
    g.userData = { orb, beam, ring };
    scene.add(g);
    world.beaconGroups[id] = g;
    return g;
  };

  return world;
}

export function animateWater(world, timeSec) {
  const pos = world.waterMesh.geometry.attributes.position;
  const base = world.waterBasePos;
  for (let i = 0; i < pos.count; i++) {
    const bx = base[i * 3];
    const bz = base[i * 3 + 2];
    const waveAmp = bx < -35 ? 0.65 : 0.22;
    const y =
      Math.sin(bx * 0.08 + timeSec * 1.9) * waveAmp +
      Math.cos(bz * 0.09 + timeSec * 1.4) * (waveAmp * 0.7);
    pos.setY(i, y);
  }
  pos.needsUpdate = true;
}
