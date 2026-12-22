/* Redline Garage — the rev bench's sound, as an AudioWorklet.
   A small sketch of the app's idea: turn a crank, fire each cylinder at its
   own angle, let the pulse travel its own header, then colour it with a
   tailpipe and a muffler. Nothing here is a recording. */
const TAU = Math.PI * 2;
const DL = 8192; // delay line, samples (a power of two)

class Biquad {
  constructor() { this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = this.z1 = this.z2 = 0; }
  low(f, q) {
    const w = TAU * Math.min(f, sampleRate * 0.45) / sampleRate, c = Math.cos(w), a = Math.sin(w) / (2 * q), n = 1 / (1 + a);
    this.b1 = (1 - c) * n; this.b0 = this.b2 = this.b1 / 2; this.a1 = -2 * c * n; this.a2 = (1 - a) * n;
  }
  band(f, q) {
    const w = TAU * Math.min(f, sampleRate * 0.45) / sampleRate, c = Math.cos(w), a = Math.sin(w) / (2 * q), n = 1 / (1 + a);
    this.b0 = a * n; this.b1 = 0; this.b2 = -this.b0; this.a1 = -2 * c * n; this.a2 = (1 - a) * n;
  }
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

class Pipe {
  constructor() {
    this.header = new Float32Array(DL); this.tail = new Float32Array(DL);
    this.flow = 0; this.hlp = 0; this.tlp = 0; this.rad = 0; this.env = 0;
    this.muff = new Biquad(); this.muff2 = new Biquad(); this.body = new Biquad(); this.hiss = new Biquad();
  }
}

const read = (buf, w, d) => {
  const n = Math.max(1, Math.min(d, DL - 2)), i = Math.floor(n), f = n - i;
  return buf[(w - i) & (DL - 1)] * (1 - f) + buf[(w - i - 1) & (DL - 1)] * f;
};
const clip = (x) => (x > 3 ? 1 : x < -3 ? -1 : (x * (27 + x * x)) / (27 + 9 * x * x));
const rnd = () => Math.random() * 2 - 1;

class Rev extends AudioWorkletProcessor {
  constructor() {
    super();
    this.e = null; this.rpm = 0; this.rpmTo = 0; this.thr = 0; this.thrTo = 0; this.cut = false;
    this.exh = 1; this.gain = 0; this.gainTo = 0; this.crank = 0; this.w = 0; this.walk = 0;
    this.overrun = 0; this.popWait = 0; this.voices = []; this.pipes = [new Pipe(), new Pipe()];
    this.dcx = [0, 0]; this.dcy = [0, 0]; this.lim = 1;
    this.port.onmessage = ({ data }) => {
      if (data.engine) { this.e = data.engine; this.voices.length = 0; this.crank = 0; }
      if ('rpm' in data) this.rpmTo = data.rpm;
      if ('thr' in data) this.thrTo = data.thr;
      if ('cut' in data) this.cut = data.cut;
      if ('exh' in data) this.exh = data.exh;
      if ('gain' in data) this.gainTo = data.gain;
    };
  }

  fire(i, rpm) {
    const e = this.e, x = Math.min(1, rpm / e.red), low = Math.max(0, 1 - x / 0.38);
    const rough = low * e.lope * (1 - this.thr);
    const load = this.cut ? 0 : 0.3 + 0.7 * this.thr;
    const burn = rnd() + rnd() + rnd();
    let amp = this.cut ? 0.06 : (1 + (e.str[i] - 1) * (1 + 6 * rough)) * load;
    amp *= Math.max(0.15, Math.min(1.7, 1 + (0.07 + 0.33 * rough) * burn + 1.4 * rough * this.walk));
    // a bridge-ported rotary fouls some of its own charges at idle
    if (e.rotary && Math.random() < 0.3 * rough) amp *= 0.15;
    const ms = e.head[i] + (e.bank[i] ? e.bankMs : 0);
    const rise = (0.085 + 0.2 * (1 - load)) / e.sharp;
    const fall = (0.45 + 0.95 * Math.sqrt(e.litres / e.str.length)) * (1 - 0.35 * x) * (1 + 0.85 * low * low) / Math.sqrt(e.sharp);
    const push = 0.85 * (e.rotary ? 45000 : 30000) / Math.max(rpm, 200);
    const k = sampleRate / 1000;
    this.voices.push({
      t: -ms * k, bank: e.bank[i], amp, push: amp * (e.rotary ? 0.13 : 0.36), pushLen: Math.max(4, push * k),
      kr: Math.exp(-1 / Math.max(0.3, rise * k)), kb: Math.exp(-1 / (fall * k)), rem: 1, env: 1,
      air: amp * e.rasp * (0.16 + 0.15 * load + 0.2 * rough), n: 0, len: Math.max(push * k, 7 * fall * k),
    });
    // lift off the gas and unburnt fuel lights in the pipe
    const pops = e.pops * (0.4 + 0.6 * this.exh);
    const window = 0.35 + 2 * pops;
    if (this.popWait <= 0 && !this.cut && this.overrun > 0.03 && this.overrun < window && rpm > 1900) {
      const perSecond = pops * (9 + 34 * pops) * (1 - this.overrun / window);
      if (Math.random() * (rpm / 60) * (360 / e.cycle) * e.str.length < perSecond) this.pop(e.bank[i], 0.5 + 0.5 * pops);
    } else if (this.cut && this.popWait <= 0 && Math.random() < 0.12 * this.exh) this.pop(e.bank[i], 0.55);
  }

  pop(bank, a) {
    this.popWait = 0.016 + 0.02 * Math.random();
    const k = sampleRate / 1000;
    this.voices.push({ pop: true, t: -(2 + 3 * Math.random()) * k, bank, amp: a * (0.5 + 0.5 * Math.random()), kb: Math.exp(-1 / ((3 + 5 * Math.random()) * k)), env: 1, n: 0, w: TAU * (90 + 70 * Math.random()) / sampleRate, len: 45 * k });
  }

