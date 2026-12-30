const root = document.documentElement;
// What each of these is called is a text, such as name_loop.
const withShortcut = Object.keys(DEFAULTS.shortcuts);
const MAC = navigator.platform.startsWith('Mac');
const FIREFOX = location.protocol === 'moz-extension:';
const units = { 'hue-rotate': '\u00b0', blur: ' px' }; // and % for the other filters
let settings;

// The page itself has only the names of its texts. $1 in one of them is the key that changes the speed.
root.lang = t('lang');
for (const element of document.querySelectorAll('[data-text]')) element.prepend(t(element.dataset.text, t(MAC ? 'key_Command' : 'key_Ctrl')));

for (const select of document.querySelectorAll('.quality')) {
  for (const [value, name] of [[4320, '8K'], [2160, '4K'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p'], [240, '240p'], [144, '144p'], [0, t('autoQuality')]]) select.add(new Option(name, value));
}

const make = (tag, properties, ...children) => {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
};
for (const name of DEFAULTS.buttons) {
  document.querySelector('#buttons').append(make('label', {}, make('input', { type: 'checkbox', name }), t(`name_${name}`)));
}
for (const name of Object.keys(DEFAULTS.filters)) {
  document.querySelector('#filters').append(make('label', {}, t(`filter_${name.split('-')[0]}`), make('span', { className: 'range' }, make('input', { type: 'range', name, max: FILTER_MAX[name] }), make('output'))));
}

for (const name of withShortcut) {
  const title = t(`name_${name}`);
  const key = make('button', { type: 'button', className: 'key' });
  const clear = make('button', { type: 'button', className: 'clear', textContent: '\u00d7', title: t('removeShortcut'), ariaLabel: t('removeShortcutFor', title) });
  const row = make('div', { className: 'shortcut' }, make('span', {}, title), key, clear);
  row.dataset.action = name;
  document.querySelector('#shortcuts').append(row);
}
// The same text as light.js makes from a key press.
const combo = (event) => {
  if (['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(event.key)) return '';
  const { keyCode } = event;
  const key = (keyCode >= 65 && keyCode <= 90) || (keyCode >= 48 && keyCode <= 57) ? String.fromCharCode(keyCode) : event.code;
  if (!key) return '';
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Meta', key].filter(Boolean).join('+');
};
const readable = (text) => text.split('+').map((key) => {
  const name = MAC ? { Alt: 'Option', Meta: 'Command' }[key] ?? key : key;
  return ['Ctrl', 'Alt', 'Shift', 'Meta', 'Option', 'Command'].includes(name) ? t(`key_${name}`) : key;
}).join('+');
// The keys of YouTube's own list of shortcuts, and of its subtitle settings.
const youtubeKeys = /^([KMJLFCITOW]|[0-9]|Space|Enter|Escape|Home|End|Arrow\w+|Period|Comma|Slash|Equal|Minus|Shift\+(N|P|Period|Comma|Slash|Equal)|Ctrl\+Arrow(Left|Right)|Alt\+Arrow(Left|Right))$/;
let recording;
const showKeys = () => {
  for (const row of document.querySelectorAll('.shortcut')) {
    const value = settings.shortcuts[row.dataset.action];
    const key = row.querySelector('.key');
    key.textContent = recording === row.dataset.action ? t('pressKeys') : value ? readable(value) : t('noKey');
    key.ariaLabel = t('shortcutFor', t(`name_${row.dataset.action}`), key.textContent);
    row.querySelector('.clear').disabled = !value;
  }
};

const showRange = (input) => {
  input.nextElementSibling.value = input.value + (units[input.name] ?? '%');
};

// While the mini player has a dragged place, the list of corners says so. Choosing a corner then removes the place.
const showPlace = () => {
  const list = document.querySelector('[data-key="miniCorner"]');
  const own = list.querySelector('[value="dragged"]');
  if (!settings.miniPlace) return own?.remove();
  if (!own) list.add(new Option(t('dragged'), 'dragged'));
};

const show = () => {
  root.style.setProperty('--accent', settings.accent);
  showPlace();
  // A control in use keeps its position, because an earlier change can still be arriving while a slider moves.
  for (const input of document.querySelectorAll('[data-key]')) {
    if (input === document.activeElement && ['range', 'number'].includes(input.type)) continue;
    const value = settings[input.dataset.key];
    if (input.type === 'checkbox') input.checked = value;
    else input.value = input.dataset.key === 'miniCorner' && settings.miniPlace ? 'dragged' : value;
  }
  for (const input of document.querySelectorAll('#buttons input')) input.checked = settings.buttons.includes(input.name);
  for (const input of document.querySelectorAll('#filters input')) if (input !== document.activeElement) input.value = settings.filters[input.name];
  document.querySelectorAll('input[type="range"]').forEach(showRange);
  showKeys();
  const count = Object.keys(settings.channels).length;
  document.querySelector('#channels').textContent = t(count > 1 ? 'someChannels' : count ? 'oneChannel' : 'noChannels', count);
  document.querySelector('#forget').disabled = !count;
  const { problem, left } = settings.syncState;
  document.querySelector('#sync').textContent = !settings.sync ? '' : problem ? t('syncRefused', problem) : left ? t('syncFull', left) : '';
};

const load = async () => {
  settings = await chrome.storage.local.get({ ...DEFAULTS, syncState: {}, forgotten: 0 });
  settings.shortcuts = { ...DEFAULTS.shortcuts, ...settings.shortcuts };
  show();
};

// Save one change at a time. A slider can move faster than that, so only its newest position waits. When the browser cannot
// save, as on a full disk, the page says so and shows what is really saved, and the next change tries again.
let waiting, saving = false, failure;
const save = async (changes) => {
  waiting = { ...waiting, ...changes };
  if (saving) return;
  saving = true;
  while (waiting) {
    const next = waiting;
    waiting = null;
    try {
      await chrome.storage.local.set(next);
      changed(Object.keys(next));
      if (note.textContent === failure) note.textContent = t('changesApply');
    } catch (error) {
      note.textContent = failure = t('notSaved', error.message);
      load();
    }
  }
  saving = false;
};
// open.js does what a change needs besides being saved: the badge of a new version, and the sync.
const changed = (names) => {
  if (names.includes('checkUpdates')) chrome.runtime.sendMessage('look');
  if (names.includes('sync')) chrome.runtime.sendMessage('startSync');
  else if (settings.sync) chrome.runtime.sendMessage({ pushSoon: names });
};

document.addEventListener('input', ({ target }) => {
  if (target.type === 'file' || !target.checkValidity()) return;
  const key = target.dataset.key;
  if (key === 'miniCorner') {
    if (target.value !== 'dragged') save({ miniCorner: target.value, miniPlace: null });
  } else if (key) {
    save({ [key]: target.type === 'checkbox' ? target.checked : typeof DEFAULTS[key] === 'number' ? Number(target.value) : target.value });
  } else if (target.closest('#buttons')) {
    save({ buttons: [...document.querySelectorAll('#buttons input:checked')].map((input) => input.name) });
  } else {
    settings.filters[target.name] = Number(target.value);
    save({ filters: settings.filters, autoFilters: true });
  }
  if (target.type === 'range') showRange(target);
});

document.querySelector('#forget').addEventListener('click', () => save({ channels: {}, forgotten: Math.max(Date.now(), settings.forgotten + 1) }));

document.querySelector('#reset').addEventListener('click', async () => {
  // This also stops YouTube's site from bringing its copy of the old settings back.
  await chrome.storage.local.set({ recovered: true });
  await chrome.storage.local.remove(Object.keys(DEFAULTS));
  note.textContent = t('changesApply');
});

document.querySelector('#export').addEventListener('click', () => {
  const { syncState, forgotten, ...all } = settings;
  const link = make('a', { href: URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' })), download: 'yt-light-settings.json' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
});

const note = document.querySelector('header p');

const setShortcut = (action, value) => {
  const shortcuts = { ...settings.shortcuts, [action]: value };
  // A key belongs to one button only, so it leaves the one that had it.
  const other = value && withShortcut.find((name) => name !== action && shortcuts[name] === value);
  if (other) shortcuts[other] = '';
  settings.shortcuts = shortcuts;
  note.textContent = other ? t('shortcutMoved', readable(value), t(`name_${other}`))
    : youtubeKeys.test(value) ? t('shortcutTaken', readable(value)) : t('changesApply');
  save({ shortcuts });
};
const stopRecording = () => { recording = null; showKeys(); };
document.querySelector('#shortcuts').addEventListener('click', ({ target }) => {
  const action = target.closest('.shortcut')?.dataset.action;
  if (target.matches('.clear')) setShortcut(action, '');
  else if (!target.matches('.key')) return;
  recording = target.matches('.key') ? action : null;
  // Some browsers do not give a clicked button the keyboard.
  if (recording) target.focus();
  showKeys();
});
document.querySelector('#shortcuts').addEventListener('focusout', () => { if (recording) stopRecording(); });
document.querySelector('#shortcuts').addEventListener('keydown', (event) => {
  // Tab keeps its job, so the keyboard can leave the button.
  if (!recording || event.code === 'Tab') return;
  event.preventDefault();
  if (event.code === 'Escape') return stopRecording();
  const value = ['Backspace', 'Delete'].includes(event.code) ? '' : combo(event);
  if (value === '' && !['Backspace', 'Delete'].includes(event.code)) return;
  const action = recording;
  recording = null;
  setShortcut(action, value);
  showKeys();
});
document.querySelector('#import').addEventListener('click', () => document.querySelector('#file').click());
document.querySelector('#file').addEventListener('change', async ({ target }) => {
  try {
    const valid = validSettings(JSON.parse(await target.files[0].text()));
    if (valid.shortcuts) valid.shortcuts = { ...settings.shortcuts, ...valid.shortcuts };
    const count = Object.keys(valid).length;
    // A file from before 1.5.0 has only the corner of the mini player, and a dragged place would hide that.
    if (valid.miniCorner && valid.miniPlace === undefined) valid.miniPlace = null;
    note.textContent = count ? t('imported', count) : t('importNothing');
    if (count) await save(valid);
  } catch {
    note.textContent = t('importBroken');
  }
  target.value = '';
});
chrome.storage.onChanged.addListener(load);
load();

document.querySelector('#version').textContent = chrome.runtime.getManifest().version;
document.querySelector('#sync-how').textContent = t(FIREFOX ? 'syncFirefox' : navigator.brave ? 'syncBrave' : 'syncBrowser');
