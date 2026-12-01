export function codecLabel(codec) {
  const value = codec?.toLowerCase();
  if (['mp3', 'mpeg', '.mp3', 'mp4a.69', 'mp4a.6b'].includes(value)) return 'MP3';
  if (['aac', 'aacp', 'adts'].includes(value) || /^mp4a\.40\.(?:2|5|23|29|39|42)$/.test(value)) return 'AAC';
  if (value === 'opus') return 'Opus';
  if (value === 'vorbis') return 'Vorbis';
  if (value === 'flac') return 'FLAC';
  if (value === 'alac') return 'ALAC';
  if (value === 'wav') return 'WAV';
  return '';
}

export function sourceAudioFormat(url, { codec, bitrate } = {}) {
  let path = '';
  try { path = new URL(url).pathname.toLowerCase(); } catch {}
  const format = '(mp3|aacp?|opus|flac|vorbis|wav)';
  const named = path.match(new RegExp('[./_-]' + format + '[-_/](\\d{2,4})(?:[.-]|$)'));
  const numbered = path.match(new RegExp('[./_-](\\d{2,4})[./_-]' + format + '(?:[.-]|$)'));
  const extension = path.match(new RegExp('[./_-]' + format + '$'));
  const fileExtension = path.match(/\.(m4a|ogg)$/)?.[1];
  return {
    codec: codecLabel(codec ?? named?.[1] ?? numbered?.[2] ?? extension?.[1]) || fileExtension?.toUpperCase() || '',
    bitrate: Number(named?.[2] ?? numbered?.[1] ?? bitrate) || 0,
  };
}

export function displayAudioFormat({ codec, bitrate }) {
  const rate = Number.isFinite(bitrate) && bitrate > 0 ? Math.round(bitrate) : 0;
  return {
    text: codec && rate ? codec + ' ' + rate : codec || (rate ? rate + ' kb/s' : '—'),
    title: [codec, rate ? rate + ' kb/s' : ''].filter(Boolean).join(' · ') || '音源未提供音频规格',
  };
}
