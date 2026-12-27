const root = document.documentElement;
const buttonNames = { loop: 'Loop', reverse: 'Reverse playlist', boost: 'Volume boost', cards: 'Hide cards', cinema: 'Cinema mode', size: 'Miniplayer, fill window', popup: 'Pop-up', speed: 'Speed', filters: 'Video filters', screenshot: 'Screenshot' };
const filterLimits = { brightness: ['Brightness', 300, '%'], contrast: ['Contrast', 300, '%'], saturate: ['Saturation', 300, '%'], grayscale: ['Grayscale', 100, '%'], sepia: ['Sepia', 100, '%'], invert: ['Inversion', 100, '%'], 'hue-rotate': ['Hue rotation', 360, '\u00b0'], blur: ['Blur', 20, ' px'] };
let settings;

for (const select of document.querySelectorAll('.quality')) {
  for (const [value, name] of [[4320, '8K'], [2160, '4K'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p'], [240, '240p'], [144, '144p'], [0, 'YouTube decides']]) select.add(new Option(name, value));
}

const make = (tag, properties, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};
for (const [name, title] of Object.entries(buttonNames)) {
  document.querySelector('#buttons').append(make('label', {}, make('input', { type: 'checkbox', name }), title));
}
for (const [name, [title, max]] of Object.entries(filterLimits)) {
  document.querySelector('#filters').append(make('label', {}, title, make('span', { className: 'range' }, make('input', { type: 'range', name, max }), make('output'))));
}

const showRange = (input) => {
  input.nextElementSibling.value = input.value + (filterLimits[input.name]?.[2] ?? '%');
};

const show = () => {
  root.style.setProperty('--accent', settings.accent);
  // A control in use keeps its position, because an earlier change can still be arriving while a slider moves.
  for (const input of document.querySelectorAll('[data-key]')) {
    if (input === document.activeElement && ['range', 'number'].includes(input.type)) continue;
    const value = settings[input.dataset.key];
    if (input.type === 'checkbox') input.checked = value; else input.value = value;
  }
  for (const input of document.querySelectorAll('#buttons input')) input.checked = settings.buttons.includes(input.name);
  for (const input of document.querySelectorAll('#filters input')) if (input !== document.activeElement) input.value = settings.filters[input.name];
  document.querySelectorAll('input[type="range"]').forEach(showRange);
};

const load = async () => {
  settings = await chrome.storage.local.get(DEFAULTS);
  show();
};

// Save one change at a time. A slider can move faster than that, so only its newest position waits.
let waiting, saving = false;
const save = async (changes) => {
  waiting = { ...waiting, ...changes };
  if (saving) return;
  saving = true;
  while (waiting) {
    const next = waiting;
    waiting = null;
    await chrome.storage.local.set(next);
  }
  saving = false;
};

document.addEventListener('input', ({ target }) => {
  if (target.type === 'file' || !target.checkValidity()) return;
  const key = target.dataset.key;
  if (key) {
    save({ [key]: target.type === 'checkbox' ? target.checked : typeof DEFAULTS[key] === 'number' ? Number(target.value) : target.value });
  } else if (target.closest('#buttons')) {
    save({ buttons: [...document.querySelectorAll('#buttons input:checked')].map((input) => input.name) });
  } else {
    settings.filters[target.name] = Number(target.value);
    save({ filters: settings.filters, autoFilters: true });
  }
  if (target.type === 'range') showRange(target);
});

document.querySelector('#reset').addEventListener('click', () => chrome.storage.local.clear());

document.querySelector('#export').addEventListener('click', () => {
  const link = make('a', { href: URL.createObjectURL(new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' })), download: 'yt-light-settings.json' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
});

// Take only the settings whose values this page could have made itself.
const readSettings = (file) => {
  const valid = {};
  for (const input of document.querySelectorAll('[data-key]')) {
    const key = input.dataset.key;
    if (typeof file[key] !== typeof DEFAULTS[key]) continue;
    const test = input.cloneNode(true);
    if (test.type !== 'checkbox') test.value = file[key];
    if (test.type === 'checkbox' || (test.value === String(file[key]) && test.checkValidity())) valid[key] = file[key];
  }
  if (Array.isArray(file.buttons)) valid.buttons = Object.keys(buttonNames).filter((name) => file.buttons.includes(name));
  const filters = Object.entries(filterLimits).map(([name, [, max]]) => [name, file.filters?.[name], max]);
  if (filters.every(([, value, max]) => typeof value === 'number' && value >= 0 && value <= max)) valid.filters = Object.fromEntries(filters);
  return valid;
};
const note = document.querySelector('header p');
document.querySelector('#import').addEventListener('click', () => document.querySelector('#file').click());
document.querySelector('#file').addEventListener('change', async ({ target }) => {
  try {
    const valid = readSettings(JSON.parse(await target.files[0].text()));
    const count = Object.keys(valid).length;
    if (count) await chrome.storage.local.set(valid);
    note.textContent = count ? `Imported ${count} settings.` : 'That file has no YT Light settings.';
  } catch {
    note.textContent = 'That file could not be read as settings.';
  }
  target.value = '';
});
chrome.storage.onChanged.addListener(load);
load();

document.querySelector('#version').textContent = chrome.runtime.getManifest().version;
if (navigator.platform.startsWith('Mac')) document.querySelector('#speed-key').textContent = 'Command';
