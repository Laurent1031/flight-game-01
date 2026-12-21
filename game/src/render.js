// Lantern Runway — renderer. A hand-rolled perspective projector over a
// heightfield: dawn sky, sea and shoreline, patchwork fields, a river,
// foothills, a harbour village with a lighthouse, lantern rings, the home
// runway, and a chase view of the little red-and-cream aeroplane with its
// instrument panel lit along the bottom of the frame. Canvas 2D only, no
// assets: every shape is drawn from code so the game runs offline as-is.

import {
  RINGS, RING_RADIUS, RUNWAY, SEA_LEVEL,
  heightAt, hash2, shoreX, riverX, headingDeg, nextTarget, wrapAngle,
  gradeFor, timeBonusFor,
} from './world.js';

const HAZE = [238, 205, 168]; // dawn haze everything melts into

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function css(c, alpha = 1) {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha})`;
}
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function fmtTime(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- camera ---
function makeCamera(s, W, H) {
  const fwdH = { x: Math.sin(s.heading), z: Math.cos(s.heading) };
  const cam = {
    x: s.x - fwdH.x * 27,
    y: s.y + 8.5 - Math.sin(s.pitch) * 10,
    z: s.z - fwdH.z * 27,
  };
  // Look slightly past the aeroplane, following its pitch a little.
  const look = {
    x: s.x + fwdH.x * 90,
    y: s.y + Math.sin(s.pitch) * 55 + 2,
    z: s.z + fwdH.z * 90,
  };
  let f = { x: look.x - cam.x, y: look.y - cam.y, z: look.z - cam.z };
  const fl = Math.hypot(f.x, f.y, f.z);
  f = { x: f.x / fl, y: f.y / fl, z: f.z / fl };
  // right = up x f ; trueUp = f x right
  let r = { x: f.z, y: 0, z: -f.x };
  const rl = Math.hypot(r.x, r.z) || 1;
  r = { x: r.x / rl, y: 0, z: r.z / rl };
  const u = {
    x: f.y * r.z - f.z * r.y,
    y: f.z * r.x - f.x * r.z,
    z: f.x * r.y - f.y * r.x,
  };
  return {
    cam, f, r, u, W, H,
    focal: H * 0.92,
    roll: -s.bank * 0.38, // the horizon tilts against the bank
  };
}

function toCam(c, x, y, z) {
  const dx = x - c.cam.x;
  const dy = y - c.cam.y;
  const dz = z - c.cam.z;
  return {
    cx: dx * c.r.x + dy * c.r.y + dz * c.r.z,
    cy: dx * c.u.x + dy * c.u.y + dz * c.u.z,
    cz: dx * c.f.x + dy * c.f.y + dz * c.f.z,
  };
}

function camToScreen(c, p) {
  const cosR = Math.cos(c.roll);
  const sinR = Math.sin(c.roll);
  const rx = p.cx * cosR - p.cy * sinR;
  const ry = p.cx * sinR + p.cy * cosR;
  return {
    x: c.W / 2 + (rx / p.cz) * c.focal,
    y: c.H / 2 - (ry / p.cz) * c.focal,
    cz: p.cz,
    scale: c.focal / p.cz,
  };
}

function project(c, x, y, z) {
  const p = toCam(c, x, y, z);
  return p.cz < 2 ? null : camToScreen(c, p);
}

/**
 * Project a world polygon, clipping it against the near plane first, so
 * ground quads that straddle the camera still fill the bottom of the frame
 * instead of leaving a hole. Returns screen points (possibly empty).
 */
function projectPolygon(c, points) {
  const NEAR = 3;
  let poly = points.map(([x, y, z]) => toCam(c, x, y, z));
  const clipped = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a.cz >= NEAR) clipped.push(a);
    if ((a.cz >= NEAR) !== (b.cz >= NEAR)) {
      const t = (NEAR - a.cz) / (b.cz - a.cz);
      clipped.push({
        cx: a.cx + (b.cx - a.cx) * t,
        cy: a.cy + (b.cy - a.cy) * t,
        cz: NEAR,
      });
    }
  }
  poly = clipped;
  return poly.map((p) => camToScreen(c, p));
}

// ------------------------------------------------------------------- sky ---
function drawSky(ctx, c, s, time) {
  const { W, H } = c;
  const horizon = project(c, c.cam.x + c.f.x * 6000, c.cam.y, c.cam.z + c.f.z * 6000);
  const hy = horizon ? horizon.y : H * 0.52;
  const g = ctx.createLinearGradient(0, 0, 0, Math.max(hy, 1));
  g.addColorStop(0, '#27497c');
  g.addColorStop(0.45, '#6f9fc6');
  g.addColorStop(0.78, '#e9bd8f');
  g.addColorStop(1, '#ffdca6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Sea-and-haze base below the horizon; terrain paints over it.
  const g2 = ctx.createLinearGradient(0, hy, 0, H);
  g2.addColorStop(0, '#eecda8');
  g2.addColorStop(0.3, '#9db8bd');
  g2.addColorStop(1, '#5d869c');
  ctx.fillStyle = g2;
  ctx.fillRect(0, hy, W, H - hy);

  // The rising sun, east-north-east, with a warm halo.
  const sun = project(c, c.cam.x + 4200, c.cam.y + 620, c.cam.z + 1900);
  if (sun && sun.x > -300 && sun.x < W + 300) {
    const halo = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 340);
    halo.addColorStop(0, 'rgba(255,244,205,0.95)');
    halo.addColorStop(0.12, 'rgba(255,214,140,0.55)');
    halo.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sun.x - 340, sun.y - 340, 680, 680);
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, 23, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3cf';
    ctx.fill();
  }

  // Far ridge silhouettes, two layers, sliding with heading.
  for (const [amp, base, colour] of [[34, 4, 'rgba(133,150,178,0.4)'], [20, 1, 'rgba(110,130,160,0.45)']]) {
    ctx.beginPath();
    ctx.moveTo(0, hy + 4);
    for (let x = 0; x <= W; x += 16) {
      const a = s.heading + (x / W - 0.5) * 1.5;
      const y = hy - base - amp * (0.45 + 0.55 * Math.abs(Math.sin(a * 3.1 + amp))) *
        (0.4 + 0.6 * Math.max(0, Math.sin(a - 0.6)));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, hy + 4);
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill();
  }
  void time;
}

// --------------------------------------------------------------- terrain ---
const FIELD_COLOURS = [
  [116, 160, 74], [141, 178, 82], [196, 183, 96], [104, 148, 70],
  [168, 176, 88], [128, 166, 96], [214, 196, 110], [96, 140, 78],
];

function terrainColour(x, z, h, time) {
  if (h < 0.6) {
    // Sea, with a slow dawn glitter.
    const glint = hash2(Math.floor(x / 75), Math.floor(z / 75));
    const sparkle = glint > 0.86 ? 26 * (0.5 + 0.5 * Math.sin(time * 2 + glint * 40)) : 0;
    return [62 + sparkle, 116 + sparkle, 148 + sparkle];
  }
  if (Math.abs(x - riverX(z)) < 34 && h < 5) return [74, 128, 156]; // river
  if (h < 3.2) return [226, 205, 158]; // beach sand
  if (h > 185) return [238, 240, 244]; // snow caps
  if (h > 118) return [122, 116, 112]; // bare rock
  if (h > 82) return [96, 118, 78]; // high pasture / scrub
  // Patchwork fields on the low ground.
  const cell = hash2(Math.floor(x / 190), Math.floor(z / 190));
  const base = FIELD_COLOURS[Math.floor(cell * FIELD_COLOURS.length) % FIELD_COLOURS.length];
  const shade = 0.92 + 0.16 * hash2(Math.floor(x / 75), Math.floor(z / 75));
  return [base[0] * shade, base[1] * shade, base[2] * shade];
}

function drawTerrain(ctx, c, s, time) {
  const STEP = 70;
  const R = 31;
  const ox = Math.round(c.cam.x / STEP) * STEP;
  const oz = Math.round(c.cam.z / STEP) * STEP;
  const corners = new Map();
  const corner = (ix, iz) => {
    const key = ix * 4096 + iz;
    let v = corners.get(key);
    if (!v) {
      const x = ox + ix * STEP;
      const z = oz + iz * STEP;
      const h = heightAt(x, z);
      v = { x, z, h, y: Math.max(h, SEA_LEVEL), cam: toCam(c, x, Math.max(h, SEA_LEVEL), z) };
      corners.set(key, v);
    }
    return v;
  };
  const quads = [];
  for (let ix = -R; ix < R; ix++) {
    for (let iz = -R; iz < R; iz++) {
      const a = corner(ix, iz);
      const b = corner(ix + 1, iz);
      const d = corner(ix + 1, iz + 1);
      const e = corner(ix, iz + 1);
      const cz = (a.cam.cz + b.cam.cz + d.cam.cz + e.cam.cz) / 4;
      if (cz > 3600 || cz < -STEP) continue;
      quads.push({ a, b, d, e, cz });
    }
  }
  quads.sort((p, q) => q.cz - p.cz);
  for (const q of quads) {
    const pts = projectPolygon(c, [
      [q.a.x, q.a.y, q.a.z], [q.b.x, q.b.y, q.b.z],
      [q.d.x, q.d.y, q.d.z], [q.e.x, q.e.y, q.e.z],
    ]);
    if (pts.length < 3) continue;
    const cx = (q.a.x + q.d.x) / 2;
    const czw = (q.a.z + q.d.z) / 2;
    const h = (q.a.h + q.b.h + q.d.h + q.e.h) / 4;
    let colour = terrainColour(cx, czw, h, time);
    // Simple slope shading from the height spread across the quad.
    const slope = clamp(((q.d.h - q.a.h) + (q.b.h - q.e.h)) * 0.004, -0.16, 0.16);
    colour = [colour[0] * (1 + slope), colour[1] * (1 + slope), colour[2] * (1 + slope)];
    const fog = clamp((q.cz - 450) / 2700, 0, 0.92);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = css(mix(colour, HAZE, fog));
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle; // seal hairline gaps between quads
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  void s;
}

// ---------------------------------------------------------------- runway ---
function drawRunway(ctx, c, time) {
  const y = RUNWAY.elevation + 0.4;
  const corners = projectPolygon(c, [
    [RUNWAY.x - RUNWAY.halfWidth, y, RUNWAY.z - RUNWAY.halfLength],
    [RUNWAY.x + RUNWAY.halfWidth, y, RUNWAY.z - RUNWAY.halfLength],
    [RUNWAY.x + RUNWAY.halfWidth, y, RUNWAY.z + RUNWAY.halfLength],
    [RUNWAY.x - RUNWAY.halfWidth, y, RUNWAY.z + RUNWAY.halfLength],
  ]);
  if (corners.length < 3) return;
  const fog = clamp((Math.min(...corners.map((p) => p.cz)) - 500) / 2600, 0, 0.8);
  ctx.beginPath();
  corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = css(mix([38, 40, 47], HAZE, fog));
  ctx.fill();
  ctx.strokeStyle = css(mix([240, 238, 228], HAZE, fog), 0.9);
  ctx.lineWidth = clamp(Math.min(...corners.map((p) => p.scale)) * 1.1, 1, 3.5);
  ctx.stroke();

  // Threshold piano keys at the north end (the landing threshold, runway 18).
  ctx.fillStyle = css(mix([245, 243, 235], HAZE, fog));
  for (let i = 0; i < 6; i++) {
    const x0 = RUNWAY.x - RUNWAY.halfWidth + 3 + i * ((RUNWAY.halfWidth * 2 - 6) / 6);
    const w = (RUNWAY.halfWidth * 2 - 6) / 6 - 2.4;
    const z0 = RUNWAY.z + RUNWAY.halfLength - 34;
    const pts = [[x0, z0], [x0 + w, z0], [x0 + w, z0 + 30], [x0, z0 + 30]]
      .map(([x, z]) => project(c, x, y + 0.1, z));
    if (pts.some((p) => !p)) continue;
    ctx.beginPath();
    pts.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }
  // Centreline dashes.
  for (let z = RUNWAY.z - RUNWAY.halfLength + 30; z < RUNWAY.z + RUNWAY.halfLength - 50; z += 62) {
    const pts = [[RUNWAY.x - 1.1, z], [RUNWAY.x + 1.1, z], [RUNWAY.x + 1.1, z + 34], [RUNWAY.x - 1.1, z + 34]]
      .map(([x, zz]) => project(c, x, y + 0.1, zz));
    if (pts.some((p) => !p)) continue;
    ctx.beginPath();
    pts.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }
  // Lantern edge lights, warm against the dawn.
  for (let z = RUNWAY.z - RUNWAY.halfLength; z <= RUNWAY.z + RUNWAY.halfLength; z += 68) {
    for (const side of [-1, 1]) {
      const p = project(c, RUNWAY.x + side * (RUNWAY.halfWidth + 4), y + 1.2, z);
      if (!p) continue;
      const r = clamp(p.scale * 2.1, 1.6, 8);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
      const flicker = 0.85 + 0.15 * Math.sin(time * 3 + z * 0.05 + side);
      glow.addColorStop(0, `rgba(255,196,96,${0.95 * flicker})`);
      glow.addColorStop(1, 'rgba(255,170,70,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ------------------------------------------------------- scattered world ---
function drawObjects(ctx, c, s, time) {
  const items = [];
  const add = (x, y, z, draw) => {
    const p = project(c, x, y, z);
    if (p && p.cz < 2600) items.push({ p, x, y, z, draw });
  };

  // Trees: deterministic scatter, denser away from fields and the runway.
  const CELL = 100;
  const cx0 = Math.floor(c.cam.x / CELL);
  const cz0 = Math.floor(c.cam.z / CELL);
  for (let ix = cx0 - 14; ix <= cx0 + 14; ix++) {
    for (let iz = cz0 - 14; iz <= cz0 + 14; iz++) {
      const h1 = hash2(ix, iz);
      if (h1 < 0.3) continue;
      const x = ix * CELL + hash2(ix * 3, iz) * CELL;
      const z = iz * CELL + hash2(ix, iz * 7) * CELL;
      const ground = heightAt(x, z);
      if (ground < 4 || ground > 105) continue;
      if (Math.abs(x - RUNWAY.x) < 90 && Math.abs(z - RUNWAY.z) < RUNWAY.halfLength + 90) continue;
      if (Math.abs(x - riverX(z)) < 46) continue;
      const size = 13 + hash2(ix * 11, iz * 5) * 11;
      add(x, ground, z, (p) => {
        const w = size * p.scale * 0.62;
        const hgt = size * p.scale;
        if (w < 1.4) return;
        const fog = clamp((p.cz - 500) / 2400, 0, 0.8);
        ctx.fillStyle = css(mix([92, 64, 42], HAZE, fog));
        ctx.fillRect(p.x - w * 0.06, p.y - hgt * 0.22, w * 0.12, hgt * 0.22);
        for (let tier = 0; tier < 3; tier++) {
          const ty = p.y - hgt * (0.16 + tier * 0.27);
          const tw = w * (1 - tier * 0.26);
          const green = mix([38 + tier * 12, 84 + tier * 14, 46], HAZE, fog);
          ctx.beginPath();
          ctx.moveTo(p.x - tw / 2, ty);
          ctx.lineTo(p.x + tw / 2, ty);
          ctx.lineTo(p.x, ty - hgt * 0.42);
          ctx.closePath();
          ctx.fillStyle = css(green);
          ctx.fill();
        }
      });
    }
  }

  // Harbour village: whitewashed cottages with lit windows.
  for (let i = 0; i < 26; i++) {
    const a = hash2(i * 17, 41) * Math.PI * 2;
    const rad = 30 + hash2(i * 23, 7) * 190;
    const x = -330 + Math.cos(a) * rad;
    const z = -1050 + Math.sin(a) * rad * 1.25;
    const ground = heightAt(x, z);
    if (ground < 2) continue;
    const wM = 13 + hash2(i, 99) * 9;
    const hM = 8 + hash2(i, 55) * 6;
    add(x, ground, z, (p) => {
      const w = wM * p.scale;
      const hgt = hM * p.scale;
      if (w < 3) return;
      const fog = clamp((p.cz - 500) / 2400, 0, 0.8);
      ctx.fillStyle = css(mix([238, 230, 214], HAZE, fog));
      ctx.fillRect(p.x - w / 2, p.y - hgt, w, hgt);
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.58, p.y - hgt);
      ctx.lineTo(p.x + w * 0.58, p.y - hgt);
      ctx.lineTo(p.x, p.y - hgt * 1.55);
      ctx.closePath();
      ctx.fillStyle = css(mix([156, 74, 58], HAZE, fog));
      ctx.fill();
      ctx.fillStyle = `rgba(255,196,96,${0.9 - fog * 0.5})`;
      const ww = Math.max(1.4, w * 0.13);
      ctx.fillRect(p.x - w * 0.3, p.y - hgt * 0.62, ww, ww * 1.25);
      ctx.fillRect(p.x + w * 0.16, p.y - hgt * 0.62, ww, ww * 1.25);
    });
  }

  // Lighthouse on the point, beam sweeping the water.
  {
    const lx = shoreX(-320) - 26;
    const lz = -320;
    add(lx, 2, lz, (p) => {
      const hgt = 46 * p.scale;
      const w = 9 * p.scale;
      if (hgt < 6) return;
      const fog = clamp((p.cz - 500) / 2400, 0, 0.75);
      for (let band = 0; band < 4; band++) {
        const y0 = p.y - (hgt * band) / 4;
        const y1 = p.y - (hgt * (band + 1)) / 4;
        const w0 = w * (1 - band * 0.09);
        const w1 = w * (1 - (band + 1) * 0.09);
        ctx.beginPath();
        ctx.moveTo(p.x - w0 / 2, y0);
        ctx.lineTo(p.x + w0 / 2, y0);
        ctx.lineTo(p.x + w1 / 2, y1);
        ctx.lineTo(p.x - w1 / 2, y1);
        ctx.closePath();
        ctx.fillStyle = css(mix(band % 2 ? [196, 52, 48] : [244, 240, 230], HAZE, fog));
        ctx.fill();
      }
      ctx.fillStyle = css(mix([40, 44, 54], HAZE, fog));
      ctx.fillRect(p.x - w * 0.34, p.y - hgt - w * 0.5, w * 0.68, w * 0.5);
      const lampY = p.y - hgt - w * 0.25;
      const beamA = time * 0.55;
      const bx = p.x + Math.cos(beamA) * 320 * p.scale * 2.2;
      const by = lampY + Math.sin(beamA) * 26 * p.scale;
      const beam = ctx.createLinearGradient(p.x, lampY, bx, by);
      beam.addColorStop(0, 'rgba(255,226,150,0.4)');
      beam.addColorStop(1, 'rgba(255,226,150,0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(p.x, lampY);
      ctx.lineTo(bx, by - 16 * p.scale);
      ctx.lineTo(bx, by + 16 * p.scale);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, lampY, Math.max(2, w * 0.2), 0, Math.PI * 2);
      ctx.fillStyle = '#ffe9a8';
      ctx.fill();
    });
  }

  // Fishing boats with white sails, heading out at first light.
  for (let i = 0; i < 7; i++) {
    const bx = shoreX(-1400 + i * 520) - 220 - hash2(i, 31) * 420;
    const bz = -1500 + i * 560 + Math.sin(time * 0.05 + i) * 30;
    add(bx, 0, bz, (p) => {
      const w = 26 * p.scale;
      if (w < 4) return;
      const fog = clamp((p.cz - 500) / 2400, 0, 0.8);
      ctx.beginPath();
      ctx.moveTo(p.x - w / 2, p.y);
      ctx.lineTo(p.x + w / 2, p.y);
      ctx.lineTo(p.x + w * 0.32, p.y + w * 0.16);
      ctx.lineTo(p.x - w * 0.32, p.y + w * 0.16);
      ctx.closePath();
      ctx.fillStyle = css(mix([70, 52, 44], HAZE, fog));
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - w * 0.95);
      ctx.lineTo(p.x, p.y - w * 0.05);
      ctx.lineTo(p.x + w * 0.42, p.y - w * 0.05);
      ctx.closePath();
      ctx.fillStyle = css(mix([250, 246, 236], HAZE, fog), 0.95);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.04, p.y - w * 0.8);
      ctx.lineTo(p.x - w * 0.04, p.y - w * 0.05);
      ctx.lineTo(p.x - w * 0.34, p.y - w * 0.05);
      ctx.closePath();
      ctx.fillStyle = css(mix([232, 222, 204], HAZE, fog), 0.9);
      ctx.fill();
    });
  }

  items.sort((a, b) => b.p.cz - a.p.cz);
  for (const item of items) item.draw(item.p);
  void s;
}

// ---------------------------------------------------------------- clouds ---
function drawClouds(ctx, c, time) {
  for (let i = 0; i < 34; i++) {
    const span = 6400;
    let x = hash2(i * 31, 7) * span - span / 2;
    let z = hash2(i * 47, 13) * span - span / 2;
    // Wrap the cloud field around the camera so it never runs out.
    x = c.cam.x + ((((x - c.cam.x) % span) + span * 1.5) % span) - span / 2 + time * 3 % span;
    z = c.cam.z + ((((z - c.cam.z) % span) + span * 1.5) % span) - span / 2;
    const y = 400 + hash2(i * 19, 3) * 240;
    const p = project(c, x, y, z);
    if (!p || p.cz < 260 || p.cz > 5200) continue;
    const w = (110 + hash2(i, 77) * 160) * p.scale;
    if (w < 14) continue;
    const alpha = clamp(0.85 - p.cz / 5200, 0.12, 0.55);
    for (let puff = 0; puff < 6; puff++) {
      const px = p.x + (hash2(i * 7 + puff, 21) - 0.5) * w * 1.15;
      const py = p.y + (hash2(i * 13 + puff, 29) - 0.5) * w * 0.2;
      const pr = w * (0.2 + hash2(i * 3 + puff, 37) * 0.2);
      const g = ctx.createRadialGradient(px, py - pr * 0.3, pr * 0.1, px, py, pr);
      g.addColorStop(0, `rgba(255,240,226,${alpha})`);
      g.addColorStop(0.7, `rgba(248,214,196,${alpha * 0.55})`);
      g.addColorStop(1, 'rgba(248,214,196,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(px, py, pr * 1.35, pr * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ----------------------------------------------------------------- rings ---
function ringBasis(index) {
  const r = RINGS[index];
  const prev = index === 0 ? { x: -450, y: 235, z: -1550 } : RINGS[index - 1];
  const next = index === RINGS.length - 1
    ? { x: RUNWAY.x, y: 60, z: RUNWAY.z + RUNWAY.halfLength }
    : RINGS[index + 1];
  let n = { x: next.x - prev.x, y: next.y - prev.y, z: next.z - prev.z };
  const l = Math.hypot(n.x, n.y, n.z) || 1;
  n = { x: n.x / l, y: n.y / l, z: n.z / l };
  let u = { x: -n.z, y: 0, z: n.x };
  const ul = Math.hypot(u.x, u.z) || 1;
  u = { x: u.x / ul, y: 0, z: u.z / ul };
  const v = {
    x: n.y * u.z - n.z * u.y,
    y: n.z * u.x - n.x * u.z,
    z: n.x * u.y - n.y * u.x,
  };
  return { r, u, v };
}

function drawRings(ctx, c, s, time) {
  const order = RINGS.map((_, i) => i)
    .sort((a, b) => {
      const da = Math.hypot(s.x - RINGS[a].x, s.z - RINGS[a].z);
      const db = Math.hypot(s.x - RINGS[b].x, s.z - RINGS[b].z);
      return db - da;
    });
  for (const i of order) {
    const { r, u, v } = ringBasis(i);
    const centre = project(c, r.x, r.y, r.z);
    if (!centre || centre.cz > 4200) continue;
    const state = i < s.ring ? 'done' : i === s.ring ? 'live' : 'next';
    const pulse = state === 'live' ? 1 + 0.035 * Math.sin(time * 4) : 1;
    const pts = [];
    for (let k = 0; k <= 44; k++) {
      const a = (k / 44) * Math.PI * 2;
      const px = r.x + (u.x * Math.cos(a) + v.x * Math.sin(a)) * RING_RADIUS * pulse;
      const py = r.y + (u.y * Math.cos(a) + v.y * Math.sin(a)) * RING_RADIUS * pulse;
      const pz = r.z + (u.z * Math.cos(a) + v.z * Math.sin(a)) * RING_RADIUS * pulse;
      pts.push(project(c, px, py, pz));
    }
    if (pts.some((p) => !p)) continue;
    const fog = clamp((centre.cz - 600) / 3200, 0, 0.75);
    const colours = {
      live: [255, 183, 64],
      next: [255, 226, 170],
      done: [110, 220, 150],
    };
    const colour = mix(colours[state], HAZE, fog);
    const alpha = state === 'live' ? 0.98 : state === 'done' ? 0.16 : 0.45;
    // Soft disc so the hoop reads as a gate, not just a line.
    ctx.beginPath();
    pts.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = css(colour, state === 'live' ? 0.13 : 0.05);
    ctx.fill();
    ctx.lineWidth = clamp(centre.scale * 2.6, 1.6, 13);
    ctx.strokeStyle = css(colour, alpha);
    ctx.shadowColor = css(colour, 0.9);
    ctx.shadowBlur = state === 'live' ? 18 : 6;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Lanterns strung around the hoop.
    for (let k = 0; k < 12; k++) {
      const p = pts[Math.floor((k / 12) * 44)];
      const rad = clamp(centre.scale * (state === 'live' ? 2.1 : 1.1), 1, state === 'live' ? 7 : 3.5);
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 2.6);
      glow.addColorStop(0, css(colour, 0.95));
      glow.addColorStop(1, css(colour, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad * 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (state === 'live' && centre.cz < 2400) {
      ctx.font = `700 ${clamp(centre.scale * 9, 12, 30)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,240,210,0.95)';
      ctx.shadowColor = 'rgba(60,30,0,0.7)';
      ctx.shadowBlur = 6;
      ctx.fillText(String(i + 1), centre.x, centre.y + clamp(centre.scale * 3, 4, 10));
      ctx.shadowBlur = 0;
    }
  }
}

