// The settings: where they come from, the notice of a new version, the Update button and the sync. In a real browser, on stand-ins
// for YouTube and GitHub.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { launch, ROOT } from './youtube.mjs';

const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version;
let browser;
before(async () => { browser = await launch(); await browser.store(); });
after(() => browser.close());

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** Waits until `look` gives something, for 10 seconds at most. */
const until = async (look, what) => {
  for (let i = 0; i < 100; i++) { const found = await look(); if (found) return found; await wait(100); }
  assert.fail(`This did not happen: ${what}`);
};
const run = (work, value) => browser.settingsPage.evaluate(work, value);

describe('a new installation', () => {
  // As after an update from a version that had another ID: the browser has no settings, but YouTube's site has the copy.
  const reinstall = async (copy) => {
    const page = await browser.open('home');
    await page.waitForFunction(() => document.documentElement.classList.contains('ytl-theme') || localStorage.getItem('yt-light-settings'));
    await page.evaluate(() => { localStorage.clear(); });
    await page.close();
    const away = await browser.context.newPage();
    await away.goto('https://www.youtube.com/embed/x'); // a page of the same site, which leaves the copy alone from here on
    await away.evaluate((text) => { if (text !== null) localStorage.setItem('yt-light-settings', text); }, copy);
    await away.close();
    await run(() => chrome.storage.local.clear());
  };
  const recovered = async () => { await until(async () => (await browser.store()).recovered, 'the settings are read back'); const { recovered: _, update, started, ...settings } = await browser.store(); return settings; };

  test('has the ID that belongs to the key', () => { assert.equal(browser.id, 'nfofpaokmkeiklhemadjpigcbfkeapmk'); });
  test('gets the old settings back, and the video has them', async () => {
    await reinstall(JSON.stringify({ ...await run(() => DEFAULTS), filters: { blur: 0, 'hue-rotate': 0, invert: 0, sepia: 0, grayscale: 0, saturate: 100, contrast: 120, brightness: 101, url: 5 }, quality: 1080, speed: 1.5, accent: '#336699', boost: 4, buttons: ['loop', 'speed'], channels: { [`UC${'a'.repeat(22)}`]: { speed: 2 } } }));
    const page = await browser.open('talk');
    // A value that is the default is not stored, so it can still change with the default.
    assert.deepEqual(await recovered(), { quality: 1080, speed: 1.5, accent: '#336699', buttons: ['loop', 'speed'], channels: { [`UC${'a'.repeat(22)}`]: { speed: 2 } } });
    await until(() => page.evaluate(() => document.querySelector('video').playbackRate === 1.5 && getComputedStyle(document.documentElement).getPropertyValue('--ytl') === '#336699'), 'the page has the settings');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('yt-light-settings'))).quality, 1080);
    await page.close();
  });
  test('YouTube Music has its own copy, and does not end the wait for the one on YouTube', async () => {
    await reinstall(JSON.stringify({ quality: 1080, volumeStep: 5 }));
    let page = await browser.open('song', 'music');
    await wait(500);
    assert.deepEqual([(await browser.store()).recovered, await page.evaluate(() => localStorage.getItem('yt-light-settings'))], [undefined, null]);
    await page.close();
    page = await browser.open('home');
    assert.deepEqual(await recovered(), { quality: 1080, volumeStep: 5 });
    await page.close();
    page = await browser.open('song', 'music');
    await until(() => page.evaluate(() => localStorage.getItem('yt-light-settings')?.includes('"quality":1080')), 'the copy on YouTube Music');
    await run(() => chrome.storage.local.clear());
    await page.reload();
    assert.deepEqual(await recovered(), { quality: 1080, volumeStep: 5 });
    await page.close();
  });
  test('takes no value that the settings page could not make', async () => {
    await reinstall(JSON.stringify({
      quality: 5000, embedQuality: '1080', speed: 99, size: 'huge', boost: null, accent: 'red; } body { display: none', miniPlace: [2, 0], miniCorner: '"', buttons: 'loop', cinema: 1e9, dark: 'yes',
      filters: { brightness: 9999 }, shortcuts: { loop: '<b>', nothing: 'A' }, channels: { ['__proto__']: { speed: 2 }, UCx: { speed: 2 }, [`UC${'b'.repeat(22)}`]: { speed: 'fast', volume: 400 } },
      sync: true, recovered: false, update: { version: '99.0.0' }, volumeStep: 5,
    }));
    const page = await browser.open('home');
    assert.deepEqual(await recovered(), { volumeStep: 5 });
    await page.close();
  });
  test('a broken copy does nothing', async () => {
    await reinstall('{"quality":');
    const page = await browser.open('home');
    assert.deepEqual(await recovered(), {});
    await page.close();
  });
  test('keeps what the user changed before YouTube was open', async () => {
    await reinstall(JSON.stringify({ quality: 1080, volumeStep: 5 }));
    await browser.store({ quality: 720 });
    const page = await browser.open('home');
    assert.deepEqual(await recovered(), { quality: 720, volumeStep: 5 });
    await page.close();
  });
  test('a version without a key becomes this one in the same folder, and keeps its settings', async () => {
    const manifest = (folder) => path.join(folder, 'manifest.json');
    const old = await launch({ prepare: (folder) => fs.writeFileSync(manifest(folder), fs.readFileSync(manifest(folder), 'utf8').replace(/ *"key": .*\n/, '').replace(VERSION, '1.4.0')) });
    try {
      assert.notEqual(old.id, browser.id);
      await old.store({ quality: 720, volumeStep: 5 });
      const page = await old.open('home');
      // The first page in a new browser loads again for the dark mode, and that can break off the question.
      await until(() => page.evaluate(() => localStorage.getItem('yt-light-settings')?.includes('"quality":720')).catch(() => false), 'the copy');
      await page.close();
      fs.copyFileSync(path.join(ROOT, 'manifest.json'), manifest(old.folder));
      await old.settingsPage.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 100); });
      await wait(1500);
      const next = await old.open('home');
      await wait(500);
      const settings = await old.context.newPage();
      await settings.goto(`chrome-extension://${browser.id}/settings.html`);
      assert.deepEqual(await settings.evaluate(async () => { const { quality, volumeStep, recovered: done } = await chrome.storage.local.get(null); return [quality, volumeStep, done]; }), [720, 5, true]);
      await next.close();
    } finally { await old.close(); }
  });
  test('a reset stays a reset', async () => {
    let page = await browser.open('home');
    await browser.store({ quality: 480 });
    await until(() => page.evaluate(() => localStorage.getItem('yt-light-settings')?.includes('"quality":480')), 'the copy has the change');
    await page.close(); // no page is there to renew the copy
    await browser.settingsPage.locator('#reset').click();
    page = await browser.open('home');
    await until(() => page.evaluate(() => localStorage.getItem('yt-light-settings')?.includes('"quality":2160')), 'the copy is reset too');
    assert.deepEqual(await recovered(), {});
    await page.close();
  });
});

