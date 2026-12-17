// Runs on the audio thread. 16 kHz mono, mu-law, 40 ms frames of 640 bytes.
const RATE = 16000, N = 640;
const enc = x => { let s = Math.max(-1, Math.min(1, x)) * 32635 | 0; const sign = s < 0 ? 128 : 0; if (sign) s = -s; s += 132; let e = 7; for (let m = 16384; !(s & m) && e > 0; m >>= 1) e--; return ~(sign | e << 4 | (s >> (e + 3)) & 15) & 255; };
const DEC = new Float32Array(256).map((_, i) => { const u = ~i & 255, e = u >> 4 & 7, v = ((((u & 15) << 3) + 132) << e) - 132; return (u & 128 ? -v : v) / 32768; });

registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.f = new Float32Array(N); this.n = 0; this.acc = 0; this.c = 0; this.pos = 0; this.hold = 0; this.prev = null; }
  process([input]) {
    const ch = input[0]; if (!ch) return true;
    const step = sampleRate / RATE;
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i]; this.c++; this.pos++;
      if (this.pos >= step) { this.pos -= step; this.f[this.n++] = this.acc / this.c; this.acc = this.c = 0; if (this.n === N) this.flush(); }
    }
    return true;
  }
  flush() {
    let e = 0; const out = new Uint8Array(N);
    for (let i = 0; i < N; i++) { e += this.f[i] ** 2; out[i] = enc(this.f[i]); }
    this.n = 0; const loud = Math.sqrt(e / N) > .006;
    if (loud) { if (!this.hold && this.prev) this.port.postMessage({ a: this.prev }); this.hold = 12; }
    if (this.hold) { this.hold--; this.port.postMessage({ a: out, loud, lvl: Math.sqrt(e / N) * 2 }); this.prev = null; } else this.prev = out;
  }
});

registerProcessor('player', class extends AudioWorkletProcessor {
  constructor() { super(); this.s = new Map(); this.t = 0;
    this.port.onmessage = ({ data: d }) => {
      if (d.clear) return this.s.clear();
      let s = this.s.get(d.slot); if (!s) this.s.set(d.slot, s = { q: new Float32Array(RATE), r: 0, w: 0, go: false, lvl: 0, idle: 0 });
      for (let i = 0; i < d.a.length; i++) s.q[s.w++ % RATE] = DEC[d.a[i]];
      if (s.w - s.r > RATE * .8) s.r = s.w - RATE * .2;
      s.idle = 0; if (s.w - s.r >= RATE * .14) s.go = true;
    }; }
  process(_, [out]) {
    const o = out[0], step = RATE / sampleRate;
    for (const s of this.s.values()) {
      // A short last word never fills the buffer, so play it once nothing more has come for a moment.
      if (!s.go) { s.idle += o.length; if (s.w > s.r + 2 && s.idle > sampleRate * .16) s.go = true; else { s.lvl *= .9; continue; } }
      for (let i = 0; i < o.length; i++) {
        const k = Math.floor(s.r); if (k + 1 >= s.w) { s.go = false; s.idle = 0; s.r = s.w; break; }
        const x = s.q[k % RATE], y = s.q[(k + 1) % RATE], v = x + (y - x) * (s.r - k);
        o[i] += v; s.lvl = Math.max(s.lvl * .9996, Math.abs(v)); s.r += step;
      }
    }
    for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i]);
    for (let c = 1; c < out.length; c++) out[c].set(o);
    if ((this.t += o.length) > sampleRate / 10) { this.t = 0; this.port.postMessage([...this.s].map(([k, s]) => [k, s.lvl])); }
    return true;
  }
});
