// Opens a browser with the extension on a stand-in for YouTube. The stand-in has the elements, names, events and timing that
// the extension depends on, so the tests need no internet and give the same result each time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { forFirefox, startFirefox } from './firefox.mjs';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILES = /^(manifest\.json|icons|_locales|[^.]+\.(js|css|html))$/;

// The videos. `db` is how much louder than normal YouTube says the video is, and `heat` is its graph of replayed parts.
// Channel IDs have this shape on YouTube. Two of the videos are on the same channel.
const channel = (letter) => `UC${letter.repeat(22)}`;
export const VIDEOS = {
  talk: { id: 'talkAAAAAAA', channel: channel('a'), clip: 'normal', category: 'Education', db: -6, length: 1800, chapters: [['Intro', 0], ['The main part', 10], ['The end', 30]] },
  music: { id: 'musicBBBBBB', channel: channel('b'), clip: 'normal', category: 'Music', db: 1, length: 40, heat: { peak: 25 } },
  dark: { id: 'darkCCCCCCC', channel: channel('a'), clip: 'dark', category: 'Gaming', db: -3, length: 600 },
  tall: { id: 'tallDDDDDDD', channel: channel('c'), clip: 'tall', category: 'Comedy', db: -2, length: 600 },
  // Only sound, as most songs on YouTube Music.
  song: { id: 'songEEEEEEE', channel: channel('e'), clip: 'song', category: 'Music', db: -5, length: 40 },
};

