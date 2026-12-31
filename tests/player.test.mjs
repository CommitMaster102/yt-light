// The extension in a real browser, on a stand-in for YouTube. Set CHROME to a browser's path to use another one than Chrome.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { FIREFOX, launch } from './youtube.mjs';

// The driver cannot click on the settings page of Firefox. firefox.test.mjs looks at that page in another way.
const NEEDS_SETTINGS_PAGE = { skip: FIREFOX };
let browser;
before(async () => { browser = await launch(); });
after(() => browser.close());

/** Opens a video with the default settings, runs the test and checks that the page had no errors. */
const on = (name, run, place) => async () => {
  await browser.store({ quality: 2160, speed: 1, boost: 4, mini: true, miniWidth: 480, miniCorner: 'top-right', miniPlace: null, autoFilters: false, animate: true, shortcuts: undefined, hideCards: false, size: '100', rememberSpeed: false, rememberVolume: false, channels: undefined, screenshot: 'save', wheelVolume: true, shortsButton: true, musicButton: true });
  const page = await browser.open(name, place);
  // A test before this one can have left the settings tab in front.
  await page.bringToFront();
  try { await run(page); assert.deepEqual(page.errors, []); } finally { await page.close(); }
};
const settle = (page, ms = 700) => page.waitForTimeout(ms);
// Browsers let YouTube's own site start a video with sound, and not youtube-nocookie.com, so the window has to be on the first
// one. YouTube's player refuses to run right inside that site, so the frame around it has to be on the second one.
const openPopup = async (page, click) => {
  const opened = page.waitForEvent('popup');
  await click();
  const popup = await opened;
  await popup.waitForFunction(() => frames[0]?.length === 1, null, { polling: 100, timeout: 5000 });
  const player = popup.frames().find((frame) => frame.parentFrame()?.parentFrame());
  await player.waitForFunction(() => document.querySelector('video')?.currentTime > 0 && !document.querySelector('video').paused, null, { polling: 100, timeout: 5000 });
  // A video can play in a window that stays blank, so each of the 3 pages has to draw.
  for (const frame of popup.frames()) assert.equal(await frame.evaluate(() => new Promise((done) => { requestAnimationFrame(() => done('draws')); setTimeout(() => done('blank'), 2000); })), 'draws');
  return { popup, player };
};
const paused = (target) => target.evaluate(() => document.querySelector('video').paused);
const play = async (target) => { await settle(target, 1100); await target.evaluate(() => document.querySelector('video').play()); };
const isPaused = (target) => target.waitForFunction(() => document.querySelector('video').paused, null, { polling: 100, timeout: 5000 });
const takesTurns = async (page, click) => {
  await page.evaluate(() => document.querySelector('#movie_player').setVolume(35));
  const { popup, player } = await openPopup(page, click);
  assert.deepEqual(popup.frames().map((frame) => new URL(frame.url()).host), ['www.youtube.com', 'www.youtube-nocookie.com', 'www.youtube-nocookie.com']);
  assert.equal(await player.evaluate(() => document.querySelector('#movie_player').getVolume()), 35);
  assert.equal(await paused(page), true);
  await play(page);
  await isPaused(player);
  assert.equal(await paused(page), false);
  await play(player);
  await isPaused(page);
  assert.equal(await paused(player), false);
  return { popup, player };
};
const scroll = async (page, to) => { await page.evaluate((y) => scrollTo(0, y), to); await settle(page, 300); };
const options = async (page, name) => { if (!await page.locator(`#ytl-panel[data-name="${name}"]`).count()) await page.locator(`[data-more="${name}"]`).click(); };
const suggested = async (page, name) => { await options(page, name); return (await page.locator('.ytl-picks button').allInnerTexts()).map((text) => text.replace('\n', ': ')); };
const sentence = (page) => page.locator('.ytl-picks p').innerText();
const state = (page) => page.evaluate(() => {
  const player = document.querySelector('#movie_player, #shorts-player'), video = player.querySelector('video'), { x, y, width, height } = player.getBoundingClientRect();
  return { scroll: Math.round(scrollY), mini: document.documentElement.classList.contains('ytl-mini'), corner: !!player.closest('ytd-miniplayer'), at: [x, y, width, height].map(Math.round), time: video.currentTime, loop: video.loop, rate: video.playbackRate, filter: video.style.filter, on: [...document.querySelectorAll('#ytl-bar .on')].map((button) => button.dataset.ytl) };
});
const key = (page) => page.keyboard.press('i');

describe('the miniplayer', () => {
  test('goes back to the video at the top, also after scrolling another page', on('talk', async (page) => {
    await key(page); await settle(page);
    assert.ok((await state(page)).corner);
    await scroll(page, 800);
    await key(page); await settle(page, 1000);
    const { scroll: y, mini, corner, at } = await state(page);
    assert.deepEqual([y, mini, corner, at[1]], [0, false, false, 68]);
  }));
  test('keeps the looped part of the same video', on('talk', async (page) => {
    await options(page, 'loop');
    await page.evaluate(() => { document.querySelector('video').currentTime = 5; });
    await page.getByText('Start the part here').click();
    await settle(page, 1200);
    await page.getByText('End the part here').click();
    await key(page); await settle(page);
    await key(page); await settle(page, 1000);
    const { loop, on: lit, time } = await state(page);
    assert.ok(loop && lit.includes('loop') && time > 4 && time < 8, JSON.stringify({ loop, lit, time }));
    assert.match(await page.locator('#ytl-panel > p').innerText(), /^Looping from 00:05 to 00:0[67]\.$/);
  }));
  test('does not hold the next video in the old part', on('talk', async (page) => {
    await options(page, 'loop');
    await page.getByText('End the part here').click();
    await key(page); await settle(page);
    await page.evaluate(() => site.open('music'));
    await settle(page, 2500);
    const { time, loop, on: lit } = await state(page);
    assert.ok(time > 2, `the new video is at ${time} s`);
    assert.deepEqual([loop, lit], [false, []]);
  }));
  test('does not loop the next video when the button is clicked while that one loads', on('talk', async (page) => {
    await page.evaluate(() => { const loaded = site.open('dark'); document.querySelector('[data-ytl="loop"]').click(); return loaded; });
    await settle(page);
    const { loop, on: lit } = await state(page);
    assert.deepEqual([loop, lit], [false, []]);
  }));
  test('ends cinema mode', on('talk', async (page) => {
    await page.locator('[data-ytl="cinema"]').click();
    await key(page); await settle(page);
    assert.equal(await page.locator('#ytl-backdrop').count(), 0);
    assert.deepEqual((await state(page)).on, []);
  }));
});

