import { readPreference, writePreference } from './preferences.js?v=2';

const themeKey = 'das.theme';
const paletteKey = 'das.palette';
const palettes = {
  pine: '松林',
  ocean: '深海',
  iris: '鸢尾',
  amber: '琥珀',
  rose: '玫瑰',
  clay: '赤陶',
  glacier: '冰川',
  graphite: '石墨',
};

const root = document.documentElement;
const theme = document.getElementById('theme');
const themeColor = document.querySelector('meta[name="theme-color"]');

const controls = document.createElement('div');
controls.className = 'header-controls';
theme.before(controls);
const paletteTrigger = document.createElement('button');
paletteTrigger.type = 'button';
paletteTrigger.id = 'open-palettes';
paletteTrigger.className = 'icon-button';
paletteTrigger.setAttribute('aria-haspopup', 'dialog');
paletteTrigger.setAttribute('aria-controls', 'palette-dialog');
paletteTrigger.innerHTML = '<span class="palette-swatch" aria-hidden="true"></span>';
controls.append(paletteTrigger, theme);

const dialog = document.createElement('dialog');
dialog.id = 'palette-dialog';
dialog.setAttribute('aria-labelledby', 'palette-title');
dialog.innerHTML = `
  <div class="dialog-heading">
    <h2 id="palette-title">配色</h2>
    <form method="dialog">
      <button class="icon-button" aria-label="关闭配色"><i class="icon icon-x" aria-hidden="true"></i></button>
    </form>
  </div>
  <div class="palette-modes" role="group" aria-label="日夜模式">
    <button class="text-button" type="button" data-mode="light"><i class="icon icon-sun" aria-hidden="true"></i>白天</button>
    <button class="text-button" type="button" data-mode="dark"><i class="icon icon-moon" aria-hidden="true"></i>夜晚</button>
  </div>
  <div class="palette-options" role="group" aria-label="页面配色"></div>
`;
document.body.append(dialog);
const modeButtons = dialog.querySelectorAll('[data-mode]');
const options = dialog.querySelector('.palette-options');
const paletteButtons = new Map();

for (const [id, name] of Object.entries(palettes)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'palette-choice';
  button.innerHTML = `
    <span class="palette-pair" aria-hidden="true">
      <span class="palette-preview" data-palette="${id}" data-theme="light"></span>
      <span class="palette-preview" data-palette="${id}" data-theme="dark"></span>
    </span>
    <span>${name}</span>
  `;
  button.addEventListener('click', () => {
    setAppearance(id, root.dataset.theme);
    writePreference(paletteKey, id);
  });
  paletteButtons.set(id, button);
  options.append(button);
}

function setAppearance(palette, mode) {
  const light = mode === 'light';
  const label = light ? '切换至夜晚模式' : '切换至白天模式';
  root.dataset.palette = Object.hasOwn(palettes, palette) ? palette : 'pine';
  root.dataset.theme = light ? 'light' : 'dark';
  theme.title = label;
  theme.setAttribute('aria-label', label);
  theme.firstElementChild.className = 'icon icon-' + (light ? 'moon' : 'sun');
  themeColor.content = getComputedStyle(root).getPropertyValue('--background').trim();

  const paletteLabel = '选择配色，当前为' + palettes[root.dataset.palette];
  paletteTrigger.title = paletteLabel;
  paletteTrigger.setAttribute('aria-label', paletteLabel);
  for (const [id, button] of paletteButtons) {
    button.setAttribute('aria-pressed', String(id === root.dataset.palette));
  }
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === root.dataset.theme));
  }
}

function setMode(mode) {
  setAppearance(root.dataset.palette, mode);
  writePreference(themeKey, mode);
}

setAppearance(readPreference(paletteKey), readPreference(themeKey));
theme.addEventListener('click', () => setMode(root.dataset.theme === 'light' ? 'dark' : 'light'));
for (const button of modeButtons) {
  button.addEventListener('click', () => setMode(button.dataset.mode));
}
paletteTrigger.addEventListener('click', () => {
  dialog.showModal();
  paletteButtons.get(root.dataset.palette).focus();
});
dialog.addEventListener('close', () => paletteTrigger.focus());