// ------------------------------------------------------------- aeroplane ---
function drawPlane(ctx, W, H, s, time) {
  const ui = Math.min(W, H) / 720;
  const cx = W / 2 + Math.sin(s.bank) * 26 * ui;
  const cy = H * 0.652 + Math.sin(s.pitch) * 34 * ui + Math.sin(time * 7) * 1.1 * ui;
  const k = ui * 0.94;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(s.bank * 0.82);
  ctx.scale(k, k);

  // Exhaust puffs trailing from the cowling.
  for (let i = 0; i < 5; i++) {
    const t = (time * 2.2 + i / 5) % 1;
    ctx.beginPath();
    ctx.arc(14 + t * 10, -78 + t * 130, 3 + t * 9, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(240,238,232,${0.16 * (1 - t)})`;
    ctx.fill();
  }

  const outline = 'rgba(52,34,28,0.55)';
  const cream = ctx.createLinearGradient(-160, 0, 160, 0);
  cream.addColorStop(0, '#e8d9bd');
  cream.addColorStop(0.5, '#fdf6e3');
  cream.addColorStop(1, '#e2d0ae');
  const red = ctx.createLinearGradient(-160, 0, 160, 0);
  red.addColorStop(0, '#a52a26');
  red.addColorStop(0.5, '#d6453c');
  red.addColorStop(1, '#9c2723');

  // Main wing, red tips, cream centre section.
  const wing = (x0, x1, fill) => {
    ctx.beginPath();
    ctx.moveTo(x0, 6 - Math.abs(x0) * 0.045);
    ctx.lineTo(x1, 6 - Math.abs(x1) * 0.045);
    ctx.lineTo(x1 * 0.985, 34 - Math.abs(x1) * 0.03);
    ctx.lineTo(x0 * 0.985, 34 - Math.abs(x0) * 0.03);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  };
  wing(-168, -104, red);
  wing(104, 168, red);
  wing(-104, 104, cream);
  // Aileron hinge lines and roundels.
  ctx.strokeStyle = 'rgba(90,60,40,0.45)';
  ctx.lineWidth = 1.2;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 108, 24);
    ctx.lineTo(side * 162, 20);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(side * 128, 16, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#f4ead2';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(side * 128, 16, 8.5, 0, Math.PI * 2);
    ctx.fillStyle = '#2e5f8a';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(side * 128, 16, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#d6453c';
    ctx.fill();
  }
  // Wing struts down to the fuselage.
  ctx.strokeStyle = 'rgba(80,58,44,0.8)';
  ctx.lineWidth = 3;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 62, 22);
    ctx.lineTo(side * 13, 44);
    ctx.stroke();
  }

  // Tailplane.
  ctx.beginPath();
  ctx.moveTo(-58, 92);
  ctx.lineTo(58, 92);
  ctx.lineTo(52, 108);
  ctx.lineTo(-52, 108);
  ctx.closePath();
  ctx.fillStyle = red;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.stroke();

  // Fuselage: nose far ahead (top of frame), tail near the camera.
  ctx.beginPath();
  ctx.moveTo(0, -122);
  ctx.bezierCurveTo(17, -112, 24, -84, 25, -52);
  ctx.bezierCurveTo(26, -14, 20, 38, 13, 78);
  ctx.bezierCurveTo(9, 100, 5, 112, 0, 116);
  ctx.bezierCurveTo(-5, 112, -9, 100, -13, 78);
  ctx.bezierCurveTo(-20, 38, -26, -14, -25, -52);
  ctx.bezierCurveTo(-24, -84, -17, -112, 0, -122);
  ctx.closePath();
  const bodyGrad = ctx.createLinearGradient(-26, 0, 26, 0);
  bodyGrad.addColorStop(0, '#d9c49c');
  bodyGrad.addColorStop(0.42, '#fdf6e3');
  bodyGrad.addColorStop(0.62, '#f3e5c6');
  bodyGrad.addColorStop(1, '#c9ad7e');
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Red cheatline along each flank.
  ctx.strokeStyle = '#c23a33';
  ctx.lineWidth = 5;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 21, -78);
    ctx.bezierCurveTo(side * 23, -30, side * 17, 34, side * 10, 84);
    ctx.stroke();
  }
  // Engine cowling ring.
  ctx.beginPath();
  ctx.ellipse(0, -104, 19, 15, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#b3312c';
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.stroke();

  // Fin rising from the tail, cream flash.
  ctx.beginPath();
  ctx.moveTo(-3.5, 108);
  ctx.lineTo(3.5, 108);
  ctx.lineTo(2.5, 58);
  ctx.quadraticCurveTo(0, 50, -2.5, 58);
  ctx.closePath();
  ctx.fillStyle = red;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-3, 92);
  ctx.lineTo(3, 92);
  ctx.lineTo(2.8, 78);
  ctx.lineTo(-2.8, 78);
  ctx.closePath();
  ctx.fillStyle = '#fdf6e3';
  ctx.fill();

  // Canopy glass, pilot silhouette, warm instrument glow inside.
  const glass = ctx.createLinearGradient(-16, -70, 16, -6);
  glass.addColorStop(0, '#bfe0f2');
  glass.addColorStop(0.45, '#5d8fb4');
  glass.addColorStop(1, '#2c4f6e');
  ctx.beginPath();
  ctx.ellipse(0, -36, 16.5, 36, 0, 0, Math.PI * 2);
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,50,60,0.7)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -22, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(38,34,40,0.88)';
  ctx.fill(); // pilot's head and headset
  ctx.beginPath();
  ctx.ellipse(0, -6, 11, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(52,44,48,0.85)';
  ctx.fill(); // shoulders
  ctx.beginPath();
  ctx.ellipse(-6, -52, 4.5, 17, 0.25, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fill(); // sky reflection
  ctx.beginPath();
  ctx.ellipse(0, -64, 9, 5, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,190,90,0.75)';
  ctx.fill(); // lit panel glow through the windscreen

  // Propeller: blurred disc, two ghost blades, spinner.
  ctx.beginPath();
  ctx.ellipse(0, -122, 66, 12.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(50,44,40,0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(50,44,40,0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();
  const bladeA = time * 46;
  ctx.save();
  ctx.translate(0, -122);
  ctx.scale(1, 0.19);
  ctx.rotate(bladeA);
  for (const dir of [0, Math.PI]) {
    ctx.save();
    ctx.rotate(dir);
    ctx.beginPath();
    ctx.ellipse(34, 0, 33, 7.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(58,46,38,0.55)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(60, 0, 8, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245,220,150,0.8)';
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(0, -122, 8, 6.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#e8e2d2';
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.stroke();

  // Fixed gear legs and spats, down for landing.
  if (s.gear || s.outcome === 'landed') {
    ctx.strokeStyle = 'rgba(60,50,44,0.9)';
    ctx.lineWidth = 4;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 16, 30);
      ctx.lineTo(side * 30, 62);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(side * 31, 70, 7, 13, side * 0.12, 0, Math.PI * 2);
      ctx.fillStyle = '#a52a26';
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(60,50,44,0.9)';
      ctx.lineWidth = 4;
    }
  }

  // Navigation lights: red port, green starboard, white tail strobe.
  const blink = (time % 1.1) < 0.12;
  const light = (x, y, colour, r) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
    g.addColorStop(0, colour);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 3, 0, Math.PI * 2);
    ctx.fill();
  };
  light(-168, 4, 'rgba(255,70,60,0.95)', 4);
  light(168, 4, 'rgba(70,255,140,0.95)', 4);
  if (blink) light(0, 114, 'rgba(255,255,255,1)', 5);

  ctx.restore();
}

// -------------------------------------------------------- instrument panel ---
function gauge(ctx, x, y, r, label, valueText, frac, ticks, fullCircle = false) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#15181d';
  ctx.fill();
  ctx.lineWidth = r * 0.09;
  ctx.strokeStyle = '#8a6f4d';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.88, 0, Math.PI * 2);
  ctx.fillStyle = '#20262e';
  ctx.fill();
  ctx.fillStyle = '#e8ddc4';
  ctx.font = `600 ${r * 0.24}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  for (let i = 0; i < ticks.length; i++) {
    const a = fullCircle
      ? -Math.PI / 2 + (i / ticks.length) * Math.PI * 2
      : Math.PI * 0.75 + (i / (ticks.length - 1)) * Math.PI * 1.5;
    const tx = x + Math.cos(a) * r * 0.66;
    const ty = y + Math.sin(a) * r * 0.66;
    ctx.fillText(ticks[i], tx, ty + r * 0.11);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82);
    ctx.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9);
    ctx.strokeStyle = '#e8ddc4';
    ctx.lineWidth = r * 0.045;
    ctx.stroke();
  }
  const na = fullCircle
    ? -Math.PI / 2 + frac * Math.PI * 2
    : Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(na) * r * 0.18, y - Math.sin(na) * r * 0.18);
  ctx.lineTo(x + Math.cos(na) * r * 0.78, y + Math.sin(na) * r * 0.78);
  ctx.strokeStyle = '#ffb84d';
  ctx.lineWidth = r * 0.07;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = '#d8c9a3';
  ctx.fill();
  ctx.fillStyle = '#ffb84d';
  ctx.font = `700 ${r * 0.3}px system-ui, sans-serif`;
  ctx.fillText(valueText, x, y + r * 0.44);
  ctx.fillStyle = 'rgba(232,221,196,0.75)';
  ctx.font = `600 ${r * 0.19}px system-ui, sans-serif`;
  ctx.fillText(label, x, y - r * 0.3);
  // Glass reflection.
  ctx.beginPath();
  ctx.ellipse(x - r * 0.34, y - r * 0.42, r * 0.4, r * 0.2, -0.6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fill();
}

