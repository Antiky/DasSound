export function createVisualizer(canvas) {
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let mode = 'wave';
  let analyser = null;
  let width = 0;
  let height = 0;
  let frame = 0;
  let colors = readColors();
  const waveform = new Uint8Array(512);
  const frequencies = new Uint8Array(256);

  function readColors() {
    const root = document.documentElement;
    const style = getComputedStyle(root);
    return {
      background: style.getPropertyValue('--background').trim(),
      accent: style.getPropertyValue('--accent').trim(),
      secondary: style.getPropertyValue('--accent-secondary').trim(),
      light: root.dataset.theme === 'light',
    };
  }

  function draw(time = 0) {
    frame = 0;
    if (!width || !height) return;
    const moving = analyser && !reducedMotion.matches;
    const phase = moving ? time / 1600 : 0;
    let level = 0;
    if (moving) {
      analyser.getByteTimeDomainData(waveform);
      analyser.getByteFrequencyData(frequencies);
      level = Math.min(.65, waveform.reduce((sum, value) => sum + Math.abs(value - 128), 0) / 3800);
    }

    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);
    const wash = ctx.createRadialGradient(width * .52, height * .59, 0, width * .52, height * .58, width * .65);
    wash.addColorStop(0, colors.secondary + (colors.light ? '2b' : '45'));
    wash.addColorStop(.55, colors.accent + (colors.light ? '18' : '20'));
    wash.addColorStop(1, colors.secondary + '0b');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = colors.accent + '2a';
    for (let x = 14; x < width; x += 24) {
      for (let y = 15; y < height; y += 24) ctx.fillRect(x, y, 1.15, 1.15);
    }

    if (mode === 'bars') {
      const count = Math.min(110, Math.floor(width / 6));
      const step = width / count;
      const baseline = height * .51;
      const gradient = ctx.createLinearGradient(0, height * .18, 0, height * .82);
      gradient.addColorStop(0, colors.secondary + '08');
      gradient.addColorStop(.5, colors.accent + 'b8');
      gradient.addColorStop(1, colors.secondary + '08');
      ctx.fillStyle = gradient;
      for (let i = 0; i < count; i += 1) {
        const distance = i / count;
        const envelope = Math.sin(Math.PI * distance) ** .85;
        const idle = Math.abs(Math.sin(i * .67) * .55 + Math.cos(i * .19) * .45);
        const audio = moving ? frequencies[Math.floor(Math.abs(distance - .5) ** 1.6 * 530)] / 255 : idle * .65;
        const size = height * (.025 + envelope * (.09 + audio * .5));
        ctx.fillRect(i * step + step * .3, baseline - size / 2, step * .45, size);
      }
    } else {
      const layers = mode === 'spectrum' ? 8 : 13;
      const gradient = ctx.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, colors.secondary + '48');
      gradient.addColorStop(.36, colors.secondary);
      gradient.addColorStop(.62, colors.accent);
      gradient.addColorStop(1, colors.secondary + '3b');
      ctx.strokeStyle = gradient;
      for (let line = 0; line < layers; line += 1) {
        ctx.beginPath();
        ctx.lineWidth = line === 0 ? 1.55 : .85;
        ctx.globalAlpha = line === 0 ? .95 : .56 - line * .032;
        for (let x = 0; x <= width + 3; x += 3) {
          const u = Math.min(1, x / width);
          const envelope = Math.sin(Math.PI * u) ** .82;
          const sweep = Math.sin(u * 11 - phase + line * .37) + .34 * Math.sin(u * 25 + phase + line * .31);
          const wave = moving ? (waveform[Math.min(511, Math.floor(u * 511))] - 128) / 128 : 0;
          const band = moving ? frequencies[Math.min(255, Math.floor(255 * u ** 1.7))] / 255 : .16;
          const texture = mode === 'spectrum' ? -band * Math.abs(Math.cos(u * 31 + line * .4)) : wave;
          const y = height * (.51 + (sweep * (.1 + level * .08) + texture * .22) * envelope + (line - layers / 2) * .018 * envelope);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (moving) frame = requestAnimationFrame(draw);
  }

  function redraw() {
    cancelAnimationFrame(frame);
    draw(performance.now());
  }

  const observer = new ResizeObserver(([entry]) => {
    width = entry.contentRect.width;
    height = entry.contentRect.height;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    redraw();
  });
  observer.observe(canvas);
  const appearance = new MutationObserver(() => {
    colors = readColors();
    redraw();
  });
  appearance.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-palette'] });
  reducedMotion.addEventListener('change', redraw);

  return {
    setAudio(next) {
      if (analyser === next) return;
      analyser = next;
      redraw();
    },
    setMode(next) {
      mode = next;
      redraw();
    },
  };
}
