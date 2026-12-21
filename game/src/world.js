// Lantern Runway — world model: terrain heightfield, the ring course, the
// runway, and the flight physics. Pure data and maths, no drawing, so the
// renderer and the screenshot staging share exactly the same world.
//
// Coordinates: x east, z north, y up, metres. Heading 0 is north (+z) and
// grows clockwise seen from above, like a compass. The coast runs roughly
// north-south with the sea to the west; fields and a river fill the middle;
// foothills rise in the east; the home runway sits in the north and the
// course lands southbound on it at dawn.

export const SEA_LEVEL = 0;
export const RING_RADIUS = 36;

// The course: six lantern rings, then the runway. Each ring's facing is
// derived from its neighbours so the hoop always faces the incoming pilot.
export const RINGS = [
  { x: -250, y: 250, z: -650 },
  { x: 300, y: 290, z: -150 },
  { x: 850, y: 350, z: 450 },
  { x: 1200, y: 430, z: 1100 },
  { x: 800, y: 370, z: 1850 },
  { x: 250, y: 200, z: 3350 },
];

// Runway: centre, half-length and half-width. Landing is southbound
// (heading pi): cross the north threshold and roll toward the south end.
export const RUNWAY = { x: 250, z: 2625, halfLength: 425, halfWidth: 24, elevation: 18 };

export const START = { x: -450, y: 235, z: -1550, heading: 0.12, speed: 52 };

function smoothstep(a, b, v) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Deterministic 0..1 hash of a pair of integers (scatter, field colours). */
export function hash2(a, b) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

/** x of the shoreline at a given z: a lazy S-curve down the west side. */
export function shoreX(z) {
  return -650 + 260 * Math.sin(z * 0.00045 + 0.8) + 120 * Math.sin(z * 0.0016);
}

/** x of the river centreline at a given z. */
export function riverX(z) {
  return 520 + 300 * Math.sin(z * 0.0007 + 1.2);
}

/**
 * Terrain height at (x, z). Negative is seabed. Hills roll up from the beach,
 * the river carves a valley, foothills climb in the east, and the ground is
 * ironed flat around the runway and the little harbour village.
 */
export function heightAt(x, z) {
  const inland = x - shoreX(z);
  let hills =
    26 +
    17 * Math.sin(x * 0.0016 + 1.7) * Math.cos(z * 0.0013 - 0.4) +
    9 * Math.sin(x * 0.0042 + z * 0.0031) +
    5 * Math.sin(x * 0.011 - z * 0.007);
  // Eastern foothills, ridged so the skyline reads as mountains.
  const rise = smoothstep(1250, 2300, x);
  hills += rise * (150 + 90 * Math.sin(z * 0.0011 + x * 0.0006) + 40 * Math.sin(z * 0.004));
  let h;
  if (inland < 0) {
    h = -4 + inland * 0.02; // seabed shelves away
  } else {
    h = 1.5 + hills * smoothstep(0, 380, inland);
  }
  // River valley, only where the land is low enough to hold one.
  const riverDist = Math.abs(x - riverX(z));
  if (h > 2 && riverDist < 90) {
    h = Math.min(h, 2.2 + 26 * smoothstep(26, 90, riverDist));
  }
  // Runway plateau: flat inside, feathered at the edges.
  const rdx = Math.abs(x - RUNWAY.x);
  const rdz = Math.abs(z - RUNWAY.z);
  const plateau = smoothstep(340, 150, Math.max(rdx - 60, rdz - RUNWAY.halfLength - 60));
  if (plateau > 0) h = h * (1 - plateau) + RUNWAY.elevation * plateau;
  // Harbour village terrace near the shore, south of the first ring.
  const vx = x + 330;
  const vz = z + 1050;
  const village = smoothstep(300, 120, Math.hypot(vx, vz));
  if (village > 0 && h > 0) h = h * (1 - village * 0.8) + 9 * village * 0.8;
  return h;
}

/** True when (x, z) is on the runway strip itself. */
export function onRunway(x, z) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth && Math.abs(z - RUNWAY.z) <= RUNWAY.halfLength;
}

/** A fresh flight state at the start of the course. */
export function freshFlight() {
  return {
    x: START.x, y: START.y, z: START.z,
    heading: START.heading, pitch: 0, bank: 0,
    speed: START.speed, throttle: 0.72,
    fuel: 100, fuelLow: false, fuelWarned: false, engineOut: false,
    ring: 0, score: 0, time: 0,
    sink: 0, stalled: false, gear: false,
    message: '', messageUntil: 0, flash: 0,
    outcome: null, // null | 'landed' | 'crashed'
    landingQuality: 0, centreBonus: 0,
  };
}

const MAX_BANK = 1.05; // radians, about 60 degrees
const MAX_PITCH = 0.52;

/**
 * Advance the flight by dt seconds. `input` carries roll/pitch axes in
 * -1..1 (positive pitch climbs), a throttle delta, and whether the pilot is
 * steering with the mouse (which sets target bank/pitch directly).
 * Returns an event string when something notable happens this step.
 */
