// Pass the saved settings to light.js, which runs inside the page and cannot read them itself.
(() => {
  const root = document.documentElement;
  const COPY = 'yt-light-settings';
  const DAY = 864e5;
  const MUSIC = location.hostname === 'music.youtube.com';
  // A page of YouTube itself, not a player or a chat inside another page.
  const SITE = top === self && (MUSIC || location.hostname === 'www.youtube.com');
  let settings, update, started;

  const send = (keep) => {
    // A shortcut that was added after the user saved the others gets its default.
    settings.shortcuts = { ...DEFAULTS.shortcuts, ...settings.shortcuts };
    root.classList.toggle('ytl-theme', settings.theme && !MUSIC);
    root.style.setProperty('--ytl', settings.accent);
    // light.js marks the gear button when "update" holds a version, and looks for the texts of the start in "texts".
    const text = JSON.stringify({ ...settings, update: settings.checkUpdates ? update.version : undefined, texts: started });
    // light.js reads this copy at the start of the next page, before the saved settings can arrive.
    try { if (keep && localStorage.getItem(COPY) !== text) localStorage.setItem(COPY, text); } catch { /* Storage can be blocked in an embedded player. */ }
    document.dispatchEvent(new CustomEvent('yt-light', { detail: text }));
  };
  // A new installation first gets back what the copy still has from an earlier one, before the copy is written again.
  let asked = false;
  const recover = async () => {
    asked = true;
    let copy = null;
    try { copy = localStorage.getItem(COPY); } catch { /* No storage, no copy. */ }
    if (copy !== null) await chrome.runtime.sendMessage({ recover: copy }).catch(() => {});
    // YouTube Music has a copy of its own, so without one there, the copy on YouTube's site can still come back later.
    else if (!MUSIC) chrome.storage.local.set({ recovered: true });
    return copy !== null;
  };
  const load = async () => {
    const { recovered, update: known, started: time, ...saved } = await chrome.storage.local.get({ ...DEFAULTS, recovered: false, update: {}, started: '' });
    if (!recovered && !asked && SITE && await recover()) return load();
    settings = saved;
    update = known;
    started = time;
    send(recovered);
    look();
  };
  // Ask open.js to look for a new version once a day. The badge of a version that is already known is lost when the browser
  // closes, so then open.js has to show it again.
  let looked = 0;
  const look = () => {
    if (!SITE || !settings?.checkUpdates || Date.now() - looked < DAY) return;
    if (!update.version && Math.abs(Date.now() - update.checked) < DAY) return;
    looked = Date.now();
    setTimeout(() => chrome.runtime.sendMessage('look'), 3000); // The video goes first.
  };

  // The settings page starts a new version of YT Light. This script stops working then, and light.js loads the page again.
  const restart = () => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (chrome.runtime?.id && Date.now() - start < 10000) return;
      clearInterval(timer);
      // The new version needs a moment before it can run in a page.
      if (!chrome.runtime?.id) setTimeout(() => document.dispatchEvent(new Event('yt-light-restart')), 2000);
    }, 200);
  };

  load();
  chrome.storage.onChanged.addListener((changes) => {
    if (SITE && changes.update?.newValue?.restart) restart();
    load();
  });
  document.addEventListener('yt-navigate-finish', look); // for a tab that stays open for days
  document.addEventListener('yt-light-open', () => chrome.runtime.sendMessage('settings'));

  // The texts for the buttons in the page, in the language of the browser. To read the first of them, the browser needs about
  // 2 ms, so light.js uses the copy of an earlier page. It asks for a new one when open.js saved another start of YT Light.
  const TEXTS = `
    name_loop name_boost name_window name_close name_speed name_filters name_screenshot name_settings tip_loop tip_reverse
    tip_boost tip_cards tip_cinema tip_popup tip_speed tip_filters tip_screenshot tip_settings copyScreenshot bothScreenshot
    settingsNew more_loop more_boost more_speed more_filters more_popup more_screenshot tipMiniplayer tipShorts tipMusic
    resizeMini loopOn loopOff boostOn boostOff filtersOn filtersOff reverseOn reverseOff cardsShown cardsHidden copied
    copyFailed close thisShort popupWindow songOnly suggested suggestedVideo save copy both liveSpeed musicSpeed asRecorded
    littleLeft timeLeft endsIn endsInMinutes speedWheel shiftWheel noPicture loudness noLoudness loudAlready quieter normalLoudness
    louder range rangeToEnd mostReplayed lastSeconds noChapters startHere endHere loopWhole turnLoopOff loopingPart
    loopingToEnd loopingAll loopIsOff filtersAreOff adPicture blackPicture measured noChange brighter softer moreContrast strongerColors
    allOfThese forThisVideo toBrightness toContrast toSaturation filter_brightness filter_contrast filter_saturate
    filter_grayscale filter_sepia filter_invert filter_hue filter_blur allNormal popupShape popupCorner popupHalf popupFull
    key_Ctrl key_Shift key_Command`;
  document.addEventListener('yt-light-want-texts', () => {
    let texts;
    try {
      // A text without its values comes back without the $1, so each of them becomes itself again.
      texts = JSON.stringify(Object.fromEntries(TEXTS.trim().split(/\s+/).map((name) => [name, chrome.i18n.getMessage(name, ['$1', '$2'])])));
      if (started) localStorage.setItem('yt-light-texts', started + texts);
    } catch { /* An old page after an update, or a site without storage. */ }
    if (texts) document.dispatchEvent(new CustomEvent('yt-light-texts', { detail: texts }));
  });

  // The buttons under the video can save these settings. Any script on the page could send this event, so check each value.
  const valid = {
    hideCards: (value) => typeof value === 'boolean',
    autoFilters: (value) => typeof value === 'boolean',
    boost: (value) => typeof value === 'number' && value >= 1 && value <= 10,
    size: (value) => ['40', '50', '60', '70', '80', '90', '100', 'wide', 'full'].includes(value),
    miniWidth: (value) => Number.isInteger(value) && value >= 200 && value <= 1280,
    miniPlace: (value) => value === null || (Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'number' && part >= 0 && part <= 1)),
    // Nothing else may be in it either, or a script could fill the storage and no setting could be saved any more.
    filters: (value) => Object.keys(value ?? {}).length === Object.keys(FILTER_MAX).length && Object.entries(FILTER_MAX).every(([name, max]) => typeof value[name] === 'number' && value[name] >= 0 && value[name] <= max),
  };
  const write = async (changes) => {
    await chrome.storage.local.set(changes);
    if (settings?.sync) chrome.runtime.sendMessage({ pushSoon: Object.keys(changes) });
  };
  document.addEventListener('yt-light-save', ({ detail }) => {
    const { channels, ...values } = JSON.parse(detail);
    // open.js adds these to the saved list, also when this page is closing.
    if (channels) chrome.runtime.sendMessage({ remember: channels });
    const changes = Object.entries(values).filter(([name, value]) => valid[name]?.(value));
    if (changes.length) write(Object.fromEntries(changes));
  });
})();
