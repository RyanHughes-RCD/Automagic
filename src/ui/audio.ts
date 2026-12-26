import type { Fight } from '../sim/fight';
import { getSpell } from '../sim/content';

/** Every sound is synthesised, so there is nothing to download. */
type Note = { wave: OscillatorType | 'noise'; from: number; to: number; length: number; gain: number; delay?: number };
const SOUNDS = {
  tap: [{ wave: 'square', from: 520, to: 420, length: 0.03, gain: 0.05 }],
  strike: [{ wave: 'noise', from: 1800, to: 500, length: 0.06, gain: 0.12 }],
  hurt: [{ wave: 'sawtooth', from: 190, to: 80, length: 0.13, gain: 0.16 }],
  block: [{ wave: 'triangle', from: 900, to: 620, length: 0.08, gain: 0.1 }],
  crit: [{ wave: 'noise', from: 3000, to: 400, length: 0.12, gain: 0.2 }, { wave: 'square', from: 700, to: 180, length: 0.12, gain: 0.08 }],
  damage: [{ wave: 'sawtooth', from: 340, to: 920, length: 0.13, gain: 0.09 }],
  control: [{ wave: 'triangle', from: 980, to: 330, length: 0.22, gain: 0.14 }],
  summon: [{ wave: 'triangle', from: 110, to: 330, length: 0.32, gain: 0.18 }],
  shield: [{ wave: 'sine', from: 440, to: 660, length: 0.24, gain: 0.14 }],
  potion: [523, 659, 784].map((f, i) => ({ wave: 'sine', from: f, to: f, length: 0.14, gain: 0.16, delay: i * 0.08 })),
  fall: [{ wave: 'noise', from: 900, to: 120, length: 0.2, gain: 0.14 }],
  blast: [{ wave: 'noise', from: 2600, to: 60, length: 0.45, gain: 0.3 }],
  warning: [{ wave: 'square', from: 220, to: 220, length: 0.12, gain: 0.08 }, { wave: 'square', from: 220, to: 220, length: 0.12, gain: 0.08, delay: 0.2 }],
  win: [392, 523, 659, 784].map((f, i) => ({ wave: 'triangle', from: f, to: f, length: 0.2, gain: 0.16, delay: i * 0.1 })),
  lose: [330, 262, 196, 131].map((f, i) => ({ wave: 'triangle', from: f, to: f * 0.97, length: 0.32, gain: 0.18, delay: i * 0.2 })),
  climb: [{ wave: 'sine', from: 300, to: 500, length: 0.3, gain: 0.14 }],
  prize: [523, 659, 784, 1047, 1319].map((f, i) => ({ wave: 'triangle', from: f, to: f, length: 0.4, gain: 0.14, delay: i * 0.07 })),
} satisfies Record<string, Note[]> as Record<string, Note[]>;
export type Sound = keyof typeof SOUNDS;

let context: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let enabled = true;
const lastPlayed = new Map<string, number>();

export function setSound(on: boolean) { enabled = on; }

/** iOS allows sound only from a tap, so nothing is created before the first one. */
export function unlockAudio() {
  document.addEventListener('pointerup', () => {
    if (!enabled) return;
    if (!context) {
      try { context = new AudioContext(); } catch { enabled = false; return; }
      master = context.createGain();
      master.gain.value = 0.6;
      master.connect(context.destination);
      noise = context.createBuffer(1, context.sampleRate / 2, context.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (context.state !== 'running') void context.resume();
  }, { capture: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) void context?.suspend(); else if (enabled) void context?.resume(); });
}

export function play(sound: string) {
  if (!enabled || !context || !master || context.state !== 'running') return;
  const now = context.currentTime;
  // Crowds at 4x speed would otherwise turn into a buzz.
  if (now - (lastPlayed.get(sound) ?? -1) < 0.05) return;
  lastPlayed.set(sound, now);
  for (const { wave, from, to, length, gain, delay = 0 } of SOUNDS[sound]) {
    const at = now + delay;
    const volume = context.createGain();
    volume.gain.setValueAtTime(gain, at);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
    volume.connect(master);
    let source: AudioScheduledSourceNode;
    if (wave === 'noise') {
      const buffer = context.createBufferSource();
      buffer.buffer = noise;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(from, at);
      filter.frequency.exponentialRampToValueAtTime(to, at + length);
      buffer.connect(filter).connect(volume);
      source = buffer;
    } else {
      const tone = context.createOscillator();
      tone.type = wave;
      tone.frequency.setValueAtTime(from, at);
      tone.frequency.exponentialRampToValueAtTime(to, at + length);
      tone.connect(volume);
      source = tone;
    }
    source.start(at);
    source.stop(at + length);
  }
}

/** Plays whatever happened in a fight since event number `from`. */
export function playEvents(fight: Fight, from: number) {
  for (let i = from; i < fight.events.length; i++) {
    const e = fight.events[i];
    if (e.type === 'cast') play(getSpell(e.spell).role);
    else if (e.type === 'hit') play(e.crit ? 'crit' : e.target === fight.wizard.id ? (e.hpLost > 0 ? 'hurt' : 'block') : 'strike');
    else if (e.type === 'potion') play('potion');
    else if (e.type === 'death') { if (e.unit !== fight.wizard.id) play('fall'); }
    else if (e.type === 'blast' || e.type === 'pit') play('blast');
    else if (e.type === 'windup') play('warning');
    else if (e.type === 'end') play(e.won ? 'win' : 'lose');
  }
}
