import * as THREE from "./vendor/three.module.js";
import { buildWorld, animateWater, getTerrainHeight, getRiverCenterZ } from "./world.js";
import { SoundEngine } from "./audio.js";

// ---------- Historical Eras & Codex ----------
const ERAS = [
  {
    stage: 0,
    year: "2026 CE",
    name: "Present Day — Modern Rabat & Salé",
    sky: 0x6ec3eb,
    fog: 0x8fd2ef,
    sunColor: 0xfff6e5,
    sunPos: [70, 120, 60],
    ambient: 0x6888a8,
    modernVisible: true,
    galleonVisible: false,
  },
  {
    stage: 1,
    year: "1270 CE",
    name: "Before the Corsairs — Marinid Bab El Mrissa",
    sky: 0xdca56c,
    fog: 0xd9b086,
    sunColor: 0xffd28e,
    sunPos: [120, 55, -60],
    ambient: 0x7c6758,
    modernVisible: false,
    galleonVisible: false,
  },
  {
    stage: 2,
    year: "1627 CE",
    name: "The Republic of Salé — Corsair Golden Age",
    sky: 0xe67e4d,
    fog: 0xd8825b,
    sunColor: 0xff9a55,
    sunPos: [-130, 42, 40],
    ambient: 0x6e4a44,
    modernVisible: false,
    galleonVisible: true,
  },
  {
    stage: 3,
    year: "1765 CE",
    name: "After the Corsairs — Pasha Fennich & The Aqueduct",
    sky: 0x6aa8c9,
    fog: 0x8bbcd2,
    sunColor: 0xffe4b2,
    sunPos: [95, 85, -35],
    ambient: 0x5c7785,
    modernVisible: false,
    galleonVisible: false,
  },
  {
    stage: 4,
    year: "FINAL LEVEL",
    name: "Maâmora Forest — The Hidden Water Sources",
    sky: 0x4f9b7e,
    fog: 0x5da487,
    sunColor: 0xfff0b8,
    sunPos: [110, 72, 20],
    ambient: 0x3b6656,
    modernVisible: false,
    galleonVisible: false,
  },
];

const CODEX_ITEMS = [
  {
    id: "kasbah",
    title: "Kasbah of the Udayas (12th–17th c.)",
    text: "Perched atop the cliffs at the Bou Regreg mouth, this Almohad ribat became the citadel of the autonomous Republic of Salé in 1627.",
  },
  {
    id: "bab_el_mrissa",
    title: "Bab El Mrissa — Marinid Sea Gate (1260–1270)",
    text: "Built by Marinid Sultan Abu Yusuf Yaqub, its monumental archway let warships sail directly from the Bou Regreg via a canal into Salé's indoor naval arsenal.",
  },
  {
    id: "great_mosque",
    title: "Great Mosque of Salé (1196)",
    text: "Enlarged by Almohad Caliph Yaqub al-Mansur, Al-Masjid Al-A'zam anchored Salé's scholarly and civic identity centuries before the corsair republic.",
  },
  {
    id: "borj_adoumoue",
    title: "Borj Adoumoue — Skala of Salé",
    text: "Known as the 'Tower of Tears', this coastal artillery bastion guarded Salé's Atlantic flank and watched over vessels approaching the Bou Regreg.",
  },
  {
    id: "la_barre",
    title: "The Bou Regreg Sandbar (La Barre)",
    text: "Salé's greatest natural defense: shallow-draft corsair xebecs darted safely across the shifting sandbar while heavy European galleons risked running aground.",
  },
  {
    id: "hassan_tower",
    title: "Hassan Tower — The Sea Compass (1195)",
    text: "Rising high above the Bou Regreg valley, this unfinished Almohad red-sandstone minaret served Atlantic sailors for centuries as their bearing home.",
  },
  {
    id: "fennich",
    title: "Legacy of Pasha Tahar Fennich (18th c.)",
    text: "Prominent Salé Morisco lineages such as the Fennich family—governors, corsair captains, and diplomats like Pasha Tahar Fennich—steered Salé from its corsair heyday into imperial diplomacy and civic renewal.",
  },
  {
    id: "aqueduct",
    title: "Ancient Aqueduct of Salé & Maâmora Springs",
    text: "Historic stone arches carried freshwater from the aquifers and springs of the Maâmora cork-oak forest directly into Salé's fountains and gardens across the centuries.",
  },
];

// ---------- Scene & Renderer ----------
const canvas = document.getElementById("game-canvas");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(ERAS[0].sky);
scene.fog = new THREE.FogExp2(ERAS[0].fog, 0.0026);

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.5, 900);

