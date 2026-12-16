/**
 * WAV helpers for the voice benchmark: read 16-bit mono PCM, and add field noise at a set
 * signal-to-noise ratio (white hiss, low rumble like wind or a motor pump, or other people talking).
 */
import { pcmToWav } from '../../src/services/ai/speech.service.js';

export interface Pcm { sampleRate: number; samples: Int16Array }

export function readWav(wav: Buffer): Pcm {
  if (wav.subarray(0, 4).toString('ascii') !== 'RIFF') throw new Error('Not a WAV file');
  let offset = 12;
  let sampleRate = 24000;
  let channels = 1;
  let bits = 16;
  while (offset + 8 <= wav.length) {
    const id = wav.subarray(offset, offset + 4).toString('ascii');
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      channels = wav.readUInt16LE(offset + 10);
      sampleRate = wav.readUInt32LE(offset + 12);
      bits = wav.readUInt16LE(offset + 22);
    } else if (id === 'data') {
      if (bits !== 16 || channels !== 1) throw new Error(`Only 16-bit mono WAV is supported (got ${bits}-bit, ${channels} channels)`);
      const end = Math.min(wav.length, offset + 8 + size);
      const data = wav.subarray(offset + 8, end);
      const samples = new Int16Array(Math.floor(data.length / 2));
      for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(i * 2);
      return { sampleRate, samples };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('WAV file has no audio data');
}

export function writeWav(pcm: Pcm): Buffer {
  const data = Buffer.alloc(pcm.samples.length * 2);
  for (let i = 0; i < pcm.samples.length; i++) data.writeInt16LE(pcm.samples[i], i * 2);
  return pcmToWav(data, pcm.sampleRate);
}

/** Repeatable random numbers, so a noisy case sounds the same in every run. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rms = (x: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / Math.max(1, x.length));
};

export type NoiseType = 'white' | 'rumble' | 'crowd';

/**
 * [speech] with noise added so speech is [snrDb] louder than the noise (10 dB: busy road; 5 dB:
 * hard to follow). 'crowd' mixes in [others] (other people's speech), shifted and quieter.
 */
export function addNoise(speech: Pcm, type: NoiseType, snrDb: number, seed = 1, others: Pcm[] = []): Pcm {
  const n = speech.samples.length;
  const noise = new Float64Array(n);
  const rand = random(seed);
  if (type === 'white') {
    for (let i = 0; i < n; i++) noise[i] = rand() * 2 - 1;
  } else if (type === 'rumble') {
    let low = 0;
    for (let i = 0; i < n; i++) {
      low += 0.02 * (rand() * 2 - 1 - low);
      noise[i] = low;
    }
  } else {
    if (!others.length) throw new Error('crowd noise needs other speech to mix in');
    for (const [k, other] of others.entries()) {
      const shift = Math.floor(rand() * other.samples.length);
      for (let i = 0; i < n; i++) noise[i] += other.samples[(i + shift + k * 997) % other.samples.length];
    }
  }
  const want = rms(speech.samples) / Math.pow(10, snrDb / 20);
  const scale = want / Math.max(1e-9, rms(noise));
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.max(-32768, Math.min(32767, Math.round(speech.samples[i] + noise[i] * scale)));
  }
  return { sampleRate: speech.sampleRate, samples: out };
}

/** Measured signal-to-noise ratio of [noisy] against the clean [speech], in dB. */
export function snrOf(speech: Pcm, noisy: Pcm): number {
  const diff = new Float64Array(speech.samples.length);
  for (let i = 0; i < diff.length; i++) diff[i] = noisy.samples[i] - speech.samples[i];
  return 20 * Math.log10(rms(speech.samples) / Math.max(1e-9, rms(diff)));
}
