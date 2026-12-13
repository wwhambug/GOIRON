/**
 * 절차생성 WebAudio 사운드 — 오디오 파일 없이 AudioContext로만 만든다.
 *
 *  - 사포/칫솔 긁는 소리 (sandScrub)
 *  - 렌치 라쳇·볼트 딸깍 (ratchet)
 *  - 그라인더 회전음 + 스파크 지지직 (grinderStart/grinderLevel/grinderStop, sparkFizz)
 *  - 부품 분리 금속 파열음 (metalSnap)
 *  - 바닥 낙하 쿵 (thud)
 *  - 줍기/수레 적재 (pickup, cartLoad)
 *  - 저울 판매 땡! (scaleDing)
 *  - 콘크리트/자갈 발걸음 (footstep)
 *  - 해질녘 폐차장 앰비언스(바람) (unlock 시 자동)
 *
 * 브라우저 정책상 AudioContext는 첫 유저 제스처에서만 열린다 → unlock().
 * 그 전이나 음소거 상태에서는 모든 메서드가 조용히 무시된다(no-op).
 * Three/DOM 없이 import 가능: 생성자에서 AudioContext를 만들지 않는다.
 */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 유저 제스처 없이 호출돼도 절대 던지지 않는 얇은 AudioParam 래퍼. */
function ramp(param, value, at) {
  try {
    if (typeof param.setValueAtTime === 'function') param.setValueAtTime(value, at);
    else param.value = value;
  } catch {
    /* noop */
  }
}

export class SoundEngine {
  /**
   * @param {{ volume?: number, muted?: boolean }} options
   */
  constructor({ volume = 0.6, muted = false } = {}) {
    this.volume = clamp(volume, 0, 1);
    this.muted = Boolean(muted);
    this.ctx = null;
    this.master = null;
    this.unlocked = false;
    this.grinder = null;
    this._noiseBuf = null;
    this._lastScrub = 0;
    this._lastRatchet = 0;
    this._lastStep = 0;
    this._lastSpark = 0;
    this._ambience = null;
    this._disposed = false;
    this.lastError = null;
  }

  /** 이 환경에서 WebAudio를 쓸 수 있는가 (Node 테스트에선 false). */
  get available() {
    if (typeof window === 'undefined') return false;
    return typeof (window.AudioContext || window.webkitAudioContext) === 'function';
  }

  get ready() {
    return this.unlocked && Boolean(this.ctx) && !this._disposed;
  }