describe('the mini player while scrolling', () => {
  for (const [name, width, height] of [['talk', 480, 270], ['dark', 480, 206], ['tall', 270, 480]]) {
    test(`has the shape of the video "${name}"`, on(name, async (page) => {
      const start = (await state(page)).at;
      await scroll(page, 1500);
      const { mini, at } = await state(page);
      assert.ok(mini && Math.abs(at[2] - width) < 2 && Math.abs(at[3] - height) < 2, JSON.stringify(at));
      await scroll(page, 0);
      assert.deepEqual((await state(page)).at, start);
    }));
  }
  test('in theater mode, it is above the page, and cinema mode and full screen do not darken the video', on('talk', async (page) => {
    // The points of the player that something else covers.
    const covered = () => page.evaluate(() => {
      const player = document.querySelector('#movie_player'), { x, y, width, height } = player.getBoundingClientRect();
      return [[10, 10], [width - 20, 10], [width / 2, height / 2], [width - 20, height - 10]].filter(([dx, dy]) => !player.contains(document.elementFromPoint(x + dx, y + dy))).length;
    });
    const cinema = () => page.keyboard.press('Alt+Shift+C');
    await page.evaluate(() => document.querySelector('.ytp-size-button').click());
    assert.equal(await covered(), 0);
    await cinema();
    assert.deepEqual([await page.locator('#ytl-backdrop').isVisible(), await covered()], [true, 0]);
    await page.mouse.click(10, 10);
    await page.evaluate(() => document.documentElement.requestFullscreen());
    await settle(page, 300);
    assert.equal(await page.locator('#ytl-backdrop').isVisible(), false);
    await page.evaluate(() => document.exitFullscreen());
    await settle(page, 300);
    await cinema();
    await scroll(page, 1500);
    assert.deepEqual([(await state(page)).mini, await covered()], [true, 0]);
  }));
  test('changes its shape with the video', on('talk', async (page) => {
    await scroll(page, 1500);
    await page.evaluate(() => { const top = document.documentElement; Object.defineProperty(top, 'scrollTop', { set() {}, configurable: true }); return site.open('dark'); });
    await settle(page);
    const { mini, at } = await state(page);
    assert.ok(mini && Math.abs(at[3] - 206) < 2, JSON.stringify(at));
  }));
});

describe('closing, moving and resizing the mini player', () => {
  const box = async (page) => (await state(page)).at;
  // Drag from a point of the mini player by so many pixels, or to the edge, then wait for the settings to be saved.
  const drag = async (page, [x, y], dx, dy) => {
    const { width, height } = page.viewportSize();
    const to = (part) => [Math.min(width - 1, Math.max(0, x + dx * part)), Math.min(height - 1, Math.max(0, y + dy * part)), { steps: 4 }];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(...to(0.5));
    await page.mouse.move(...to(1));
    await page.mouse.up();
    await settle(page, 300);
  };
  const middle = ([x, y, width, height]) => [x + width / 2, y + height / 2];
  const playing = (page) => page.evaluate(() => ({ paused: document.querySelector('video').paused, clicks: window.clicks, presses: window.presses }));

  test('the close button closes it until the user is back at the video', on('talk', async (page) => {
    await scroll(page, 1500);
    await page.locator('#movie_player').hover();
    await page.getByRole('button', { name: 'Close the mini player' }).click();
    assert.equal((await state(page)).mini, false);
    await scroll(page, 2000);
    assert.equal((await state(page)).mini, false);
    assert.deepEqual(await playing(page), { paused: false, clicks: 0, presses: 0 });
    await scroll(page, 0);
    await scroll(page, 1500);
    assert.equal((await state(page)).mini, true);
  }));
  test('can be dragged, without a pause, and keeps its place', on('talk', async (page) => {
    await scroll(page, 1500);
    const start = await box(page);
    await drag(page, middle(start), -300, 200);
    const moved = await box(page);
    assert.deepEqual(moved, [start[0] - 300, start[1] + 200, 480, 270]);
    assert.deepEqual(await playing(page), { paused: false, clicks: 0, presses: 0 });
    const { miniPlace } = await browser.store();
    assert.equal(miniPlace.length, 2);
    const next = await browser.open('talk');
    await scroll(next, 1500);
    assert.deepEqual(await box(next), moved);
    await next.close();
  }));
  test('a click without a movement still pauses, as YouTube does', on('talk', async (page) => {
    await scroll(page, 1500);
    await page.mouse.click(...middle(await box(page)));
    assert.equal((await playing(page)).paused, true);
  }));
  test('stays inside the window when it is dragged out, and after the window gets smaller', on('talk', async (page) => {
    await scroll(page, 1500);
    await drag(page, middle(await box(page)), 900, 900);
    const room = () => page.evaluate(() => [document.documentElement.clientWidth, document.documentElement.clientHeight]);
    let [x, y, width, height] = await box(page), [across, down] = await room();
    assert.deepEqual([x + width, y + height], [across, down]);
    await page.setViewportSize({ width: 420, height: 300 });
    await settle(page, 300);
    [x, y, width, height] = await box(page);
    [across, down] = await room();
    assert.ok(x >= 0 && y >= 0 && x + width <= across && y + height <= down && width < 480, JSON.stringify({ x, y, width, height, across, down }));
  }));
  test('is resized from the corner that faces the middle, and keeps the width', on('talk', async (page) => {
    await scroll(page, 1500);
    const [x, y, width, height] = await box(page);
    // It is at the top right, so the handle is at the bottom left.
    await drag(page, [x + 6, y + height - 6], -160, 90);
    const [left, top, wide, high] = await box(page);
    assert.deepEqual([wide, high, left + wide, top], [640, 360, x + width, y]);
    assert.deepEqual(await playing(page), { paused: false, clicks: 0, presses: 0 });
    const saved = await browser.store();
    assert.deepEqual([saved.miniWidth, saved.miniPlace], [640, null]);
    await drag(page, [left + 6, top + high - 6], 900, -900);
    assert.equal((await box(page))[2], 200);
  }));
  test('keeps the corner across from the handle after a drag', on('tall', async (page) => {
    await scroll(page, 1500);
    await drag(page, middle(await box(page)), -700, 100);
    const [x, y, width, height] = await box(page);
    // Now it is on the left and in the upper part, so the handle is at the bottom right.
    await drag(page, [x + width - 6, y + height - 6], 45, 80);
    const [left, top, wide, high] = await box(page);
    assert.ok(Math.abs(left - x) <= 1 && Math.abs(top - y) <= 1 && Math.abs(high - 560) <= 1 && Math.abs(wide - 315) <= 1, JSON.stringify([left, top, wide, high]));
  }));
  test('choosing a corner on the settings page removes the dragged place', NEEDS_SETTINGS_PAGE, on('talk', async (page) => {
    await scroll(page, 1500);
    await drag(page, middle(await box(page)), -300, 200);
    await browser.store();
    const settings = browser.settingsPage;
    const list = settings.locator('[data-key="miniCorner"]');
    assert.equal(await list.inputValue(), 'dragged');
    await list.selectOption('top-right');
    await settle(page, 400);
    assert.equal((await browser.store()).miniPlace, null);
    assert.deepEqual((await box(page)).slice(1), [15, 480, 270]);
    assert.equal(await list.locator('option').count(), 4);
  }));
});