function drawPanel(ctx, W, H, s, time) {
  const ui = Math.min(W, H) / 720;
  const panelH = 112 * ui;
  const y0 = H - panelH;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, y0 + 26 * ui);
  ctx.quadraticCurveTo(W * 0.5, y0 - 22 * ui, W, y0 + 26 * ui);
  ctx.lineTo(W, H);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, y0, 0, H);
  g.addColorStop(0, '#2c2f36');
  g.addColorStop(0.18, '#1d2026');
  g.addColorStop(1, '#121418');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.35)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const knots = s.speed * 1.944;
  const feet = Math.max(0, (s.y - 18) * 3.281);
  const r = 40 * ui;
  const cy = H - panelH / 2 + 8 * ui;
  gauge(ctx, W / 2 - 150 * ui, cy, r, 'KNOTS', String(Math.round(knots)),
    knots / 200, ['0', '50', '100', '150', '200']);
  gauge(ctx, W / 2, cy, r * 1.08, 'ALT FT', String(Math.round(feet)),
    (feet % 1000) / 1000, ['0', '2', '4', '6', '8', '10']);
  gauge(ctx, W / 2 + 150 * ui, cy, r, 'HEADING', `${String(Math.round(headingDeg(s))).padStart(3, '0')}°`,
    headingDeg(s) / 360, ['N', 'E', 'S', 'W'], true);

  // Throttle quadrant and warning lamps, left and right of the gauges.
  const tx = W / 2 - 268 * ui;
  ctx.fillStyle = 'rgba(232,221,196,0.8)';
  ctx.font = `600 ${11 * ui}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('THROTTLE', tx, cy - 44 * ui);
  ctx.fillStyle = '#0e1013';
  ctx.fillRect(tx - 7 * ui, cy - 36 * ui, 14 * ui, 72 * ui);
  ctx.fillStyle = '#ffb84d';
  const th = 72 * ui * s.throttle;
  ctx.fillRect(tx - 7 * ui, cy + 36 * ui - th, 14 * ui, th);
  ctx.fillStyle = '#e8ddc4';
  ctx.beginPath();
  ctx.arc(tx, cy + 36 * ui - th, 10 * ui, 0, Math.PI * 2);
  ctx.fill();

  // Fuel gauge beside the throttle: a lit vertical tank with its percentage
  // underneath, turning to a flashing red warning under a quarter tank.
  const fuelPct = Math.max(0, Math.min(100, s.fuel ?? 100));
  const fuelLow = fuelPct < 25;
  const fuelBlink = fuelLow && (time % 0.6) < 0.38;
  const fx = tx - 58 * ui;
  ctx.fillStyle = fuelBlink ? '#ff5040' : 'rgba(232,221,196,0.8)';
  ctx.font = `700 ${11 * ui}px system-ui, sans-serif`;
  ctx.fillText('FUEL', fx, cy - 44 * ui);
  ctx.fillStyle = '#0e1013';
  ctx.beginPath();
  ctx.roundRect(fx - 11 * ui, cy - 36 * ui, 22 * ui, 64 * ui, 5 * ui);
  ctx.fill();
  ctx.strokeStyle = fuelBlink ? '#ff5040' : 'rgba(232,221,196,0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  const fuelH = 58 * ui * (fuelPct / 100);
  ctx.fillStyle = fuelLow ? (fuelBlink ? '#ff5040' : '#8a2a22') : '#5fd97a';
  if (fuelH > 1) {
    ctx.beginPath();
    ctx.roundRect(fx - 8 * ui, cy + 25 * ui - fuelH, 16 * ui, fuelH, 3 * ui);
    ctx.fill();
  }
  ctx.fillStyle = fuelBlink ? '#ff5040' : '#ffe9c4';
  ctx.font = `800 ${13 * ui}px system-ui, sans-serif`;
  ctx.fillText(`${Math.round(fuelPct)}%`, fx, cy + 43 * ui);

  const lamp = (x, label, on, colour) => {
    ctx.beginPath();
    ctx.arc(x, cy - 26 * ui, 9 * ui, 0, Math.PI * 2);
    ctx.fillStyle = on ? colour : '#262a30';
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,221,196,0.4)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    if (on) {
      ctx.shadowColor = colour;
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.fillStyle = 'rgba(232,221,196,0.85)';
    ctx.font = `700 ${10.5 * ui}px system-ui, sans-serif`;
    ctx.fillText(label, x, cy - 2 * ui);
  };
  lamp(W / 2 + 238 * ui, 'STALL', s.stalled && (time % 0.6) < 0.4, '#ff5040');
  lamp(W / 2 + 292 * ui, 'GEAR', s.gear, '#5fd97a');
  ctx.fillStyle = 'rgba(232,221,196,0.55)';
  ctx.font = `600 ${10.5 * ui}px system-ui, sans-serif`;
  ctx.fillText('LANTERN RUNWAY · DAWN PATROL', W / 2 + 300 * ui, cy + 34 * ui);
}

// -------------------------------------------------------------------- HUD ---
function tapeBox(ctx, x, y, w, h) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fillStyle = 'rgba(14,20,28,0.52)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,170,0.4)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function drawHUD(ctx, W, H, s, time) {
  const ui = Math.min(W, H) / 720;
  const knots = s.speed * 1.944;
  const feet = Math.max(0, (s.y - 18) * 3.281);
  const hdg = headingDeg(s);
  ctx.textAlign = 'center';

  // Compass tape across the top.
  const tapeW = 380 * ui;
  tapeBox(ctx, W / 2 - tapeW / 2, 14 * ui, tapeW, 40 * ui);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(W / 2 - tapeW / 2, 14 * ui, tapeW, 40 * ui, 8);
  ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -70; d <= 70; d += 5) {
    const deg = Math.round((hdg + d) / 5) * 5;
    const off = (deg - hdg) * 2.6 * ui;
    const x = W / 2 + off;
    const norm = ((deg % 360) + 360) % 360;
    ctx.strokeStyle = 'rgba(255,240,214,0.85)';
    ctx.lineWidth = norm % 45 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, 44 * ui);
    ctx.lineTo(x, (norm % 45 === 0 ? 34 : 39) * ui);
    ctx.stroke();
    if (names[norm] !== undefined) {
      ctx.fillStyle = norm === 0 ? '#ffb84d' : '#fff0d6';
      ctx.font = `700 ${15 * ui}px system-ui, sans-serif`;
      ctx.fillText(names[norm], x, 31 * ui);
    } else if (norm % 30 === 0) {
      ctx.fillStyle = 'rgba(255,240,214,0.8)';
      ctx.font = `600 ${11 * ui}px system-ui, sans-serif`;
      ctx.fillText(String(norm / 10), x, 31 * ui);
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 7 * ui, 14 * ui);
  ctx.lineTo(W / 2 + 7 * ui, 14 * ui);
  ctx.lineTo(W / 2, 24 * ui);
  ctx.closePath();
  ctx.fillStyle = '#ffb84d';
  ctx.fill();
  ctx.font = `700 ${13 * ui}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffe9c4';
  ctx.fillText(`${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, 68 * ui);

  // Speed tape (left) and altitude tape (right).
  const tape = (x, value, step, label, colour) => {
    const h = 250 * ui;
    const y = H * 0.34;
    tapeBox(ctx, x, y, 74 * ui, h);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, 74 * ui, h, 8);
    ctx.clip();
    ctx.font = `600 ${12.5 * ui}px system-ui, sans-serif`;
    for (let d = -4; d <= 4; d++) {
      const v = Math.max(0, Math.round((value + d * step) / step) * step);
      const yy = y + h / 2 - (v - value) * (h / (step * 7));
      if (yy < y + 15 * ui || yy > y + h - 11 * ui) continue;
      ctx.fillStyle = 'rgba(255,240,214,0.85)';
      ctx.fillText(String(v), x + 37 * ui, yy + 4 * ui);
      ctx.strokeStyle = 'rgba(255,240,214,0.5)';
      ctx.beginPath();
      ctx.moveTo(x + 6 * ui, yy);
      ctx.lineTo(x + 16 * ui, yy);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 58 * ui, yy);
      ctx.lineTo(x + 68 * ui, yy);
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.roundRect(x + 8 * ui, y + h / 2 - 15 * ui, 58 * ui, 30 * ui, 6);
    ctx.fillStyle = 'rgba(10,14,20,0.88)';
    ctx.fill();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${17 * ui}px system-ui, sans-serif`;
    ctx.fillText(String(Math.round(value)), x + 37 * ui, y + h / 2 + 6 * ui);
    // Label on its own dark pill above the tape, clear of the top tick, so
    // KNOTS and ALT FT stay whole against sky, sea or fields alike.
    ctx.beginPath();
    ctx.roundRect(x + 7 * ui, y - 26 * ui, 60 * ui, 19 * ui, 6 * ui);
    ctx.fillStyle = 'rgba(10,14,20,0.88)';
    ctx.fill();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#ffe9c4';
    ctx.font = `700 ${11.5 * ui}px system-ui, sans-serif`;
    ctx.fillText(label, x + 37 * ui, y - 12 * ui);
  };
  tape(18 * ui, knots, 10, 'KNOTS', '#ffb84d');
  tape(W - 92 * ui, feet, 100, 'ALT FT', '#8fd0ff');

  // Score block, top left; target block, top right.
  tapeBox(ctx, 18 * ui, 14 * ui, 196 * ui, 90 * ui);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffe9c4';
  ctx.font = `700 ${12 * ui}px system-ui, sans-serif`;
  ctx.fillText('SCORE', 32 * ui, 36 * ui);
  ctx.fillText('RINGS', 122 * ui, 36 * ui);
  ctx.fillText('TIME', 32 * ui, 88 * ui);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${21 * ui}px system-ui, sans-serif`;
  ctx.fillText(String(s.score), 32 * ui, 60 * ui);
  ctx.fillText(`${Math.min(s.ring, RINGS.length)}/${RINGS.length}`, 122 * ui, 60 * ui);
  ctx.font = `700 ${16 * ui}px system-ui, sans-serif`;
  ctx.fillText(fmtTime(s.time), 86 * ui, 88 * ui);

  const target = nextTarget(s);
  const dist = Math.hypot(s.x - target.x, s.y - target.y, s.z - target.z);
  tapeBox(ctx, W - 214 * ui, 14 * ui, 196 * ui, 76 * ui);
  ctx.fillStyle = '#ffe9c4';
  ctx.font = `700 ${12 * ui}px system-ui, sans-serif`;
  // Once the flight is over there is no next target and no distance to it.
  const targetLabel = s.outcome
    ? (s.outcome === 'landed' ? 'LANDED · RUNWAY 18' : 'FLIGHT OVER')
    : (s.ring < RINGS.length ? `NEXT · RING ${s.ring + 1}` : 'NEXT · RUNWAY 18');
  ctx.fillText(targetLabel, W - 200 * ui, 36 * ui);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${21 * ui}px system-ui, sans-serif`;
  const distText = s.outcome ? '—' : (dist >= 1000 ? `${(dist / 1000).toFixed(2)} km` : `${Math.round(dist)} m`);
  ctx.fillText(distText, W - 200 * ui, 64 * ui);
  ctx.textAlign = 'center';

  // Centre reticle and target direction arrow.
  const cx = W / 2;
  const cy = H * 0.44;
  ctx.strokeStyle = 'rgba(255,240,214,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 17 * ui, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 34 * ui, cy);
  ctx.lineTo(cx - 20 * ui, cy);
  ctx.moveTo(cx + 20 * ui, cy);
  ctx.lineTo(cx + 34 * ui, cy);
  ctx.moveTo(cx, cy - 30 * ui);
  ctx.lineTo(cx, cy - 20 * ui);
  ctx.stroke();
  const bearing = Math.atan2(target.x - s.x, target.z - s.z);
  if (!s.outcome) {
  const rel = wrapAngle(bearing - s.heading);
  const elev = Math.atan2(target.y - s.y, Math.hypot(target.x - s.x, target.z - s.z));
  const ax = cx + clamp(Math.sin(rel) * 190, -230, 230) * ui;
  const ay = cy - clamp((elev - s.pitch) * 260, -120, 120) * ui;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(clamp(rel, -1.4, 1.4));
  ctx.beginPath();
  ctx.moveTo(0, -13 * ui);
  ctx.lineTo(9 * ui, 8 * ui);
  ctx.lineTo(0, 3 * ui);
  ctx.lineTo(-9 * ui, 8 * ui);
  ctx.closePath();
  ctx.fillStyle = '#ffb84d';
  ctx.shadowColor = 'rgba(255,160,40,0.9)';
  ctx.shadowBlur = 10;
  ctx.fill();
  ctx.restore();
  }

  // Warnings and the message banner.
  const ground = Math.max(heightAt(s.x, s.z), SEA_LEVEL);
  if (!s.outcome && s.y - ground < 55 && s.sink < -6) {
    ctx.font = `800 ${24 * ui}px system-ui, sans-serif`;
    ctx.fillStyle = (time % 0.7) < 0.45 ? '#ff5040' : '#ffd0c8';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 8;
    ctx.fillText('PULL UP', cx, H * 0.3);
    ctx.shadowBlur = 0;
  }
  if (!s.outcome && (s.fuel ?? 100) < 25) {
    const dry = (s.fuel ?? 100) <= 0;
    ctx.font = `800 ${21 * ui}px system-ui, sans-serif`;
    ctx.fillStyle = (time % 0.7) < 0.45 ? '#ff5040' : '#ffd0c8';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 8;
    ctx.fillText(dry ? 'ENGINE OUT — GLIDE' : 'LOW FUEL', cx, H * 0.3 + 30 * ui);
    ctx.shadowBlur = 0;
  }
  if (s.message && s.time < s.messageUntil) {
    ctx.font = `700 ${19 * ui}px system-ui, sans-serif`;
    const w = ctx.measureText(s.message).width + 44 * ui;
    tapeBox(ctx, cx - w / 2, H - 176 * ui, w, 42 * ui);
    ctx.fillStyle = '#fff3da';
    ctx.fillText(s.message, cx, H - 148 * ui);
  }
  if (s.flash > 0) {
    ctx.fillStyle = `rgba(255,205,110,${s.flash * 0.16})`;
    ctx.fillRect(0, 0, W, H);
  }
}

