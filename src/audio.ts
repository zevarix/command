import { scoreFor, type Cue } from './cues';
import clips from './stargazer/audio.json';

type Track = ReturnType<typeof scoreFor>;
type Asset = Track | 'effects';
type Channel = 'music' | 'effects';
interface Settings {
  on: boolean;
  music: number;
  effects: number;
}
const key = 'command.audio/1';
const clamp = (n: number) => Math.round(Math.max(0, Math.min(n, 100)));
export function settings(raw: string | null): Settings {
  const defaults = { on: false, music: 44, effects: 70 };
  try {
    const s: unknown = JSON.parse(raw ?? 'null');
    if (
      s &&
      typeof s === 'object' &&
      'on' in s &&
      'music' in s &&
      'effects' in s &&
      typeof s.on === 'boolean' &&
      typeof s.music === 'number' &&
      Number.isFinite(s.music) &&
      typeof s.effects === 'number' &&
      Number.isFinite(s.effects)
    )
      return { on: s.on, music: clamp(s.music), effects: clamp(s.effects) };
  } catch {
    /* Audio remains usable without saved preferences. */
  }
  return defaults;
}
function preferences() {
  try {
    return settings(localStorage.getItem(key));
  } catch {
    return settings(null);
  }
}
async function bytes(name: Asset) {
  const path = './audio/' + name + '.mp3';
  const inline = (globalThis as typeof globalThis & { cmdAudio?: Record<string, string> })
    .cmdAudio?.[path];
  if (inline) {
    const binary = atob(inline.slice(inline.indexOf(',') + 1));
    const data = new Uint8Array(binary.length);
    for (let i = 0; i < data.length; i++) data[i] = binary.charCodeAt(i);
    return data.buffer;
  }
  const response = await fetch(path + '?audio=1');
  if (!response.ok) throw Error('Missing audio file');
  return response.arrayBuffer();
}
function graph() {
  const ctx = new AudioContext();
  const music = ctx.createGain(),
    effects = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.ratio.value = 10;
  limiter.knee.value = 5;
  music.connect(limiter);
  effects.connect(limiter);
  limiter.connect(ctx.destination);
  return { ctx, music, effects };
}
interface Voice {
  name: Track;
  source: AudioBufferSourceNode;
  fade: GainNode;
}