describe('keyboard shortcuts', () => {
  const press = async (page, keys) => { await page.keyboard.press(keys); await settle(page, 200); };
  const classes = (page) => page.evaluate(() => document.documentElement.className);
  const download = (page) => Promise.race([page.waitForEvent('download', { timeout: 3000 }).then((file) => file.suggestedFilename()), settle(page, 3500)]);

  test('every button has one, and YouTube does not see it', on('talk', async (page) => {
    await press(page, 'Alt+Shift+L');
    assert.ok((await state(page)).loop);
    await press(page, 'Alt+Shift+V');
    await press(page, 'Alt+Shift+F');
    assert.deepEqual((await state(page)).on, ['loop', 'boost', 'filters']);
    await press(page, 'Alt+Shift+S');
    assert.equal(await page.locator('#ytl-panel').getAttribute('data-name'), 'speed');
    await press(page, 'Alt+Shift+C');
    assert.match(await classes(page), /ytl-cinema/);
    await press(page, 'Escape');
    await press(page, 'Alt+Shift+H');
    assert.match(await classes(page), /ytl-no-cards/);
    const name = download(page);
    await press(page, 'Alt+Shift+G');
    assert.match(await name, /^talk .*\.png$/);
    const popup = page.waitForEvent('popup');
    await press(page, 'Alt+Shift+P');
    await (await popup).close();
    await press(page, 'Alt+Shift+W');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.ytlSize), 'full');
    // The browser may switch to a settings tab that is open already, so look at what the page asks for.
    await page.evaluate(() => document.addEventListener('yt-light-open', () => { window.asked = true; }));
    await press(page, 'Alt+Shift+O');
    assert.ok(await page.evaluate(() => window.asked));
    await page.bringToFront();
    // Only the modifiers and Escape got through to YouTube.
    assert.deepEqual(await page.evaluate(() => window.keys.filter((code) => !/^(Alt|Shift)/.test(code))), ['Escape']);
  }));
  test('a shortcut for the miniplayer also leads back from it', on('talk', async (page) => {
    await browser.store({ shortcuts: { miniplayer: 'Alt+Shift+M' } });
    await settle(page, 300);
    await press(page, 'Alt+Shift+M'); await settle(page);
    assert.ok((await state(page)).corner);
    await press(page, 'Alt+Shift+M'); await settle(page, 1000);
    assert.equal((await state(page)).corner, false);
  }));
  for (const place of ['shorts', 'music']) {
    test(`changes nothing where its button is not there: ${place}`, on('music', async (page) => {
      for (const letter of 'HCWXR') await page.keyboard.press(`Alt+Shift+${letter}`);
      await settle(page, 300);
      assert.equal((await browser.store()).hideCards, false);
      assert.deepEqual(await page.evaluate(() => [!!document.querySelector('#ytl-backdrop'), keys.filter((code) => /^Key/.test(code))]), [false, ['KeyH', 'KeyC', 'KeyW', 'KeyX', 'KeyR']]);
    }, place));
  }
  test('closes the mini player, only while it shows', on('talk', async (page) => {
    await press(page, 'Alt+Shift+X');
    assert.ok(await page.evaluate(() => window.keys.includes('KeyX')));
    await scroll(page, 1500);
    await press(page, 'Alt+Shift+X');
    assert.equal((await state(page)).mini, false);
  }));
  test('in full screen, the options open over the video, and nothing happens behind it', on('talk', async (page) => {
    const full = async (on) => {
      await page.mouse.click(10, 10); // The browser wants a click before it.
      await page.evaluate((wanted) => (wanted ? document.documentElement.requestFullscreen() : document.exitFullscreen()), on);
      await settle(page, 500);
    };
    const panel = page.locator('#ytl-panel');
    await options(page, 'filters');
    await full(true);
    await press(page, 'Alt+Shift+S');
    assert.equal(await panel.locator('header').innerText(), 'YT Light\n\u00d7');
    // Nothing covers it, and it leaves the controls of the player free.
    assert.ok(await panel.evaluate((element) => { const { x, y, bottom } = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(x + 20, y + 20)) && bottom <= innerHeight - 84; }));
    await panel.getByRole('button', { name: '1.5x', exact: true }).click();
    assert.equal((await state(page)).rate, 1.5);
    await press(page, 'Alt+Shift+V');
    assert.equal(await panel.locator('label', { hasText: 'Loudness' }).locator('output').innerText(), '4x');
    await press(page, 'Alt+Shift+S');
    assert.equal(await panel.count(), 0);
    await press(page, 'Alt+Shift+L');
    await press(page, 'Alt+Shift+C');
    assert.equal(await page.getByText('Loop on').count(), 1);
    assert.doesNotMatch(await classes(page), /ytl-cinema/);
    await press(page, 'Alt+Shift+S');
    await full(false);
    assert.equal(await panel.count(), 0);
    assert.deepEqual((await state(page)).on, ['loop', 'boost']);
  }));
  test('does nothing while the user types', on('talk', async (page) => {
    for (const field of ['#search', '#comment']) {
      await page.locator(field).focus();
      await press(page, 'Alt+Shift+L');
      assert.equal((await state(page)).loop, false, field);
    }
  }));
  test('can be changed and cleared on the settings page', NEEDS_SETTINGS_PAGE, on('talk', async (page) => {
    await browser.store();
    const settings = browser.settingsPage;
    const row = (action) => settings.locator(`.shortcut[data-action="${action}"]`);
    await row('loop').locator('.key').click();
    await settings.keyboard.press('q');
    await settle(page, 300);
    assert.equal(await row('loop').locator('.key').innerText(), 'Q');
    // A key that another button had moves.
    await row('boost').locator('.key').click();
    await settings.keyboard.press('q');
    await settle(page, 300);
    assert.equal(await row('loop').locator('.key').innerText(), 'None');
    assert.match(await settings.locator('header p').innerText(), /was the shortcut for Loop/);
    await row('filters').locator('.clear').click();
    await row('cinema').locator('.key').click();
    await settings.keyboard.press('t');
    await settle(page, 300);
    assert.match(await settings.locator('header p').innerText(), /YouTube also uses T/);
    await row('speed').locator('.key').click();
    await settings.keyboard.press('Escape');
    assert.equal(await row('speed').locator('.key').innerText(), 'Alt+Shift+S');
    const { shortcuts } = await browser.store();
    assert.deepEqual([shortcuts.loop, shortcuts.boost, shortcuts.filters, shortcuts.cinema], ['', 'Q', '', 'T']);
    await page.bringToFront();
    await press(page, 'Alt+Shift+L');
    await press(page, 'Alt+Shift+F');
    assert.deepEqual((await state(page)).on, []);
    await press(page, 'q');
    assert.deepEqual((await state(page)).on, ['boost']);
    await page.locator('#search').focus();
    await press(page, 'q');
    assert.equal(await page.locator('#search').inputValue(), 'q');
    assert.deepEqual((await state(page)).on, ['boost']);
  }));
});

