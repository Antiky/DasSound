import { scenes, sources as baseSources, stations as baseStations } from './radio-data.js?v=6';
import { flowTracks } from './flow-tracks.js?v=3';
import { extraSources, extraStations } from './radio-extra.js?v=6';
import { importedSources, importedStations } from './radio-imported.js?v=2';
import { stationMetadata } from './radio-metadata.js?v=6';
import { languageByStation, radioLanguages } from './radio-language.js?v=3';
import { genreByStation, radioGenres } from './radio-genres.js?v=2';
import { retestSources, retestStations } from './radio-retest-sources.js?v=2';
import { coverAdditions } from './radio-cover-additions.js';
import { incomingSources, incomingStations } from './radio-imported-incoming.js';
import { applyProgrammingReview } from './radio-programming.js';
import { broadcastGenres } from './radio-broadcast-metadata.js';
import { directoryEvidence } from './radio-directory-evidence.js';

const sources = { ...baseSources, ...extraSources, ...importedSources, ...retestSources, ...incomingSources };
const sceneLabels = Object.fromEntries(scenes.map(scene => [scene.id, scene.label]));
const typeByMode = { playlist: 'playlist', live: 'broadcast', hls: 'broadcast', loop: 'single', track: 'single' };
const stationRecords = [...baseStations, ...extraStations, ...importedStations, ...retestStations, ...incomingStations].map((station) => {
  const metadata = stationMetadata[station.id];
  const coverAddition = !(metadata?.cover ?? station.cover) ? coverAdditions[station.id] : undefined;
  const recordedLanguage = metadata?.languageCode ?? station.languageCode ?? languageByStation[station.id];
  const languageCode = Object.hasOwn(radioLanguages, recordedLanguage) ? recordedLanguage : 'und';
  const recordedGenre = metadata?.genre ?? station.genre ?? genreByStation[station.id];
  const genre = Object.hasOwn(radioGenres, recordedGenre) ? recordedGenre : 'variety';
  // Multi-genre tags: primary first, extras limited to the same vocabulary.
  const genreSet = Array.isArray(station.genres) ? station.genres : metadata?.genres;
  const genres = Array.isArray(genreSet)
    ? [...new Set([genre, ...genreSet.filter(g => Object.hasOwn(radioGenres, g))])]
    : [genre];
  return {
    ...station,
    ...metadata,
    ...coverAddition,
    genre,
    genres,
    languageCode,
    language: radioLanguages[languageCode],
  };
});
const stations = stationRecords.map(station => {
  const evidence = directoryEvidence[station.id];
  const reviewed = applyProgrammingReview(station, broadcastGenres[station.id], radioGenres, evidence);
  return { ...reviewed, directoryRegion: evidence?.country, language: radioLanguages[reviewed.languageCode] };
});

function sourcePage(station) {
  return station.origin ?? sources[station.source].url;
}

function trackList(station) {
  return station.tracks ?? flowTracks[station.url];
}

function trackTitle(track, index) {
  return track?.title || '第 ' + (index + 1) + ' 首';
}

export { scenes, sources, stationRecords, stations, sceneLabels, typeByMode, radioGenres, radioLanguages, sourcePage, trackList, trackTitle };
