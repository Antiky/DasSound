import { get, textElement } from './radio-view.js?v=5';

export function setupFacets(definitions, onChange, saved) {
  const menus = [];
  const selections = {};
  const renderers = [];

  for (const { id, label, options } of definitions) {
    const root = get(id + '-filter');
    const trigger = root.querySelector('summary');
    const allLabel = trigger.textContent;
    const summaryLabel = textElement('span', 'facet-summary-label', allLabel);
    const summaryCount = document.createElement('span');
    const summaryText = document.createElement('span');
    summaryText.className = 'facet-summary-text';
    summaryText.append(summaryLabel, summaryCount);
    trigger.replaceChildren(summaryText);
    const checked = new Set();
    const inputs = new Map();
    const labels = new Map();
    selections[id] = checked;
    menus.push(root);

    const panel = document.createElement('div');
    panel.className = 'facet-panel';
    const clear = textElement('button', 'facet-clear', allLabel);
    clear.type = 'button';
    clear.setAttribute('aria-pressed', 'true');
    const choices = document.createElement('div');
    choices.className = 'facet-choices';
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', label);
    panel.append(clear, choices);
    root.append(panel);

    clear.addEventListener('click', () => {
      checked.clear();
      for (const input of inputs.values()) input.checked = false;
      onChange();
    });

    for (const [value, name] of options) {
      const choice = document.createElement('label');
      choice.className = 'facet-choice';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = value;
      input.checked = Array.isArray(saved?.[id]) && saved[id].includes(value);
      if (input.checked) checked.add(value);
      inputs.set(value, input);
      input.addEventListener('change', () => {
        if (input.checked) checked.add(value);
        else checked.delete(value);
        onChange();
      });
      const optionLabel = textElement('span', '', name);
      labels.set(value, optionLabel);
      choice.append(input, optionLabel);
      choices.append(choice);
    }

    renderers.push((counts, matchedTotal) => {
      const { total, values } = counts[id];
      const selectedLabels = [];
      let selectedName;
      for (const [value, name] of options) {
        const optionLabel = labels.get(value);
        const text = name + '(' + (values.get(value) ?? 0) + ')';
        if (optionLabel.textContent !== text) optionLabel.textContent = text;
        if (checked.has(value)) {
          selectedName = name;
          selectedLabels.push(text);
        }
      }

      const size = checked.size;
      const allText = allLabel + '(' + total + ')';
      const name = size > 1 ? label + ' ' + size + ' 项' : selectedName ?? allLabel;
      const count = '(' + (size ? matchedTotal : total) + ')';
      if (summaryLabel.textContent !== name) summaryLabel.textContent = name;
      if (summaryCount.textContent !== count) summaryCount.textContent = count;
      if (clear.textContent !== allText) clear.textContent = allText;
      root.classList.toggle('facet-active', size > 0);
      clear.setAttribute('aria-pressed', String(size === 0));
      trigger.title = size ? selectedLabels.join('、') : allText;
    });

    root.addEventListener('toggle', () => {
      if (root.open) {
        for (const other of menus) if (other !== root) other.open = false;
      }
    });
    root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !root.open) return;
      event.preventDefault();
      root.open = false;
      trigger.focus();
    });
  }

  document.addEventListener('click', (event) => {
    for (const menu of menus) if (menu.open && !menu.contains(event.target)) menu.open = false;
  });

  return {
    selections,
    renderCounts(counts, total) {
      for (const render of renderers) render(counts, total);
    },
  };
}