describe('a settings file', () => {
  const file = (name) => path.join(browser.folder, '..', name);
  const note = () => browser.settingsPage.locator('header p').innerText();
  test('comes back as it was exported', async () => {
    await browser.store({ quality: 720, miniPlace: [0.5, 0.25], shortcuts: { loop: 'Alt+Shift+B' }, channels: { [`UC${'a'.repeat(22)}`]: { speed: 2 } } });
    await until(async () => await browser.settingsPage.locator('#channels').innerText() === '1 channel remembered', 'the page has the settings');
    const download = browser.settingsPage.waitForEvent('download');
    await browser.settingsPage.locator('#export').click();
    await (await download).saveAs(file('mine.json'));
    await browser.settingsPage.locator('#reset').click();
    await until(async () => (await browser.store()).quality === undefined, 'the reset');
    await browser.settingsPage.locator('#file').setInputFiles(file('mine.json'));
    await until(async () => /^Imported/.test(await note()), 'the import');
    const { quality, miniPlace, shortcuts, channels, sync } = await browser.store();
    assert.deepEqual([quality, miniPlace, shortcuts.loop, shortcuts.speed, channels, sync], [720, [0.5, 0.25], 'Alt+Shift+B', 'Alt+Shift+S', { [`UC${'a'.repeat(22)}`]: { speed: 2 } }, undefined]);
  });
  test('of an older version puts the mini player in its corner', async () => {
    fs.writeFileSync(file('old.json'), JSON.stringify({ quality: 1440, miniCorner: 'bottom-left', miniWidth: 480 }));
    await browser.settingsPage.locator('#file').setInputFiles(file('old.json'));
    await until(async () => (await browser.store()).quality === 1440, 'the import');
    assert.deepEqual([(await browser.store()).miniPlace, await browser.settingsPage.locator('[data-key="miniCorner"]').inputValue()], [null, 'bottom-left']);
    assert.equal(await note(), 'Imported 3 settings.');
    await browser.settingsPage.locator('#reset').click();
    await until(async () => await note() === 'Changes apply right away.', 'the line at the top after a reset');
  });
});

