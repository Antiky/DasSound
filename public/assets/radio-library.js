import { directory, profiles, playlists } from './radio-data-manifest.js';

export const { scenes, sources, sceneLabels, typeByMode, radioGenres, radioLanguages } = directory;
export const stations = directory.stations.map(station => ({
  ...station,
  language: radioLanguages[station.languageCode],
}));

const loadedTracks = new Map();
const pendingTracks = new Map();
let profileRequest;

export function trackList(station) {
  return loadedTracks.get(station.id);
}

export async function loadTracks(station) {
  const file = playlists[station.id];
  if (!file) return;
  if (loadedTracks.has(station.id)) return loadedTracks.get(station.id);
  if (!pendingTracks.has(station.id)) {
    pendingTracks.set(station.id, import(file).then(({ default: tracks }) => {
      loadedTracks.set(station.id, tracks);
      return tracks;
    }).finally(() => pendingTracks.delete(station.id)));
  }
  return pendingTracks.get(station.id);
}

export function trackTitle(track, index) {
  return track?.title || '第 ' + (index + 1) + ' 首';
}

export async function loadProfile(station) {
  profileRequest ??= import(profiles).catch(error => {
    profileRequest = undefined;
    throw error;
  });
  const { default: records } = await profileRequest;
  return records[station.id] ?? {};
}
