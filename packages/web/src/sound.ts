import { PieceId } from '@crown-and-clash/engine';

let soundOn = true;
let audioCtx: AudioContext | null = null;

export function setSoundEnabled(on: boolean): void {
  soundOn = on;
}

export function isSoundEnabled(): boolean {
  return soundOn;
}

function ac(): AudioContext | null {
  if (!soundOn) return null;
  if (!audioCtx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (C) audioCtx = new C();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(
  freq: number,
  dur: number,
  type: OscillatorType = 'triangle',
  vol = 0.12,
  delay = 0,
  slide: number | null = null
): void {
  const ctx = ac();
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noiseBurst(dur: number, filterFreq = 800, vol = 0.12, delay = 0, q = 1.2): void {
  const ctx = ac();
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const flt = ctx.createBiquadFilter();
  flt.type = 'bandpass';
  flt.frequency.setValueAtTime(filterFreq, t);
  flt.Q.setValueAtTime(q, t);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(flt);
  flt.connect(g);
  g.connect(ctx.destination);
  src.start(t);
  src.stop(t + dur + 0.02);
}

export const SFX = {
  tap: () => tone(480, 0.05, 'sine', 0.08, 0, 560),
  move: () => tone(240, 0.08, 'triangle', 0.12, 0, 170),
  charge: () => {
    tone(210, 0.36, 'sawtooth', 0.10, 0, 460);
    noiseBurst(0.28, 1300, 0.10, 0.05, 1.4);
  },
  gong: () => {
    tone(110, 0.55, 'triangle', 0.16, 0, 92);
    tone(165, 0.45, 'sawtooth', 0.06, 0, 148);
    noiseBurst(0.22, 1200, 0.06, 0, 0.8);
  },
  block: () => {
    tone(820, 0.09, 'square', 0.08, 0, 480);
    noiseBurst(0.08, 2600, 0.11, 0, 2.0);
  },
  attackFor(pid: PieceId) {
    if (pid === 'D') {
      tone(95, 0.45, 'sawtooth', 0.13, 0, 58);
      noiseBurst(0.55, 480, 0.18, 0.04, 0.9);
      noiseBurst(0.40, 1100, 0.10, 0.10, 1.4);
    } else if (pid === 'N') {
      [0, 0.09, 0.18, 0.27].forEach(d => tone(155, 0.06, 'triangle', 0.12, d, 90));
      tone(340, 0.16, 'sawtooth', 0.10, 0.34, 140);
      noiseBurst(0.14, 1800, 0.14, 0.34, 1.5);
    } else if (pid === 'A') {
      [0, 0.11, 0.22].forEach(d => {
        tone(280, 0.08, 'triangle', 0.10, d, 680);
        noiseBurst(0.11, 3200, 0.09, d + 0.03, 3.0);
      });
    } else if (pid === 'P') {
      tone(130, 0.14, 'square', 0.10, 0, 85);
      noiseBurst(0.24, 900, 0.14, 0.12, 1.1);
      tone(520, 0.22, 'sawtooth', 0.09, 0.18, 180);
    } else if (pid === 'F') {
      [0, 0.12, 0.25].forEach((d, i) => {
        tone(740 + i * 160, 0.09, 'triangle', 0.09, d, 1180 + i * 180);
        noiseBurst(0.08, 2800, 0.08, d, 2.2);
      });
    } else {
      tone(261.6, 0.22, 'sawtooth', 0.08, 0);
      tone(392.0, 0.26, 'sawtooth', 0.08, 0.07);
      noiseBurst(0.32, 700, 0.18, 0.20, 0.7);
      tone(120, 0.30, 'triangle', 0.16, 0.20, 48);
    }
  },
  win: () => [523, 659, 784].forEach((f, i) => tone(f, 0.18, 'triangle', 0.11, i * 0.06)),
  upset: () => [440, 554, 659, 880].forEach((f, i) => tone(f, 0.20, 'triangle', 0.12, i * 0.055)),
  lose: () => [330, 260, 196].forEach((f, i) => tone(f, 0.18, 'sawtooth', 0.07, i * 0.07)),
  victory: () => [523, 659, 784, 659, 784, 1046].forEach((f, i) => tone(f, i === 5 ? 0.45 : 0.15, 'triangle', 0.12, i * 0.1)),
  tick: () => tone(920, 0.035, 'square', 0.05, 0, 740),
  clockStrike: () => {
    [0, 0.35, 0.72].forEach((d, i) => {
      tone(110 - i * 8, 0.65, 'triangle', 0.18, d, 82);
      tone(220 - i * 12, 0.50, 'sawtooth', 0.07, d, 165);
    });
    noiseBurst(0.45, 620, 0.20, 0.95, 0.8);
    tone(85, 0.40, 'sawtooth', 0.16, 0.95, 36);
  }
};