const hemiLight = new THREE.HemisphereLight(0xd9f0ff, 0x6b563c, 0.85);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff6e5, 1.85);
sunLight.position.set(70, 120, 60);
scene.add(sunLight);

const world = buildWorld(scene);
const sound = new SoundEngine();

// ---------- Objective Targets per Stage ----------
const targets = {
  // Stage 0
  rift_start: {
    stage: 0,
    x: -24,
    z: 30,
    color: 0x4de8ff,
    label: "Touch the Glowing Andalusian Seal",
    codex: "kasbah",
    done: false,
  },
  // Stage 1 (Marinid 1270)
  bab_mrissa: {
    stage: 1,
    x: 34,
    z: -24,
    color: 0xf5c869,
    label: "Light Bab El Mrissa Arsenal Beacon",
    codex: "bab_el_mrissa",
    done: false,
  },
  great_mosque: {
    stage: 1,
    x: -2,
    z: -56,
    color: 0xf5c869,
    label: "Recover Chronicle at Great Mosque of Salé",
    codex: "great_mosque",
    done: false,
  },
  // Stage 2 (Corsair 1627)
  borj_adoumoue: {
    stage: 2,
    x: -30,
    z: -34,
    color: 0xff5b4a,
    label: "Ignite Watchfire at Borj Adoumoue",
    codex: "borj_adoumoue",
    done: false,
  },
  sandbar_barre: {
    stage: 2,
    x: -46,
    z: 0,
    yOverride: 0.6,
    color: 0x6ef3df,
    label: "Chart La Barre Sandbar Channel (Sail Xebec!)",
    codex: "la_barre",
    autoTouch: true,
    done: false,
  },
  hassan_tower: {
    stage: 2,
    x: 62,
    z: 54,
    color: 0xff5b4a,
    label: "Synchronize Sea Compass at Hassan Tower",
    codex: "hassan_tower",
    done: false,
  },
  // Stage 3 (Post-Corsair 1765)
  fennich_quarter: {
    stage: 3,
    x: 26,
    z: -54,
    color: 0xf5c869,
    label: "Claim Pasha Fennich's Diplomatic Seal",
    codex: "fennich",
    done: false,
  },
  sale_aqueduct: {
    stage: 3,
    x: 112,
    z: -29,
    color: 0x44f08e,
    label: "Inspect the Ancient Aqueduct to Maâmora",
    codex: "aqueduct",
    done: false,
  },
};

// Spawn beacons for every target
for (const [id, t] of Object.entries(targets)) {
  world.createBeacon(id, t.x, t.z, t.color, t.yOverride ?? null);
}

// ---------- Game State ----------
const state = {
  started: false,
  stage: 0,
  maxStageReached: 0,
  victory: false,
  freeRoam: false,
  inShip: false,
  visionActive: false,
  visionTimer: 0,
  startTime: 0,
  unlockedCodex: new Set(),
  // Player physics
  px: -22,
  py: getTerrainHeight(-22, 34) + 0.1,
  pz: 34,
  vy: 0,
  yaw: 0,
  jumpsLeft: 2,
  onGround: true,
  // Ship physics
  sx: -4,
  sz: 12,
  syaw: -Math.PI / 2,
  sspeed: 0,
  // Camera orbit
  camYaw: -0.65,
  camPitch: 0.42,
  camDist: 24,
  dragging: false,
  lastMouseX: 0,
  lastMouseY: 0,
  // Cannon particles
  shots: [],
};

const keys = {};

// ---------- DOM References ----------
const startScreen = document.getElementById("start-screen");
const hud = document.getElementById("hud");
const riftOverlay = document.getElementById("rift-overlay");
const riftYear = document.getElementById("rift-year");
const riftEra = document.getElementById("rift-era");
const visionOverlay = document.getElementById("vision-overlay");
const eraYearEl = document.getElementById("era-year");
const eraNameEl = document.getElementById("era-name");
const objTitleEl = document.getElementById("obj-title");
const objDescEl = document.getElementById("obj-desc");
const objProgressEl = document.getElementById("obj-progress");
const modeIndEl = document.getElementById("mode-indicator");
const interactPrompt = document.getElementById("interact-prompt");
const interactText = document.getElementById("interact-text");
const toastEl = document.getElementById("toast");
const codexModal = document.getElementById("codex-modal");
const codexList = document.getElementById("codex-list");
const victoryModal = document.getElementById("victory-modal");
const victoryStats = document.getElementById("victory-stats");
const minimap = document.getElementById("minimap");
const mmCtx = minimap.getContext("2d");
const compassMarker = document.getElementById("compass-marker");
const compassDirs = Array.from(document.querySelectorAll("#compass-track .dir"));
const timelineNodes = Array.from(document.querySelectorAll("#timeline-bar .t-node"));