describe('speed and volume for each channel', () => {
  const channel = (letter) => `UC${letter.repeat(22)}`;
  const volume = (page) => page.evaluate(() => document.querySelector('#movie_player').getVolume());
  const open = async (page, name) => { await page.evaluate((video) => site.open(video), name); await settle(page, 600); };
  const both = { rememberSpeed: true, rememberVolume: true };
  const saved = async () => (await browser.store()).channels ?? {};
  const wheel = async (page, delta, speed) => {
    const held = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.mouse.move(300, 250);
    if (speed) await page.keyboard.down(held);
    await page.mouse.wheel(0, delta);
    if (speed) await page.keyboard.up(held);
    await settle(page, 300);
  };
  const fresh = (run) => on('talk', async (page) => {
    await page.evaluate(() => localStorage.removeItem('yt-light-volume'));
    await browser.store(both);
    await settle(page, 300);
    await run(page);
  });

  test('is off at the start', on('talk', async (page) => {
    await wheel(page, 100);
    await wheel(page, -100, true);
    // Nor can a script on YouTube fill the list then.
    await page.evaluate((id) => document.dispatchEvent(new CustomEvent('yt-light-save', { detail: JSON.stringify({ channels: { [id]: { speed: 2 } } }) })), channel('z'));
    await settle(page, 600);
    assert.deepEqual(await saved(), {});
  }));
  test('a channel gets its own back, and another channel the usual', fresh(async (page) => {
    await wheel(page, 100);
    await wheel(page, -100, true);
    await settle(page, 600);
    assert.deepEqual(await saved(), { [channel('a')]: { speed: 1.02, volume: 90 } });
    await open(page, 'music');
    assert.deepEqual([(await state(page)).rate, await volume(page)], [1, 100]);
    await open(page, 'dark');
    assert.deepEqual([(await state(page)).rate, await volume(page)], [1.02, 90]);
    // A page that starts on the channel gets them too.
    const next = await browser.open('talk');
    await settle(next, 600);
    assert.deepEqual([(await state(next)).rate, await volume(next)], [1.02, 90]);
    await next.close();
  }));
  test('a player that has no video yet is left alone', fresh(async (page) => {
    await page.evaluate(() => {
      const player = document.querySelector('#movie_player');
      player.getPlayerResponse = () => undefined;
      player.getVideoData = () => ({});
      return site.ad(true);
    });
    await settle(page, 300);
  }));
  test('speed and volume are separate settings', fresh(async (page) => {
    await browser.store({ rememberVolume: false });
    await settle(page, 300);
    await wheel(page, 100);
    await wheel(page, -100, true);
    await settle(page, 600);
    assert.deepEqual(await saved(), { [channel('a')]: { speed: 1.02 } });
  }));
  test('remembers what the user does with YouTube\'s own controls', fresh(async (page) => {
    await page.locator('.ytp-volume-area').click({ position: { x: 5, y: 8 } });
    await settle(page, 800);
    const low = await volume(page);
    assert.ok(low < 20, `${low}`);
    await page.locator('.ytp-menuitem').click();
    await settle(page, 800);
    assert.deepEqual(await saved(), { [channel('a')]: { volume: low, speed: 1.5 } });
    await page.locator('#movie_player').focus();
    await page.keyboard.press('ArrowUp');
    await settle(page, 800);
    assert.equal((await saved())[channel('a')].volume, low + 5);
  }));
  test('the speed from YouTube\'s menu does not reach another channel', fresh(async (page) => {
    await page.locator('.ytp-menuitem').click();
    await settle(page, 800);
    await open(page, 'music');
    assert.equal((await state(page)).rate, 1);
    await open(page, 'dark');
    assert.equal((await state(page)).rate, 1.5);
  }));
  test('nor after an ad at the start of the next video', fresh(async (page) => {
    await page.locator('.ytp-menuitem').click();
    await settle(page, 800);
    await page.evaluate(() => document.querySelector('#movie_player').classList.add('ad-showing'));
    await open(page, 'music');
    await page.evaluate(() => site.ad(false));
    await settle(page, 400);
    assert.equal((await state(page)).rate, 1);
  }));
  test('a change that the user did not make is not remembered', fresh(async (page) => {
    await page.evaluate(() => { document.querySelector('video').playbackRate = 3; document.querySelector('#movie_player').setVolume(12); });
    // Nor is the double speed while the button is held.
    await page.mouse.move(300, 200);
    await page.mouse.down();
    await settle(page, 800);
    assert.equal((await state(page)).rate, 2);
    await page.mouse.up();
    await settle(page, 1000);
    assert.deepEqual(await saved(), {});
  }));
  test('a change right before the page closes is remembered', fresh(async () => {
    const page = await browser.open('talk');
    await page.bringToFront();
    await page.locator('[data-more="speed"]').click();
    await page.getByRole('button', { name: '1.75x', exact: true }).click();
    await page.close();
    await new Promise((done) => setTimeout(done, 600));
    assert.deepEqual(await saved(), { [channel('a')]: { speed: 1.75 } });
  }));
  test('of many changes in a row, the last one counts', fresh(async (page) => {
    await page.mouse.move(300, 250);
    for (let i = 0; i < 7; i++) { await page.mouse.wheel(0, 100); await settle(page, 100); }
    await settle(page, 800);
    assert.deepEqual(await saved(), { [channel('a')]: { volume: await volume(page) } });
  }));
  test('changes in several tabs at the same moment are all kept', fresh(async (page) => {
    const tabs = [page, await browser.open('music'), await browser.open('tall')];
    const at = Date.now() + 700;
    await Promise.all(tabs.map((tab, i) => tab.evaluate(([time, id]) => new Promise((done) => { setTimeout(() => { document.dispatchEvent(new CustomEvent('yt-light-save', { detail: JSON.stringify({ channels: { [id]: { speed: 1.5 } } }) })); done(); }, time - Date.now()); }), [at, channel('xyz'[i])])));
    await settle(page, 500);
    assert.deepEqual(Object.keys(await saved()).sort(), ['x', 'y', 'z'].map(channel));
    await Promise.all(tabs.slice(1).map((tab) => tab.close()));
  }));
  test('the usual volume comes back when the memory was turned off while YouTube was closed', on('talk', async (page) => {
    for (const [text, expected] of [['64', 64], ['damaged', 100]]) {
      await page.evaluate((kept) => localStorage.setItem('yt-light-volume', kept), text);
      const next = await browser.open('music');
      await settle(next, 600);
      assert.equal(await volume(next), expected);
      if (expected === 64) assert.equal(await page.evaluate(() => localStorage.getItem('yt-light-volume')), null);
      await next.close();
    }
  }));
  test('each tab gets its own usual volume back', fresh(async (page) => {
    await browser.store({ channels: { [channel('a')]: { volume: 30 } } });
    await open(page, 'music');
    await page.evaluate(() => document.querySelector('#movie_player').setVolume(80));
    const other = await browser.open('tall');
    await settle(other, 300);
    await other.evaluate(() => document.querySelector('#movie_player').setVolume(50));
    await open(page, 'talk');
    assert.equal(await volume(page), 30);
    // Neither tab takes the volume of the other one.
    await open(other, 'music');
    await open(page, 'tall');
    assert.deepEqual([await volume(other), await volume(page)], [50, 80]);
    await other.close();
  }));
  test('a list that was emptied while YouTube was closed does not count any more', fresh(async (page) => {
    await wheel(page, 100);
    await wheel(page, -100, true);
    await settle(page, 600);
    // The page starts with the copy of the last visit, and the saved settings come 1 second later.
    await page.addInitScript((copy) => {
      localStorage.setItem('yt-light-settings', copy);
      window.addEventListener('yt-light', (event) => {
        if (window.late) return;
        event.stopImmediatePropagation();
        setTimeout(() => { window.late = true; document.dispatchEvent(new CustomEvent('yt-light', { detail: event.detail })); }, 1000);
      }, true);
    }, await page.evaluate(() => localStorage.getItem('yt-light-settings')));
    await browser.store({ channels: undefined });
    await page.reload();
    page.errors.length = 0; // Leaving a page can break off what it was loading.
    await page.bringToFront();
    await settle(page, 600);
    assert.deepEqual([(await state(page)).rate, await volume(page)], [1.02, 90]);
    await settle(page, 900);
    assert.deepEqual([(await state(page)).rate, await volume(page)], [1, 100]);
  }));
  test('the settings page forgets the list, and turning it off brings back the usual speed', NEEDS_SETTINGS_PAGE, fresh(async (page) => {
    await wheel(page, -100, true);
    await settle(page, 600);
    await browser.store();
    const settings = browser.settingsPage;
    assert.equal(await settings.locator('#channels').innerText(), '1 channel remembered');
    await browser.store({ rememberSpeed: false });
    await settle(page, 400);
    assert.equal((await state(page)).rate, 1);
    await settings.locator('#forget').click();
    await settle(page, 300);
    assert.deepEqual(await saved(), {});
    assert.equal(await settings.locator('#channels').innerText(), 'No channels remembered');
  }));
});