// ---------------------------------------------------------------- overlays ---
function drawTitle(ctx, W, H, best, time) {
  const ui = Math.min(W, H) / 720;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(16,26,44,0.42)');
  g.addColorStop(0.55, 'rgba(16,26,44,0.08)');
  g.addColorStop(1, 'rgba(16,20,30,0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(40,20,0,0.65)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#ffd98f';
  ctx.font = `700 ${17 * ui}px system-ui, sans-serif`;
  ctx.fillText('D A W N   P A T R O L   O V E R   T H E   H A R B O U R', W / 2, H * 0.16);
  ctx.fillStyle = '#fff6e0';
  ctx.font = `800 ${76 * ui}px Georgia, 'Times New Roman', serif`;
  ctx.fillText('Lantern Runway', W / 2, H * 0.16 + 82 * ui);
  ctx.shadowBlur = 8;
  ctx.font = `600 ${19 * ui}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffe9c4';
  ctx.fillText('Thread six lantern rings, mind your fuel, then land southbound on runway 18.', W / 2, H * 0.16 + 122 * ui);
  ctx.shadowBlur = 0;

  const cardW = 560 * ui;
  const cardH = 156 * ui;
  const cardX = W / 2 - cardW / 2;
  const cardY = H * 0.545;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 16 * ui);
  // Nearly opaque: the aeroplane cruises behind this card, and its wing
  // must never wash out the first line of the controls.
  ctx.fillStyle = 'rgba(13,19,29,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.5)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = `600 ${16.5 * ui}px system-ui, sans-serif`;
  const rows = [
    ['← →  or  A / D', 'bank and turn'],
    ['↑ ↓  or  W / S', 'climb and descend'],
    ['Shift / Ctrl', 'throttle up and down'],
    ['Mouse', 'steer by pointing · M mute · P pause · R restart'],
  ];
  rows.forEach(([key, what], i) => {
    const y = cardY + 38 * ui + i * 32 * ui;
    ctx.fillStyle = '#ffb84d';
    ctx.font = `700 ${18 * ui}px system-ui, sans-serif`;
    ctx.fillText(key, cardX + 34 * ui, y);
    ctx.fillStyle = '#f4ecd8';
    ctx.font = `600 ${16.5 * ui}px system-ui, sans-serif`;
    ctx.fillText(what, cardX + 238 * ui, y);
  });
  ctx.textAlign = 'center';
  const pulse = 0.75 + 0.25 * Math.sin(time * 3.4);
  ctx.font = `800 ${23 * ui}px system-ui, sans-serif`;
  ctx.fillStyle = `rgba(255,214,140,${pulse})`;
  ctx.shadowColor = 'rgba(255,160,40,0.8)';
  ctx.shadowBlur = 16;
  ctx.fillText('Press ENTER or click to fly', W / 2, cardY + cardH + 52 * ui);
  ctx.shadowBlur = 0;
  if (best > 0) {
    ctx.font = `600 ${15 * ui}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,240,214,0.9)';
    ctx.fillText(`Best score ${best}`, W / 2, cardY + cardH + 82 * ui);
  }
}

