// Lantern Runway — sound, all synthesised with WebAudio: a puttering engine
// whose note follows the throttle, wind that rises with speed, a chime for
// each lantern ring, and a soft thud or splash at the end. Nothing is
// loaded; the context starts on the first key press or click, as browsers
// require, and M mutes everything.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  /** Create the graph on first use (must follow a user gesture). */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a low-pass, plus a putter LFO.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'square';
    this.oscA.connect(this.engineFilter);
    this.oscB.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.oscA.start();
    this.oscB.start();

    // Wind: looped filtered noise.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28; // brown-ish, softer than white
      data[i] = last * 2.4;
    }
    this.windSource = ctx.createBufferSource();
    this.windSource.buffer = buffer;
    this.windSource.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSource.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windSource.start();
  }

  /** Per-frame update from the flight state. */
  update(s, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 0.35 + s.throttle * 0.85 : 0;
    const base = 52 + rpm * 74;
    this.oscA.frequency.setTargetAtTime(base, t, 0.08);
    this.oscB.frequency.setTargetAtTime(base * 0.5 + 1.5, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + rpm * 720, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.055 + s.throttle * 0.05 : 0, t, 0.15);
    const wind = flying ? Math.max(0, (s.speed - 26) / 70) : 0;
    this.windGain.gain.setTargetAtTime(wind * 0.16, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(520 + s.speed * 9, t, 0.2);
  }

  tone(freq, at, dur, gain, type = 'sine') {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  /** Ring chime; a brighter arpeggio for a dead-centre pass. */
  ring(centred) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const notes = centred ? [880, 1174.7, 1568] : [880, 1318.5];
    notes.forEach((f, i) => this.tone(f, t + i * 0.09, 0.55, 0.16, 'triangle'));
  }

  /** Touchdown: a soft two-note settle. Crash: a low thud. */
  end(landed) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (landed) {
      this.tone(659.3, t, 0.5, 0.14, 'triangle');
      this.tone(987.8, t + 0.16, 0.8, 0.14, 'triangle');
    } else {
      this.tone(72, t, 0.7, 0.3, 'sine');
      this.tone(48, t + 0.05, 0.9, 0.26, 'sine');
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }
}