let toastTimer = null;
function showToast(msg, duration = 3600) {
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), duration);
}

function unlockCodex(id) {
  if (!id || state.unlockedCodex.has(id)) return;
  state.unlockedCodex.add(id);
  const entry = CODEX_ITEMS.find((c) => c.id === id);
  if (entry) showToast(`📜 Codex Unlocked: ${entry.title}`);
}

function renderCodex() {
  codexList.innerHTML = CODEX_ITEMS.map((c) => {
    const ok = state.unlockedCodex.has(c.id) || state.victory;
    return `<div class="codex-entry ${ok ? "" : "locked"}">
      <h3>${ok ? c.title : "🔒 Undiscovered Historical Entry"}</h3>
      <p>${ok ? c.text : "Explore Rabat, Salé, the Bou Regreg, and Maâmora across eras to unlock this entry."}</p>
    </div>`;
  }).join("");
}

// ---------- Era Switching & Time-Rift ----------
function applyEraVisuals(stageIndex, withFlash = true) {
  const era = ERAS[stageIndex] || ERAS[0];
  state.stage = stageIndex;
  state.maxStageReached = Math.max(state.maxStageReached, stageIndex);

  const applyNow = () => {
    scene.background.setHex(era.sky);
    scene.fog.color.setHex(era.fog);
    sunLight.color.setHex(era.sunColor);
    sunLight.position.set(...era.sunPos);
    hemiLight.groundColor.setHex(era.ambient);

    world.modernGroup.visible = era.modernVisible || state.victory;
    world.galleon.visible = era.galleonVisible;

    // Show only current stage beacons
    for (const [id, t] of Object.entries(targets)) {
      const b = world.beaconGroups[id];
      if (b) b.visible = t.stage === stageIndex && !t.done;
    }

    // Show aqueduct breadcrumbs in Stage 3 & 4
    world.aqueductTrail.forEach((m) => {
      m.visible = stageIndex >= 3 || state.visionActive;
    });

    // Update HUD
    eraYearEl.textContent = era.year;
    eraNameEl.textContent = era.name;
    timelineNodes.forEach((node) => {
      const s = Number(node.dataset.stage);
      node.classList.toggle("active", s === stageIndex);
      node.classList.toggle("done", s < state.maxStageReached || state.victory);
    });
    updateObjectiveUI();
  };

  if (withFlash) {
    sound.playTimeShift();
    riftYear.textContent = era.year;
    riftEra.textContent = era.name.toUpperCase();
    riftOverlay.classList.add("active");
    setTimeout(applyNow, 380);
    setTimeout(() => riftOverlay.classList.remove("active"), 1350);
  } else {
    applyNow();
  }
}

