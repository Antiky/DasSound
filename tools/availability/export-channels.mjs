// Exports every channel together with the URLs an availability probe should request.
// Usage: node tools/availability/export-channels.mjs [workspace-root] [output.json]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

const root = resolve(process.argv[2] || '.');
const out = resolve(process.argv[3] || resolve(root, 'reports/availability-2026-11-30/channels.json'));
const { stations, scenes, sources, sceneLabels, typeByMode, radioGenres, radioLanguages, trackList } =
  await import(pathToFileURL(resolve(root, 'public/assets/radio-catalog.js')).href);

const sampleIndexes = length => [...new Set(length ? [0, Math.floor((length - 1) / 2), length - 1] : [])];
const channels = stations.map((station, index) => {
  const tracks = station.mode === 'playlist' ? (trackList(station) ?? station.tracks ?? []) : [];
  const trackSamples = sampleIndexes(tracks.length).map(i => ({
    url: tracks[i].url ?? 'https://media.flowtunes.app/track-audio-v3/mds/' + encodeURIComponent(tracks[i]) + '.m4a',
    title: tracks[i].title ?? null,
  }));
  return {
    index,
    id: station.id,
    name: station.name,
    scene: station.scene,
    sceneLabel: sceneLabels[station.scene],
    source: station.source,
    sourceName: sources[station.source].name,
    genre: radioGenres[station.genre] ?? station.genre,
    genres: (station.genres ?? [station.genre]).map(genre => radioGenres[genre] ?? genre),
    language: station.language?.name ?? radioLanguages[station.languageCode]?.name ?? null,
    mode: station.mode,
    type: typeByMode[station.mode],
    url: station.url,
    fallback: station.fallback ?? null,
    codec: station.codec ?? null,
    bitrate: station.bitrate ?? null,
    trackCount: tracks.length,
    trackSamples,
  };
});

await mkdir(resolve(out, '..'), { recursive: true });
await writeFile(out, JSON.stringify({
  exportedAt: new Date().toISOString(),
  scenes: scenes.map(({ id, label }) => ({ id, label })),
  channelCount: channels.length,
  channels,
}, null, 1) + '\n');
console.log('Exported ' + channels.length + ' channels to ' + out);
