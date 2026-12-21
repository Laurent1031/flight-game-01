// Lantern Runway — bootstrap, input, game states, and the screenshot scenes.
//
// States: title (the aeroplane flies itself over the harbour behind the
// title), play, and results. ?shot=title|flight|approach|results stages a
// deterministic frame of the real game for the entry screenshots: the same
// renderer and world, posed at a chosen moment of the course.

import { freshFlight, stepFlight, RINGS, RUNWAY, timeBonusFor } from './world.js';
import { drawFrame } from './render.js';
import { FlightAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');
const audio = new FlightAudio();

let W = 0;
let H = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

let best = 0;
try { best = Number(localStorage.getItem('lantern-runway-best')) || 0; } catch { best = 0; }

let screen = 'title';
let flight = freshFlight();
let paused = false;
let endTimer = 0;
const keys = new Set();
const mouse = { active: false, x: 0.5, y: 0.5, movedAt: -10 };

function startFlight() {
  flight = freshFlight();
  screen = 'play';
  paused = false;
  endTimer = 0;
  status.textContent = 'Flying. Thread ring 1 of 6, then land southbound on runway 18.';
}

function finishFlight() {
  const total = flight.score + timeBonusFor(flight);
  if (total > best) {
    best = total;
    try { localStorage.setItem('lantern-runway-best', String(best)); } catch { /* private mode */ }
  }
  screen = 'results';
  status.textContent = flight.outcome === 'landed'
    ? `Landed. Final score ${total}. Press Enter to fly again.`
    : `Crashed. Score ${total}. Press Enter to fly again.`;
}

// ------------------------------------------------------------------ input ---
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  audio.ensure();
  if (k === 'm') { status.textContent = audio.toggleMute() ? 'Sound muted.' : 'Sound on.'; return; }
  if (screen !== 'play' && (k === 'enter' || k === ' ')) { startFlight(); return; }
  if (k === 'r' && screen === 'play') { startFlight(); return; }
  if (k === 'p' && screen === 'play') { paused = !paused; return; }
  keys.add(k);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX / Math.max(1, W);
  mouse.y = e.clientY / Math.max(1, H);
  mouse.active = true;
  mouse.movedAt = performance.now() / 1000;
});
canvas.addEventListener('pointerdown', () => {
  audio.ensure();
  if (screen !== 'play') startFlight();
});

function readInput(now) {
  const roll = (keys.has('arrowright') || keys.has('d') ? 1 : 0)
    - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  const pitch = (keys.has('arrowup') || keys.has('w') ? 1 : 0)
    - (keys.has('arrowdown') || keys.has('s') ? 1 : 0);
  const throttle = (keys.has('shift') ? 1 : 0) - (keys.has('control') || keys.has('c') ? 1 : 0);
  // Mouse steering takes over while the pointer is moving and no keys held.
  const useMouse = mouse.active && now - mouse.movedAt < 2.5 && roll === 0 && pitch === 0;
  return {
    roll,
    pitch,
    throttle,
    mouse: useMouse,
    mouseBank: Math.max(-1, Math.min(1, (mouse.x - 0.5) * 2.6)) * 0.95,
    mousePitch: Math.max(-1, Math.min(1, (0.46 - mouse.y) * 2.4)) * 0.42,
  };
}

// ---------------------------------------------------------- title autopilot ---
// Behind the title the aeroplane cruises the coast on its own: gentle S-turns
// at a fixed height, so the first thing a player sees is the game in motion.
function titleFlight(t) {
  const s = freshFlight();
  s.x = -560 + Math.sin(t * 0.045) * 190;
  s.z = -1250 + ((t * 46) % 2600);
  s.y = 275 + Math.sin(t * 0.4) * 14;
  s.heading = 0.32 + Math.sin(t * 0.11) * 0.3;
  s.bank = Math.sin(t * 0.11 + 0.7) * 0.34;
  s.pitch = Math.sin(t * 0.4 + 1.2) * 0.035;
  s.speed = 54;
  s.throttle = 0.7;
  s.fuel = 100;
  return s;
}

