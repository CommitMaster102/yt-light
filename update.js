// The line about a new version at the top of the settings page, and its button.
(() => {
  const DOWNLOAD = `https://github.com/CommitMaster102/yt-light/releases/latest/download/yt-light${FIREFOX ? '-firefox' : ''}.zip`;
  const mine = chrome.runtime.getManifest().version;
  const box = document.querySelector('#update'), text = box.querySelector('span'), button = box.querySelector('button');
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  // A file of this extension as it is on the disk now, or nothing. The setup replaces them while this version still runs.
  const onDisk = async (file) => { try { return await (await fetch(chrome.runtime.getURL(file), { cache: 'no-store' })).text(); } catch { return ''; } };
  const newOnDisk = async () => { try { const { version } = JSON.parse(await onDisk('manifest.json')); return newer(version, mine) && version; } catch { return ''; } };

  const say = (words, action) => {
    box.hidden = !words;
    text.textContent = words;
    button.hidden = !action;
    button.onclick = action;
  };

  // Starts the version that is on the disk. The browser closes this tab for that, and open.js opens it again. The YouTube
  // tabs need a moment to hear of it, because their part of the old version stops too.
  let last = false; // The line says its last words on this page.
  const restart = async () => {
    last = true;
    say(t('starting'));
    const { update } = await chrome.storage.local.get({ update: {} });
    await chrome.storage.local.set({ update: { ...update, restart: Date.now() } });
    await wait(500);
    chrome.runtime.reload();
  };
  // The setup copies the manifest after all other files, so a new version in it means that everything is there.
  let looking = false;
  const waitForSetup = async () => {
    if (looking) return;
    looking = true;
    while (!await newOnDisk()) await wait(1000);
    if (!last) restart();
  };

  let shown = 0;
  const show = async () => {
    const run = ++shown;
    const { checkUpdates, update } = await chrome.storage.local.get({ checkUpdates: DEFAULTS.checkUpdates, update: {} });
    const { checked, answer, version, done } = update;
    const day = new Date(checked).toLocaleDateString();
    document.querySelector('#checked').textContent = !checkUpdates ? '' : version ? t('isOut', version)
      : { none: t('noAnswer', day), version: t('isNewest', day) }[answer] ?? '';
    // Only the setup leaves this list in the folder.
    const how = FIREFOX ? t('firefoxUpdate') : await onDisk('.yt-light-files') ? t('setupUpdate') : t('folderUpdate');
    const ready = await newOnDisk();
    if (last || run !== shown) return; // A newer one is on its way.
    if (ready) say(t('isReady', ready), restart);
    else if (checkUpdates && version) {
      say(`${t('isOut', version)} ${how}`, () => window.open(DOWNLOAD));
      waitForSetup();
    } else if (done) {
      last = true;
      say(t('isNow', mine));
      const { done: _, ...rest } = update; // It is said once.
      await chrome.storage.local.set({ update: rest });
    } else say('');
  };
  chrome.storage.onChanged.addListener((changes) => { if (changes.update || changes.checkUpdates) show(); });
  chrome.runtime.sendMessage('look');
  show();
})();