describe('the settings page', () => {
  test('after a change that could not be saved, it says so, and the next one is saved', async () => {
    const page = browser.settingsPage, step = page.locator('[data-key="volumeStep"]');
    await page.evaluate(() => {
      const { set } = chrome.storage.local;
      chrome.storage.local.set = () => { chrome.storage.local.set = set; return Promise.reject(new Error('No space left on device')); };
    });
    await step.fill('7');
    await until(async () => await page.locator('header p').innerText() === 'This could not be saved: No space left on device', 'the line at the top');
    assert.equal((await browser.store()).volumeStep, undefined);
    await step.fill('9');
    await until(async () => (await browser.store()).volumeStep === 9, 'the next change');
    assert.equal(await page.locator('header p').innerText(), 'Changes apply right away.');
    await browser.store({ volumeStep: undefined });
  });
  test('text that a program types is no shortcut', async () => {
    const page = browser.settingsPage, key = page.locator('.shortcut[data-action="loop"] .key');
    await key.click();
    // A press without a key, as from a program that types for the user.
    await (await browser.context.newCDPSession(page)).send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'X', code: '', windowsVirtualKeyCode: 0, modifiers: 8 });
    await wait(300);
    assert.deepEqual([await key.innerText(), (await browser.store()).shortcuts], ['Press keys\u2026', undefined]);
    await page.keyboard.press('Escape');
  });
});

