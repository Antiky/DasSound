import { scenes, sources, stations, sceneLabels, typeByMode, radioGenres } from './radio-library.js?v=1';
import { radioRegions, stationRegion } from './radio-regions.js?v=3';
import { setupFacets } from './radio-filters.js?v=7';
import { setupReorder } from './radio-reorder.js?v=1';
import { get, icon, makeTags, textElement } from './radio-view.js?v=5';
import { readPreference, writePreference } from './preferences.js?v=2';

const favoritesId = 'favorites';
const batchSize = 12;
const categories = [{ id: favoritesId, label: '收藏' }, ...scenes];
const sceneOptions = [{ id: '', label: '全部' }, ...categories];

function moveBeforeOrAfter(order, id, target, after) {
  const index = order.indexOf(id);
  if (index < 0 || id === target || !order.includes(target)) return;
  order.splice(index, 1);
  order.splice(order.indexOf(target) + Number(after), 0, id);
}

function placeInOrder(parent, elements) {
  let next = parent.firstElementChild;
  for (const element of elements) {
    if (element === next) next = next.nextElementSibling;
    else parent.insertBefore(element, next);
  }
  while (next) {
    const remove = next;
    next = next.nextElementSibling;
    remove.remove();
  }
}

export function setupDirectory(onStationSelect) {
  const tiles = new Map();
  const favoriteTiles = new Map();
  const stationsById = new Map(stations.map(station => [station.id, station]));
  const scenesById = new Map(scenes.map(scene => [scene.id, scene]));
  const sections = new Map();
  const stationOrders = new Map();
  const matchingBySection = new Map();
  const pageLimits = new Map();
  const sceneButtons = new Map();
  const stationMoves = new Map();
  const filters = get('scene-filters');
  const list = get('station-list');
  let playingStationId = null;
  const search = get('station-search');
  const savedFilters = readPreference('das.radio.filters');
  const validScenes = new Set(categories.map(({ id }) => id));
  const selectedScenes = new Set(Array.isArray(savedFilters?.scenes)
    ? savedFilters.scenes.filter(id => validScenes.has(id)) : []);
  const savedFavorites = readPreference('das.radio.favorites', []);
  const favorites = new Set(Array.isArray(savedFavorites) ? savedFavorites.filter(id => stationsById.has(id)) : []);
  const availableRegions = new Set(stations.map(station => station.regionCode));
  const filterRecords = stations.map(station => {
    const genre = station.genres ?? [station.genre];
    const source = new Set([station.source]);
    if (station.id === 'freecodecamp-coderadio') source.add('lin');
    return {
      id: station.id,
      scene: station.scene,
      facets: { source: [...source], genre, region: [station.regionCode], type: [typeByMode[station.mode]] },
      searchText: [
        station.name, station.description, sources[station.source].name, sceneLabels[station.scene],
        genre.map(id => radioGenres[id]).join(' '), stationRegion(station).name, station.trackSearch,
      ].join(' ').toLowerCase(),
    };
  });

  if (!favorites.size) selectedScenes.delete(favoritesId);

  const savedOrder = readPreference('das.radio.sceneOrder', []);
  const savedCategoryOrder = Array.isArray(savedOrder) ? savedOrder : savedOrder?.order;
  const categoryOrder = [...new Set([
    ...(Array.isArray(savedCategoryOrder) ? savedCategoryOrder.filter(id => validScenes.has(id)) : []),
    ...validScenes,
  ])];
  let defaultFavoritesPosition = categoryOrder[0] === favoritesId && savedOrder?.defaultFavoritesPosition !== false;
  let sectionOrder;
  for (const { id, label } of sceneOptions) {
    const button = textElement('button', 'scene-filter', label);
    button.type = 'button';
    if (id) {
      button.dataset.orderId = id;
      button.title = '长按拖动调整顺序';
      button.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown');
    }
    button.addEventListener('click', () => {
      if (!id || id === favoritesId) {
        const selectFavorites = id === favoritesId && !selectedScenes.has(favoritesId);
        selectedScenes.clear();
        if (selectFavorites) selectedScenes.add(favoritesId);
      } else {
        selectedScenes.delete(favoritesId);
        if (selectedScenes.has(id)) selectedScenes.delete(id);
        else selectedScenes.add(id);
      }
      updateFilters();
    });
    sceneButtons.set(id, button);
    filters.append(button);
  }

  const definitions = [
    { id: 'source', label: '来源', options: Object.entries(sources).map(([id, source]) => [id, source.name]) },
    { id: 'genre', label: '曲风', options: Object.entries(radioGenres) },
    { id: 'region', label: '地区', options: Object.entries(radioRegions)
      .filter(([id]) => availableRegions.has(id))
      .map(([id, region]) => [id, region.name]) },
    { id: 'type', label: '类型', options: [['playlist', '曲库歌单'], ['broadcast', '电台广播'], ['single', '单曲 / 循环']] },
  ];
  const facetIds = definitions.map(({ id }) => id);
  const { selections, renderCounts } = setupFacets(definitions, updateFilters, savedFilters?.facets);

  function toggleFavorite(id, button) {
    const remove = favorites.delete(id);
    if (!remove) favorites.add(id);
    const wasInFavorites = selectedScenes.has(favoritesId);
    const restoreFocus = remove && favoriteTiles.get(id)?.contains(button);
    if (!favorites.size) selectedScenes.delete(favoritesId);
    const original = tiles.get(id)?.querySelector('.station-favorite');
    if (original) renderFavoriteButton(original, id);
    favoriteTiles.delete(id);
    if (remove) stationOrders.set(favoritesId, stationOrders.get(favoritesId).filter(item => item !== id));
    else stationOrders.get(favoritesId).push(id);
    writePreference('das.radio.favorites', [...favorites]);
    if (wasInFavorites && !favorites.size) updateFilters();
    else filterStations();
    if (restoreFocus) {
      const next = sections.get(favoritesId).querySelector('.station-tile .station-favorite');
      const original = tiles.get(id)?.querySelector('.station-favorite');
      const fallback = sceneButtons.get(favorites.size ? favoritesId : '');
      (next ?? (wasInFavorites ? fallback : original) ?? fallback).focus({ preventScroll: true });
    }
  }

  function renderFavoriteButton(button, id) {
    const saved = favorites.has(id);
    button.setAttribute('aria-pressed', String(saved));
    button.title = saved ? '取消收藏' : '收藏';
    button.firstElementChild.textContent = saved ? '★' : '☆';
  }

  for (const scene of categories) {
    const section = document.createElement('section');
    section.className = 'station-section';
    section.dataset.scene = scene.id;
    const heading = textElement('h2', '', scene.label);
    heading.id = 'stations-' + scene.id;
    section.setAttribute('aria-labelledby', heading.id);
    const grid = document.createElement('div');
    grid.className = 'station-grid';
    const more = textElement('button', 'text-button station-more', '');
    more.type = 'button';
    more.hidden = true;
    more.addEventListener('click', () => {
      const last = grid.lastElementChild;
      pageLimits.set(scene.id, (pageLimits.get(scene.id) ?? batchSize) + batchSize);
      filterStations();
      (last?.nextElementSibling ?? grid.firstElementChild)?.querySelector('.station-play')?.focus();
    });
    section.append(heading, grid, more);
    sections.set(scene.id, section);

    const savedMoves = readPreference('das.radio.order.' + scene.id, []);
    const moves = Array.isArray(savedMoves)
      ? savedMoves.filter(move => Array.isArray(move) && typeof move[2] === 'boolean') : [];
    stationMoves.set(scene.id, moves);
    const order = scene.id === favoritesId
      ? [...favorites]
      : stations.filter(item => item.scene === scene.id).map(({ id }) => id);
    for (const move of moves) moveBeforeOrAfter(order, ...move);
    stationOrders.set(scene.id, order);
  }

  function makeTile(station) {
    const tile = document.createElement('div');
    tile.className = 'station-tile';
    tile.dataset.station = station.id;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'station-play';
    card.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown');
    const mark = document.createElement('span');
    mark.className = 'station-mark';
    const sceneIcon = icon(scenesById.get(station.scene).icon);
    mark.append(sceneIcon);
    if (station.cover128) {
      const cover = document.createElement('img');
      cover.className = 'station-thumbnail';
      cover.alt = '';
      cover.width = 128;
      cover.height = 128;
      cover.loading = 'lazy';
      cover.decoding = 'async';
      cover.addEventListener('load', () => {
        mark.classList.add('station-mark-covered');
        sceneIcon.hidden = true;
      }, { once: true });
      cover.addEventListener('error', () => cover.remove(), { once: true });
      cover.src = station.cover128;
      mark.append(cover);
    }
    const details = document.createElement('span');
    details.className = 'station-details';
    const title = document.createElement('span');
    title.className = 'station-title';
    const region = stationRegion(station);
    title.append(textElement('span', 'station-name', station.name));
    if (region.label) {
      const badge = textElement('span', 'station-region', region.label);
      badge.title = region.name;
      badge.setAttribute('role', 'img');
      badge.setAttribute('aria-label', region.name);
      title.append(badge);
    }
    details.append(
      title,
      textElement('span', 'station-desc', station.description),
      makeTags(station),
      textElement('span', 'station-source', sources[station.source].name),
    );
    card.append(mark, details, icon('player-play', 'station-action'));
    renderStationButton(card, station.id === playingStationId);
    card.addEventListener('click', () => onStationSelect(station));
    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'station-favorite';
    favorite.setAttribute('aria-label', '收藏 ' + station.name);
    const star = document.createElement('span');
    star.setAttribute('aria-hidden', 'true');
    favorite.append(star);
    renderFavoriteButton(favorite, station.id);
    favorite.addEventListener('click', () => toggleFavorite(station.id, favorite));
    tile.append(card, favorite);
    return tile;
  }

  const empty = textElement('p', 'empty-stations', '没有找到匹配的电台。');
  list.append(empty);
  const reorderStatus = textElement('span', 'sr-only', '');
  reorderStatus.setAttribute('role', 'status');
  filters.after(reorderStatus);

  function renderSceneButtons(counts, total) {
    sceneButtons.get(favoritesId).hidden = !favorites.size;
    for (const { id, label } of sceneOptions) {
      const button = sceneButtons.get(id);
      const text = label + '(' + (id ? counts.get(id) ?? 0 : total) + ')';
      if (button.textContent !== text) button.textContent = text;
      button.setAttribute('aria-pressed', String(id ? selectedScenes.has(id) : !selectedScenes.size));
    }
  }

  function placeCategories() {
    placeInOrder(filters, [sceneButtons.get(''), ...categoryOrder.map(id => sceneButtons.get(id))]);
    sectionOrder = [...categoryOrder];
    if (defaultFavoritesPosition) {
      moveBeforeOrAfter(sectionOrder, favoritesId, 'coding', false);
    }
    placeInOrder(list, [...sectionOrder.map(id => sections.get(id)), empty]);
  }

  function adjacentStation(id, direction) {
    let order = [...new Set(sectionOrder.flatMap(scene => matchingBySection.get(scene) ?? []))];
    if (!order.length || (order.length === 1 && order[0] === id)) {
      const sceneOrder = stationOrders.get(stationsById.get(id)?.scene);
      order = sceneOrder?.length > 1
        ? sceneOrder
        : sectionOrder.filter(scene => scene !== favoritesId).flatMap(scene => stationOrders.get(scene));
    }
    if (!order.length) return;
    const index = order.indexOf(id);
    const next = index < 0
      ? (direction < 0 ? order.at(-1) : order[0])
      : order[(index + direction + order.length) % order.length];
    if (next !== id) return stationsById.get(next);
  }

  function renderStationButton(card, playing) {
    card.setAttribute('aria-pressed', String(playing));
    card.lastElementChild.className = 'icon icon-player-' + (playing ? 'pause' : 'play') + ' station-action';
  }

  function setStationPlaying(id, playing) {
    playingStationId = playing ? id : null;
    const tile = tiles.get(id);
    const favorite = favoriteTiles.get(id);
    if (tile) renderStationButton(tile.firstElementChild, playing);
    if (favorite) renderStationButton(favorite.firstElementChild, playing);
  }

  function filterStations() {
    const query = search.value.trim().toLowerCase();
    const activeFacets = facetIds.filter(id => selections[id].size);
    const showAll = selectedScenes.size === 0;
    const inFavorites = selectedScenes.has(favoritesId);
    const matched = new Set();
    const sceneCounts = new Map();
    let sceneTotal = 0;
    const facetCounts = Object.fromEntries(facetIds.map(id => [id, { total: 0, values: new Map() }]));
    for (const { id, scene, facets, searchText } of filterRecords) {
      if (!searchText.includes(query)) continue;

      // A channel rejected by one filter still counts as an option in that filter's menu.
      const missedFacets = activeFacets.filter(key => !facets[key].some(value => selections[key].has(value)));
      if (missedFacets.length > 1) continue;
      const matchesFacets = missedFacets.length === 0;
      const favorite = favorites.has(id);
      if (matchesFacets) {
        sceneTotal += 1;
        sceneCounts.set(scene, (sceneCounts.get(scene) ?? 0) + 1);
        if (favorite) sceneCounts.set(favoritesId, (sceneCounts.get(favoritesId) ?? 0) + 1);
      }
      if (!showAll && !(inFavorites ? favorite : selectedScenes.has(scene))) continue;
      if (matchesFacets) matched.add(id);
      for (const key of missedFacets.length ? missedFacets : facetIds) {
        const counts = facetCounts[key];
        counts.total += 1;
        for (const value of facets[key]) counts.values.set(value, (counts.values.get(value) ?? 0) + 1);
      }
    }
    const total = matched.size;
    renderSceneButtons(sceneCounts, sceneTotal);
    renderCounts(facetCounts, total);
    for (const [id, section] of sections) {
      const show = showAll || (inFavorites ? id === favoritesId : selectedScenes.has(id));
      const items = show ? stationOrders.get(id).filter(item => matched.has(item)) : [];
      matchingBySection.set(id, items);
      section.hidden = !items.length;
      const [, grid, more] = section.children;
      if (!items.length) {
        if (grid.firstChild) grid.replaceChildren();
        more.hidden = true;
        continue;
      }
      const limit = showAll && id !== favoritesId ? (pageLimits.get(id) ?? batchSize) : items.length;
      const cards = id === favoritesId ? favoriteTiles : tiles;
      placeInOrder(grid, items.slice(0, limit).map(item => {
        if (!cards.has(item)) cards.set(item, makeTile(stationsById.get(item)));
        return cards.get(item);
      }));
      const remaining = items.length - limit;
      more.hidden = remaining <= 0;
      more.textContent = '显示更多（' + Math.max(0, remaining) + '）';
    }
    get('station-count').textContent = total + ' 个频道';
    empty.hidden = total !== 0;
  }

  function updateFilters() {
    writePreference('das.radio.filters', {
      scenes: [...selectedScenes],
      facets: Object.fromEntries(Object.entries(selections).map(([id, values]) => [id, [...values]])),
    });
    pageLimits.clear();
    filterStations();
  }

  setupReorder(filters, '.scene-filter[data-order-id]', (item, target, after) => {
    const id = item.dataset.orderId;
    const targetId = target.dataset.orderId;
    if (id === favoritesId || targetId === favoritesId) defaultFavoritesPosition = false;
    moveBeforeOrAfter(categoryOrder, id, targetId, after);
    placeCategories();
    writePreference('das.radio.sceneOrder', { order: categoryOrder, defaultFavoritesPosition });
    reorderStatus.textContent = item.textContent + '顺序已调整';
  });
  setupReorder(list, '.station-tile', (item, target, after) => {
    const id = item.closest('.station-section').dataset.scene;
    const move = [item.dataset.station, target.dataset.station, after];
    const moves = stationMoves.get(id);
    if (moves.at(-1)?.[0] === move[0]) moves.pop();
    moves.push(move);
    moveBeforeOrAfter(stationOrders.get(id), ...move);
    filterStations();
    writePreference('das.radio.order.' + id, moves);
    reorderStatus.textContent = item.querySelector('.station-name').textContent + '顺序已调整';
  }, get('playback-dock'));

  search.value = '';
  search.disabled = false;
  search.addEventListener('input', () => {
    pageLimits.clear();
    filterStations();
  });
  placeCategories();
  filterStations();
  return { setStationPlaying, adjacentStation };
}
