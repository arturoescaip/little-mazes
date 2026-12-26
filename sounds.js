// Offline sound effects: synthesized interaction cues and a local victory clip.
// Quiet, short envelopes; the context is created only after interaction.
const effects = {
  grab: [[320, 680, .075, .36, 'sine']],
  release: [[430, 180, .11, .29, 'sine']],
  hint: [[920, 1280, .20, .25, 'sine'], [1810, 1470, .15, .10, 'sine']],
  gem: [[790, 1160, .15, .29, 'sine'], [1480, 1890, .21, .15, 'sine']],
  win: [[610, 630, .42, .40, 'sine'], [1220, 1190, .32, .18, 'sine'], [1710, 1650, .24, .10, 'sine']],
};
export class SoundEffects {
  constructor({ enabled = true, createContext = () => {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    return Context ? new Context() : null;
  }, now = () => performance.now(), loadVictory = async () => {
    const response = await fetch(new URL('./assets/victory.mp3', import.meta.url));
    return response.ok ? response.arrayBuffer() : null;
  } } = {}) {
    this.enabled = enabled;
    this.createContext = createContext;
    this.now = now;
    this.context = null;
    this.master = null;
    this.voices = new Set();
    this.epoch = 0;
    this.loadVictory = loadVictory;
    this.victoryLoad = this.victoryDecode = this.victoryBuffer = null;
    if (enabled) this.preloadVictory();
  }
  // Load the small same-origin asset without creating an audio context or
  // playing anything. Decode in the background after the first gesture.
  preloadVictory() {
    if (!this.victoryLoad) {
      this.victoryLoad = Promise.resolve().then(() => this.loadVictory()).catch(() => null);
    }
    return this.victoryLoad;
  }
  prepareVictory(context) {
    if (!this.victoryDecode && typeof context.decodeAudioData === 'function') {
      this.victoryDecode = this.preloadVictory()
        .then(bytes => bytes ? context.decodeAudioData(bytes) : null)
        .then(buffer => { this.victoryBuffer = buffer; })
        .catch(() => {});
    }
  }
  playVictory(context) {
    if (!this.victoryBuffer) return false;
    let voice;
    try {
      voice = context.createBufferSource();
      voice.buffer = this.victoryBuffer;
      voice.connect(this.master);
      this.voices.add(voice);
      voice.onended = () => { this.voices.delete(voice); voice.disconnect(); };
      voice.start(context.currentTime);
      return true;
    } catch {
      if (voice) {
        this.voices.delete(voice);
        try { voice.disconnect(); } catch { /* Optional sound. */ }
      }
      return false;
    }
  }
  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.stop();
    else this.preloadVictory();
  }
  stop() {
    this.epoch++;
    for (const voice of this.voices) {
      try { voice.stop(); } catch { /* Already ended. */ }
    }
    this.voices.clear();
  }
  play(name) {
    if (!this.enabled || !effects[name]) return;
    if (name === 'win') this.stop();
    try {
      if (!this.context) {
        this.context = this.createContext();
        if (!this.context) return;
        this.master = this.context.createGain();
        this.master.gain.value = .16;
        this.master.connect(this.context.destination);
      }
      const context = this.context;
      this.prepareVictory(context);
      const epoch = ++this.epoch, at = this.now();
      const play = () => {
        if (!this.enabled || epoch !== this.epoch || this.now() - at > 250 || context.state !== 'running') return;
        try {
          // Fall back to the original chime if the file cannot be decoded
          // in time. Never replay a delayed celebration on a new maze.
          if (name === 'win' && this.playVictory(context)) return;
          for (const [from, to, duration, volume, type] of effects[name]) {
            const voice = context.createOscillator(), envelope = context.createGain(), t = context.currentTime;
            voice.type = type;
            voice.frequency.setValueAtTime(from, t);
            voice.frequency.exponentialRampToValueAtTime(to, t + duration);
            envelope.gain.setValueAtTime(.0001, t);
            envelope.gain.exponentialRampToValueAtTime(volume, t + .012);
            envelope.gain.exponentialRampToValueAtTime(.0001, t + duration);
            voice.connect(envelope); envelope.connect(this.master);
            this.voices.add(voice);
            voice.onended = () => { this.voices.delete(voice); voice.disconnect(); envelope.disconnect(); };
            voice.start(t); voice.stop(t + duration + .01);
          }
        } catch { /* Audio is an optional enhancement. */ }
      };
      if (context.state === 'running') play();
      else Promise.resolve(context.resume()).then(play).catch(() => {});
    } catch { /* Unsupported audio or a blocked gesture must not affect play. */ }
  }
}
