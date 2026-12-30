// The part in the background. The browser starts it for a click or a message, and stops it soon after. In Firefox it is not a
// service worker, and the manifest from firefox.mjs loads these 3 files.
if (self.importScripts) importScripts('defaults.js', 'valid.js', 'sync.js');

// Jobs that read the storage and then write to it run one after the other, because several tabs can ask at the same moment.
let line = Promise.resolve();
const inLine = (job) => (line = line.then(job).catch((error) => console.error(error)));

// Open the settings from the toolbar icon or the gear button. When their tab is already open, Brave switches to it.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// The browser stores settings by the ID of the extension, so an installation with another ID cannot read the old ones.
// bridge.js sends the copy that YouTube's site still has. Any script there can change that copy, so each value is checked.
const recover = async (copy) => {
  const saved = await chrome.storage.local.get(null);
  if (saved.recovered) return;
  let found = {};
  try { found = validSettings(JSON.parse(copy)); } catch { /* A broken copy has nothing to bring back. */ }
  // What was changed since the installation stays, and a value that is the default needs no place in the storage.
  const missing = Object.entries(found).filter(([name, value]) => !(name in saved) && !same(value, DEFAULTS[name]));
  await chrome.storage.local.set({ ...Object.fromEntries(missing), recovered: true });
};

// Add what light.js learned about channels to the saved list. Any script on YouTube could send this, so each value is checked,
// and nothing is saved while the memory is off.
const remember = async (learned) => {
  const { channels, sync, rememberSpeed, rememberVolume } = await chrome.storage.local.get(DEFAULTS);
  if (!rememberSpeed && !rememberVolume) return;
  await chrome.storage.local.set({ channels: addChannels(channels, learned) });
  if (sync) pushSoon(['channels']);
};

// Look for a new version, at most once a day. Only bridge.js and the settings page ask for it, so it needs one of them open.
const DAY = 864e5;
const mine = chrome.runtime.getManifest().version;
const wanted = async () => (await chrome.storage.local.get(DEFAULTS)).checkUpdates;
const known = async () => (await chrome.storage.local.get({ update: {} })).update;
const look = async () => {
  const { checked } = await known();
  const found = {};
  if (await wanted() && !(Math.abs(Date.now() - checked) < DAY)) {
    // The time is saved first, so a closed browser or a lost connection does not lead to a second call that day.
    await chrome.storage.local.set({ update: { ...await known(), checked: Date.now(), answer: 'waiting' } });
    found.answer = 'none';
    try {
      const { tag_name: tag } = await (await fetch('https://api.github.com/repos/CommitMaster102/yt-light/releases/latest', { cache: 'no-store', signal: AbortSignal.timeout(20000) })).json();
      const [, version] = /^v(\d{1,5}(?:\.\d{1,5}){1,3})$/.exec(tag) ?? [];
      if (version) Object.assign(found, { answer: 'version', version });
    } catch { /* The settings page says that there was no answer. */ }
  }
  await tell({ ...await known(), ...found });
};
let looking;
// Save what is known, without a version that is not newer than this one, and show the badge on the toolbar icon.
const tell = async (update) => {
  if (update.version && !newer(update.version, mine)) delete update.version;
  await chrome.storage.local.set({ update });
  const version = await wanted() && update.version;
  chrome.action.setBadgeBackgroundColor({ color: '#deb887' });
  chrome.action.setBadgeText({ text: version ? t('badge') : '' });
  chrome.action.setTitle({ title: version ? t('settingsTitleNew', version) : t('settingsTitle') });
};
// The pages keep a copy of the texts until this changes: with a new version, and with another language, which takes a restart of
// the browser.
const freshTexts = () => chrome.storage.local.set({ started: `${Date.now()} ${chrome.i18n.getUILanguage()} ` });
chrome.runtime.onStartup.addListener(async () => {
  const { started } = await chrome.storage.local.get('started');
  if (!started?.endsWith(` ${chrome.i18n.getUILanguage()} `)) await freshTexts();
  await pushRest();
});
// After an update from the settings page, that page opens again and says so. The browser closed it with the old version.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await freshTexts();
  if (reason !== 'update') return;
  await pushRest();
  const { restart, ...update } = await known();
  const asked = Date.now() - restart < 60000;
  await tell(asked ? { ...update, done: true } : update);
  if (asked) chrome.runtime.openOptionsPage();
});

// Each message is the name of a job, or an object with the name and what the job needs.
const jobs = {
  settings: () => chrome.runtime.openOptionsPage(),
  // GitHub can be slow, so nothing else waits for this.
  look: () => (looking ??= look().finally(() => { looking = null; })),
  recover: (copy) => inLine(() => recover(copy)),
  remember: (learned) => inLine(() => remember(learned)),
  startSync: () => inLine(startSync),
  pushSoon,
};
chrome.runtime.onMessage.addListener((message, sender, answer) => {
  const [name, value] = typeof message === 'string' ? [message] : Object.entries(message)[0];
  Promise.resolve(jobs[name](value)).finally(() => answer());
  return true;
});