function updateObjectiveUI() {
  if (state.victory && state.freeRoam) {
    objTitleEl.textContent = "Timeline Restored — Free Roam";
    objDescEl.textContent =
      "Click any era pill at the top to time-shift freely between 2026, 1270, 1627, 1765, and Maâmora!";
    objProgressEl.textContent = `Codex: ${state.unlockedCodex.size}/${CODEX_ITEMS.length} unlocked`;
    return;
  }

  if (state.stage === 0) {
    objTitleEl.textContent = "Prologue: The Kasbah Anomaly";
    objDescEl.textContent =
      "Explore the Kasbah of the Udayas overlook, then press [E] at the glowing cyan seal.";
    objProgressEl.textContent = "Status: Modern Rabat–Salé (2026 CE)";
  } else if (state.stage === 1) {
    const done = [targets.bab_mrissa, targets.great_mosque].filter((t) => t.done).length;
    objTitleEl.textContent = "Era 1: Before the Corsairs (1270 CE)";
    objDescEl.textContent =
      "Cross the Bou Regreg to Salé (press [B] near shore to sail your Xebec!). Light Bab El Mrissa's Marinid Sea Gate and visit the Great Mosque of Salé.";
    objProgressEl.textContent = `Marinid Trials: ${done} / 2 complete`;
  } else if (state.stage === 2) {
    const done = [targets.borj_adoumoue, targets.sandbar_barre, targets.hassan_tower].filter(
      (t) => t.done
    ).length;
    objTitleEl.textContent = "Era 2: Republic of Salé (1627 CE)";
    objDescEl.textContent =
      "Ignite Borj Adoumoue's watchfire, sail your Raïs Fennich Xebec across La Barre sandbar (evading the European galleon!), and synchronize at Hassan Tower.";
    objProgressEl.textContent = `Corsair Trials: ${done} / 3 complete`;
  } else if (state.stage === 3) {
    const done = [targets.fennich_quarter, targets.sale_aqueduct].filter((t) => t.done).length;
    objTitleEl.textContent = "Era 3: Pasha Fennich & The Aqueduct (1765 CE)";
    objDescEl.textContent =
      "Visit the Historic Fennich Quarter in Salé Medina for the diplomatic seal, then follow the Ancient Aqueduct east toward the Maâmora Forest.";
    objProgressEl.textContent = `Post-Corsair Trail: ${done} / 2 complete`;
  } else if (state.stage === 4) {
    const awakened = world.springs.filter((s) => s.awakened).length;
    if (awakened < 3) {
      objTitleEl.textContent = "Final Level: Hidden Water Sources of Maâmora";
      objDescEl.textContent =
        "Enter the Maâmora Cork-Oak Forest to the east. Press [V] for Chrono-Vision to reveal and awaken all 3 Hidden Freshwater Springs!";
      objProgressEl.textContent = `Maâmora Springs Awakened: ${awakened} / 3`;
    } else {
      objTitleEl.textContent = "Return Portal Open!";
      objDescEl.textContent =
        "The waters of Maâmora flow again! Enter the glowing Chrono Portal in the eastern forest glade and press [E] to return home to 2026.";
      objProgressEl.textContent = "Portal Active at Maâmora Heart!";
    }
  }
}

function getActiveObjectivePos() {
  if (state.stage < 4) {
    for (const t of Object.values(targets)) {
      if (t.stage === state.stage && !t.done) return { x: t.x, z: t.z };
    }
  } else {
    const nextSpring = world.springs.find((s) => !s.awakened);
    if (nextSpring) return { x: nextSpring.x, z: nextSpring.z };
    return { x: 246, z: 2 };
  }
  return null;
}

// ---------- Actions ----------
function toggleVision() {
  state.visionActive = !state.visionActive;
  state.visionTimer = state.visionActive ? 9.0 : 0;
  visionOverlay.classList.toggle("active", state.visionActive);
  document.getElementById("btn-vision").classList.toggle("active", state.visionActive);
  world.visionMeshes.forEach((m) => {
    m.visible = state.visionActive || (state.stage >= 3 && world.aqueductTrail.includes(m));
  });
  if (state.visionActive) {
    sound.playVisionPulse();
    showToast("👁 Chrono-Vision Active — hidden trails & Maâmora springs revealed!", 2400);
  }
}

function toggleShip() {
  if (state.inShip) {
    // Disembark onto nearest land or right beside ship
    state.inShip = false;
    state.px = state.sx;
    state.pz = state.sz;
    const h = getTerrainHeight(state.px, state.pz);
    // Nudge slightly toward nearest bank if deep in river
    if (h < 0.2) {
      const rc = getRiverCenterZ(state.px);
      state.pz += state.pz >= rc ? 10 : -10;
    }
    state.py = Math.max(0.4, getTerrainHeight(state.px, state.pz)) + 0.3;
    world.player.visible = true;
    modeIndEl.innerHTML =
      'Mode: <strong>On Foot (Parkour)</strong> · Press <kbd>B</kbd> near water for Xebec';
    document.getElementById("btn-ship").classList.remove("active");
    showToast("Disembarked Raïs Fennich Xebec");
  } else {
    // Allow boarding if near ship OR near water/harbor (summons xebec cleanly for fun gameplay!)
    const distShip = Math.hypot(state.px - state.sx, state.pz - state.sz);
    const nearWater = getTerrainHeight(state.px, state.pz) < 4.5 || Math.abs(state.pz - getRiverCenterZ(state.px)) < 42;
    if (distShip > 24 && !nearWater && state.px > 125) {
      showToast("Too far inland in Maâmora Forest to launch your Xebec!");
      return;
    }
    if (distShip > 16) {
      // Summon xebec to the Bou Regreg water nearest the player
      const targetX = Math.max(-50, Math.min(105, state.px));
      state.sx = targetX;
      state.sz = getRiverCenterZ(targetX);
    }
    state.inShip = true;
    state.sspeed = 0;
    world.player.visible = false;
    modeIndEl.innerHTML =
      'Mode: <strong>⛵ Raïs Fennich Xebec</strong> · <kbd>Space</kbd> Signal Cannon · <kbd>B</kbd> Shore';
    document.getElementById("btn-ship").classList.add("active");
    showToast("⛵ Aboard the Raïs Fennich Xebec! Sail across the Bou Regreg & La Barre!");
  }
}

