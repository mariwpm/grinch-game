/* eslint-disable no-console */
/**
 * Генерирует все звуковые эффекты и фоновую музыку игры в WAV (16 бит, моно, 22050 Гц).
 * Запуск:  npm run sounds
 * Результат: client/assets/sounds/*.wav
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RATE = 22050;
const OUT_DIR = path.join(__dirname, '..', 'client', 'assets', 'sounds');

const TAU = Math.PI * 2;

function writeWav(fileName, samples) {
  const n = samples.length;
  const buffer = Buffer.alloc(44 + n * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + n * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(RATE, 24);
  buffer.writeUInt32LE(RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    let v = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  fs.writeFileSync(path.join(OUT_DIR, fileName), buffer);
  console.log(`  ${fileName.padEnd(18)} ${(buffer.length / 1024).toFixed(1)} КБ, ${(n / RATE).toFixed(2)} с`);
}

function make(duration, fn) {
  const n = Math.floor(duration * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / RATE, i, duration);
  return out;
}

function decay(t, k) {
  return Math.exp(-t * k);
}

function attack(t, a) {
  return t < a ? t / a : 1;
}

/** Мягкий «колокольчик»: основной тон + гармоники. */
function bell(t, freq, gain) {
  const env = attack(t, 0.004) * Math.exp(-t * 6.5);
  return (
    gain *
    env *
    (Math.sin(TAU * freq * t) + 0.32 * Math.sin(TAU * freq * 2 * t) + 0.12 * Math.sin(TAU * freq * 3.01 * t))
  );
}

/** Добавляет ноту в буфер с задержкой start и длительностью dur. */
function addNote(buf, start, dur, fn) {
  const s0 = Math.floor(start * RATE);
  const n = Math.min(buf.length - s0, Math.floor(dur * RATE));
  for (let i = 0; i < n; i++) {
    buf[s0 + i] += fn(i / RATE, dur);
  }
}

function normalize(buf, peak) {
  let max = 0;
  for (let i = 0; i < buf.length; i++) max = Math.max(max, Math.abs(buf[i]));
  if (max > 0) {
    const k = peak / max;
    for (let i = 0; i < buf.length; i++) buf[i] *= k;
  }
  return buf;
}

function fadeEdges(buf, seconds) {
  const n = Math.floor(seconds * RATE);
  for (let i = 0; i < n && i < buf.length; i++) {
    const k = i / n;
    buf[i] *= k;
    buf[buf.length - 1 - i] *= k;
  }
  return buf;
}

