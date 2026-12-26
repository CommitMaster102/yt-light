// Pass the saved settings to light.js, which runs inside the page and cannot read them itself.
(() => {
  const root = document.documentElement;

  const send = (settings) => {
    root.classList.toggle('ytl-theme', settings.theme);
    root.style.setProperty('--ytl', settings.accent);
    const text = JSON.stringify(settings);
    // light.js reads this copy at the start of the next page, before the saved settings can arrive.
    try { if (localStorage.getItem('yt-light-settings') !== text) localStorage.setItem('yt-light-settings', text); } catch { /* Storage can be blocked in an embedded player. */ }
    document.dispatchEvent(new CustomEvent('yt-light', { detail: text }));
  };
  const load = () => chrome.storage.local.get(DEFAULTS).then(send);

  load();
  chrome.storage.onChanged.addListener(load);
  document.addEventListener('yt-light-open', () => chrome.runtime.sendMessage('settings'));

  // The buttons under the video can save these settings. Any script on the page could send this event, so check each value.
  const valid = {
    hideCards: (value) => typeof value === 'boolean',
    autoFilters: (value) => typeof value === 'boolean',
    boost: (value) => value >= 1 && value <= 10,
    size: (value) => /^(\d{2}|100|wide|full)$/.test(value),
    filters: (value) => Object.keys(DEFAULTS.filters).every((name) => Number.isFinite(value?.[name])),
  };
  document.addEventListener('yt-light-save', ({ detail }) => {
    const changes = Object.entries(JSON.parse(detail)).filter(([name, value]) => valid[name]?.(value));
    chrome.storage.local.set(Object.fromEntries(changes));
  });
})();
