const fade = 0.035;
const presetDelayMs = 500;
const presetFadeSeconds = .55;

export class SoundEngine {
  constructor(onChange, onError, output) {
    this.onChange = onChange;
    this.onError = onError;
    this.output = output;
    this.channels = new Map();
    this.mix = {};
    this.volume = 0;
    this.deadline = 0;
    this.fadeDuration = 0;
    this.playing = false;
    this.activeCount = 0;
    this.loadingCount = 0;
    this.presetStartAt = null;
  }

  async start() {
    if (!this.context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      this.context = new Audio();
      this.master = this.context.createGain();
      this.master.gain.value = 0;
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.78;
      this.master.connect(this.analyser);
      if (this.output && 'srcObject' in this.output && this.context.createMediaStreamDestination) {
        try {
          const sink = this.context.createMediaStreamDestination();
          this.output.srcObject = sink.stream;
          this.analyser.connect(sink);
          this.mediaOutput = sink;
        } catch {
          // Some browsers expose srcObject without supporting an audio-only MediaStream.
        }
      }
      if (!this.mediaOutput) this.analyser.connect(this.context.destination);
      this.context.addEventListener('statechange', () => this.onChange());
    }

    const resume = this.context.resume();
    this.playing = true;
    const output = this.startOutput();
    this.setMaster(this.volume, this.deadline, this.fadeDuration);
    this.setMix(this.mix);
    await Promise.all([resume, output]);
  }

  async startOutput() {
    if (!this.mediaOutput || !this.output.paused) return;
    try {
      await this.output.play();
    } catch (error) {
      if (!this.playing || error.name === 'AbortError') return;
      this.analyser.disconnect(this.mediaOutput);
      this.analyser.connect(this.context.destination);
      this.output.srcObject = null;
      this.mediaOutput = null;
    }
  }

  async recover() {
    if (!this.playing || !this.context) return;
    await Promise.all([this.context.resume(), this.startOutput()]);
  }

  setMaster(volume, deadline, fadeDuration) {
    this.volume = volume;
    this.deadline = deadline;
    this.fadeDuration = fadeDuration;
    if (!this.context) return;
    const now = this.context.currentTime;
    const gain = this.master.gain;
    const remaining = deadline ? deadline - Date.now() : Infinity;
    const level = this.playing && remaining > 0 ? volume / 100 : 0;
    gain.cancelScheduledValues(now);
    if (this.playing && fadeDuration && remaining > 0) {
      gain.setValueAtTime(level * Math.min(1, remaining / fadeDuration), now);
      gain.linearRampToValueAtTime(0, now + remaining / 1000);
    } else {
      gain.setTargetAtTime(level, now, fade);
      if (this.playing && deadline && remaining > 0) {
        gain.setTargetAtTime(0, now + Math.max(0, remaining / 1000 - .12), .025);
      }
    }
  }

  setMix(mix, preset = false) {
    this.mix = mix;
    if (preset) this.presetStartAt = performance.now() + presetDelayMs;
    if (!this.playing) return;
    clearTimeout(this.startTimeout);
    const plan = Symbol();
    this.plan = plan;
    const pending = [];
    const now = this.context.currentTime;
    if (preset) {
      for (const channel of this.channels.values()) this.disable(channel);
    }
    for (const [id, volume] of Object.entries(mix)) {
      const channel = this.channels.get(id);
      if (!volume) {
        if (channel) this.disable(channel);
      } else if (channel?.source) {
        this.setChannelVolume(channel, volume / 100, now);
      } else {
        pending.push(id);
      }
    }

    this.loadingCount = pending.length;
    if (pending.length) {
      void Promise.allSettled(pending.map((id) => this.load(id))).then((results) => {
        if (this.plan !== plan) return;
        const withIntro = this.presetStartAt !== null;
        const begin = () => {
          if (this.plan !== plan) return;
          this.presetStartAt = null;
          this.loadingCount = 0;
          const startAt = this.context.currentTime + .012;
          for (const [index, result] of results.entries()) {
            const id = pending[index];
            if (result.status === 'fulfilled') this.enable(result.value, mix[id], startAt, withIntro);
            else this.onError(id);
          }
          this.refresh();
        };
        const delay = withIntro ? this.presetStartAt - performance.now() : 0;
        if (delay > 0) {
          this.startTimeout = setTimeout(begin, Math.ceil(delay));
        } else {
          begin();
        }
      });
    }
    this.refresh();
  }

  async load(id) {
    let channel = this.channels.get(id);
    if (!channel) {
      channel = { offset: 0 };
      this.channels.set(id, channel);
    }
    if (!channel.buffer) {
      channel.loading ??= this.fetchBuffer(id).finally(() => { channel.loading = null; });
      channel.buffer = await channel.loading;
    }
    return channel;
  }

  async fetchBuffer(id) {
    const url = new URL('../audio/' + id + '.mp3?v=2', import.meta.url);
    const response = await fetch(url);
    if (!response.ok) throw new Error('Audio request failed');
    return this.context.decodeAudioData(await response.arrayBuffer());
  }

  setChannelVolume(channel, level, now) {
    const gain = channel.gain.gain;
    const startAt = Math.max(now, channel.startedAt);
    gain.cancelScheduledValues(now);
    if (startAt < channel.fadeEndsAt) {
      const progress = (startAt - channel.fadeFromAt) / (channel.fadeEndsAt - channel.fadeFromAt);
      const heldLevel = channel.fadeFromLevel + (channel.level - channel.fadeFromLevel) * progress;
      gain.setValueAtTime(heldLevel, startAt);
      gain.linearRampToValueAtTime(level, channel.fadeEndsAt);
      channel.fadeFromAt = startAt;
      channel.fadeFromLevel = heldLevel;
    } else {
      gain.setTargetAtTime(level, startAt, fade);
    }
    channel.level = level;
  }

  enable(channel, volume, startAt, withIntro) {
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = channel.buffer;
    source.loop = true;
    gain.gain.value = 0;
    source.connect(gain).connect(this.master);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start(startAt, channel.offset);
    Object.assign(channel, {
      source,
      gain,
      startedAt: startAt,
      fadeEndsAt: startAt + (withIntro ? presetFadeSeconds : 0),
      fadeFromAt: startAt,
      fadeFromLevel: 0,
      level: 0,
    });
    this.setChannelVolume(channel, volume / 100, this.context.currentTime);
  }

  disable(channel) {
    if (!channel.source) return;
    const now = this.context.currentTime;
    channel.offset = (channel.offset + Math.max(0, now - channel.startedAt)) % channel.buffer.duration;
    channel.gain.gain.cancelScheduledValues(now);
    channel.gain.gain.setTargetAtTime(0, now, .02);
    channel.source.stop(now + .09);
    channel.source = null;
  }

  refresh() {
    this.activeCount = 0;
    for (const channel of this.channels.values()) {
      if (channel.source) this.activeCount += 1;
    }
    this.onChange();
  }

  pause() {
    this.plan = null;
    clearTimeout(this.startTimeout);
    this.presetStartAt = null;
    this.loadingCount = 0;
    this.playing = false;
    if (this.mediaOutput) this.output.pause();
    this.setMaster(this.volume, this.deadline, this.fadeDuration);
    for (const channel of this.channels.values()) this.disable(channel);
    this.refresh();
  }
}