function fireSignalShot() {
  sound.playCannon();
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.6, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd36e })
  );
  ball.position.set(state.sx, 2.2, state.sz);
  scene.add(ball);
  const vx = Math.sin(state.syaw) * 58;
  const vz = Math.cos(state.syaw) * 58;
  state.shots.push({ mesh: ball, vx, vy: 8, vz, life: 1.8 });
}

function tryInteract() {
  const curX = state.inShip ? state.sx : state.px;
  const curZ = state.inShip ? state.sz : state.pz;

  // Check current stage targets
  for (const [id, t] of Object.entries(targets)) {
    if (t.stage !== state.stage || t.done) continue;
    const dist = Math.hypot(curX - t.x, curZ - t.z);
    if (dist < 11.5) {
      completeTarget(id, t);
      return;
    }
  }

  // Stage 4 springs
  if (state.stage === 4) {
    for (const s of world.springs) {
      if (s.awakened) continue;
      if (Math.hypot(curX - s.x, curZ - s.z) < 10) {
        s.awakened = true;
        s.jet.visible = true;
        s.pool.material.emissiveIntensity = 2.4;
        sound.playSpring();
        showToast(`💧 Awakened ${s.name}!`);
        const count = world.springs.filter((sp) => sp.awakened).length;
        if (count === 3) {
          world.returnPortal.visible = true;
          showToast("✨ All 3 Maâmora Springs Restored! The Return Portal has opened!", 4800);
        }
        updateObjectiveUI();
        return;
      }
    }

    // Final Return Portal
    if (world.returnPortal.visible && Math.hypot(curX - 246, curZ - 2) < 11) {
      triggerVictory();
    }
  }
}

function completeTarget(id, t) {
  t.done = true;
  if (world.beaconGroups[id]) world.beaconGroups[id].visible = false;
  sound.playInteract();
  unlockCodex(t.codex);

  if (state.stage === 0 && id === "rift_start") {
    showToast("⚡ CHRONO-RIFT TRIGGERED! Pulled back to Marinid Salé (1270 CE)!", 4200);
    setTimeout(() => applyEraVisuals(1, true), 500);
    return;
  }

  // Check if all targets in current stage are completed
  const remaining = Object.values(targets).filter((item) => item.stage === state.stage && !item.done);
  updateObjectiveUI();

  if (remaining.length === 0) {
    const nextStage = state.stage + 1;
    if (nextStage <= 4) {
      setTimeout(() => {
        applyEraVisuals(nextStage, true);
        if (nextStage === 4) {
          showToast("🌲 Welcome to Maâmora Forest! Press [V] for Chrono-Vision to find the 3 Water Springs!", 5000);
        }
      }, 900);
    }
  }
}

function triggerVictory() {
  state.victory = true;
  sound.playVictory();
  applyEraVisuals(0, true);
  const secs = Math.round((performance.now() - state.startTime) / 1000);
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  victoryStats.textContent = `Journey Time: ${mins}m ${rem}s · Historical Codex Unlocked: ${state.unlockedCodex.size}/${CODEX_ITEMS.length}`;
  setTimeout(() => {
    victoryModal.classList.remove("hidden");
  }, 1100);
}

// ---------- Input Listeners ----------
window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (!state.started) return;

  if (k === " ") {
    e.preventDefault();
    if (state.inShip) {
      fireSignalShot();
    } else if (state.jumpsLeft > 0) {
      state.vy = 14.8;
      state.jumpsLeft -= 1;
      state.onGround = false;
      sound.playJump();
    }
  } else if (k === "e") {
    tryInteract();
  } else if (k === "v") {
    toggleVision();
  } else if (k === "b") {
    toggleShip();
  } else if (k === "c") {
    renderCodex();
    codexModal.classList.toggle("hidden");
  } else if (k === "escape") {
    codexModal.classList.add("hidden");
  }
});

window.addEventListener("keyup", (e) => {
  keys[e.key.toLowerCase()] = false;
});