// ------------------------------------------------------- screenshot scenes ---
// Deterministic poses of the real game (see shots.json). Each sets the flight
// state the renderer draws; nothing here is a mock-up.
function stageShot(name) {
  const s = freshFlight();
  if (name === 'title') {
    Object.assign(s, titleFlight(26));
    return { state: s, screen: 'title', time: 26 };
  }
  if (name === 'approach') {
    // Short final for runway 18: gear down, lanterns ahead, fields either side.
    s.x = RUNWAY.x + 36;
    s.y = 92;
    s.z = RUNWAY.z + RUNWAY.halfLength + 430;
    s.heading = Math.PI + 0.07;
    s.pitch = -0.055;
    s.bank = -0.07;
    s.speed = 35;
    s.throttle = 0.34;
    s.fuel = 34;
    s.ring = RINGS.length;
    s.score = 1650;
    s.centreBonus = 2;
    s.time = 168;
    s.gear = true;
    s.message = 'Final for runway 18 — flare gently over the lanterns';
    s.messageUntil = 999;
    return { state: s, screen: 'play', time: 168 };
  }
  if (name === 'results') {
    s.x = RUNWAY.x + 4;
    s.y = RUNWAY.elevation + 2.2;
    s.z = RUNWAY.z + 120;
    s.heading = Math.PI;
    s.pitch = 0.01;
    s.bank = 0;
    s.speed = 12;
    s.throttle = 0.05;
    s.fuel = 27;
    s.ring = RINGS.length;
    s.score = 2520;
    s.centreBonus = 3;
    s.time = 196;
    s.gear = true;
    s.outcome = 'landed';
    s.landingQuality = 0.88;
    return { state: s, screen: 'results', time: 196 };
  }
  // Default 'flight': banking toward ring 1 over the shoreline, village below.
  s.x = -342;
  s.y = 248;
  s.z = -982;
  s.heading = 0.27;
  s.pitch = 0.02;
  s.bank = 0.26;
  s.speed = 56;
  s.throttle = 0.74;
  s.fuel = 82;
  s.ring = 0;
  s.score = 0;
  s.time = 14;
  s.message = 'Ring 1 ahead — fly through the lantern hoop';
  s.messageUntil = 999;
  return { state: s, screen: 'play', time: 14 };
}

const shotName = new URLSearchParams(location.search).get('shot');
if (shotName) {
  const staged = stageShot(shotName);
  flight = staged.state;
  screen = staged.screen;
  // One still frame is not enough for layout: draw a few so fonts settle.
  let frames = 0;
  const drawStill = () => {
    drawFrame(ctx, W, H, flight, screen, 0, staged.time);
    if (++frames < 4) requestAnimationFrame(drawStill);
    else document.title = 'Lantern Runway — shot ready';
  };
  requestAnimationFrame(drawStill);
} else {
  let last = performance.now() / 1000;
  const loop = () => {
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, now - last);
    last = now;
    if (screen === 'title') {
      flight = titleFlight(now);
    } else if (screen === 'play' && !paused) {
      const steps = Math.max(1, Math.round(dt / (1 / 120)));
      for (let i = 0; i < steps; i++) {
        const event = stepFlight(flight, dt / steps, readInput(now));
        if (event === 'ring' || event === 'ring-centre') {
          audio.ring(event === 'ring-centre');
          status.textContent = flight.message;
        }
        if (event === 'landed' || event === 'crashed' || event === 'ditched') {
          audio.end(event === 'landed');
          endTimer = 1.6; // let the touchdown register before the panel
        }
      }
      if (flight.outcome && endTimer > 0) {
        endTimer -= dt;
        flight.speed = Math.max(0, flight.speed - dt * 9);
        if (endTimer <= 0) finishFlight();
      }
    }
    audio.update(flight, screen === 'play' && !flight.outcome);
    drawFrame(ctx, W, H, flight, screen, best, now);
    if (paused && screen === 'play') {
      ctx.fillStyle = 'rgba(12,17,26,0.45)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff3da';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Paused — P to resume', W / 2, H / 2);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
