import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const assets = resolve(process.argv[2] || 'public/assets');
const { stations, scenes, sources, sceneLabels, typeByMode, radioGenres, radioLanguages, trackList } =
  await import(pathToFileURL(resolve(assets, 'radio-catalog.js')));
const { resolveRegion } = await import(pathToFileURL(resolve(assets, 'radio-regions.js')));
const output = resolve(assets, 'catalog');
await mkdir(output, { recursive: true });
const coverIndex = resolve(assets, 'covers', 'manifest.json');
const cachedCovers = existsSync(coverIndex) ? JSON.parse(await readFile(coverIndex, 'utf8')) : {};

// Within a scene the default order follows the latest availability ranking (smoothest first).
// Channels missing from the ranking keep their relative order after the ranked ones.
async function rankedStations(list) {
  const file = resolve(assets, 'radio-ranking.json');
  if (!existsSync(file)) return list;
  const { order } = JSON.parse(await readFile(file, 'utf8'));
  const ordered = [...list];
  for (const scene of new Set(list.map(station => station.scene))) {
    const members = list.filter(station => station.scene === scene);
    const slots = members.map(station => list.indexOf(station));
    const rank = new Map((order[scene] ?? []).map((id, index) => [id, index]));
    const unknown = [...rank.keys()].filter(id => !members.some(station => station.id === id));
    if (unknown.length) console.warn(`radio-ranking.json lists unknown channels in ${scene}: ${unknown.join(', ')}`);
    members.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
    members.forEach((station, index) => { ordered[slots[index]] = station; });
  }
  return ordered;
}
const ordered = await rankedStations(stations);

async function writeAsset(label, value) {
  const body = 'export default ' + JSON.stringify(value) + ';\n';
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 16);
  const file = label + '-' + hash + '.js';
  await writeFile(resolve(output, file), body);
  return './catalog/' + file;
}

const directoryFields = ['id', 'name', 'description', 'source', 'scene', 'genre', 'genres', 'languageCode', 'regionCode', 'mode', 'url', 'fallback', 'codec', 'bitrate', 'cover', 'nowPlaying', 'trackTitle', 'trackArtist'];
const ids = new Set();
const directory = [];
const details = {};
const playlists = {};
for (const station of ordered) {
  const { id, mode, tracks: embeddedTracks, language, ...fields } = station;
  if (!id || ids.has(id) || !sources[station.source] || !sceneLabels[station.scene] || !typeByMode[mode]) {
    throw new Error('Invalid or duplicate channel: ' + id);
  }
  ids.add(id);
  const summary = Object.fromEntries(directoryFields.map(key => [key, station[key]]));
  const coverFile = cachedCovers[station.cover];
  if (/^[0-9a-f]{16}\.webp$/.test(coverFile) && existsSync(resolve(assets, 'covers', coverFile))) {
    summary.cover128 = '/sound/assets/covers/' + coverFile + '?v=1';
  }
  summary.regionCode = resolveRegion(station, sources[station.source]);
  if (station.origin) summary.origin = station.origin;
  const tracks = trackList(station);
  if (mode === 'playlist') {
    if (!tracks?.length) throw new Error('Missing tracks for ' + id);
    summary.trackCount = tracks.length;
    if (embeddedTracks) {
      summary.trackSearch = embeddedTracks.flatMap(track => [track?.title, track?.description]).filter(Boolean).join(' ');
    }
    playlists[id] = await writeAsset('playlist', tracks);
  }
  directory.push(summary);
  details[id] = Object.fromEntries(Object.entries(fields).filter(([key]) => !directoryFields.includes(key)));
}
const data = await writeAsset('directory', { stations: directory, scenes, sources, sceneLabels, typeByMode, radioGenres, radioLanguages });
// Profiles are looked up by id, so keep them in source order: the file then stays byte-identical
// across builds and open tabs keep using the copy they already have.
const profiles = await writeAsset('details', Object.fromEntries(stations.map(station => [station.id, details[station.id]])));
const manifest = 'export { default as directory } from ' + JSON.stringify(data) + ';\n' +
  'export const profiles = ' + JSON.stringify(profiles) + ';\n' +
  'export const playlists = ' + JSON.stringify(playlists) + ';\n';
await writeFile(resolve(assets, 'radio-data-manifest.js'), manifest);
console.log('Built ' + directory.length + ' station summaries and ' + Object.keys(playlists).length + ' playlists.');