  /** 첫 유저 제스처(시작 클릭 등)에서 호출. 여러 번 불러도 안전하다. */
  unlock() {
    if (this._disposed) return false;
    if (this.unlocked && this.ctx) {
      try {
        if (this.ctx.state === 'suspended') this.ctx.resume?.();
      } catch {
        /* noop */
      }
      return true;
    }
    if (!this.available) return false;
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctor();
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      const comp = ctx.createDynamicsCompressor?.();
      if (comp) {
        try {
          comp.threshold.value = -18;
          comp.knee.value = 24;
          comp.ratio.value = 6;
          comp.attack.value = 0.003;
          comp.release.value = 0.25;
        } catch {
          /* noop */
        }
        this.master.connect(comp);
        comp.connect(ctx.destination);
      } else {
        this.master.connect(ctx.destination);
      }
      this.unlocked = true;
      this._startAmbience();
      try {
        if (ctx.state === 'suspended') ctx.resume?.();
      } catch {
        /* noop */
      }
      return true;
    } catch (err) {
      this.lastError = err;
      this.ctx = null;
      this.master = null;
      this.unlocked = false;
      return false;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master) {
      const target = this.muted ? 0 : this.volume;
      try {
        this.master.gain.setTargetAtTime?.(target, this.ctx.currentTime, 0.02);
        if (typeof this.master.gain.setTargetAtTime !== 'function') this.master.gain.value = target;
      } catch {
        this.master.gain.value = target;
      }
    }
    if (this.muted) this.grinderStop();
    return this.muted;
  }

  toggleMuted() {
    return this.setMuted(!this.muted);
  }

  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.master && !this.muted) {
      try {
        this.master.gain.value = this.volume;
      } catch {
        /* noop */
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* 내부 빌딩 블록                                                      */
  /* ------------------------------------------------------------------ */

  _ok() {
    return this.ready && !this.muted;
  }

  _noise() {
    const ctx = this.ctx;
    if (this._noiseBuf) return this._noiseBuf;
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    this._noiseBuf = buf;
    return buf;
  }

  _noiseBurst({ duration = 0.12, gain = 0.08, type = 'bandpass', freq = 1800, q = 0.9, highpass = 0, lowpass = 0, when = 0 }) {
    if (!this._ok()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this._noise();
    src.loop = true;
    const g = ctx.createGain();
    let head = src;
    if (highpass > 0) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = highpass;
      head.connect(hp);
      head = hp;
    }
    if (type !== 'none') {
      const bp = ctx.createBiquadFilter();
      bp.type = type;
      bp.frequency.value = freq;
      bp.Q.value = q;
      head.connect(bp);
      head = bp;
    }
    if (lowpass > 0) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpass;
      head.connect(lp);
      head = lp;
    }
    head.connect(g);
    g.connect(this.master);
    ramp(g.gain, 0.0001, t);
    g.gain.exponentialRampToValueAtTime?.(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime?.(0.0001, t + duration);
    try {
      src.start(t, Math.random() * 1.5);
      src.stop(t + duration + 0.03);
    } catch {
      /* noop */
    }
  }

  _tone(freq, {
    type = 'sine', duration = 0.16, gain = 0.08, attack = 0.005,
    slideTo = null, when = 0, detune = 0,
  } = {}) {
    if (!this._ok()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    try {
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;
    } catch {
      /* noop */
    }
    osc.connect(g);
    g.connect(this.master);
    ramp(g.gain, 0.0001, t);
    g.gain.exponentialRampToValueAtTime?.(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime?.(0.0001, t + Math.max(attack + 0.01, duration));
    if (slideTo) {
      try {
        osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t + duration);
      } catch {
        /* noop */
      }
    }
    try {
      osc.start(t);
      osc.stop(t + duration + 0.05);
    } catch {
      /* noop */
    }
  }

  _startAmbience() {
    if (!this.ready || this._ambience) return;
    try {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this._noise();
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      lp.Q.value = 0.4;
      const g = ctx.createGain();
      g.gain.value = 0.028;
      src.connect(lp);
      lp.connect(g);
      g.connect(this.master);
      src.start();
      // 낮게 깔리는 발전기 드론
      const drone = ctx.createOscillator();
      const dg = ctx.createGain();
      drone.type = 'sine';
      drone.frequency.value = 46;
      dg.gain.value = 0.012;
      drone.connect(dg);
      dg.connect(this.master);
      drone.start();
      this._ambience = { src, g, drone, dg };
    } catch {
      this._ambience = null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* 작업 효과음                                                         */
  /* ------------------------------------------------------------------ */

  /** 사포/칫솔 문지르기. 빠르게 연속 호출돼도 20ms 간격으로 제한. */
  sandScrub(intensity = 1) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastScrub < 0.022) return;
    this._lastScrub = now;
    const amt = clamp(intensity, 0, 1.5);
    this._noiseBurst({
      duration: 0.09 + amt * 0.05,
      gain: 0.028 + amt * 0.045,
      type: 'bandpass',
      freq: 1500 + Math.random() * 2200,
      q: 0.7,
      highpass: 500,
    });
  }

  /** 그라인더 절단 스파크 지지직. */
  sparkFizz() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastSpark < 0.09) return;
    this._lastSpark = now;
    this._noiseBurst({ duration: 0.07, gain: 0.02, type: 'highpass', freq: 0, highpass: 4200 });
  }

  /** 렌치 라쳇 — 짧은 딸깍 두 번. */
  ratchet() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastRatchet < 0.06) return;
    this._lastRatchet = now;
    this._tone(2200 + Math.random() * 500, { type: 'square', duration: 0.035, gain: 0.035 });
    this._noiseBurst({ duration: 0.04, gain: 0.03, type: 'bandpass', freq: 3200, q: 1.4 });
    this._tone(1500, { type: 'triangle', duration: 0.05, gain: 0.02, when: 0.055 });
  }

  grinderStart() {
    if (!this._ok() || this.grinder) return;
    try {
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.value = 118;
      const noise = ctx.createBufferSource();
      noise.buffer = this._noise();
      noise.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1900;
      bp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = 31;
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain);
      lfoGain.connect(bp.frequency);
      saw.connect(g);
      noise.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.08);
      saw.start(t);
      noise.start(t, Math.random());
      lfo.start(t);
      this.grinder = { saw, noise, lfo, g, bp };
    } catch {
      this.grinder = null;
    }
  }

  grinderLevel(level = 1) {
    if (!this.grinder) return;
    try {
      const target = clamp(level, 0, 1.4) * 0.05;
      this.grinder.g.gain.setTargetAtTime?.(target, this.ctx.currentTime, 0.05);
    } catch {
      /* noop */
    }
  }

  grinderStop() {
    const node = this.grinder;
    if (!node) return;
    this.grinder = null;
    try {
      const t = this.ctx.currentTime;
      node.g.gain.cancelScheduledValues?.(t);
      node.g.gain.setTargetAtTime?.(0.0001, t, 0.03);
      node.saw.stop(t + 0.2);
      node.noise.stop(t + 0.2);
      node.lfo.stop(t + 0.2);
    } catch {
      /* noop */
    }
  }

  /** 당기기/버티기 중 삐걱대는 금속·고무 마찰음. */
  creak() {
    if (!this._ok()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    try {
      osc.type = 'sawtooth';
      osc.frequency.value = 78 + Math.random() * 30;
      filter.type = 'bandpass';
      filter.frequency.value = 320 + Math.random() * 260;
      filter.Q.value = 5;
    } catch {
      /* noop */
    }
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    ramp(g.gain, 0.0001, t);
    g.gain.exponentialRampToValueAtTime?.(0.022, t + 0.06);
    g.gain.exponentialRampToValueAtTime?.(0.0001, t + 0.3);
    try {
      osc.frequency.linearRampToValueAtTime?.(128 + Math.random() * 40, t + 0.3);
      osc.start(t);
      osc.stop(t + 0.34);
    } catch {
      /* noop */
    }
    this._noiseBurst({ duration: 0.12, gain: 0.012, type: 'bandpass', freq: 900, q: 2.2 });
  }

  /** 부품이 뜯겨 나갈 때 금속 파열음 + 무게에 비례한 쿵. */
  metalSnap(weightKg = 10) {
    if (!this._ok()) return;
    const heavy = clamp(weightKg / 120, 0, 1);
    for (const [f, d, g] of [[540, 0.22, 0.07], [880, 0.18, 0.05], [1340, 0.12, 0.035]]) {
      this._tone(f * (0.94 + Math.random() * 0.1), {
        type: 'triangle', duration: d + heavy * 0.12, gain: g + heavy * 0.02,
      });
    }
    this._noiseBurst({ duration: 0.16, gain: 0.06 + heavy * 0.05, type: 'bandpass', freq: 2600, q: 0.8, highpass: 600 });
    this.thud(weightKg);
  }

  /** 바닥 낙하 쿵. weightKg가 클수록 낮고 묵직하게. */
  thud(weightKg = 6) {
    if (!this._ok()) return;
    const size = clamp(weightKg / 160, 0, 1);
    this._tone(120 - size * 58, {
      type: 'sine', duration: 0.16 + size * 0.22, gain: 0.06 + size * 0.1, attack: 0.004, slideTo: 42,
    });
    this._noiseBurst({ duration: 0.09, gain: 0.03 + size * 0.05, type: 'lowpass', freq: 400, q: 0.5 });
  }

  pickup() {
    if (!this._ok()) return;
    this._tone(660, { type: 'triangle', duration: 0.07, gain: 0.035 });
    this._noiseBurst({ duration: 0.05, gain: 0.025, type: 'bandpass', freq: 3800, q: 1.2 });
  }

  cartLoad() {
    if (!this._ok()) return;
    this._tone(180, { type: 'sine', duration: 0.13, gain: 0.06, slideTo: 70 });
    this._noiseBurst({ duration: 0.11, gain: 0.045, type: 'lowpass', freq: 700, q: 0.6 });
    this._noiseBurst({ duration: 0.06, gain: 0.03, type: 'bandpass', freq: 1500, q: 1.1, when: 0.04 });
  }

  /** 저울 판매 "땡!" — 종소리 두 번. */
  scaleDing() {
    if (!this._ok()) return;
    this._tone(1046, { type: 'sine', duration: 0.5, gain: 0.075, attack: 0.004 });
    this._tone(1568, { type: 'sine', duration: 0.55, gain: 0.06, attack: 0.004, when: 0.14 });
    this._tone(2093, { type: 'sine', duration: 0.4, gain: 0.03, attack: 0.004, when: 0.14 });
    this._noiseBurst({ duration: 0.05, gain: 0.02, type: 'highpass', freq: 0, highpass: 5000 });
  }

  /** 발걸음. surface: 'concrete' | 'dirt'. */
  footstep(surface = 'dirt', intensity = 1) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    if (now - this._lastStep < 0.16) return;
    this._lastStep = now;
    const amt = clamp(intensity, 0.3, 1.2);
    if (surface === 'concrete') {
      this._tone(150, { type: 'sine', duration: 0.07, gain: 0.035 * amt, slideTo: 62 });
      this._noiseBurst({ duration: 0.055, gain: 0.026 * amt, type: 'bandpass', freq: 2600, q: 1.1 });
    } else {
      this._tone(110, { type: 'sine', duration: 0.09, gain: 0.032 * amt, slideTo: 50 });
      this._noiseBurst({ duration: 0.09, gain: 0.03 * amt, type: 'bandpass', freq: 1150, q: 0.6 });
    }
  }

  uiClick() {
    if (!this._ok()) return;
    this._tone(880, { type: 'square', duration: 0.035, gain: 0.025 });
  }

  dispose() {
    this._disposed = true;
    this.grinderStop();
    try {
      if (this._ambience) {
        this._ambience.src.stop?.();
        this._ambience.drone.stop?.();
        this._ambience = null;
      }
      this.ctx?.close?.();
    } catch {
      /* noop */
    }
    this.ctx = null;
    this.master = null;
    this.unlocked = false;
  }
}

export function createSoundEngine(options) {
  return new SoundEngine(options);
}
