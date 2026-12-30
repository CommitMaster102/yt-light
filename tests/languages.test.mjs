// The texts follow the language of the browser, on YouTube, on YouTube Music, on the settings page and on the toolbar icon.
// check.mjs compares the languages with each other.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { FIREFOX, launch, ROOT } from './youtube.mjs';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** The text with this name in a language, with its values. */
const text = (language, name, ...values) => JSON.parse(fs.readFileSync(path.join(ROOT, '_locales', language, 'messages.json'), 'utf8'))[name].message.replace(/\$(\d)/g, (_, number) => values[number - 1]);
/** No page shows the name of a text or a place for a value. */
const isDone = (shown) => assert.doesNotMatch(shown, /\$\d|\b(name|tip|more|filter|key)_|undefined/);

// A Firefox has only the language that it was downloaded in.
describe('languages', { skip: FIREFOX }, () => {
  for (const [lang, language] of [['es-419', 'es'], ['pt-BR', 'pt'], ['fr', 'fr'], ['de', 'de'], ['ja', 'en']]) {
    test(`a browser in ${lang} shows "${language}"`, async () => {
      const own = (...name) => text(language, ...name);
      const browser = await launch({ lang });
      try {
        browser.github.tag = 'v99.0.0';
        await browser.store();
        const settings = browser.settingsPage;
        const page = await browser.open('talk');
        const tip = (selector) => page.locator(selector).getAttribute('aria-label');
        assert.deepEqual([await tip('[data-ytl="loop"]'), await tip('[data-more="speed"]'), await tip('.ytl-corner >> nth=0')], [own('tip_loop'), own('more_speed'), own('tipMiniplayer')]);
        for (const name of ['loop', 'boost', 'speed', 'filters', 'popup', 'screenshot']) {
          await page.locator(`[data-more="${name}"]`).click();
          isDone(await page.locator('#ytl-panel').innerText());
        }
        await page.locator('[data-more="speed"]').click();
        assert.match(await page.locator('.ytl-picks p').innerText(), new RegExp(`^${own('suggestedVideo')} ${own('timeLeft', '29:\\d\\d')}$`.replaceAll('.', '\\.')));
        await page.keyboard.press('Alt+Shift+L');
        assert.equal(await page.getByText(own('loopOn'), { exact: true }).count(), 1);
        assert.deepEqual(page.errors, []);

        const music = await browser.open('song', 'music');
        await music.locator('#ytl-music').click();
        isDone(await music.locator('#ytl-panel').innerText());
        assert.equal(await music.getByText(own('songOnly')).count(), 1);

        isDone(await settings.locator('body').innerText());
        // Nothing sticks out of a very small window.
        await browser.store({ miniPlace: [0.5, 0.5], sync: true, syncState: { left: 1800 } });
        const { width, height } = settings.viewportSize();
        await settings.setViewportSize({ width: 320, height: 600 });
        assert.equal(await settings.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
        await settings.setViewportSize({ width, height });
        const key = own(process.platform === 'darwin' ? 'key_Command' : 'key_Ctrl');
        assert.deepEqual(await settings.evaluate(() => [document.documentElement.lang, document.title]), [language, own('settingsTitle')]);
        assert.equal((await settings.locator('label:has([data-key="wheelSpeed"])').innerText()).trim(), own('wheelSpeed', key));
        for (let i = 0; i < 50 && !await settings.locator('#update').isVisible(); i++) await wait(100);
        assert.ok((await settings.locator('#update').innerText()).startsWith(own('isOut', '99.0.0')));
        assert.deepEqual(await settings.evaluate(async () => [await chrome.action.getTitle({}), await chrome.action.getBadgeText({}), chrome.runtime.getManifest().description]), [own('settingsTitleNew', '99.0.0'), own('badge'), own('description')]);
      } finally { await browser.close(); }
    });
  }

  test('the copy of the texts is made again when the browser starts in another language', async () => {
    const browser = await launch({ lang: 'de' });
    try {
      await browser.store();
      // Loading the settings page has started the part in the background. The driver cannot restart a browser with the extension
      // in it, so the event of a start is sent by hand.
      const [background] = browser.context.serviceWorkers();
      const start = async (started) => { await browser.store({ started }); await background.evaluate(() => chrome.runtime.onStartup.dispatch()); await wait(300); return (await browser.store()).started; };
      assert.equal(await start('5 de '), '5 de ');
      assert.match(await start('5 en-US '), /^\d{13} de $/);
    } finally { await browser.close(); }
  });

  test('YouTube keeps a copy of the texts until YT Light starts again', async () => {
    const browser = await launch();
    try {
      await browser.store();
      const loop = async () => { const page = await browser.open('talk'); const label = await page.locator('[data-ytl="loop"]').getAttribute('aria-label'); await page.evaluate(() => localStorage.setItem('yt-light-texts', localStorage.getItem('yt-light-texts').replace('"tip_loop":"Loop"', '"tip_loop":"From the copy"'))); await page.close(); return label; };
      assert.deepEqual([await loop(), await loop()], ['Loop', 'From the copy']);
      const file = path.join(browser.folder, '_locales', 'en', 'messages.json');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"tip_loop": { "message": "Loop" }', '"tip_loop": { "message": "Again" }'));
      await browser.settingsPage.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 100); });
      await wait(2000);
      assert.equal(await loop(), 'Again');
    } finally { await browser.close(); }
  });
});