  process(_, [out]) {
    const L = out[0], R = out[1] || out[0], e = this.e, n = L.length, sr = sampleRate;
    if (!e) return true;
    const dt = n / sr, x = Math.min(1, this.rpm / e.red), two = e.bank.includes(1), exh = this.exh;
    this.thr += (this.thrTo - this.thr) * 0.2;
    this.walk += (rnd() - this.walk) * 0.03;
    this.popWait -= dt;
    this.overrun = this.thrTo < 0.05 && this.rpm > e.idle * 1.5 ? this.overrun + dt : 0;
    const primary = 1000 / e.ring, open = 1200 * Math.pow(5.2, exh * 0.5) * (0.83 + 0.32 * this.thr);
    this.pipes.forEach((p, b) => {
      p.muff.low(open * (b ? 1.04 : 1), 0.62); p.muff2.low(open * 2.2, 0.6);
      p.body.band(e.body * (b ? 1.1 : 1), 1.4); p.hiss.band(primary * (1.6 + exh * 0.5 + x), 0.85);
    });
    const tailD = (2 * e.pipe / (437 + 50 * x)) * sr, headD = e.ring * 0.001 * sr;
    const drive = 1 + 0.38 * exh + 0.35 * this.thr, stage2 = Math.max(0, 1 - exh), level = (0.44 + 0.26 * exh) * (two ? 1.3 : 1);
    const tailK = 1 - Math.exp(-TAU * (1500 + 1500 * exh) / sr), headK = 1 - Math.exp(-TAU * 2600 / sr);
    const flowK = 1 - Math.exp(-TAU * 45 / sr), radK = 1 - Math.exp(-TAU * 0.62 * primary / sr);
    const pan = two ? 0.5 + 0.5 * e.width : 0.5, dc = Math.exp(-TAU * 22 / sr), envK = Math.exp(-1 / (0.0018 * sr));
    const side = [0, 0], popSide = [0, 0], wet = [0, 0];

    for (let s = 0; s < n; s++) {
      this.rpm += (this.rpmTo - this.rpm) * 0.0015;
      this.gain += (this.gainTo - this.gain) * 0.0006;
      const step = this.rpm * 6 / sr;
      if (step > 0) {
        for (let i = 0; i < e.ang.length; i++) {
          let d = e.ang[i] - this.crank;
          if (d < 0) d += e.cycle;
          if (d < step) this.fire(i, this.rpm);
        }
        this.crank = (this.crank + step) % e.cycle;
      }

      side[0] = side[1] = popSide[0] = popSide[1] = 0;
      for (let k = this.voices.length - 1; k >= 0; k--) {
        const v = this.voices[k];
        if (++v.t < 0) continue;
        v.env *= v.kb;
        v.n += (rnd() - v.n) * 0.45;
        const b = two ? v.bank : 0;
        if (v.pop) popSide[b] += v.amp * v.env * (v.n * 2.2 + 0.7 * Math.sin(v.w * v.t));
        else {
          v.rem *= v.kr;
          let y = v.amp * (1 - v.rem) * v.env + v.air * v.env * v.n * 2;
          const ph = v.t / v.pushLen;
          if (ph < 1) { const q = 4 * ph * (1 - ph); y += v.push * q * q; }
          side[b] += y;
        }
        if (v.t > v.len) this.voices.splice(k, 1);
      }

      for (let b = 0; b < (two ? 2 : 1); b++) {
        const p = this.pipes[b];
        let h = side[b];
        p.flow += (h - p.flow) * flowK; h -= p.flow; h /= 1 + 0.42 * Math.abs(h);
        p.hlp += (read(p.header, this.w, headD * (b ? 1.07 : 1)) - p.hlp) * headK;
        h += 0.24 * p.hlp; p.header[this.w] = h;
        p.tlp += (read(p.tail, this.w, tailD * (b ? 1.05 : 1)) - p.tlp) * tailK;
        let y = h - (0.3 + 0.09 * exh) * p.tlp; p.tail[this.w] = y;
        p.rad += (y - p.rad) * radK;
        const edge = y - p.rad;
        p.env = Math.max(Math.abs(edge), p.env * envK);
        y = 0.78 * y + 0.49 * edge + p.hiss.run(rnd() * p.env) * e.rasp * (0.4 + 0.25 * exh) * (0.5 + 0.6 * this.thr);
        let m = p.muff.run(y);
        const m2 = p.muff2.run(m);
        m += (m2 - m) * stage2 + (0.86 - 0.14 * exh) * p.body.run(y);
        wet[b] = clip(m * drive * 0.8) / (0.8 * drive) * level + popSide[b] * (0.1 + 0.16 * exh);
      }
      if (!two) wet[1] = wet[0];
      this.w = (this.w + 1) & (DL - 1);

      const o = [wet[0] * pan + wet[1] * (1 - pan), wet[1] * pan + wet[0] * (1 - pan)];
      const g = e.loud * 2.2 * this.gain;
      let peak = 0;
      for (let c = 0; c < 2; c++) {
        const v = o[c] * g, y = v - this.dcx[c] + dc * this.dcy[c];
        this.dcx[c] = v; this.dcy[c] = y; o[c] = y; peak = Math.max(peak, Math.abs(y));
      }
      this.lim = Math.min(this.lim + 0.00002, peak > 0.8 ? 0.8 / peak : 1);
      L[s] = clip(o[0] * this.lim); R[s] = clip(o[1] * this.lim);
    }
    return true;
  }
}
registerProcessor('redline-rev', Rev);