canvas.addEventListener("mousedown", (e) => {
  state.dragging = true;
  state.lastMouseX = e.clientX;
  state.lastMouseY = e.clientY;
});
window.addEventListener("mouseup", () => {
  state.dragging = false;
});
window.addEventListener("mousemove", (e) => {
  if (!state.dragging) return;
  const dx = e.clientX - state.lastMouseX;
  const dy = e.clientY - state.lastMouseY;
  state.lastMouseX = e.clientX;
  state.lastMouseY = e.clientY;
  state.camYaw -= dx * 0.0065;
  state.camPitch = THREE.MathUtils.clamp(state.camPitch + dy * 0.0045, 0.14, 1.15);
});
canvas.addEventListener(
  "wheel",
  (e) => {
    state.camDist = THREE.MathUtils.clamp(state.camDist + e.deltaY * 0.02, 12, 58);
  },
  { passive: true }
);

// UI Buttons
document.getElementById("btn-play").addEventListener("click", () => {
  sound.init();
  state.started = true;
  state.startTime = performance.now();
  startScreen.classList.add("hidden");
  hud.classList.remove("hidden");
  applyEraVisuals(0, false);
  showToast("Welcome to Modern Rabat–Salé! Walk to the glowing seal on the Kasbah cliffs.");
});

document.getElementById("btn-vision").addEventListener("click", toggleVision);
document.getElementById("btn-ship").addEventListener("click", toggleShip);
document.getElementById("btn-codex").addEventListener("click", () => {
  renderCodex();
  codexModal.classList.toggle("hidden");
});
document.getElementById("btn-close-codex").addEventListener("click", () => {
  codexModal.classList.add("hidden");
});
document.getElementById("btn-mute").addEventListener("click", (e) => {
  const m = sound.toggleMute();
  e.target.textContent = m ? "🔇 Muted" : "🔊 Audio";
});
document.getElementById("btn-freeroam").addEventListener("click", () => {
  state.freeRoam = true;
  victoryModal.classList.add("hidden");
  updateObjectiveUI();
});
document.getElementById("btn-replay").addEventListener("click", () => {
  window.location.reload();
});