// Runs inside the stand-in page.
function youtube(videos, clips) {
  const make = (tag, properties = {}, ...children) => { const element = Object.assign(document.createElement(tag), properties); element.append(...children); return element; };
  const $ = (selector) => document.querySelector(selector);
  const style = make('style', { textContent: `
    body { margin: 0; } [hidden] { display: none !important; }
    ytd-app, ytd-watch-flexy, ytd-browse, ytd-player, ytd-miniplayer { display: block; }
    ytd-watch-flexy { padding: 68px 16px 0; height: 4000px; } ytd-browse { height: 4000px; padding-top: 68px; }
    /* As on YouTube, the header and the videos at the side are above the box of the player. */
    #masthead { position: fixed; top: 0; width: 100%; height: 56px; z-index: 2020; } #secondary { position: absolute; top: 600px; left: 900px; width: 360px; height: 3000px; }
    #player-container, #player-full-bleed-container { view-transition-name: player-resize; } [theater] #player { height: 0 !important; } [theater] #full-bleed-container { height: 450px; }
    #player, ytd-player { width: 800px; height: 450px; } #movie_player { position: relative; width: 100%; height: 100%; background: #000; overflow: hidden; }
    #movie_player video { position: absolute; } .ytp-chrome-bottom { position: absolute; bottom: 0; left: 12px; width: 776px; height: 48px; display: flex; justify-content: flex-end; }
    .ytp-button { width: 48px; height: 48px; border: 0; background: none; }
    ytd-miniplayer { position: fixed; right: 16px; bottom: 16px; width: 400px; height: 225px; }
    ytd-shorts { display: flex; align-items: flex-end; padding: 80px 400px; } #shorts-player { position: relative; width: 315px; height: 560px; background: #000; } #shorts-player video { position: absolute; }` });
  const video = make('video', { muted: true });
  const box = make('div', { className: 'html5-video-container' }, video);
  const theater = make('button', { className: 'ytp-button ytp-size-button' });
  const loudness = make('input', { type: 'range', className: 'ytp-volume-area', min: 0, max: 100 });
  const faster = make('button', { type: 'button', className: 'ytp-menuitem', textContent: '1.5' });
  const heat = make('div', { className: 'ytp-heat-map-container' });
  const player = make('div', { id: 'movie_player', className: 'html5-video-player', tabIndex: -1 }, box, make('div', { className: 'ytp-chrome-bottom' }, heat, make('div', { className: 'ytp-right-controls' }, loudness, faster, theater)));
  const place = make('ytd-player', {}, player);
  const home = make('div', { id: 'player' }), outer = make('div', { id: 'player-container' }, place), wide = make('div', { id: 'player-full-bleed-container' });
  home.append(outer);
  const watch = make('ytd-watch-flexy', {}, make('div', { id: 'full-bleed-container' }, wide), make('div', { id: 'player-container-outer' }, home), make('div', { id: 'secondary' }), make('div', { id: 'below', textContent: 'Comments' }, make('input', { id: 'search', type: 'text' }), make('div', { id: 'comment', contentEditable: 'true' })));
  const browse = make('ytd-browse', { textContent: 'Home', hidden: true });
  const corner = make('ytd-miniplayer', { hidden: true });
  document.body.append(make('ytd-app', {}, style, make('div', { id: 'masthead' }), watch, browse, corner));

  let volume = 100, now, quality = 'auto', paused = 0; // the time in the video while an ad plays
  const fit = () => {
    const { width, height } = player.getBoundingClientRect(), ratio = video.videoWidth / video.videoHeight || 16 / 9;
    const w = Math.min(width, height * ratio), h = w / ratio;
    Object.assign(video.style, { width: `${w}px`, height: `${h}px`, left: `${(width - w) / 2}px`, top: `${(height - h) / 2}px` });
  };
  Object.assign(player, {
    getVolume: () => volume, setVolume: (value) => { volume = value; }, isMuted: () => false, unMute() {}, pauseVideo: () => video.pause(), playVideo: () => video.play(),
    getPreferredQuality: () => quality, setPlaybackQualityRange: (value) => { quality = value; }, setSize: fit, getVideoData: () => ({ video_id: now.id, title: now.name }),
    getDuration: () => now.length, getCurrentTime: () => (player.classList.contains('ad-showing') ? paused : video.currentTime),
    getPlayerResponse: () => ({ videoDetails: { videoId: now.id, channelId: now.channel }, playerConfig: { audioConfig: { loudnessDb: now.db } }, microformat: { playerMicroformatRenderer: { category: now.category } } }),
  });
  addEventListener('resize', fit);
  loudness.oninput = () => { volume = +loudness.value; };
  faster.onclick = () => { video.playbackRate = menuSpeed = 1.5; };
  // Holding the button on the picture runs at double speed until it is released.
  let held;
  box.addEventListener('pointerdown', () => { held = setTimeout(() => { held = video.playbackRate; video.playbackRate = 2; window.doubled = true; }, 500); });
  addEventListener('pointerup', () => { if (window.doubled) { video.playbackRate = held; window.doubled = false; } clearTimeout(held); }, true);
  // YouTube's keys for the volume and the speed.
  document.addEventListener('keydown', ({ key }) => {
    if (key === 'ArrowUp' || key === 'ArrowDown') volume = Math.min(100, Math.max(0, volume + (key === 'ArrowUp' ? 5 : -5)));
    if (key === '>') video.playbackRate += 0.25;
  });
  // YouTube pauses on a click on the picture, and runs at double speed while the mouse button is held there.
  window.clicks = 0;
  window.presses = 0;
  box.addEventListener('mousedown', () => window.presses++);
  box.addEventListener('click', () => { window.clicks++; video.paused ? video.play() : video.pause(); });
  theater.onclick = () => { (watch.toggleAttribute('theater') ? wide : home).append(outer); fit(); };

  // YouTube can report a finished page before it adds its first player, which plays already by then.
  let menuSpeed, late = location.search.includes('&late');
  const urls = {};
  const source = async (clip) => (urls[clip] ??= URL.createObjectURL(await (await fetch(`data:video/webm;base64,${clips[clip]}`)).blob()));
  const load = async (clip) => {
    video.loop = false; // YouTube does this for every new source
    // Each load gets an address of its own, as on YouTube.
    video.src = URL.createObjectURL(await (await fetch(await source(clip))).blob());
    // YouTube carries the speed from its own menu over to the next video.
    video.onloadedmetadata = () => { if (menuSpeed) video.playbackRate = menuSpeed; };
    await video.play();
    fit();
  };
  // A graph like YouTube's: 100 points, high at the start, flat, and with 1 peak.
  const draw = () => {
    heat.replaceChildren();
    if (!now.heat) return;
    const points = Array.from({ length: 100 }, (_, i) => [i * 10 + 5, 100 - (i < 3 ? 95 : Math.abs((i + 0.5) / 100 * now.length - now.heat.peak) < 2 ? 100 : 20)]);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M 0.0,100.0 ${points.map(([x, y]) => `C ${x - 5},${y} ${x - 2},${y} ${x},${y}`).join(' ')} C 1000,${points[99][1]} 1000,100 1000.0,100.0`);
    const chapter = make('div', { className: 'ytp-heat-map-chapter' }, path);
    chapter.style.cssText = 'width: 776px; left: 0px;';
    heat.append(chapter);
  };
  const setData = () => {
    const chapters = now.chapters?.map(([title, start]) => ({ chapterRenderer: { title: { simpleText: title }, timeRangeStartMillis: start * 1000 } }));
    watch.data = { currentVideoEndpoint: { watchEndpoint: { videoId: now.id } }, playerOverlays: { playerOverlayRenderer: { decoratedPlayerBarRenderer: { decoratedPlayerBarRenderer: { playerBar: { multiMarkersPlayerBarRenderer: { markersMap: chapters ? [{ key: 'DESCRIPTION_CHAPTERS', value: { chapters } }] : [] } } } } } } };
  };
  const finish = () => document.dispatchEvent(new CustomEvent('yt-navigate-finish'));
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const frame = () => new Promise((done) => requestAnimationFrame(done));

  window.site = {
    // Open a video on its own page, or in the miniplayer when that is open.
    async open(name) {
      now = { name, ...videos[name] };
      paused = 0;
      draw();
      if (!corner.hidden) return load(now.clip);
      if (!location.pathname.startsWith('/embed/') && location.pathname + location.search !== `/watch?v=${now.id}`) history.pushState({}, '', `/watch?v=${now.id}`);
      browse.hidden = true; watch.hidden = false; document.documentElement.scrollTop = 0;
      setData();
      if (late) { late = false; player.remove(); finish(); }
      await load(now.clip);
      if (player.isConnected) finish(); else place.append(player);
    },
    // The order and the pauses are the ones measured on YouTube on 2026-12-28.
    async shrink() {
      history.pushState({}, '', '/');
      finish();
      await wait(100);
      watch.hidden = true; browse.hidden = false; corner.hidden = false; corner.append(player);
      fit();
    },
    async expand() {
      history.pushState({}, '', `/watch?v=${now.id}`);
      setData();
      finish();
      await wait(100);
      browse.hidden = true; watch.hidden = false; corner.hidden = true; place.append(player);
      fit();
      await frame(); await frame();
      document.documentElement.scrollTop = 0;
      await frame();
      player.focus();
    },
    async ad(on) {
      if (on) paused = video.currentTime;
      player.classList.toggle('ad-showing', on);
      await load(on ? 'dark' : now.clip);
      if (!on) video.currentTime = paused;
    },
    // A Short. YouTube builds the column of buttons again for each one, a moment after the video starts.
    async short(name) {
      now = { name, ...videos[name] };
      history.replaceState({}, '', `/shorts/${now.id}`);
      column.remove();
      await load(now.clip);
      finish();
      await wait(300);
      column = make('reel-action-bar-view-model', {}, make('button', { textContent: 'Like' }));
      $('ytd-shorts').append(column);
    },
  };
  let column = make('div');
  // The keys that reach YouTube, which reads them from the document.
  window.keys = [];
  document.addEventListener('keydown', ({ code }) => window.keys.push(code));
  document.addEventListener('keydown', ({ key }) => { if (key === 'i') corner.hidden ? site.shrink() : site.expand(); });
  if (location.pathname.startsWith('/shorts/')) {
    player.id = 'shorts-player';
    player.querySelector('.ytp-chrome-bottom').remove();
    $('ytd-app').replaceChildren(style, make('ytd-shorts', {}, player));
    site.ready = site.short(Object.keys(videos).find((name) => location.pathname.includes(videos[name].id)));
    return;
  }
  if (location.pathname === '/') { watch.hidden = true; browse.hidden = false; now = { name: 'talk', ...videos.talk }; finish(); return; }
  site.ready = site.open(Object.keys(videos).find((name) => location.href.includes(videos[name].id)));
}

// The stand-in for YouTube Music. Its names and its behavior are the ones seen there on 2026-12-28. The site then had 2 versions
// of the bar below, and gave one or the other. Here "newbar" in the address asks for the new one.
function youtubeMusic(videos, clips) {
  const make = (tag, properties = {}, ...children) => { const element = Object.assign(document.createElement(tag), properties); element.append(...children); return element; };
  const style = make('style', { textContent: `
    body { margin: 0; background: #030303; color: #fff; } [hidden] { display: none !important; } ytmusic-app, ytmusic-player, #song-media-window { display: block; }
    ytmusic-player { position: absolute; left: 296px; top: 127px; width: 538px; height: 538px; } #song-image, #song-video, .player-wrapper, #movie_player { width: 100%; height: 100%; } #song-image { background: #446; }
    #song-media-window { position: absolute; inset: 0; } #movie_player { position: relative; overflow: hidden; } #movie_player video { position: absolute; width: 100%; height: 100%; }
    ytmusic-player-bar, ytmusic-miniplayer { position: fixed; left: 0; right: 0; bottom: 0; height: 72px; z-index: 4; display: flex; align-items: center; justify-content: flex-end; background: #212121; }
    #volume-slider { width: 100px; height: 32px; background: #555; } .right-controls-buttons { display: flex; padding: 4px; } .right-controls-buttons div { width: 36px; height: 36px; margin: 4px; border-radius: 50%; background: #333; }
    .ytMusicMiniPlayerRightSection { display: flex; gap: 8px; padding: 16px; } .ytMusicMiniPlayerRightSection div { width: 32px; height: 32px; border-radius: 50%; background: #333; }` });
  const video = make('video', { muted: true });
  const player = make('div', { id: 'movie_player', className: 'html5-video-player' }, make('div', { className: 'html5-video-container' }, video));
  const picture = make('div', { id: 'song-video' }, make('div', { className: 'player-wrapper' }, player)), cover = make('div', { id: 'song-image' });
  const cloud = make('div', { id: 'song-media-window' });
  const box = make('ytmusic-player', { id: 'player' }, cover, picture, cloud);
  const isNew = location.search.includes('newbar');
  const slider = isNew ? make('input', { type: 'range', id: 'slider', min: 0, max: 100, value: 100 }) : make('tp-yt-paper-slider', { id: 'volume-slider' });
  const buttons = make('div', { className: isNew ? 'ytMusicMiniPlayerRightSection' : 'right-controls-buttons' }, ...['volume', 'repeat', 'shuffle'].map((className) => make('div', { className })));
  document.body.append(make('ytmusic-app', {}, style, box, make(isNew ? 'ytmusic-miniplayer' : 'ytmusic-player-bar', {}, slider, buttons)));

  // A change of the player alone does not reach either bar.
  let volume = 100, now, quality = 'auto', muted = false;
  if (isNew) slider.addEventListener('input', () => { volume = +slider.value; });
  else {
    // The old bar holds one number, and the player gets a lower one.
    Object.defineProperty(slider, 'value', { get: () => Number(slider.ariaValueNow), set: (value) => { slider.ariaValueNow = value; } });
    slider.value = 100;
    slider.addEventListener('change', () => { volume = Math.round((slider.value / 100) ** 2 * 100); });
    slider.addEventListener('wheel', ({ deltaY }) => { slider.value -= Math.sign(deltaY) * 10; slider.dispatchEvent(new CustomEvent('change')); });
  }
  Object.assign(player, {
    getVolume: () => volume, setVolume: (value) => { volume = value; }, isMuted: () => muted, mute: () => { muted = true; }, unMute: () => { muted = false; }, pauseVideo: () => video.pause(), playVideo: () => video.play(), setSize() {},
    getPreferredQuality: () => quality, setPlaybackQualityRange: (value) => { quality = value; }, getVideoData: () => ({ video_id: now.id, title: now.name }),
    getDuration: () => now.length, getCurrentTime: () => video.currentTime,
    getPlayerResponse: () => ({ videoDetails: { videoId: now.id, channelId: now.channel }, playerConfig: { audioConfig: { loudnessDb: now.db } }, microformat: { microformatDataRenderer: { category: now.category } } }),
  });
  cloud.onclick = () => { video.paused ? video.play() : video.pause(); };
  const load = async (clip) => {
    video.loop = false;
    video.src = URL.createObjectURL(await (await fetch(`data:video/webm;base64,${clips[clip]}`)).blob());
    await video.play();
  };
  window.keys = [];
  document.addEventListener('keydown', ({ code }) => window.keys.push(code));
  window.site = {
    // There is no yt-navigate-finish here.
    async open(name) {
      now = { name, ...videos[name] };
      box.hidden = false;
      cover.hidden = now.clip !== 'song';
      picture.hidden = !cover.hidden;
      history.replaceState({}, '', `/watch?v=${now.id}&list=RDAMVM${now.id}`);
      await load(now.clip);
    },
    // Look for other music while this one plays on.
    browse() { history.pushState({}, '', '/playlist?list=PLother'); box.hidden = true; },
    async ad(on) { player.classList.toggle('ad-showing', on); await load(on ? 'dark' : now.clip); },
  };
  site.ready = site.open(Object.keys(videos).find((name) => location.search.includes(videos[name].id)));
}

const read = (clip) => fs.readFileSync(path.join(ROOT, 'tests', 'clips', `${clip}.webm`)).toString('base64');
const html = (site) => `<!DOCTYPE html><html dark><body><script>(${site})(${JSON.stringify(VIDEOS)}, ${JSON.stringify(Object.fromEntries(['normal', 'dark', 'tall', 'song'].map((clip) => [clip, read(clip)])))})</script>`;
const HTML = html(youtube), MUSIC_HTML = html(youtubeMusic);

// The first of these browsers that is on this computer. CHROME can name another one.
const { env } = process;
export const BROWSER = env.CHROME || [
  ...['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe'].flatMap((file) => [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map((folder) => path.join(folder, file))),
  ...['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`),
  ...['google-chrome', 'microsoft-edge', 'brave-browser', 'chromium'].map((name) => `/usr/bin/${name}`),
].find((file) => fs.existsSync(file));

// FIREFOX is the path of a Firefox to use instead.
export const FIREFOX = !!env.FIREFOX;

async function startChromium(profile, { lang }) {
  if (!BROWSER) throw new Error('No Chromium browser was found. Set CHROME to the path of one.');
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: BROWSER,
    headless: false, viewport: { width: 1280, height: 800 }, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--headless=new', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--enable-unsafe-extension-debugging', '--disable-features=MediaRouter', `--lang=${lang}`, ...(process.platform === 'darwin' ? ['-AppleLanguages', `(${lang})`] : []), ...(env.CI ? ['--no-sandbox'] : [])],
    env: { ...env, LANGUAGE: lang }, // for Linux
  });
  // An extension from a folder works only in developer mode.
  const list = await context.newPage();
  await list.goto('chrome://extensions');
  await list.evaluate(() => new Promise((done) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, done)));
  await list.close();
  let id;
  return {
    context,
    install: async (folder) => ({ id } = await (await context.browser().newBrowserCDPSession()).send('Extensions.loadUnpacked', { path: folder })),
    openSettings: async () => { const page = await context.newPage(); await page.goto(`chrome-extension://${id}/settings.html`); return page; },
  };
}

/**
 * Starts a browser with a new profile. `extension` is the folder to load, or null for none. `prepare` can change the copy of it
 * first. `lang` is the language of the browser.
 */
export async function launch({ extension = env.EXTENSION || ROOT, live = false, prepare = () => {}, lang = 'en-US' } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-light-'));
  const browser = await (FIREFOX ? startFirefox : startChromium)(path.join(temp, 'profile'), { lang });
  const { context } = browser;
  // YT Light turns on YouTube's dark mode, a cookie, on the first page of a new profile, and that loads the page again. A test
  // that looks at the page at that moment fails, so here the cookie is there from the start.
  if (!live) await context.addCookies([{ name: 'PREF', value: 'f6=400', url: 'https://www.youtube.com' }]);
  let id = null, added;
  const folder = path.join(temp, 'extension');
  if (extension) {
    // Only the files of the extension. The browser would refuse a folder that also holds the tests' packages.
    fs.mkdirSync(folder);
    for (const file of fs.readdirSync(extension).filter((name) => FILES.test(name))) await fs.promises.cp(path.join(extension, file), path.join(folder, file), { recursive: true });
    await prepare(folder);
    if (FIREFOX) forFirefox(folder);
    added = await browser.install(folder);
    ({ id } = added);
  }
  // What GitHub answers about the newest version, and how often it was asked. An error stands for no connection.
  const github = { tag: null, calls: 0 };
  if (!live) await context.route('https://api.github.com/**', async (route) => { github.calls++; if (github.slow) await new Promise((done) => setTimeout(done, github.slow)); return github.tag ? route.fulfill({ json: { tag_name: github.tag }, headers: { 'access-control-allow-origin': '*' } }) : route.abort(); });
  // The extension's own pages load their files as usual.
  if (!live) await context.route((url) => !url.protocol.endsWith('-extension:') && url.host !== 'api.github.com', (route) => (route.request().resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: route.request().url().startsWith('https://music.') ? MUSIC_HTML : HTML }) : route.abort()));
  let settings;
  return {
    context, browser,
    /** The settings page, after store() has opened it. */
    get settingsPage() { return settings; },
    id, added, folder, github,
    /** Opens a video on YouTube, as a Short or on YouTube Music, and waits until it plays and YT Light has its button there. */
    async open(name = 'talk', place = 'watch') {
      const page = await context.newPage();
      if (FIREFOX) await page.bringToFront(); // It opens a new tab behind the others.
      page.errors = [];
      page.on('pageerror', (error) => page.errors.push(error.stack));
      const { id } = VIDEOS[name] ?? {};
      await page.goto(name === 'home' ? 'https://www.youtube.com/' : { watch: `https://www.youtube.com/watch?v=${id}`, late: `https://www.youtube.com/watch?v=${id}&late`, shorts: `https://www.youtube.com/shorts/${id}`, music: `https://music.youtube.com/watch?v=${id}`, newMusic: `https://music.youtube.com/watch?v=${id}&newbar` }[place]);
      if (name !== 'home') {
        await page.evaluate(() => site.ready);
        if (extension) await page.waitForSelector({ watch: '#ytl-bar', late: '#ytl-bar', shorts: '#ytl-shorts', music: '#ytl-music', newMusic: '#ytl-music' }[place]);
      }
      return page;
    },
    /** Saves settings the way the settings page does, or reads them all when nothing is given. */
    async store(values) {
      // A new version of the extension closes its settings page.
      if (!settings || settings.isClosed()) settings = await browser.openSettings();
      if (values) await settings.evaluate((changes) => chrome.storage.local.set(changes), values);
      // A setting given as undefined goes back to its default.
      const gone = Object.keys(values ?? {}).filter((name) => values[name] === undefined);
      if (gone.length) await settings.evaluate((names) => chrome.storage.local.remove(names), gone);
      return settings.evaluate(() => chrome.storage.local.get(null));
    },
    async close() {
      browser.end?.();
      await context.close();
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