describe('screenshot', () => {
  // What a press of one button does: the names of the files it saves, and the picture it leaves on the clipboard.
  const shoot = async (page, button) => {
    // The test needs a permission to look at the clipboard. The button gets none, as for a user.
    const allowed = async (work) => {
      if (FIREFOX) return page.evaluate(work); // There a preference allows it.
      await browser.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://www.youtube.com' });
      try { return await page.evaluate(work); } finally { await browser.context.clearPermissions(); }
    };
    await allowed(() => navigator.clipboard.writeText('nothing'));
    const files = [];
    page.on('download', (file) => files.push(file.suggestedFilename()));
    await button.click();
    // The browser makes the PNG when it has time for it, which can take over a second.
    await settle(page, 2500);
    const copied = await allowed(async () => {
      const [item] = await navigator.clipboard.read();
      if (!item.types.includes('image/png')) return null;
      const picture = await createImageBitmap(await item.getType('image/png'));
      return [picture.width, picture.height];
    });
    return { files: files.length, copied };
  };
  const main = (page) => page.locator('[data-ytl="screenshot"]');
  const size = (page) => page.evaluate(() => { const video = document.querySelector('video'); return [video.videoWidth, video.videoHeight]; });
  const choose = async (page, text) => { await options(page, 'screenshot'); return page.locator('#ytl-panel button', { hasText: text }); };

  test('the button saves a file at the start', on('talk', async (page) => {
    assert.deepEqual(await shoot(page, main(page)), { files: 1, copied: null });
  }));
  test('the arrow can save, copy or do both', on('talk', async (page) => {
    assert.deepEqual(await shoot(page, await choose(page, 'Copy')), { files: 0, copied: await size(page) });
    assert.equal(await page.getByText('Screenshot copied').count(), 1);
    assert.deepEqual(await shoot(page, await choose(page, 'Save')), { files: 1, copied: null });
    assert.deepEqual(await shoot(page, await choose(page, 'Both')), { files: 1, copied: await size(page) });
  }));
  test('says so when there is no picture yet', on('talk', async (page) => {
    await page.evaluate(() => { const video = document.querySelector('video'); video.pause(); video.removeAttribute('src'); video.load(); });
    await main(page).click();
    assert.equal(await page.getByText('There is no picture yet').count(), 1);
  }));
  test('the settings page chooses what the button does', NEEDS_SETTINGS_PAGE, on('talk', async (page) => {
    await browser.store();
    await browser.settingsPage.locator('[data-key="screenshot"]').selectOption('copy');
    await page.bringToFront();
    await settle(page, 300);
    assert.equal(await main(page).getAttribute('aria-label'), 'Copy a screenshot');
    assert.deepEqual(await shoot(page, main(page)), { files: 0, copied: await size(page) });
  }));
});

describe('suggested options', () => {
  test('speed depends on the kind of video and the time left', on('talk', async (page) => {
    assert.deepEqual(await suggested(page, 'speed'), ['1.25x: ends in 23:59', '1.5x: ends in 19:59', '1.75x: ends in 17:08']);
  }));
  test('speed stays normal for music', on('music', async (page) => {
    assert.deepEqual(await suggested(page, 'speed'), []);
    assert.match(await sentence(page), /music/);
  }));
  test('boost makes a quiet video as loud as others, and is not saved', on('talk', async (page) => {
    assert.deepEqual(await suggested(page, 'boost'), ['2x: normal loudness', '3x: louder']);
    await page.locator('.ytl-picks button').first().click();
    assert.equal(await page.locator('#ytl-panel output').innerText(), '2x');
    assert.deepEqual((await state(page)).on, ['boost']);
    assert.equal((await browser.store()).boost, 4);
  }));
  test('boost warns when the video is loud already', on('music', async (page) => {
    assert.deepEqual(await suggested(page, 'boost'), []);
    assert.match(await sentence(page), /can distort/);
  }));
  test('loop knows the chapter', on('talk', async (page) => {
    await page.evaluate(() => { document.querySelector('video').currentTime = 12; });
    await settle(page, 200);
    assert.deepEqual(await suggested(page, 'loop'), ['The main part: 00:10 to 00:30']);
    await page.locator('.ytl-picks button').first().click();
    assert.equal(await page.locator('#ytl-panel > p').innerText(), 'Looping from 00:10 to 00:30.');
  }));
  test('loop knows the most replayed part', on('music', async (page) => {
    const [text] = await suggested(page, 'loop');
    assert.match(text, /^Most replayed: 00:2[23] to 00:2[678]$/);
    await page.locator('.ytl-picks button').first().click();
    await settle(page, 800);
    const { time } = await state(page);
    assert.ok(time > 21 && time < 28, `it is at ${time} s`);
  }));
  test('filters come from the picture, change only this video and are not saved', on('dark', async (page) => {
    const list = await suggested(page, 'filters');
    assert.ok(list.some((text) => /^Brighter: brightness 1\d\d%$/.test(text)), list.join());
    await page.locator('.ytl-picks button', { hasText: 'Brighter' }).click();
    assert.match((await state(page)).filter, /^brightness\(1[1-6]\d%\) contrast\(100%\)/);
    assert.equal((await browser.store()).autoFilters, false);
    await page.evaluate(() => site.open('talk'));
    await settle(page);
    assert.equal((await state(page)).filter, '');
  }));
  test('the filter button turns a suggestion off', on('dark', async (page) => {
    await suggested(page, 'filters');
    await page.locator('.ytl-picks button').first().click();
    await page.locator('[data-ytl="filters"]').click();
    const { filter, on: lit } = await state(page);
    assert.deepEqual([filter, lit], ['', []]);
  }));
  test('a stream that runs for days shows all its hours', on('talk', async (page) => {
    await page.evaluate(() => Object.assign(document.querySelector('#movie_player'), { getDuration: () => 100 * 3600, getCurrentTime: () => 30 * 3600 }));
    assert.deepEqual((await suggested(page, 'speed')).slice(0, 2), ['1.25x: ends in 56:00:00', '1.5x: ends in 46:40:00']);
    assert.equal((await suggested(page, 'loop')).at(-1), 'The last 15 seconds: 29:59:45 to 30:00:00');
  }));
  test('pop-up sizes have the shape of the video', on('tall', async (page) => {
    for (const text of await suggested(page, 'popup')) {
      const [width, height] = text.match(/\d+/g).slice(-2).map(Number);
      assert.ok(Math.abs(width / height - 144 / 256) < 0.01, text);
    }
  }));
  test('the button only switches, and its arrow only opens the options', on('talk', async (page) => {
    const open = () => page.evaluate(() => document.querySelector('#ytl-panel')?.dataset.name);
    for (const name of ['loop', 'boost', 'filters']) {
      const button = page.locator(`[data-ytl="${name}"]`), arrow = page.locator(`[data-more="${name}"]`);
      await button.click();
      assert.deepEqual([(await state(page)).on, await open()], [[name], undefined]);
      await button.click();
      assert.deepEqual([(await state(page)).on, await open()], [[], undefined]);
      await arrow.click();
      assert.deepEqual([(await state(page)).on, await open()], [[], name]);
      await button.click();
      assert.deepEqual([(await state(page)).on, await open()], [[name], name]);
      await button.click();
      await arrow.click();
      assert.deepEqual([(await state(page)).on, await open()], [[], undefined]);
    }
  }));
  test('the options show the boost that is on, also after a click on the button', on('talk', async (page) => {
    await options(page, 'boost');
    const shown = () => page.locator('#ytl-panel output').innerText();
    const seen = [await shown()];
    for (let i = 0; i < 2; i++) { await page.locator('[data-ytl="boost"]').click(); seen.push(await shown()); }
    assert.deepEqual(seen, ['1x', '4x', '1x']);
  }));
  test('the options say when the filters are off, until a slider moves', on('talk', async (page) => {
    await options(page, 'filters');
    const off = page.getByText('The filters are off.');
    assert.ok(await off.isVisible());
    await page.locator('#ytl-panel label', { hasText: 'Contrast' }).locator('input').fill('120');
    assert.deepEqual([await off.isVisible(), (await state(page)).on], [false, ['filters']]);
    await page.locator('[data-ytl="filters"]').click();
    assert.ok(await off.isVisible());
    await browser.store({ filters: undefined });
  }));
  test('follow the video while the options are open', on('talk', async (page) => {
    await suggested(page, 'boost');
    await page.evaluate(() => site.open('dark'));
    await settle(page);
    assert.deepEqual(await suggested(page, 'boost'), ['1.4x: normal loudness', '2.1x: louder']);
  }));
});