describe('a new version', () => {
  const badge = () => run(() => chrome.action.getBadgeText({}));
  const line = () => browser.settingsPage.locator('#update');
  /** Forgets what is known about versions. GitHub then answers with this one, or not at all. */
  const release = async (tag, update = {}) => {
    Object.assign(browser.github, { tag, calls: 0 });
    await browser.store({ checkUpdates: true, recovered: true, update });
  };
  const gear = (page) => page.locator('#ytl-bar [data-ytl="settings"]');
  /** Opens a video and gives YT Light the time to look for a new version. */
  const watch = async (work) => {
    const page = await browser.open('talk');
    await wait(4000);
    try { return await work(page); } finally { await page.close(); }
  };

  test('shows on the gear button, the toolbar icon and the settings page', async () => {
    await release('v99.0.0');
    await watch(async (page) => {
      assert.equal(browser.github.calls, 1);
      assert.equal(await gear(page).and(page.locator('.ytl-new')).count(), 1);
      assert.equal(await gear(page).getAttribute('aria-label'), 'All settings. YT Light 99.0.0 is out');
    });
    assert.equal(await badge(), 'new');
    await until(async () => /^Version 99\.0\.0 is out\./.test(await line().innerText()), 'the line');
  });
  test('GitHub is asked once a day, also with several tabs and the settings page', async () => {
    await release('v99.0.0');
    await browser.settingsPage.reload();
    await until(() => browser.github.calls, 'the settings page asks');
    await watch(() => watch(async () => {}));
    await browser.settingsPage.reload();
    await wait(500);
    assert.equal(browser.github.calls, 1);
    await browser.store({ update: { checked: Date.now() - 25 * 3600000 } });
    await browser.settingsPage.reload();
    await until(() => browser.github.calls === 2, 'it asks again the next day');
  });
  test('turning it off removes the notice and asks nothing', async () => {
    await release('v99.0.0', { checked: 0, version: '99.0.0' });
    await browser.settingsPage.reload();
    await until(async () => await badge() === 'new', 'the badge');
    await browser.settingsPage.locator('[data-key="checkUpdates"]').uncheck();
    await until(async () => await badge() === '', 'the badge goes');
    await until(async () => !await line().isVisible(), 'the line goes');
    await browser.store({ update: { version: '99.0.0' } });
    browser.github.calls = 0;
    await browser.settingsPage.reload();
    await watch(async (page) => assert.equal(await page.locator('.ytl-new').count(), 0));
    assert.deepEqual([browser.github.calls, await badge()], [0, '']);
    await browser.store({ checkUpdates: undefined });
  });
  test('10 is more than 9 in a version', async () => {
    const [first, second] = VERSION.split('.').map(Number);
    await release(`v${first}.${second + 10}.0`);
    await browser.settingsPage.reload();
    await until(() => line().isVisible(), 'the line');
  });
  for (const [what, tag] of [['the same version', `v${VERSION}`], ['an older one', 'v1.3.2'], ['a strange name', 'v99<b>'], ['a number without an end', `v${'9'.repeat(5000)}.0`]]) {
    test(`says nothing for ${what}`, async () => {
      await release(tag);
      await browser.settingsPage.reload();
      await until(() => browser.github.calls, 'the question to GitHub');
      await wait(300);
      assert.deepEqual([await badge(), await line().isVisible()], ['', false]);
    });
  }
  test('the gear button does not wait for a slow GitHub', async () => {
    await release('v99.0.0');
    browser.github.slow = 5000;
    await browser.settingsPage.reload();
    await until(() => browser.github.calls, 'the question to GitHub');
    const start = Date.now();
    await run(() => chrome.runtime.sendMessage('settings'));
    browser.github.slow = 0;
    assert.ok(Date.now() - start < 2000);
    await until(async () => (await browser.store()).update.answer === 'version', 'the slow answer');
  });
  test('the line stays when an older look at the disk takes longer than the newest', async () => {
    await release('v99.0.0', { checked: Date.now(), answer: 'none' });
    await browser.settingsPage.reload();
    await wait(500);
    await run(() => { const { fetch } = window; let first = true; window.fetch = async (...all) => { if (first) { first = false; await new Promise((done) => setTimeout(done, 1000)); } return fetch(...all); }; });
    await browser.store({ update: { checked: Date.now() - 1, answer: 'none' } });
    await browser.store({ update: { checked: Date.now(), answer: 'version', version: '99.0.0' } });
    await wait(1800);
    assert.equal(await line().isVisible(), true);
  });
  test('without a connection it says so, and tries again the next day', async () => {
    await release(null);
    await browser.settingsPage.reload();
    await until(async () => /did not answer/.test(await browser.settingsPage.locator('#checked').innerText()), 'the settings page says it');
    await browser.settingsPage.reload();
    await wait(500);
    assert.equal(browser.github.calls, 1);
  });
});

