export function setupRadioVolume(onReady) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const probe = document.createElement('audio');
  try { probe.volume = .5; } catch {}
  const nativeVolume = probe.volume === .5;
  let context;
  let gain;
  let source;
  let element;

  function prepare() {
    if (!context && typeof Audio?.prototype?.createMediaElementSource === 'function') {
      try {
        const audioContext = new Audio();
        gain = audioContext.createGain();
        gain.connect(audioContext.destination);
        context = audioContext;
        context.addEventListener('statechange', () => {
          if (context.state === 'running') onReady();
        });
      } catch {}
    }
    if (context && context.state !== 'running') void context.resume().catch(() => {});
    return Boolean(context);
  }

  function apply(audio, allowGain, level, muted) {
    const output = muted ? 0 : level;
    if (element !== audio && allowGain && context?.state === 'running' && audio.readyState >= audio.HAVE_METADATA) {
      try {
        gain.gain.cancelScheduledValues(context.currentTime);
        gain.gain.setValueAtTime(output, context.currentTime);
        source = context.createMediaElementSource(audio);
        source.connect(gain);
        element = audio;
        if (nativeVolume) audio.volume = 1;
      } catch {}
    }
    if (element === audio) {
      const now = context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(output, now, .015);
      audio.muted = false;
      return true;
    }
    let adjusted = false;
    if (nativeVolume) {
      try {
        audio.volume = level;
        adjusted = audio.volume === level;
      } catch {}
    }
    audio.muted = output === 0;
    return adjusted;
  }

  function release(audio) {
    if (element !== audio) return;
    source.disconnect();
    source = null;
    element = null;
  }

  return { prepare, apply, release };
}
