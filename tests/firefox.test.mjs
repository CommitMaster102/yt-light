// What is different in Firefox: the part in the background, the settings page and the sync. Set FIREFOX to the path of a Firefox.
// The video, Shorts and YouTube Music are tested by player.test.mjs, which uses the same Firefox.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { FIREFOX, launch } from './youtube.mjs';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (look, what) => {
  for (let i = 0; i < 100; i++) { const found = await look(); if (found) return found; await wait(100); }
  assert.fail(`This did not happen: ${what}`);
};

describe('Firefox', { skip: !FIREFOX }, () => {
  let browser;
  before(async () => { browser = await launch(); await browser.store(); });
  after(() => browser.close());
  const run = (work, value) => browser.settingsPage.evaluate(work, value);
  /** Changes a setting the way a user does. */
  const set = (key, value) => run(([name, wanted]) => {
    const input = document.querySelector(`[data-key="${name}"]`);
    if (input.type === 'checkbox') input.checked = wanted; else input.value = wanted;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, [key, value]);

  test('has nothing to complain about in the manifest', () => { assert.deepEqual(browser.added.warnings, []); });
  test('a change on the settings page reaches the video', async () => {
    const page = await browser.open('talk');
    await set('speed', 1.5);
    await set('miniCorner', 'bottom-left');
    await until(() => page.evaluate(() => document.querySelector('video').playbackRate === 1.5 && document.documentElement.dataset.ytlCorner === 'bottom-left'), 'the video has both');
    assert.deepEqual([(await browser.store()).speed, await run(() => document.querySelectorAll('.shortcut').length > 10 && document.querySelector('[data-key="speed"]').value)], [1.5, '1.5']);
    await set('speed', 1);
    assert.deepEqual(page.errors, []);
    await page.close();
  });
  test('the gear button under a video opens the settings page', async () => {
    const isOpen = () => browser.browser.isOpen('settings.html');
    await browser.settingsPage.close();
    await until(() => !isOpen(), 'the page is closed');
    const page = await browser.open('talk');
    await page.locator('[data-ytl="settings"]').click();
    await until(isOpen, 'the page is open');
    await page.close();
    await browser.store();
  });
  test('the pop-up window plays the video', async () => {
    const page = await browser.open('talk');
    const popup = page.waitForEvent('popup');
    await page.locator('[data-ytl="popup"]').click();
    const window = await popup;
    await until(() => window.evaluate(() => document.querySelector('iframe')?.src).catch(() => ''), 'the video in a frame');
    assert.match(await window.evaluate(() => document.querySelector('iframe').src), /^https:\/\/www\.youtube-nocookie\.com\/embed\/talkAAAAAAA\?autoplay=1&start=\d+#yt-light=100$/);
    await window.close();
    await page.close();
  });
  test('says when a new version is out, and how to get it', async () => {
    await browser.browser.inBackground(() => { window.fetch = async () => ({ json: async () => ({ tag_name: 'v99.0.0' }) }); });
    await browser.store({ update: {} });
    await run(() => chrome.runtime.sendMessage('look'));
    await until(async () => (await browser.store()).update.version, 'the answer of GitHub');
    assert.equal(await browser.browser.inBackground(() => chrome.action.getBadgeText({})), 'new');
    assert.match(await until(() => run(() => document.querySelector('#update').innerText), 'the line'), /^Version 99\.0\.0 is out\. Click Update and add yt-light-firefox\.zip again, without unpacking it\./);
    await browser.store({ update: { checked: Date.now() } });
  });
  test('takes the settings back from the copy that YouTube has', async () => {
    const page = await browser.open('home');
    await browser.store({ quality: 720 });
    await until(() => page.evaluate(() => localStorage.getItem('yt-light-settings')?.includes('"quality":720')), 'the copy');
    await page.close();
    await run(() => chrome.storage.local.clear());
    const next = await browser.open('home');
    await until(async () => (await browser.store()).recovered, 'the settings are read back');
    assert.equal((await browser.store()).quality, 720);
    await next.close();
    await browser.store({ quality: undefined });
  });
  test('sync sends the settings, and its own echo changes nothing', async () => {
    await set('sync', true);
    await wait(300);
    // The slider moves on to 90 while the sync stores the 80. Firefox then tells open.js about that 80.
    const filters = await run(() => DEFAULTS.filters);
    await browser.browser.inBackground((next) => {
      const { set } = chrome.storage.sync;
      chrome.storage.sync.set = async (items) => { chrome.storage.sync.set = set; await chrome.storage.local.set({ filters: next }); return set.call(chrome.storage.sync, items); };
    }, { ...filters, contrast: 90 });
    await browser.store({ filters: { ...filters, contrast: 80 } });
    await run(() => chrome.runtime.sendMessage({ pushSoon: ['filters'] }));
    await until(async () => (await run(() => chrome.storage.sync.get(null))).filters?.contrast === 80, 'the sync has it');
    await wait(500);
    const { filters: { contrast }, syncState } = await browser.store();
    assert.deepEqual([contrast, syncState.problem], [90, '']);
    // A change from another computer.
    await run(() => chrome.storage.sync.set({ volumeStep: 7 }));
    await until(async () => (await browser.store()).volumeStep === 7, 'the change arrives');
    await set('sync', false);
    await browser.store({ filters: undefined, volumeStep: undefined });
    assert.match(await run(() => document.querySelector('#sync-how').textContent), /^Firefox does this/);
  });
});
