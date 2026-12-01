export class PlaybackMetrics {
  constructor(bitrate) {
    this.bitrate = bitrate;
    this.bytes = 0;
    this.elapsedMs = 0;
    this.approximate = false;
  }

  attach(audio, position) {
    this.audio = audio;
    this.covered = [];
    this.coveredSeconds = 0;
    this.lastPosition = position;
    this.lastEstimateAt = performance.now();
    this.measuring = false;
    this.samples = [[performance.now(), this.bytes]];
  }

  play() {
    this.playingSince ??= performance.now();
  }

  wait() {
    if (this.playingSince === undefined) return;
    this.elapsedMs += performance.now() - this.playingSince;
    this.playingSince = undefined;
  }

  useSegmentBytes() {
    this.measuring = true;
  }

  received(bytes) {
    if (Number.isFinite(bytes) && bytes > 0) this.bytes += bytes;
  }

  estimate() {
    const audio = this.audio;
    if (!audio || this.measuring) return;
    const now = performance.now();
    const end = audio.currentTime;
    const ranges = [];
    for (let i = 0; i < audio.buffered.length; i += 1) {
      ranges.push([audio.buffered.start(i), audio.buffered.end(i)]);
    }
    const advance = end - this.lastPosition;
    if (!ranges.length && !audio.seeking && advance > 0 && advance <= 2 + (now - this.lastEstimateAt) / 1000) {
      ranges.push([this.lastPosition, end]);
    }
    this.lastPosition = end;
    this.lastEstimateAt = now;
    if (!ranges.length) return;

    const covered = [];
    for (const [start, stop] of [...this.covered, ...ranges].sort((a, b) => a[0] - b[0])) {
      const previous = covered.at(-1);
      if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], stop);
      else covered.push([start, stop]);
    }
    const seconds = covered.reduce((sum, [start, stop]) => sum + stop - start, 0);
    this.bytes += Math.max(0, seconds - this.coveredSeconds) * this.bitrate * 125;
    this.covered = covered;
    this.coveredSeconds = seconds;
    this.approximate = true;
  }

  beforeSeek(position) {
    this.estimate();
    this.lastPosition = position;
  }

  detach() {
    this.estimate();
    this.wait();
    this.audio = null;
  }

  sample() {
    this.estimate();
    const now = performance.now();
    const elapsedMs = this.elapsedMs + (this.playingSince === undefined ? 0 : now - this.playingSince);
    let speed = 0;
    if (this.audio) {
      const cutoff = now - 5000;
      while (this.samples.length > 1 && this.samples[1][0] <= cutoff) this.samples.shift();
      const [since, bytes] = this.samples[0];
      if (now - since >= 900) speed = 8 * (this.bytes - bytes) / (now - since);
      this.samples.push([now, this.bytes]);
    }
    const speedApproximate = Boolean(this.audio) && !this.measuring;
    return {
      seconds: Math.floor(elapsedMs / 1000),
      speed,
      bytes: this.bytes,
      speedApproximate,
      bytesApproximate: this.approximate || speedApproximate,
    };
  }
}

export function formatElapsed(seconds) {
  seconds = Math.floor(seconds);
  const minutes = Math.floor(seconds / 60);
  const clock = [minutes % 60, seconds % 60].map((value) => String(value).padStart(2, '0')).join(':');
  return minutes >= 60 ? Math.floor(minutes / 60) + ':' + clock : clock;
}

export function formatTraffic(bytes) {
  if (bytes < 1024) return Math.round(bytes) + ' B';
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KiB';
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(2) + ' MiB';
  return (bytes / 1024 ** 3).toFixed(2) + ' GiB';
}