// The mixer owns no match state. A saved preference only takes effect on user input.
export class Mixer {
  readonly prefs = preferences();
  #audio?: ReturnType<typeof graph>;
  #bank = new Map<Asset, Promise<AudioBuffer>>();
  #voice: Voice | undefined;
  #notes = new Set<AudioBufferSourceNode>();
  #track: Track = 'array';
  #request = 0;
  #generation = 0;
  #lastTap = -Infinity;
  #failed = new Set<Asset>();
  #blocked = false;
  #private = false;
  #theme = true;
  #changed: () => void;
  constructor(changed: () => void) {
    this.#changed = changed;
    const unlock = (e: Event) => {
      if (!e.isTrusted || !this.prefs.on || document.hidden) return;
      if ((e.target as Element)?.closest?.('[data-do=sound],[data-do=quick-sound]')) return;
      if (!this.#audio || this.#audio.ctx.state !== 'running') this.#start();
    };
    document.addEventListener('click', unlock, true);
    document.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', () => this.#visibility(document.hidden));
    window.addEventListener('pagehide', () => this.#visibility(true));
    window.addEventListener('pageshow', () => this.#visibility(document.hidden));
  }
  get status() {
    if (this.#blocked) return 'Sound unavailable · Try again';
    if (!this.prefs.on) return 'Muted';
    if (!this.#theme)
      return this.prefs.effects ? 'Effects only · No score in pack' : 'No score in pack';
    if (!this.prefs.music) return this.prefs.effects ? 'Effects only' : 'Volumes at zero';
    if (this.#failed.has(this.#track) || this.#failed.has('effects'))
      return 'Audio unavailable · Toggle to retry';
    return this.#track === 'array' ? 'The Quiet Array' : 'Burn Window';
  }
  #store() {
    try {
      localStorage.setItem(key, JSON.stringify(this.prefs));
    } catch {
      /* Audio remains usable without saved preferences. */
    }
    this.#changed();
  }
  #visibility(hide: boolean) {
    if (!this.#audio) return;
    if (hide) {
      this.stopEffects();
      void this.#audio.ctx.suspend().catch(() => undefined);
    } else if (this.prefs.on) this.#start();
  }
  #start() {
    if (document.hidden || !this.prefs.on) return;
    const failed = () => {
      this.#blocked = true;
      this.#changed();
    };
    try {
      this.#audio ??= graph();
      const { ctx } = this.#audio;
      void ctx.resume().then(() => {
        this.#blocked = false;
        this.#changed();
      }, failed);
      this.#levels();
      this.#score();
      if (this.prefs.effects) void this.#load('effects').catch(() => undefined);
    } catch {
      failed();
    }
  }
  #load(name: Asset) {
    const pending = this.#bank.get(name);
    if (pending) return pending;
    const { ctx } = this.#audio!;
    const ready = bytes(name)
      .then((data) => ctx.decodeAudioData(data))
      .catch((error) => {
        this.#failed.add(name);
        this.#changed();
        throw error;
      });
    this.#bank.set(name, ready);
    return ready;
  }
  #levels() {
    if (!this.#audio) return;
    const { ctx, music, effects } = this.#audio;
    music.gain.setTargetAtTime(
      this.prefs.on ? this.prefs.music * 0.006 : 0,
      ctx.currentTime,
      0.018,
    );
    effects.gain.setTargetAtTime(
      this.prefs.on ? this.prefs.effects * 0.009 : 0,
      ctx.currentTime,
      0.012,
    );
  }
  toggle() {
    this.prefs.on = !this.prefs.on;
    this.#blocked = false;
    if (this.prefs.on) {
      for (const name of this.#failed) this.#bank.delete(name);
      this.#failed.clear();
      this.#start();
      this.cue(['select']);
    } else {
      this.#levels();
      this.stopEffects();
      this.#fadeOut(0.08);
    }
    this.#store();
  }
  volume(channel: Channel, n: number) {
    if (!Number.isFinite(n)) return;
    this.prefs[channel] = clamp(n);
    this.#levels();
    if (channel === 'music' && this.prefs.on) {
      if (!this.prefs.music) this.#fadeOut(0.08);
      else if (!this.#voice) this.#score();
    }
    if (channel === 'effects' && !n) this.stopEffects();
    this.#store();
  }
  follow(round: number, privateHand = false, theme = true) {
    if (this.#theme !== theme) {
      this.#theme = theme;
      if (!theme) this.#fadeOut(0.1);
      else if (this.#track === scoreFor(round)) this.#score();
      this.#changed();
    }
    this.#private = privateHand;
    const name = scoreFor(round);
    if (name === this.#track) return;
    this.#track = name;
    this.#score();
    this.#changed();
  }
  #fadeOut(seconds: number) {
    this.#request++;
    const old = this.#voice;
    if (!old) return;
    const now = old.source.context.currentTime;
    const gain = old.fade.gain;
    const current = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(current, now);
    gain.linearRampToValueAtTime(0, now + seconds);
    old.source.stop(now + seconds + 0.01);
    this.#voice = undefined;
  }
  #score() {
    const ticket = ++this.#request;
    if (
      !this.#theme ||
      !this.#audio ||
      !this.prefs.on ||
      !this.prefs.music ||
      this.#voice?.name === this.#track
    )
      return;
    const { ctx, music } = this.#audio,
      name = this.#track;
    void this.#load(name)
      .then((buffer) => {
        if (ticket !== this.#request || document.hidden) return;
        const now = ctx.currentTime;
        const crossfade = this.#voice ? 1.4 : 0.25;
        this.#fadeOut(crossfade);
        const source = ctx.createBufferSource(),
          fade = ctx.createGain();
        source.buffer = buffer;
        source.loop = true;
        fade.gain.setValueAtTime(0, now);
        fade.gain.linearRampToValueAtTime(1, now + crossfade);
        source.connect(fade).connect(music);
        source.onended = () => {
          source.disconnect();
          fade.disconnect();
        };
        source.start();
        this.#voice = { source, fade, name };
      })
      .catch(() => undefined);
  }
  stopEffects() {
    this.#generation++;
    for (const node of this.#notes) node.stop();
    this.#notes.clear();
  }
  cue(cues: readonly Cue[]) {
    if (!this.#audio || !this.prefs.on || !this.prefs.effects || document.hidden || !cues.length)
      return;
    const now = performance.now(),
      generation = this.#generation;
    if (cues[0] === 'select') {
      if (this.#private || now - this.#lastTap < 75) return;
      this.#lastTap = now;
    }
    const { ctx, effects } = this.#audio;
    void this.#load('effects')
      .then((buffer) => {
        if (generation !== this.#generation || document.hidden || performance.now() - now > 450)
          return;
        for (const [index, cue] of cues.entries()) {
          const [offset, length] = clips[cue];
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(effects);
          source.onended = () => {
            this.#notes.delete(source);
            source.disconnect();
          };
          this.#notes.add(source);
          source.start(ctx.currentTime + index * 0.155, offset, length);
        }
      })
      .catch(() => undefined);
  }
}
