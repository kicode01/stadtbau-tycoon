import './styles.css';
import { TowerSimulation } from './game/simulation';
import { PixelRenderer, TOWER_X, TOWER_W } from './game/renderer';
import { HudController } from './game/hud';
import { sfx } from './game/audio';
import { loadSettings, saveSettings, type GameSettings } from './game/settings';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const sim = new TowerSimulation();
const renderer = new PixelRenderer(canvas);
let settings: GameSettings = loadSettings();

function applyAllSettings(next: GameSettings) {
  settings = { ...next };
  saveSettings(settings);
  renderer.applySettings(settings);
  sfx.muted = settings.muted;
  sfx.sfxEnabled = settings.sfxEnabled;
  sfx.volume = settings.masterVolume;
  sim.state.muted = settings.muted;
  document.body.dataset.style = settings.graphicStyle;
}

applyAllSettings(settings);
renderer.centerDefaultCamera(sim.state.floorsUnlocked, sim.state.basementsUnlocked);

const hud = new HudController(hudRoot, sim, settings, {
  onCenterTower: () => {
    const rs = sim.getRenderState();
    renderer.centerDefaultCamera(rs.floorsUnlocked, rs.basementsUnlocked);
    sfx.click();
  },
  onFocusFloor: (floor: number) => {
    renderer.targetCamX = TOWER_X + TOWER_W / 2 - renderer.viewW / 2;
    renderer.focusFloor(floor);
  },
  onFocusNeighbor: (side: 'left' | 'right') => {
    renderer.focusNeighbor(side);
    sfx.click();
  },
  onSettingsChange: (next: GameSettings) => {
    applyAllSettings(next);
  },
});

sim.onVfx((ev) => {
  if (ev.type === 'vip') {
    const pos = renderer.tenantWorldPos(ev.floor, ev.normX);
    renderer.vfx.spawn('vip', pos.x, pos.y);
  } else if (ev.type === 'levelup' || ev.type === 'fireworks' || ev.type === 'prestige') {
    const pos = renderer.roomCenterWorld(ev.floor, 1);
    renderer.vfx.spawn(ev.type, pos.x, pos.y);
  } else {
    const pos = renderer.roomCenterWorld(ev.floor, ev.slot);
    renderer.vfx.spawn(ev.type, pos.x, pos.y);
  }
});

let dragging = false;
let movedDist = 0;
let lastX = 0;
let lastY = 0;

canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  movedDist = 0;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  movedDist += Math.hypot(dx, dy);
  if (movedDist > 8) {
    const rs = sim.getRenderState();
    renderer.panBy(dx, dy, rs.floorsUnlocked, rs.basementsUnlocked);
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (!dragging) return;
  dragging = false;
  if (hud.titleOpen || hud.settingsOpen) return;
  if (movedDist < 8) {
    // When visiting another player's tower, allow camera panning & neighbor clicks only (read-only!)
    if (sim.visitingTower) return;

    const hit = renderer.hitTest(e.clientX, e.clientY, sim.state);
    if (hit.type === 'vip') {
      sim.collectVip(hit.tenantId);
    } else if (hit.type === 'neighbor') {
      hud.openNeighborInspector(hit.playerId);
      sfx.click();
    } else if (hit.type === 'new_floor') {
      sim.unlockNewFloor();
    } else if (hit.type === 'dig_basement') {
      sim.digBasement();
    } else if (hit.type === 'elevator') {
      sim.state.selectedSlot = null;
      hud.onlineOpen = false;
      hud.transitOpen = true;
      sfx.click();
    } else if (hit.type === 'empty_slot') {
      hud.transitOpen = false;
      hud.onlineOpen = false;
      sim.state.selectedSlot = { floor: hit.floor, slot: hit.slot };
      sfx.click();
    } else if (hit.type === 'room') {
      hud.transitOpen = false;
      hud.onlineOpen = false;
      const alreadySelected =
        sim.state.selectedSlot?.floor === hit.floor &&
        sim.state.selectedSlot?.slot === hit.slot;
      sim.state.selectedSlot = { floor: hit.floor, slot: hit.slot };
      if (alreadySelected) {
        sim.collectRoomCash(hit.floor, hit.slot);
      } else {
        const room = sim.getRoomAt(hit.floor, hit.slot);
        if (room && room.pendingCash >= 10) {
          sim.collectRoomCash(hit.floor, hit.slot);
        } else {
          sfx.click();
        }
      }
    } else {
      sim.state.selectedSlot = null;
      hud.transitOpen = false;
      hud.onlineOpen = false;
    }
    hud.forceRender();
  }
});

canvas.addEventListener('pointercancel', () => {
  dragging = false;
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rs = sim.getRenderState();
    renderer.scrollVertical(e.deltaY, rs.floorsUnlocked, rs.basementsUnlocked);
  },
  { passive: false }
);

window.addEventListener('resize', () => {
  renderer.resize();
});

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.code === 'Space') {
    e.preventDefault();
    sim.collectAllCash();
  } else if (e.key === 'm' || e.key === 'M') {
    sim.toggleMute();
  } else if (e.key === 'w' || e.key === 'W') {
    sim.cycleWeather();
  } else if (e.key === '1') {
    sim.state.speedMult = 1;
  } else if (e.key === '2') {
    sim.state.speedMult = 2;
  } else if (e.key === '3') {
    sim.state.speedMult = 4;
  } else if (e.key === 'Escape') {
    if (hud.settingsOpen) {
      hud.settingsOpen = false;
    } else if (sim.visitingTower) {
      sim.leaveVisit();
    } else {
      sim.state.selectedSlot = null;
      hud.transitOpen = false;
      hud.onlineOpen = false;
      hud.prestigeModalOpen = false;
    }
  }
  hud.forceRender();
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

let lastTime = performance.now();
function loop(now: number) {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  // Save mobile battery & desktop CPU when tab is hidden
  if (!document.hidden) {
    sim.step(dt);
    renderer.render(sim.getRenderState(), dt);
    hud.update();
  }

  requestAnimationFrame(loop);
}

hud.forceRender();
requestAnimationFrame(loop);