// Timeline era buttons (unlocked eras or Shift+Click to jump anytime!)
timelineNodes.forEach((node) => {
  node.addEventListener("click", (e) => {
    const s = Number(node.dataset.stage);
    if (s <= state.maxStageReached || state.victory || e.shiftKey) {
      applyEraVisuals(s, true);
    } else {
      showToast("Complete the current era's challenges to unlock this era! (Shift+Click to preview)");
    }
  });
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- Mini-Map & Compass Rendering ----------
function drawMinimap() {
  const w = minimap.width;
  const h = minimap.height;
  // Map world x: [-95..265], z: [-100..90] -> canvas
  const toX = (wx) => ((wx + 95) / 360) * w;
  const toY = (wz) => ((wz + 100) / 190) * h;

  // Ocean & river background
  mmCtx.fillStyle = "#104c68";
  mmCtx.fillRect(0, 0, w, h);

  // Rabat (south) & Salé (north) & Maâmora (east)
  mmCtx.fillStyle = "#b88a56";
  mmCtx.fillRect(toX(-48), toY(18), toX(120) - toX(-48), h); // Rabat
  mmCtx.fillRect(toX(-48), 0, toX(120) - toX(-48), toY(-18)); // Salé

  // Maâmora Forest (east)
  mmCtx.fillStyle = "#2b6b38";
  mmCtx.fillRect(toX(120), 0, w - toX(120), h);

  // Sandbar La Barre highlight
  mmCtx.fillStyle = "rgba(110, 243, 223, 0.45)";
  mmCtx.beginPath();
  mmCtx.arc(toX(-46), toY(0), 6, 0, Math.PI * 2);
  mmCtx.fill();

  // Labels
  mmCtx.fillStyle = "rgba(255,255,255,0.75)";
  mmCtx.font = "bold 9px sans-serif";
  mmCtx.fillText("SALÉ", toX(-5), toY(-58));
  mmCtx.fillText("RABAT", toX(-10), toY(62));
  mmCtx.fillText("MAÂMORA", toX(168), toY(-52));

  // Active objective markers
  const drawDot = (wx, wz, col, r = 3.5) => {
    mmCtx.fillStyle = col;
    mmCtx.beginPath();
    mmCtx.arc(toX(wx), toY(wz), r, 0, Math.PI * 2);
    mmCtx.fill();
  };

  for (const t of Object.values(targets)) {
    if (t.stage === state.stage && !t.done) drawDot(t.x, t.z, "#ffd25a", 4);
  }
  if (state.stage === 4) {
    world.springs.forEach((s) => {
      if (!s.awakened) drawDot(s.x, s.z, state.visionActive ? "#44f08e" : "rgba(68,240,142,0.5)", 3.5);
    });
    if (world.returnPortal.visible) drawDot(246, 2, "#4de8ff", 5);
  }

  // Xebec icon
  drawDot(state.sx, state.sz, "#ff7959", 3);

  // Player / Ship current position
  const px = state.inShip ? state.sx : state.px;
  const pz = state.inShip ? state.sz : state.pz;
  drawDot(px, pz, "#ffffff", 4.2);
}

function updateCompass() {
  // Camera forward angle in degrees (0 = North/-Z, 90 = East/+X)
  const fx = -Math.sin(state.camYaw);
  const fz = -Math.cos(state.camYaw);
  const camDeg = ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;

  compassDirs.forEach((el) => {
    const d = Number(el.dataset.deg);
    let diff = ((d - camDeg + 540) % 360) - 180;
    const pct = 50 + (diff / 110) * 50;
    el.style.left = `${pct}%`;
    el.style.opacity = Math.abs(diff) < 95 ? "1" : "0";
  });

  const obj = getActiveObjectivePos();
  if (!obj) {
    compassMarker.style.opacity = "0";
    return;
  }
  const px = state.inShip ? state.sx : state.px;
  const pz = state.inShip ? state.sz : state.pz;
  const objDeg = ((Math.atan2(obj.x - px, -(obj.z - pz)) * 180) / Math.PI + 360) % 360;
  const diff = ((objDeg - camDeg + 540) % 360) - 180;
  const pct = THREE.MathUtils.clamp(50 + (diff / 110) * 50, 5, 95);
  compassMarker.style.left = `${pct}%`;
  compassMarker.style.opacity = "1";
}

// ---------- Main Animation Loop ----------
let lastTime = performance.now();

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  const tSec = now * 0.001;

  // Animate ocean waves & glowing beacons
  animateWater(world, tSec);
  world.sandbarGlow.material.opacity = 0.22 + Math.sin(tSec * 2.5) * 0.09;

  for (const b of Object.values(world.beaconGroups)) {
    if (!b.visible) continue;
    b.userData.orb.rotation.y += dt * 1.6;
    b.userData.orb.position.y = 2.6 + Math.sin(tSec * 3.0) * 0.45;
  }

  if (world.returnPortal.visible) {
    world.returnPortal.children[1].rotation.z += dt * 1.4;
  }

  // Patrolling European Galleon outside La Barre during Corsair Era
  if (world.galleon.visible) {
    world.galleon.position.z = Math.sin(tSec * 0.45) * 34;
    world.galleon.position.x = -76 + Math.cos(tSec * 0.35) * 7;
    world.galleon.rotation.y = Math.cos(tSec * 0.45) > 0 ? 0 : Math.PI;
    world.galleon.rotation.z = Math.sin(tSec * 1.7) * 0.06;
  }

  // Vision auto-fade timer
  if (state.visionActive) {
    state.visionTimer -= dt;
    if (state.visionTimer <= 0) toggleVision();
  }

  // Animate cannon signal shots
  for (let i = state.shots.length - 1; i >= 0; i--) {
    const s = state.shots[i];
    s.life -= dt;
    s.vy -= 22 * dt;
    s.mesh.position.x += s.vx * dt;
    s.mesh.position.y += s.vy * dt;
    s.mesh.position.z += s.vz * dt;
    if (s.life <= 0 || s.mesh.position.y < -1) {
      scene.remove(s.mesh);
      state.shots.splice(i, 1);
    }
  }

  // Keyboard camera orbit fallback (Q / R)
  if (keys["q"]) state.camYaw += 1.9 * dt;
  if (keys["r"]) state.camYaw -= 1.9 * dt;

  // Movement & Physics
  if (state.started && codexModal.classList.contains("hidden") && victoryModal.classList.contains("hidden")) {
    const fwd = (keys["w"] || keys["arrowup"] ? 1 : 0) - (keys["s"] || keys["arrowdown"] ? 1 : 0);
    const side = (keys["d"] || keys["arrowright"] ? 1 : 0) - (keys["a"] || keys["arrowleft"] ? 1 : 0);
    const boost = keys["shift"] ? 1.55 : 1.0;

    if (state.inShip) {
      // Sailing Xebec Physics
      state.syaw -= side * 1.85 * dt;
      const targetSpeed = fwd * 26 * boost;
      state.sspeed = THREE.MathUtils.lerp(state.sspeed, targetSpeed, dt * 2.8);
      const nx = state.sx + Math.sin(state.syaw) * state.sspeed * dt;
      const nz = state.sz + Math.cos(state.syaw) * state.sspeed * dt;

      // Stay in navigable water (including shallow sandbar La Barre & Bab El Mrissa canal!)
      if (getTerrainHeight(nx, nz) < 0.85 && nx > -105 && nx < 120 && Math.abs(nz) < 95) {
        state.sx = nx;
        state.sz = nz;
      } else {
        state.sspeed *= -0.25;
      }

      world.xebec.position.set(state.sx, 0.25 + Math.sin(tSec * 2.5) * 0.22, state.sz);
      world.xebec.rotation.y = state.syaw;
      world.xebec.rotation.z = Math.sin(tSec * 2.1) * 0.06 - side * 0.08;

      // Keep Galleon distance warning in Stage 2
      if (world.galleon.visible && Math.hypot(state.sx - world.galleon.position.x, state.sz - world.galleon.position.z) < 16) {
        state.sx += 18;
        showToast("⚔ Too close to the European Galleon! Slip back over the shallow La Barre sandbar!");
      }
    } else {
      // On-foot Parkour Movement relative to camera
      const camFwdX = -Math.sin(state.camYaw);
      const camFwdZ = -Math.cos(state.camYaw);
      const camRightX = Math.cos(state.camYaw);
      const camRightZ = -Math.sin(state.camYaw);

      let mx = camFwdX * fwd + camRightX * side;
      let mz = camFwdZ * fwd + camRightZ * side;
      const len = Math.hypot(mx, mz);
      if (len > 0.01) {
        mx /= len;
        mz /= len;
        const speed = 17.5 * boost;
        const nx = THREE.MathUtils.clamp(state.px + mx * speed * dt, -62, 260);
        const nz = THREE.MathUtils.clamp(state.pz + mz * speed * dt, -95, 92);
        state.px = nx;
        state.pz = nz;
        state.yaw = Math.atan2(mx, mz);
        // Flutter cape while running
        world.player.userData.cape.rotation.x = 0.35 + Math.sin(tSec * 14) * 0.16;
      } else {
        world.player.userData.cape.rotation.x = 0.16 + Math.sin(tSec * 2.5) * 0.04;
      }

      // Gravity & Ground / Water level
      state.vy -= 34 * dt;
      state.py += state.vy * dt;
      const groundY = Math.max(0.15, getTerrainHeight(state.px, state.pz));
      if (state.py <= groundY) {
        state.py = groundY;
        state.vy = 0;
        state.onGround = true;
        state.jumpsLeft = 2;
      }

      world.player.position.set(state.px, state.py, state.pz);
      world.player.rotation.y = state.yaw;
    }

    // Check interact prompts & auto-touch sailing target (La Barre sandbar!)
    const curX = state.inShip ? state.sx : state.px;
    const curZ = state.inShip ? state.sz : state.pz;
    let promptLabel = null;

    for (const [id, t] of Object.entries(targets)) {
      if (t.stage !== state.stage || t.done) continue;
      const d = Math.hypot(curX - t.x, curZ - t.z);
      if (t.autoTouch && d < 12 && state.inShip) {
        completeTarget(id, t);
      } else if (d < 11.5) {
        promptLabel = t.label;
      }
    }
    if (state.stage === 4) {
      for (const s of world.springs) {
        if (!s.awakened && Math.hypot(curX - s.x, curZ - s.z) < 10) {
          promptLabel = `Awaken ${s.name}`;
        }
      }
      if (world.returnPortal.visible && Math.hypot(curX - 246, curZ - 2) < 11) {
        promptLabel = "Step into Return Portal -> 2026 CE";
      }
    }

    if (promptLabel) {
      interactText.textContent = promptLabel;
      interactPrompt.classList.remove("hidden");
    } else {
      interactPrompt.classList.add("hidden");
    }

    drawMinimap();
    updateCompass();
  }

  // Smooth third-person orbit camera
  const focusX = state.inShip ? state.sx : state.px;
  const focusY = (state.inShip ? 2.5 : state.py + 2.4);
  const focusZ = state.inShip ? state.sz : state.pz;

  const desiredX = focusX + Math.sin(state.camYaw) * Math.cos(state.camPitch) * state.camDist;
  const desiredY = focusY + Math.sin(state.camPitch) * state.camDist;
  const desiredZ = focusZ + Math.cos(state.camYaw) * Math.cos(state.camPitch) * state.camDist;

  camera.position.lerp(new THREE.Vector3(desiredX, Math.max(2.5, desiredY), desiredZ), 0.14);
  camera.lookAt(focusX, focusY, focusZ);

  renderer.render(scene, camera);
}

requestAnimationFrame(tick);