describe('ads', () => {
  test('an ad does not loop, and the loop is back after it', on('talk', async (page) => {
    await page.locator('[data-ytl="loop"]').click();
    await page.evaluate(() => site.ad(true));
    assert.equal((await state(page)).loop, false);
    await page.evaluate(() => site.ad(false));
    const { loop, on: lit } = await state(page);
    assert.deepEqual([loop, lit], [true, ['loop']]);
  }));
  test('a loop that is turned on during an ad waits for the video', on('talk', async (page) => {
    await page.evaluate(() => site.ad(true));
    await page.locator('[data-ytl="loop"]').click();
    assert.equal((await state(page)).loop, false);
    await page.evaluate(() => site.ad(false));
    assert.equal((await state(page)).loop, true);
  }));
  test('the pop-up, a part to loop and a new version of YT Light take the time of the video, not of the ad', on('talk', async (page) => {
    await page.evaluate(() => { document.querySelector('video').currentTime = 20; window.open = (url) => { window.opened = url; }; return site.ad(true); });
    await settle(page, 300);
    await page.locator('[data-ytl="popup"]').click();
    assert.match(await page.evaluate(() => window.opened), /&start=20#/);
    await options(page, 'loop');
    await page.getByText('Start the part here').click();
    assert.equal(await page.locator('#ytl-panel > p').innerText(), 'Looping from 00:20 to the end.');
    const loaded = page.waitForRequest((request) => request.isNavigationRequest());
    await page.evaluate(() => document.dispatchEvent(new Event('yt-light-restart')));
    assert.match((await loaded).url(), /[?&]t=20s$/);
    await page.waitForSelector('#ytl-bar');
    page.errors.length = 0; // Leaving a page can break off what it was loading.
  }));
  test('the pop-up plays with the volume of the page, and only one of them plays at a time', on('talk', async (page) => {
    const { popup, player } = await takesTurns(page, () => page.locator('[data-ytl="popup"]').click());
    const other = await browser.open('music');
    await isPaused(player);
    await other.close();
    await popup.close();
  }));
  test('the pop-up gets the videos after this one, also from a private playlist, and not the ones that are gone', on('talk', async (page) => {
    const opened = async (list) => {
      await page.evaluate((search) => history.replaceState({}, '', `/watch?v=talkAAAAAAA${search}`), list);
      await page.locator('[data-ytl="popup"]').click();
      return page.evaluate(() => { const { searchParams } = new URL(window.opened); return [searchParams.get('playlist'), searchParams.get('list')]; });
    };
    await page.evaluate(() => {
      window.open = (url) => { window.opened = url; };
      const item = (videoId, more) => ({ playlistPanelVideoRenderer: { videoId, ...more } });
      const contents = [item('beforeAAAAA'), item('talkAAAAAAA'), item('goneAAAAAAA', { unplayableText: {} }), {}, item('musicBBBBBB'), item('darkCCCCCCC')];
      document.body.append(Object.assign(document.createElement('yt-playlist-manager'), { getPlaylistData: () => ({ contents }) }));
    });
    assert.deepEqual(await opened('&list=LL'), ['talkAAAAAAA,musicBBBBBB,darkCCCCCCC', null]);
    assert.deepEqual(await opened(''), [null, null]);
  }));
  test('the pop-up and the page can both play when the setting for that is off', on('talk', async (page) => {
    await browser.store({ pauseOthers: false });
    try {
      const { popup, player } = await openPopup(page, () => page.locator('[data-ytl="popup"]').click());
      await play(page);
      await settle(page);
      assert.deepEqual([await paused(page), await paused(player)], [false, false]);
      await popup.close();
    } finally { await browser.store({ pauseOthers: undefined }); }
  }));
  test('the picture of an ad is not measured', on('dark', async (page) => {
    await page.evaluate(() => site.ad(true));
    assert.deepEqual(await suggested(page, 'filters'), []);
    await page.evaluate(() => site.ad(false));
    await settle(page, 300);
    assert.notDeepEqual(await suggested(page, 'filters'), []);
  }));
});

test('the first page turns on the dark mode of YouTube, and loads again once for it', async () => {
  const fresh = await launch();
  try {
    await fresh.context.clearCookies();
    const page = await fresh.context.newPage();
    let loads = 0;
    page.on('framenavigated', () => { loads++; });
    await page.goto('https://www.youtube.com/').catch(() => {}); // The second load can come before the end of the first.
    await settle(page, 2500);
    assert.deepEqual([loads, await page.evaluate(() => document.cookie)], [2, 'PREF=f6=400']);
  } finally { await fresh.close(); }
});

describe('the player size', () => {
  const size = (page) => page.evaluate(() => [document.documentElement.dataset.ytlSize, document.querySelector('ytd-watch-flexy').hasAttribute('theater'), document.querySelectorAll('.ytl-corner').length]);
  for (const place of ['watch', 'late']) {
    test(`is the one of the settings when the page opens, with the player ${place === 'late' ? 'after' : 'before'} the page`, on('talk', async (page) => {
      for (const [wanted, expected] of [['full', ['full', true, 2]], ['60', ['small', false, 2]], ['100', [undefined, false, 2]]]) {
        await browser.store({ size: wanted });
        const next = await browser.open('talk', place);
        await settle(next, 600);
        assert.deepEqual(await size(next), expected);
        await next.close();
      }
    }));
  }
});

// The half circle of the filters looks like a button for the contrast, but these buttons open all options.
const showsGear = (selector) => async (page) => {
  assert.match(await page.locator(`${selector} path`).getAttribute('d'), /^m10 2-/);
};

describe('a Short', () => {
  const short = (name, run) => on(name, run, 'shorts');
  test('has a gear as the picture of the button', short('talk', showsGear('#ytl-shorts')));
  test('has 1 button for all controls, also on the next Short', short('talk', async (page) => {
    await page.locator('#ytl-shorts').click();
    const panel = page.locator('#ytl-panel');
    assert.equal(await panel.locator('header').innerText(), 'This Short\n\u00d7');
    await panel.getByRole('button', { name: '1.5x', exact: true }).click();
    assert.equal((await state(page)).rate, 1.5);
    await page.evaluate(() => site.short('dark'));
    await page.locator('#ytl-shorts').waitFor();
    assert.equal(await panel.count(), 0);
  }));
  test('the slider of the boost shows what is on, and 1x turns it off without changing the setting', short('talk', async (page) => {
    await page.locator('#ytl-shorts').click();
    const loudness = page.locator('#ytl-panel label', { hasText: 'Loudness' });
    assert.equal(await loudness.locator('output').innerText(), '1x');
    await loudness.locator('input').fill('3');
    await settle(page, 300);
    assert.equal((await browser.store()).boost, 3);
    await page.bringToFront();
    await loudness.locator('input').fill('1');
    await settle(page, 300);
    assert.equal((await browser.store()).boost, 3);
  }));
  test('the options stay inside a small window', short('talk', async (page) => {
    await page.locator('#ytl-shorts').click();
    for (const width of [500, 320]) {
      await page.setViewportSize({ width, height: 400 });
      const { x, y, width: wide } = await page.locator('#ytl-panel').boundingBox();
      assert.ok(x >= 0 && y >= 0 && x + wide <= width, JSON.stringify([width, x, y, wide]));
    }
  }));
  test('the settings page can remove the button', short('talk', async (page) => {
    await page.locator('#ytl-shorts').click();
    await browser.store({ shortsButton: false });
    await settle(page, 300);
    assert.equal(await page.locator('#ytl-shorts, #ytl-panel').count(), 0);
  }));
});

describe('YouTube Music', () => {
  const music = (name, run) => on(name, run, 'music');
  test('has a gear as the picture of the button', music('song', showsGear('#ytl-music')));
  /** The number on the volume bar, and the volume of the player. */
  const volume = (page) => page.evaluate(() => [+document.querySelector('#volume-slider, #slider').value, document.querySelector('#movie_player').getVolume()]);
  const wheel = async (page, [x, y], delta) => { await page.mouse.move(x, y); await page.mouse.wheel(0, delta); await settle(page, 300); };
  const PICTURE = [560, 400], BAR = [600, 764];
  const open = async (page) => { if (!await page.locator('#ytl-panel').count()) await page.locator('#ytl-music').click(); return page.locator('#ytl-panel'); };
  const click = async (page, name) => { await (await open(page)).getByRole('button', { name, exact: true }).click(); await settle(page, 200); };

  test('the wheel moves the volume bar, over the picture, over a cover and over the bar below', music('music', async (page) => {
    await wheel(page, PICTURE, 100);
    assert.deepEqual(await volume(page), [90, 81]);
    await wheel(page, BAR, 100);
    assert.deepEqual(await volume(page), [80, 64]);
    await page.evaluate(() => site.open('song'));
    await wheel(page, PICTURE, 100);
    assert.deepEqual(await volume(page), [70, 49]);
    // The song plays on while the user looks for other music.
    await page.evaluate(() => site.browse());
    await wheel(page, BAR, -100);
    assert.deepEqual(await volume(page), [80, 64]);
    assert.equal(await page.getByText('80%').isVisible(), true);
  }));
  test('the new version of the bar has the button too, and shows the volume of the wheel', on('song', async (page) => {
    await wheel(page, PICTURE, 100);
    await wheel(page, BAR, 100);
    assert.deepEqual(await volume(page), [80, 80]);
    await click(page, '1.25x');
    assert.equal((await state(page)).rate, 1.25);
  }, 'newMusic'));
  test('the wheel over the volume bar takes the step of the settings, once', music('song', async (page) => {
    await browser.store({ volumeStep: 3 });
    await settle(page, 300);
    const { x, y } = await page.locator('#volume-slider').boundingBox();
    await wheel(page, [x + 50, y + 16], 100);
    assert.deepEqual(await volume(page), [97, 94]);
    // With the setting off, the page's own step of 10 is back.
    await browser.store({ wheelVolume: false, volumeStep: undefined });
    await settle(page, 300);
    await wheel(page, [x + 50, y + 16], 100);
    assert.equal((await volume(page))[0], 87);
  }));
  test('speed: the wheel with Ctrl, the panel, and Ctrl and a click back to normal', music('song', async (page) => {
    const held = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.down(held);
    await wheel(page, PICTURE, -100);
    assert.equal((await state(page)).rate, 1.02);
    await page.mouse.click(...PICTURE);
    await page.keyboard.up(held);
    assert.equal((await state(page)).rate, 1);
    assert.equal(await page.evaluate(() => document.querySelector('video').paused), false);
    await click(page, '1.25x');
    assert.equal((await state(page)).rate, 1.25);
  }));
  test('"Speed of every video" does not change the music', music('song', async (page) => {
    await browser.store({ speed: 1.5 });
    await settle(page, 300);
    assert.equal((await state(page)).rate, 1);
    await page.evaluate(() => site.open('music'));
    assert.equal((await state(page)).rate, 1);
  }));
  test('loop: a part, all of it, off, and gone with the next song', music('song', async (page) => {
    await page.evaluate(() => { document.querySelector('video').currentTime = 10; });
    await click(page, 'Start the part here');
    await page.evaluate(() => { document.querySelector('video').currentTime = 12; });
    await click(page, 'End the part here');
    await settle(page, 1200);
    const { time, loop } = await state(page);
    assert.ok(loop && time >= 10 && time < 12.5, `${time}`);
    await click(page, 'Loop all of it');
    assert.equal(await page.getByText('Looping all of it.').count(), 1);
    await click(page, 'Loop off');
    assert.equal((await state(page)).loop, false);
    await page.keyboard.press('Alt+Shift+L');
    assert.equal((await state(page)).loop, true);
    assert.equal(await page.getByText('Looping all of it.').count(), 1);
    await page.evaluate(() => site.open('music'));
    await settle(page, 300);
    assert.equal((await state(page)).loop, false);
    assert.equal(await page.getByText('The loop is off.').count(), 1);
  }));
  test('suggestions fit the song, and the boost is not saved', music('song', async (page) => {
    const picks = (await open(page)).locator('.ytl-picks');
    assert.match(await picks.first().innerText(), /^Suggested\. This is 5 dB quieter than normal\.\s+1\.8x\s+normal loudness/);
    await picks.getByRole('button').first().click();
    assert.equal(await page.locator('#ytl-panel label', { hasText: 'Loudness' }).locator('output').innerText(), '1.8x');
    assert.equal((await browser.store()).boost, 4);
    await page.bringToFront();
    // For a song there is no speed that saves time.
    assert.equal(await page.getByText('ends in').count(), 0);
    await click(page, '1.5x');
    await page.locator('.ytl-close').click();
    assert.match(await (await open(page)).locator('.ytl-picks').first().innerText(), /This is music.*\s+1x/);
  }));
  test('a song without a picture has no filters and no screenshot, and a video has both', music('song', async (page) => {
    const panel = await open(page);
    assert.equal(await panel.getByText('This song has no video').count(), 1);
    assert.deepEqual([await panel.getByText('Brightness').count(), await panel.getByRole('button', { name: 'Screenshot' }).count()], [0, 0]);
    await page.keyboard.press('Alt+Shift+G');
    await page.evaluate(() => site.open('music'));
    await settle(page, 300);
    assert.equal(await panel.getByText('This song has no video').count(), 0);
    await panel.locator('label', { hasText: 'Brightness' }).locator('input').fill('150');
    assert.match((await state(page)).filter, /brightness\(150%\)/);
    await browser.store({ filters: undefined });
    const file = page.waitForEvent('download');
    await click(page, 'Screenshot');
    assert.match((await file).suggestedFilename(), /^music .*\.png$/);
  }));
  test('only one of YouTube Music and its pop-up plays at a time, also after a reload', music('music', async (page) => {
    const { popup, player } = await takesTurns(page, () => click(page, 'Pop-up window'));
    await page.reload();
    await page.waitForSelector('#ytl-music');
    // The new page learns about the pop-up when a video starts there.
    await player.evaluate(() => document.querySelector('video').pause());
    await play(player);
    await isPaused(page);
    await play(page);
    await isPaused(player);
    await popup.close();
  }));
  test('the pop-up gets the songs after this one in the queue, also from another page', music('music', async (page) => {
    await page.evaluate(() => {
      window.open = (url) => { window.opened = url; };
      const song = (videoId) => Object.assign(document.createElement('ytmusic-player-queue-item'), { data: { videoId } });
      const other = Object.assign(document.createElement('div'), { id: 'counterpart-renderer' });
      other.append(song('otherBBBBBB'));
      document.querySelector('ytmusic-app').append(song('beforeBBBBB'), song('musicBBBBBB'), other, song('songEEEEEEE'));
    });
    const popup = async () => { await click(page, 'Pop-up window'); return page.evaluate(() => window.opened); };
    assert.match(await popup(), /embed\/musicBBBBBB\?autoplay=1&start=\d+&playlist=musicBBBBBB%2CsongEEEEEEE#yt-light=100$/);
    await page.evaluate(() => site.browse());
    assert.match(await popup(), /embed\/musicBBBBBB\?autoplay=1&start=\d+&playlist=musicBBBBBB%2CsongEEEEEEE#yt-light=100$/);
  }));
  test('a new version of YT Light opens the page of the song again, also from another page', music('song', async (page) => {
    await page.evaluate(() => { document.querySelector('video').currentTime = 20; site.browse(); });
    const loaded = page.waitForRequest((request) => request.isNavigationRequest());
    await page.evaluate(() => document.dispatchEvent(new Event('yt-light-restart')));
    assert.match((await loaded).url(), /^https:\/\/music\.youtube\.com\/watch\?v=songEEEEEEE&t=2\ds$/);
    await page.locator('#ytl-music').waitFor();
  }));
  test('has the quality of the settings, and keeps its own colors', music('music', async (page) => {
    await browser.context.clearCookies();
    await page.reload();
    await page.locator('#ytl-music').waitFor();
    assert.equal(await page.evaluate(() => document.querySelector('#movie_player').getPreferredQuality()), 'hd2160');
    // The dark mode of YouTube is a cookie for both sites.
    assert.deepEqual(await page.evaluate(() => [document.documentElement.classList.contains('ytl-theme'), document.cookie]), [false, '']);
  }));
  test('remembers the speed and the volume of a channel', music('song', async (page) => {
    await browser.store({ rememberSpeed: true, rememberVolume: true });
    await settle(page, 300);
    await wheel(page, PICTURE, 100);
    await click(page, '1.25x');
    await settle(page, 600);
    assert.deepEqual((await browser.store()).channels, { [`UC${'e'.repeat(22)}`]: { speed: 1.25, volume: 90 } });
    await page.evaluate(() => site.open('music'));
    await settle(page);
    assert.deepEqual([(await state(page)).rate, await volume(page)], [1, [100, 100]]);
    await page.evaluate(() => site.open('song'));
    await settle(page);
    assert.deepEqual([(await state(page)).rate, await volume(page)], [1.25, [90, 81]]);
  }));
  test('the settings page can remove the button, and the wheel still works', music('song', async (page) => {
    await open(page);
    await browser.store({ musicButton: false });
    await settle(page, 300);
    assert.equal(await page.locator('#ytl-music, #ytl-panel').count(), 0);
    await wheel(page, PICTURE, 100);
    assert.equal((await volume(page))[0], 90);
  }));
});

test('settings that come later than the page still bring the buttons', on('talk', async (page) => {
  await page.evaluate(() => localStorage.clear());
  await page.addInitScript(() => {
    window.addEventListener('yt-light', (event) => {
      if (window.late) return;
      event.stopImmediatePropagation();
      setTimeout(() => { window.late = true; document.dispatchEvent(new CustomEvent('yt-light', { detail: event.detail })); }, 1500);
    }, true);
  });
  await page.reload();
  page.errors.length = 0; // Leaving a page can break off what it was loading.
  await settle(page, 1000);
  assert.equal(await page.locator('#ytl-bar').count(), 0);
  await page.locator('#ytl-bar').waitFor();
}));

describe('2 tabs', () => {
  const paused = (tabs) => Promise.all(tabs.map((tab) => tab.evaluate(() => document.querySelector('video').paused)));
  const play = (tab, at) => tab.evaluate((time) => new Promise((done) => { while (Date.now() < time); document.querySelector('video').play().then(done, done); }), at);
  test('a video that starts pauses the other, and of 2 that start at the same moment 1 plays on', on('talk', async (page) => {
    const tabs = [page, await browser.open('music')];
    await settle(page, 300);
    assert.deepEqual(await paused(tabs), [true, false]);
    for (let i = 0; i < 4; i++) {
      for (const tab of tabs) await tab.evaluate(() => document.querySelector('video').pause());
      const at = Date.now() + 500;
      await Promise.all(tabs.map((tab) => play(tab, at)));
      await settle(page, 400);
      assert.deepEqual((await paused(tabs)).sort(), [false, true]);
    }
    await tabs[1].close();
  }));
});

describe('what a script on YouTube can do', () => {
  test('it can save only what the buttons can save', on('talk', async (page) => {
    const before = await browser.store();
    const filters = { brightness: 101, contrast: 120, saturate: 100, grayscale: 0, sepia: 0, invert: 0, 'hue-rotate': 0, blur: 0 };
    for (const values of [
      { size: '00' }, { size: ['100'] }, { boost: '5' }, { boost: [5] }, { boost: 99 }, { miniWidth: 5 }, { miniPlace: ['0', 1] }, { miniPlace: [[0], 1] },
      { filters: { ...filters, blur: 1e9 } }, { filters: { ...filters, brightness: '5' } }, { filters: {} },
      // More than the room that the browser gives. No setting could be saved after that.
      { filters: { ...filters, more: 'x'.repeat(10e6) } },
      { sync: true, accent: 'red', recovered: false, update: { version: '99.0.0' }, quality: 1 },
    ]) await page.evaluate((detail) => document.dispatchEvent(new CustomEvent('yt-light-save', { detail })), JSON.stringify(values));
    await settle(page, 1000);
    assert.deepEqual(await browser.store(), before);
  }));
  test('a damaged copy of the settings or the texts does no harm', on('talk', async (page) => {
    const { started } = await browser.store();
    for (const [name, text] of [['yt-light-settings', 'null'], ['yt-light-settings', '{}'], ['yt-light-settings', '{"quality":'], ['yt-light-texts', `${started}{"tip_loop":`]]) {
      const next = await browser.context.newPage();
      const errors = [];
      next.on('pageerror', (error) => errors.push(error.stack));
      await page.evaluate(([key, copy]) => localStorage.setItem(key, copy), [name, text]);
      await next.goto('https://www.youtube.com/watch?v=talkAAAAAAA');
      await next.waitForSelector('#ytl-bar');
      assert.deepEqual([await next.locator('[data-ytl="loop"]').getAttribute('aria-label'), errors], ['Loop', []], `${name} ${text}`);
      await next.close();
    }
  }));
});

describe('the mouse wheel', () => {
  test('changes the volume, and the speed with Ctrl', on('talk', async (page) => {
    await page.mouse.move(300, 250);
    await page.mouse.wheel(0, 100);
    await settle(page, 300);
    assert.equal(await page.evaluate(() => document.querySelector('#movie_player').getVolume()), 90);
    await page.keyboard.down(process.platform === 'darwin' ? 'Meta' : 'Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up(process.platform === 'darwin' ? 'Meta' : 'Control');
    await settle(page, 300);
    assert.equal((await state(page)).rate, 1.02);
  }));
});