describe('the Update button', () => {
  const line = () => browser.settingsPage.locator('#update');
  const button = () => line().getByRole('button', { name: 'Update' });
  const file = (name) => path.join(browser.folder, name);
  /** Puts another version on the disk, as the setup does. */
  const setup = (version) => fs.writeFileSync(file('manifest.json'), fs.readFileSync(file('manifest.json'), 'utf8').replace(/"version": "[^"]*"/, `"version": "${version}"`));
  /** Opens the settings page while 99.0.0 is out. The list is what the setup leaves in its folder. */
  const ready = async ({ list = true } = {}) => {
    if (list) fs.writeFileSync(file('.yt-light-files'), 'manifest.json\n'); else fs.rmSync(file('.yt-light-files'), { force: true });
    Object.assign(browser.github, { tag: 'v99.0.0', calls: 0 });
    await browser.store({ checkUpdates: true, recovered: true, update: {} });
    await browser.settingsPage.reload();
    await until(() => line().isVisible(), 'the line');
  };

  test('downloads the zip the normal way, and the line says what to do with it', async () => {
    await ready();
    assert.equal(await line().locator('span').innerText(), 'Version 99.0.0 is out. Click Update, unpack yt-light.zip and run the setup in it.');
    const opened = browser.context.waitForEvent('request', (request) => request.isNavigationRequest());
    await button().click();
    assert.equal((await opened).url(), 'https://github.com/CommitMaster102/yt-light/releases/latest/download/yt-light.zip');
    // The settings page is still there, and the button can be used again.
    assert.ok(browser.settingsPage.url().endsWith('/settings.html') && await button().isVisible());
  });
  test('the line says when the setup did not make the folder', async () => {
    await ready({ list: false });
    assert.match(await line().innerText(), /^Version 99\.0\.0 is out\. YT Light runs from a folder that its setup did not make\. Click Update, .* add the folder that it shows\./);
  });
  test('a file that is not written completely does not start anything', async () => {
    await ready();
    const all = fs.readFileSync(file('manifest.json'), 'utf8');
    fs.writeFileSync(file('manifest.json'), all.replace(VERSION, '99.0.0').slice(0, 300));
    await wait(1500);
    fs.writeFileSync(file('manifest.json'), all);
    assert.match(await line().innerText(), /^Version 99\.0\.0 is out\./);
  });
  test('when the setup is done, the new version starts by itself, says so, and comes to the open videos', async () => {
    await ready();
    await browser.store({ volumeStep: 7 });
    const video = await browser.open('talk'), comment = await browser.open('music');
    await video.evaluate(() => { document.querySelector('video').currentTime = 20; });
    await comment.evaluate(() => { document.querySelector('#comment').textContent = 'I am still writing this'; });
    await comment.bringToFront();
    const next = browser.context.waitForEvent('page', { timeout: 10000 });
    const loaded = video.waitForRequest((request) => request.isNavigationRequest(), { timeout: 15000 });
    setup('99.0.0');
    const page = await next;
    await until(async () => await page.locator('#update').innerText().catch(() => '') === 'YT Light is now version 99.0.0.', 'the new version says that it is there');
    assert.deepEqual(await page.evaluate(async () => [chrome.runtime.getManifest().version, (await chrome.storage.local.get()).volumeStep, await chrome.action.getBadgeText({})]), ['99.0.0', 7, '']);
    await video.bringToFront();
    assert.match((await loaded).url(), /[?&]t=2\ds$/);
    await video.waitForSelector('#ytl-bar');
    await wait(3000);
    assert.equal(await comment.evaluate(() => document.querySelector('#comment').textContent), 'I am still writing this');
    // It is said once.
    await page.reload();
    await wait(500);
    assert.equal(await page.locator('#update').isVisible(), false);
    await Promise.all([page, video, comment].map((one) => one.close()));
  });
  test('a new version that arrived while the page was closed starts with the button', async () => {
    await browser.store();
    setup('100.0.0');
    await browser.settingsPage.reload();
    await until(async () => await line().locator('span').innerText() === 'Version 100.0.0 is ready.', 'the line');
    await wait(1500);
    const next = browser.context.waitForEvent('page', { timeout: 10000 });
    await button().click();
    const page = await next;
    await until(async () => await page.locator('#update').innerText().catch(() => '') === 'YT Light is now version 100.0.0.', 'the new version says that it is there');
    await page.close();
  });
});

describe('sync between 2 computers', () => {
  // The browser's sync needs an account, so here the test carries the stored items from one browser to the other.
  let other, home, away;
  const id = (letter) => `UC${letter.repeat(22)}`;
  const local = (page) => page.evaluate(() => chrome.storage.local.get(null));
  const cloud = (page) => page.evaluate(() => chrome.storage.sync.get(null));
  const carry = async (from, to) => { await to.evaluate((items) => chrome.storage.sync.set(items), await cloud(from)); await wait(400); };
  const turn = async (page, on) => { await page.locator('[data-key="sync"]').setChecked(on); await wait(500); };
  const set = async (page, key, value) => { await page.locator(`[data-key="${key}"]`).fill(String(value)); await wait(2200); };
  before(async () => {
    other = await launch();
    await other.store();
    away = other.settingsPage;
  });
  after(() => other.close());
  /** Both browsers as new, with these settings. */
  const fresh = async (mine = {}, theirs = {}) => {
    await browser.store(); // An update closes the settings page.
    home = browser.settingsPage;
    for (const [page, values] of [[home, mine], [away, theirs]]) {
      await page.evaluate(async (all) => { await chrome.storage.local.clear(); await chrome.storage.sync.clear(); await chrome.storage.local.set({ recovered: true, update: { checked: Date.now() }, ...all }); }, values);
      await wait(300);
    }
  };

  test('is off at the start and then sends nothing', async () => {
    await fresh();
    assert.equal(await home.locator('[data-key="sync"]').isChecked(), false);
    await set(home, 'volumeStep', 7);
    assert.deepEqual(await cloud(home), {});
    // Nor does it take anything.
    await home.evaluate(() => chrome.storage.sync.set({ volumeStep: 9 }));
    await wait(400);
    assert.equal((await local(home)).volumeStep, 7);
  });
  test('brings the settings to the second computer, and later changes in both directions', async () => {
    await fresh({ quality: 1080, volumeStep: 7, filters: { brightness: 90, contrast: 120, saturate: 100, grayscale: 0, sepia: 0, invert: 0, 'hue-rotate': 0, blur: 0 } }, { volumeStep: 3, boost: 6 });
    await turn(home, true);
    assert.deepEqual(Object.keys(await cloud(home)).sort(), ['filters', 'quality', 'volumeStep']);
    await carry(home, away);
    assert.equal((await local(away)).volumeStep, 3); // It is still off there.
    await turn(away, true);
    const { volumeStep, quality, boost, filters } = await local(away);
    assert.deepEqual([volumeStep, quality, boost, filters.brightness], [7, 1080, 6, 90]);
    await carry(away, home);
    assert.equal((await local(home)).boost, 6);
    await set(away, 'speedStep', 0.5);
    await carry(away, home);
    assert.equal((await local(home)).speedStep, 0.5);
    assert.equal((await local(home)).sync, true);
    await turn(away, false);
    await set(away, 'volumeStep', 20);
    assert.equal((await cloud(away)).volumeStep, 7);
  });
  test('a button under the video sends its change too', async () => {
    await fresh();
    await turn(home, true);
    const page = await browser.open('talk');
    await page.locator('[data-ytl="cards"]').click();
    await wait(2200);
    await page.close();
    assert.equal((await cloud(home)).hideCards, true);
  });
  test('a change that is made while an earlier one is on its way is kept', async () => {
    await fresh();
    await turn(home, true);
    const background = browser.context.serviceWorkers().find((worker) => worker.url().endsWith('open.js')) ?? await browser.context.waitForEvent('serviceworker');
    // The slider moves on to 77 while the sync stores the 50, and the browser then tells open.js about that 50.
    await background.evaluate(() => {
      const { set } = chrome.storage.sync;
      chrome.storage.sync.set = async function (items) { chrome.storage.sync.set = set; await chrome.storage.local.set({ cinema: 77 }); return set.call(this, items); };
    });
    await home.evaluate(async () => { await chrome.storage.local.set({ cinema: 50 }); await chrome.runtime.sendMessage({ pushSoon: ['cinema'] }); });
    await wait(2500);
    assert.deepEqual([(await local(home)).cinema, (await cloud(home)).cinema], [77, 50]);
  });
  test('a change that the browser refused goes with the next one, also after the part in the background has stopped', async () => {
    for (const stops of [false, true]) {
      await fresh();
      await turn(home, true);
      const background = browser.context.serviceWorkers().find((worker) => worker.url().endsWith('open.js'));
      await background.evaluate(() => {
        const { set } = chrome.storage.sync;
        chrome.storage.sync.set = () => { chrome.storage.sync.set = set; return Promise.reject(new Error('Too many changes')); };
      });
      await set(home, 'volumeStep', 7);
      assert.equal(await home.locator('#sync').innerText(), 'The browser did not accept a change: Too many changes');
      if (stops) {
        // The browser does this when that part had nothing to do for 30 seconds.
        const session = await browser.context.browser().newBrowserCDPSession();
        const { targetInfos } = await session.send('Target.getTargets');
        await session.send('Target.closeTarget', { targetId: targetInfos.find(({ type, url }) => type === 'service_worker' && url.endsWith('open.js')).targetId });
        // A change from the other computer does not win over the one that is not sent yet.
        await home.evaluate(() => chrome.storage.sync.set({ volumeStep: 20 }));
        await wait(500);
        assert.equal((await local(home)).volumeStep, 7);
      }
      await set(home, 'speedStep', 0.5);
      assert.deepEqual([await cloud(home), await home.locator('#sync').innerText()], [{ speedStep: 0.5, volumeStep: 7 }, '']);
    }
  });
  test('a change that was just made does not jump back to an older one from the other computer', async () => {
    await fresh();
    await turn(home, true);
    await home.locator('[data-key="volumeStep"]').fill('7');
    await wait(300);
    await home.evaluate(() => chrome.storage.sync.set({ volumeStep: 20 }));
    await wait(2200);
    assert.deepEqual([(await local(home)).volumeStep, await cloud(home)], [7, { volumeStep: 7 }]);
  });
  test('a change right before YT Light stops is sent after the next start', async () => {
    await fresh();
    await turn(home, true);
    await home.locator('[data-key="volumeStep"]').fill('7');
    await wait(200);
    await home.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 100); });
    await wait(1500);
    await browser.store();
    home = browser.settingsPage;
    await until(async () => (await cloud(home)).volumeStep === 7, 'the change is sent');
    await turn(home, false);
  });
  test('the channels of both computers come together, and are forgotten on both', async () => {
    await fresh({ channels: { [id('a')]: { speed: 1.5 }, [id('b')]: { volume: 0 } }, forgotten: 5 }, { channels: { [id('c')]: { speed: 2, volume: 30 } } });
    await turn(home, true);
    await carry(home, away);
    await turn(away, true);
    const all = { [id('a')]: { speed: 1.5 }, [id('b')]: { volume: 0 }, [id('c')]: { speed: 2, volume: 30 } };
    assert.deepEqual((await local(away)).channels, all);
    await carry(away, home);
    assert.deepEqual((await local(home)).channels, all);
    await home.locator('#forget').click();
    await wait(2200);
    await home.evaluate((key) => chrome.storage.local.set({ channels: { [key]: { speed: 3 } } }), id('d'));
    await home.evaluate(() => chrome.runtime.sendMessage({ pushSoon: ['channels'] }));
    await wait(2200);
    await carry(home, away);
    assert.deepEqual((await local(away)).channels, { [id('d')]: { speed: 3 } });
  });
  test('the page says what Brave needs', async () => {
    const page = await browser.context.newPage();
    await page.addInitScript(() => { navigator.brave = {}; });
    await page.goto(`chrome-extension://${browser.id}/settings.html`);
    assert.match(await page.locator('#sync-how').innerText(), /^Brave does this only after you turn on Extensions/);
    await page.close();
    // These tests can also run in Brave itself.
    const isBrave = await run(() => !!navigator.brave);
    assert.match(await browser.settingsPage.locator('#sync-how').innerText(), isBrave ? /^Brave does this/ : /^Your browser does this/);
  });
  test('takes no value that the settings page could not make', async () => {
    await fresh();
    await turn(home, true);
    const old = await local(home);
    await home.evaluate((key) => chrome.storage.sync.set({ quality: 7, accent: 'red;}', sync: false, update: { version: '99.0.0' }, recovered: false, channels1: 'x', channels2: { forgotten: 0, list: { short: [1, 1], [key]: ['fast', -1] } } }), 'e'.repeat(22));
    await wait(500);
    assert.deepEqual(await local(home), old);
  });
  test('thousands of channels stay inside the room that the browser gives, and the page says what does not fit', async () => {
    await fresh();
    await home.evaluate(async () => {
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
      const channels = {};
      for (let i = 0; i < 4000; i++) channels[`UC${Array.from(crypto.getRandomValues(new Uint8Array(22)), (byte) => letters[byte % 64]).join('')}`] = { speed: 1.25, volume: 100 };
      await chrome.storage.local.set({ channels, filters: { ...DEFAULTS.filters, brightness: 90 }, shortcuts: DEFAULTS.shortcuts, buttons: DEFAULTS.buttons });
    });
    await turn(home, true);
    const count = await home.evaluate(async () => Object.entries(await chrome.storage.sync.get(null)).filter(([name]) => name.startsWith('channels')).reduce((sum, [, part]) => sum + Object.keys(part.list).length, 0));
    assert.ok(count > 2200, `${count} channels fit`);
    assert.equal(await home.locator('#sync').innerText(), `${4000 - count} channels do not fit.`);
    assert.equal(Object.keys((await local(home)).channels).length, 4000);
    await turn(home, false);
  });
});
