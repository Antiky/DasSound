import { sceneLabels, radioGenres } from './radio-library.js?v=1';

const get = (id) => document.getElementById(id);
function textElement(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function icon(name, className = '') {
  const node = document.createElement('i');
  node.className = ('icon icon-' + name + ' ' + className).trim();
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function makeTags(station) {
  const tags = textElement('span', 'radio-tags', '');
  const scene = textElement('span', 'radio-tag radio-tag-scene', sceneLabels[station.scene]);
  scene.title = '场景 · ' + scene.textContent;
  tags.append(scene);
  // Primary genre first, then any additional genre tags.
  for (const genre of station.genres ?? [station.genre]) {
    const tag = textElement('span', 'radio-tag radio-tag-genre', radioGenres[genre]);
    tag.title = '曲风 · ' + tag.textContent;
    tags.append(tag);
  }
  return tags;
}

export { get, textElement, icon, makeTags };