export function stepFlight(s, dt, input) {
  if (s.outcome) return null;
  s.time += dt;

  // --- attitude -----------------------------------------------------------
  if (input.mouse) {
    s.bank += (input.mouseBank - s.bank) * Math.min(1, dt * 3.2);
    s.pitch += (input.mousePitch - s.pitch) * Math.min(1, dt * 2.6);
  } else {
    s.bank += input.roll * dt * 2.4;
    s.bank -= s.bank * dt * 1.15; // wings level themselves, gently
    s.pitch += input.pitch * dt * 0.85;
    s.pitch -= s.pitch * dt * 0.35;
  }
  s.bank = Math.max(-MAX_BANK, Math.min(MAX_BANK, s.bank));
  s.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, s.pitch));

  // --- throttle, fuel and speed ---------------------------------------------
  // Fuel is the discipline of the course: a cruise throttle finishes with
  // roughly a third of the tank, while holding full throttle burns the tank
  // dry before the runway, leaving only a glide. Burn grows faster than
  // throttle, so easing back on the straights genuinely buys range.
  s.throttle = Math.max(0, Math.min(1, s.throttle + input.throttle * dt * 0.55));
  const burnPerSecond = 0.09 + 0.2 * s.throttle + 0.22 * s.throttle * s.throttle;
  s.fuel = Math.max(0, (s.fuel ?? 100) - burnPerSecond * dt);
  s.fuelLow = s.fuel < 25;
  s.engineOut = s.fuel <= 0;
  if (s.fuelLow && !s.fuelWarned && !s.engineOut) {
    s.fuelWarned = true;
    s.message = 'Low fuel — ease the throttle and head for the runway';
    s.messageUntil = s.time + 3.4;
  }
  if (s.engineOut && s.message !== 'Engine out — glide her home') {
    s.message = 'Engine out — glide her home';
    s.messageUntil = s.time + 3.4;
  }
  const thrust = s.engineOut ? 0 : s.throttle * 26;
  const drag = 0.0042 * s.speed * s.speed + 2.2;
  const gravityAlongPath = -9.81 * Math.sin(s.pitch);
  s.speed += (thrust - drag + gravityAlongPath) * dt;
  s.speed = Math.max(14, Math.min(96, s.speed));

  // Stall: too slow and the nose drops until speed returns.
  s.stalled = s.speed < 30;
  if (s.stalled) s.pitch = Math.max(-0.34, s.pitch - dt * 0.7);

  // --- move -----------------------------------------------------------------
  const turnRate = (9.81 * Math.tan(s.bank)) / Math.max(24, s.speed);
  s.heading += turnRate * dt * (s.stalled ? 0.4 : 1);
  const cosP = Math.cos(s.pitch);
  s.x += Math.sin(s.heading) * cosP * s.speed * dt;
  s.z += Math.cos(s.heading) * cosP * s.speed * dt;
  s.sink = Math.sin(s.pitch) * s.speed;
  s.y += s.sink * dt;
  if (s.y > 900) { s.y = 900; s.pitch = Math.min(s.pitch, 0); }

  // Gear comes down by itself on final: last ring cleared, low and slow-ish.
  s.gear = s.ring >= RINGS.length && s.y < 320;

  // --- rings ----------------------------------------------------------------
  let event = null;
  if (s.ring < RINGS.length) {
    const r = RINGS[s.ring];
    const d = Math.hypot(s.x - r.x, s.y - r.y, s.z - r.z);
    if (d < RING_RADIUS) {
      const centred = d < 13;
      const points = centred ? 300 : 200;
      if (centred) s.centreBonus += 1;
      s.score += points;
      s.ring += 1;
      s.flash = 1;
      event = centred ? 'ring-centre' : 'ring';
      s.message = s.ring >= RINGS.length
        ? 'All rings clear — land southbound on the lantern runway'
        : `Ring ${s.ring} of ${RINGS.length}  ·  +${points}${centred ? '  ·  dead centre!' : ''}`;
      s.messageUntil = s.time + 3.4;
    }
  }

  // --- ground contact ---------------------------------------------------------
  const ground = heightAt(s.x, s.z);
  const floorY = Math.max(ground, SEA_LEVEL) + 2.2;
  if (s.y <= floorY) {
    const headingError = Math.abs(wrapAngle(s.heading - Math.PI));
    const gentle = s.sink > -7 && s.speed < 46 && Math.abs(s.bank) < 0.35;
    if (onRunway(s.x, s.z) && headingError < 0.4 && gentle) {
      s.y = RUNWAY.elevation + 2.2;
      s.outcome = 'landed';
      // Quality from touchdown softness, speed and centreline keeping.
      const centreline = 1 - Math.abs(s.x - RUNWAY.x) / RUNWAY.halfWidth;
      s.landingQuality = Math.max(0, Math.min(1,
        0.45 * centreline + 0.3 * (1 - Math.abs(s.sink) / 7) + 0.25 * (1 - s.speed / 46)));
      s.score += Math.round(400 + 600 * s.landingQuality);
      event = 'landed';
    } else {
      s.y = floorY;
      s.outcome = 'crashed';
      event = ground < SEA_LEVEL ? 'ditched' : 'crashed';
    }
  }
  if (s.flash > 0) s.flash = Math.max(0, s.flash - dt * 1.6);
  return event;
}

/** Wrap an angle to -pi..pi. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Compass heading in degrees, 0..359. */
export function headingDeg(s) {
  const d = (s.heading * 180) / Math.PI;
  return ((d % 360) + 360) % 360;
}

/** Where the pilot should go next: the live ring, or the runway threshold. */
export function nextTarget(s) {
  if (s.ring < RINGS.length) return RINGS[s.ring];
  return { x: RUNWAY.x, y: RUNWAY.elevation + 30, z: RUNWAY.z + RUNWAY.halfLength + 160 };
}

/** Final grade letter from score and time, for the results panel. */
export function gradeFor(s) {
  if (s.outcome !== 'landed') return '—';
  const timeBonus = Math.max(0, 240 - s.time) * 2;
  const total = s.score + timeBonus;
  if (total >= 2900) return 'S';
  if (total >= 2500) return 'A';
  if (total >= 2050) return 'B';
  return 'C';
}

export function timeBonusFor(s) {
  return s.outcome === 'landed' ? Math.round(Math.max(0, 240 - s.time) * 2) : 0;
}
