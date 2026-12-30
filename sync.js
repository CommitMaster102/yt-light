// Keeps the settings the same on the computers of 1 user, through the sync of the browser. It is off at the start. open.js loads
// this file and calls it after a change. The sync storage has room for 100 KB, and for 8 KB in 1 item, so each setting is an
// item, and the list of channels is spread over 12 of them.
const PARTS = 12;
const ROOM = chrome.storage.sync.QUOTA_BYTES_PER_ITEM - 100;
const partOf = (id) => [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % PARTS;
// Chrome sorts the names inside a stored object, and Firefox keeps their order, so a value that comes back from the sync has
// the same text as before. When another computer had another order, that only leads to 1 more write.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A channel becomes [speed, volume] below its ID without the "UC" that all of them have. "forgotten" is the time when the user
// last emptied the list, so that another computer does not bring the old channels back.
const packChannels = ({ channels = {}, forgotten = 0 }) => {
  const parts = Array.from({ length: PARTS }, () => ({ forgotten, list: {} }));
  const used = Array(PARTS).fill(0);
  let left = 0;
  for (const id of Object.keys(channels).sort()) {
    const { speed = null, volume = null } = channels[id], part = partOf(id);
    const size = JSON.stringify([id, [speed, volume]]).length;
    if (used[part] + size > ROOM) { left++; continue; }
    used[part] += size;
    parts[part].list[id.slice(2)] = [speed, volume];
  }
  return { left, items: Object.fromEntries(parts.map((part, i) => [`channels${i}`, part])) };
};
const partsIn = (items) => Object.keys(items).filter((name) => /^channels\d+$/.test(name)).map((name) => items[name]).filter((part) => Number.isFinite(part?.forgotten) && part.list);
const lastForgotten = (parts) => Math.max(0, ...parts.map((part) => part.forgotten));
// The channels of both lists. Where both know a channel, the values in `more` win.
const addChannels = (all, more) => {
  const good = validSettings({ channels: more }).channels ?? {};
  return { ...all, ...Object.fromEntries(Object.entries(good).map(([id, saved]) => [id, { ...all[id], ...saved }])) };
};
const unpackChannels = (items, { channels = {}, forgotten = 0 }) => {
  const parts = partsIn(items);
  const newest = Math.max(forgotten, lastForgotten(parts));
  let all = newest > forgotten ? {} : channels;
  for (const part of parts.filter((one) => one.forgotten === newest)) {
    all = addChannels(all, Object.fromEntries(Object.entries(part.list).map(([id, value]) => [`UC${id}`, { speed: value?.[0], volume: value?.[1] }])));
  }
  return { channels: all, forgotten: newest };
};

// Take over what came from another computer.
const take = async (items, saved) => {
  const next = validSettings(items);
  if (next.shortcuts) next.shortcuts = { ...saved.shortcuts, ...next.shortcuts };
  if (Object.keys(items).some((name) => name.startsWith('channels'))) Object.assign(next, unpackChannels(items, saved));
  const changes = Object.entries(next).filter(([name, value]) => !same(value, saved[name] ?? DEFAULTS[name]));
  if (changes.length) await chrome.storage.local.set(Object.fromEntries(changes));
};

const sent = new Map();
const push = async (names) => {
  const saved = await chrome.storage.local.get(null);
  if (!saved.sync) return chrome.storage.local.remove('unsent');
  const there = await chrome.storage.sync.get(null);
  const packed = names.has('channels') ? packChannels(saved) : { items: {} };
  const items = { ...packed.items };
  for (const name of Object.keys(DEFAULTS)) if (names.has(name) && name in saved && !['sync', 'channels'].includes(name)) items[name] = saved[name];
  const isEmpty = ({ list, forgotten }) => list && !forgotten && !Object.keys(list).length;
  const changes = Object.entries(items).filter(([name, value]) => !same(value, there[name]) && (there[name] || !isEmpty(value ?? {})));
  const syncState = { ...saved.syncState, problem: '', ...(names.has('channels') && { left: packed.left }) };
  if (changes.length) {
    for (const [name, value] of changes) sent.set(name, JSON.stringify(value));
    try { await chrome.storage.sync.set(Object.fromEntries(changes)); } catch (error) {
      syncState.problem = error.message;
      sent.clear();
      for (const name of names) changed.add(name); // The next change sends these too.
    }
  }
  // The settings page shows the state.
  await chrome.storage.local.set({ syncState, unsent: [...changed] });
};

// The browser allows 120 changes a minute, and a slider makes more, so the last one waits a moment. The browser can close in
// that moment, and it stops this part half a minute after a refusal, so the names of the changes are saved too. The next change
// sends them, or open.js at the next start.
let changed = new Set(), timer;
const unsent = async () => (await chrome.storage.local.get({ unsent: [] })).unsent;
const pushSoon = async (names) => {
  for (const name of names) changed.add(name);
  for (const name of await unsent()) changed.add(name);
  await chrome.storage.local.set({ unsent: [...changed] });
  clearTimeout(timer);
  timer = setTimeout(() => {
    const now = changed;
    changed = new Set();
    inLine(() => push(now));
  }, 1500);
};
const pushRest = async () => { if ((await unsent()).length) await pushSoon([]); };
// When the user turns it on, the settings that are already in the sync win, and the others are added to it. The channels of
// both are kept, also when one of the lists was emptied before.
const startSync = async () => {
  if (!(await chrome.storage.local.get(DEFAULTS)).sync) return;
  const there = await chrome.storage.sync.get(null);
  await chrome.storage.local.set({ forgotten: lastForgotten(partsIn(there)) });
  await take(there, await chrome.storage.local.get(null));
  await push(new Set(Object.keys(DEFAULTS).filter((name) => !(name in there))));
};
chrome.storage.sync.onChanged.addListener((changes) => inLine(async () => {
  const saved = await chrome.storage.local.get(null);
  // This also hears of the changes that were made here. And a setting that the user changed a moment ago does not jump back.
  const names = Object.keys(changes).filter((name) => {
    const mine = sent.get(name) === JSON.stringify(changes[name].newValue);
    sent.delete(name);
    return !mine && !changed.has(name) && !saved.unsent?.includes(name);
  });
  if (!saved.sync || !names.length) return;
  const there = await chrome.storage.sync.get(null);
  const some = names.some((name) => name.startsWith('channels'));
  await take(Object.fromEntries(Object.entries(there).filter(([name]) => names.includes(name) || (some && name.startsWith('channels')))), saved);
}));