function generate() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // --- click: короткий щелчок интерфейса ---
  writeWav(
    'click.wav',
    make(0.06, (t) => {
      const f = 1150 - t * 4000;
      return 0.4 * attack(t, 0.002) * decay(t, 60) * Math.sin(TAU * f * t);
    })
  );

  // --- tick: тик обратного отсчёта ---
  writeWav(
    'tick.wav',
    make(0.09, (t) => 0.42 * attack(t, 0.002) * decay(t, 34) * Math.sin(TAU * 720 * t))
  );

  // --- go: старт уровня ---
  writeWav(
    'go.wav',
    make(0.42, (t) => {
      const env = attack(t, 0.005) * decay(t, 7);
      return (
        0.36 *
        env *
        (Math.sin(TAU * 659.25 * t) + 0.7 * Math.sin(TAU * 880 * t) + 0.5 * Math.sin(TAU * 1318.5 * t))
      );
    })
  );

  // --- pickup: обычный подарок ---
  writeWav(
    'pickup.wav',
    make(0.16, (t) => {
      const f = 520 + 2600 * Math.min(1, t / 0.12);
      const env = attack(t, 0.004) * decay(t, 20);
      return 0.45 * env * (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 2 * t));
    })
  );

  // --- gold: золотой подарок ---
  {
    const buf = new Float32Array(Math.floor(0.5 * RATE));
    [783.99, 987.77, 1318.51].forEach((f, i) => addNote(buf, i * 0.075, 0.36, (t) => bell(t, f, 0.42)));
    writeWav('gold.wav', normalize(fadeEdges(buf, 0.02), 0.85));
  }

  // --- rare: редкий подарок ---
  {
    const buf = new Float32Array(Math.floor(0.62 * RATE));
    [659.25, 783.99, 987.77, 1318.51, 1567.98, 1975.53].forEach((f, i) =>
      addNote(buf, i * 0.058, 0.4, (t) => bell(t, f, 0.4))
    );
    writeWav('rare.wav', normalize(fadeEdges(buf, 0.03), 0.9));
  }

  // --- deliver: сдача подарков в тайник ---
  {
    const buf = new Float32Array(Math.floor(0.42 * RATE));
    addNote(buf, 0, 0.24, (t) => bell(t, 523.25, 0.5));
    addNote(buf, 0.1, 0.3, (t) => bell(t, 783.99, 0.5));
    addNote(buf, 0.2, 0.2, (t) => bell(t, 1046.5, 0.3));
    writeWav('deliver.wav', normalize(fadeEdges(buf, 0.02), 0.8));
  }

  // --- dash: рывок (шум + низкий свист) ---
  {
    let noiseState = 12345;
    const rnd = () => {
      noiseState = (noiseState * 1664525 + 1013904223) >>> 0;
      return noiseState / 4294967296 - 0.5;
    };
    writeWav(
      'dash.wav',
      make(0.24, (t) => {
        const env = attack(t, 0.012) * decay(t, 13);
        const f = 340 - 1600 * t;
        const noise = rnd() * 0.6 * decay(t * 2.2, 5);
        return 0.5 * env * (0.55 * Math.sin(TAU * Math.max(60, f) * t) + noise);
      })
    );
  }

  // --- alert: эльф заметил Гринча ---
  {
    const buf = new Float32Array(Math.floor(0.38 * RATE));
    const beep = (f, dur, gain) => (t) => {
      const env = attack(t, 0.004) * decay(t, 9) * Math.min(1, (dur - t) * 40);
      return gain * env * (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 3 * t));
    };
    addNote(buf, 0.0, 0.11, beep(987.77, 0.11, 0.5));
    addNote(buf, 0.14, 0.2, beep(1318.51, 0.2, 0.5));
    writeWav('alert.wav', normalize(fadeEdges(buf, 0.01), 0.85));
  }

  // --- caught: Гринча поймали ---
  writeWav(
    'caught.wav',
    make(0.62, (t) => {
      const env = attack(t, 0.01) * decay(t, 4.5);
      const f = 330 - 210 * Math.min(1, t / 0.45) + Math.sin(t * 35) * 8;
      const saw = Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 2 * t) + 0.3 * Math.sin(TAU * f * 3 * t);
      const thump = Math.sin(TAU * 70 * t) * decay(t, 22) * 1.4;
      return 0.42 * (env * saw * 0.6 + thump);
    })
  );

  // --- win: победа ---
  {
    const buf = new Float32Array(Math.floor(1.5 * RATE));
    const seq = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    seq.forEach((f, i) => addNote(buf, i * 0.12, 0.5, (t) => bell(t, f, 0.4)));
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => addNote(buf, 0.62, 0.85, (t) => bell(t, f, 0.24)));
    addNote(buf, 0.62, 0.85, (t) => bell(t, 2093, 0.12));
    writeWav('win.wav', normalize(fadeEdges(buf, 0.05), 0.9));
  }

  // --- lose: поражение ---
  {
    const buf = new Float32Array(Math.floor(1.3 * RATE));
    const seq = [440, 392, 329.63, 261.63];
    seq.forEach((f, i) =>
      addNote(buf, i * 0.22, 0.36, (t) => {
        const env = attack(t, 0.01) * Math.exp(-t * 5) * Math.min(1, (0.36 - t) * 20);
        return 0.42 * env * (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 2 * t) + 0.1 * Math.sin(TAU * f * 3 * t));
      })
    );
    writeWav('lose.wav', normalize(fadeEdges(buf, 0.03), 0.8));
  }

  // --- music-loop: спокойная зимняя мелодия (зацикливается бесшовно) ---
  {
    const beat = 0.3; // восьмая нота
    const chords = [
      { root: 110.0, third: 164.81, fifth: 261.63, melody: [659.25, 880.0, 1046.5, 987.77, 880.0, 659.25, 523.25, 659.25] }, // Am
      { root: 87.31, third: 130.81, fifth: 220.0, melody: [698.46, 880.0, 1046.5, 880.0, 698.46, 523.25, 698.46, 880.0] }, // F
      { root: 130.81, third: 196.0, fifth: 329.63, melody: [659.25, 783.99, 1046.5, 783.99, 659.25, 587.33, 523.25, 659.25] }, // C
      { root: 98.0, third: 146.83, fifth: 246.94, melody: [587.33, 783.99, 987.77, 783.99, 587.33, 493.88, 587.33, 783.99] }, // G
    ];
    const chordLen = beat * 8; // 2.4 c
    const total = chordLen * chords.length * 2; // 19.2 c — два круга
    const buf = new Float32Array(Math.floor(total * RATE));

    for (let loop = 0; loop < 2; loop++) {
      chords.forEach((ch, ci) => {
        const start = loop * chords.length * chordLen + ci * chordLen;
        // мягкая подложка (пад)
        for (let i = 0; i < Math.floor(chordLen * RATE); i++) {
          const t = i / RATE;
          const env = Math.min(1, t / 0.5) * Math.min(1, (chordLen - t) / 0.5);
          const idx = Math.floor(start * RATE) + i;
          if (idx < buf.length) {
            buf[idx] +=
              0.06 *
              env *
              (Math.sin(TAU * ch.root * t) + 0.7 * Math.sin(TAU * ch.third * t) + 0.45 * Math.sin(TAU * ch.fifth * t));
          }
        }
        // мелодия «музыкальной шкатулки»
        ch.melody.forEach((f, ni) => {
          const noteStart = start + ni * beat;
          // во втором круге слегка варьируем последнюю ноту каждого такта
          let freq = f;
          if (loop === 1 && ni === 7 && ci % 2 === 1) freq = f * 1.122;
          addNote(buf, noteStart + 0.002, 0.62, (t) => bell(t, freq, 0.19));
          if (ni % 4 === 0) addNote(buf, noteStart + beat * 0.5, 0.9, (t) => bell(t, freq / 2, 0.08));
        });
      });
    }
    writeWav('music-loop.wav', normalize(fadeEdges(buf, 0.01), 0.55));
  }
}

generate();
console.log('[sounds] Готово.');