function drawResults(ctx, W, H, s, best) {
  const ui = Math.min(W, H) / 720;
  ctx.fillStyle = 'rgba(12,17,26,0.45)';
  ctx.fillRect(0, 0, W, H);
  const cardW = 520 * ui;
  const cardH = 482 * ui;
  const x = W / 2 - cardW / 2;
  const y = H / 2 - cardH / 2 - 30 * ui;
  ctx.beginPath();
  ctx.roundRect(x, y, cardW, cardH, 20 * ui);
  ctx.fillStyle = 'rgba(15,21,32,0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.65)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.textAlign = 'center';
  const landed = s.outcome === 'landed';
  ctx.fillStyle = landed ? '#ffd98f' : '#ff9a8a';
  ctx.font = `800 ${40 * ui}px Georgia, serif`;
  ctx.fillText(landed ? 'Welcome home' : 'Down in the drink', W / 2, y + 62 * ui);
  ctx.font = `600 ${16 * ui}px system-ui, sans-serif`;
  ctx.fillStyle = '#e9dfc8';
  ctx.fillText(
    landed ? 'The lanterns are lit and the kettle is on.' : 'The harbour launch is already on its way.',
    W / 2, y + 92 * ui,
  );
  if (landed) {
    ctx.font = `800 ${92 * ui}px Georgia, serif`;
    ctx.fillStyle = '#ffb84d';
    ctx.shadowColor = 'rgba(255,160,40,0.7)';
    ctx.shadowBlur = 22;
    ctx.fillText(gradeFor(s), W / 2, y + 196 * ui);
    ctx.shadowBlur = 0;
  }
  const rows = [
    ['Rings threaded', `${Math.min(s.ring, RINGS.length)} of ${RINGS.length}`],
    ['Dead-centre rings', String(s.centreBonus)],
    ['Flight time', fmtTime(s.time)],
    ['Landing quality', landed ? `${Math.round(s.landingQuality * 100)}%` : '—'],
    ['Time bonus', `+${timeBonusFor(s)}`],
    ['Fuel remaining', `${Math.round(Math.max(0, Math.min(100, s.fuel ?? 100)))}%`],
    ['Final score', String(s.score + timeBonusFor(s))],
  ];
  ctx.font = `600 ${17 * ui}px system-ui, sans-serif`;
  rows.forEach(([label, value], i) => {
    const ry = y + (landed ? 232 : 160) * ui + i * 29 * ui;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(233,223,200,0.85)';
    ctx.fillText(label, x + 56 * ui, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = i === rows.length - 1 ? '#ffd98f' : '#ffffff';
    ctx.font = `700 ${17 * ui}px system-ui, sans-serif`;
    ctx.fillText(value, x + cardW - 56 * ui, ry);
    ctx.font = `600 ${17 * ui}px system-ui, sans-serif`;
  });
  ctx.textAlign = 'center';
  ctx.font = `700 ${17 * ui}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffd98f';
  const footY = y + cardH - 24 * ui;
  ctx.fillText(best > 0 ? `Best ${best}   ·   Press ENTER to fly again` : 'Press ENTER to fly again', W / 2, footY);
}

/**
 * Draw one full frame. `screen` is 'title' | 'play' | 'results'; the world
 * is always drawn behind the overlays so every screen shows the game itself.
 */
export function drawFrame(ctx, W, H, s, screen, best, time) {
  const c = makeCamera(s, W, H);
  drawSky(ctx, c, s, time);
  drawTerrain(ctx, c, s, time);
  drawRunway(ctx, c, time);
  drawObjects(ctx, c, s, time);
  drawClouds(ctx, c, time);
  drawRings(ctx, c, s, time);

  // Aeroplane shadow on the ground below.
  const groundY = Math.max(heightAt(s.x, s.z), SEA_LEVEL);
  const shadow = project(c, s.x + 14, groundY + 0.6, s.z - 6);
  if (shadow && s.y - groundY < 420) {
    const r = clamp(shadow.scale * 15, 4, 90);
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, r, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(20,30,26,${clamp(0.34 - (s.y - groundY) / 1400, 0.05, 0.34)})`;
    ctx.fill();
  }

  drawPlane(ctx, W, H, s, time);
  if (screen !== 'title') drawHUD(ctx, W, H, s, time);
  drawPanel(ctx, W, H, s, time);
  if (screen === 'title') drawTitle(ctx, W, H, best, time);
  if (screen === 'results') drawResults(ctx, W, H, s, best);
}
