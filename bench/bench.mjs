// How fast the extension is on THIS computer. Not part of the GitHub workflow, because those machines change speed from run to run.
//   npm run bench            measure on the stand-in for YouTube, and compare with your last saved run
//   npm run bench -- --save  also save this run (bench/results.json, not in git)
//   npm run bench -- --live  also measure on the real YouTube, which needs internet and changes with it
// EXTENSION=folder measures another copy of the extension, for example an older version.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { BROWSER, launch, ROOT } from '../tests/youtube.mjs';

const FOLDER = process.env.EXTENSION || ROOT;
const results = {};
const add = (name, value, unit) => { results[name] = { value: +value.toFixed(value < 10 ? 2 : 0), unit }; process.stdout.write('.'); };
const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];
const size = (...files) => files.reduce((sum, file) => sum + fs.statSync(path.join(FOLDER, file)).size, 0) / 1024;

add('size: scripts and style in a YouTube page', size('light.js', 'light.css', 'defaults.js', 'bridge.js'), 'KB');
const source = fs.readFileSync(path.join(FOLDER, 'light.js'), 'utf8');
add('size: time to read the script', median(Array.from({ length: 31 }, (_, i) => { const t = performance.now(); new vm.Script(`${source}\n//${i}`); return performance.now() - t; })), 'ms');

/** The processor time that the extension uses while `work` runs, in ms: its own code, and what the browser does for its calls. */
async function cost(page, work) {
  const session = page.cdp ??= await page.context().newCDPSession(page);
  await session.send('Profiler.enable');
  await session.send('Profiler.setSamplingInterval', { interval: 100 });
  await session.send('Profiler.start');
  await work();
  const { profile } = await session.send('Profiler.stop');
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parents = new Map(profile.nodes.flatMap((node) => (node.children ?? []).map((child) => [child, node.id])));
  const ours = new Map();
  const isOurs = (id) => {
    if (id === undefined) return false;
    if (!ours.has(id)) ours.set(id, nodes.get(id).callFrame.url.startsWith('chrome-extension://') || isOurs(parents.get(id)));
    return ours.get(id);
  };
  return profile.samples.reduce((sum, id, i) => sum + (isOurs(id) ? profile.timeDeltas[i] : 0), 0) / 1000;
}

const heap = async (page) => {
  const session = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) await session.send('HeapProfiler.collectGarbage');
  return (await session.send('Runtime.getHeapUsage')).usedSize / 1048576;
};

// ---------- the stand-in for YouTube ----------
const plain = await launch({ extension: null });
const without = [];
for (let i = 0; i < 5; i++) { const page = await plain.open('talk'); without.push(await heap(page)); await page.close(); }
await plain.close();

const browser = await launch();
// The look for a new version is once a day, so here it was done already, as on most page loads.
const LOOKED = { recovered: true, update: { checked: Date.now() } };
await browser.store(LOOKED);
const start = async (name) => {
  const costs = [];
  for (let i = 0; i < 9; i++) {
    const page = await browser.context.newPage();
    costs.push(await cost(page, async () => {
      await page.goto(`https://www.youtube.com/${name === 'home' ? '' : 'watch?v=talkAAAAAAA'}`);
      if (name === 'home') await page.waitForFunction(() => document.documentElement.classList.contains('ytl-theme'));
      else { await page.evaluate(() => site.ready); await page.waitForSelector('#ytl-bar'); }
      await page.waitForTimeout(200);
    }));
    await page.close();
  }
  return median(costs);
};
add('opening a page without a video', await start('home'), 'ms');
add('opening a video', await start('video'), 'ms');

const page = await browser.open('talk');
// The clock in a page has steps of 0.1 ms, so many wheel steps are measured together, and the ones that arrived are counted.
const wheel = await page.evaluate(() => {
  const player = document.querySelector('#movie_player'), { setVolume } = player, all = [];
  let steps = 0;
  player.setVolume = (value) => { steps++; setVolume(value); };
  for (let i = 0; i < 21; i++) {
    const t = performance.now();
    for (let n = 0; n < 500; n++) player.querySelector('video').dispatchEvent(new WheelEvent('wheel', { deltaY: n % 2 ? 100 : -100, bubbles: true, cancelable: true }));
    all.push(performance.now() - t);
  }
  player.setVolume = setVolume;
  return { steps, time: all.sort((a, b) => a - b)[10] };
});
if (wheel.steps < 21 * 250) throw new Error(`Only ${wheel.steps} of ${21 * 500} wheel steps changed the volume`);
add('100 steps of the mouse wheel', wheel.time * 10500 / wheel.steps / 5, 'ms');
for (const [name, text] of [['loop', 'loop'], ['speed', 'speed'], ['boost', 'volume boost'], ['filters', 'filters'], ['popup', 'pop-up sizes']]) {
  if (!await page.locator(`[data-more="${name}"]`).count()) continue; // an older version
  add(`opening the options: ${text}`, await page.evaluate((button) => {
    const more = document.querySelector(`[data-more="${button}"]`), all = [];
    for (let i = 0; i < 31; i++) { const t = performance.now(); more.click(); document.querySelector('#ytl-panel').getBoundingClientRect(); all.push(performance.now() - t); more.click(); }
    return all.sort((a, b) => a - b)[15];
  }, name), 'ms');
}
add('mini player: from the scroll until it shows', await page.evaluate(async () => {
  const all = [];
  const until = (on) => new Promise((done) => { const look = () => (document.documentElement.classList.contains('ytl-mini') === on ? done() : setTimeout(look, 0)); look(); });
  for (let i = 0; i < 15; i++) { const t = performance.now(); scrollTo(0, 1500); await until(true); all.push(performance.now() - t); scrollTo(0, 0); await until(false); }
  return all.sort((a, b) => a - b)[7];
}), 'ms');
await browser.store();
const changes = [];
for (let i = 0; i < 15; i++) {
  const seen = page.evaluate((cinema) => new Promise((done) => { document.addEventListener('yt-light', function look({ detail }) { if (JSON.parse(detail).cinema === cinema) { document.removeEventListener('yt-light', look); done(performance.timeOrigin + performance.now()); } }); }), 20 + i);
  await page.evaluate(() => 0); // the listener is there now
  const t = performance.timeOrigin + performance.now();
  await browser.store({ cinema: 20 + i });
  changes.push(await seen - t);
}
add('a changed setting reaches the video', median(changes), 'ms');
add('20 scroll steps', await cost(page, async () => { for (let i = 0; i < 20; i++) { await page.evaluate((y) => scrollTo(0, y), i < 10 ? i * 200 : (20 - i) * 200); await page.waitForTimeout(30); } }), 'ms');
await page.evaluate(() => scrollTo(0, 0));
await page.waitForTimeout(500);
add('5 seconds of playback without input', await cost(page, () => page.waitForTimeout(5000)), 'ms');
await page.close();
const used = [];
for (let i = 0; i < 5; i++) { const one = await browser.open('talk'); used.push(await heap(one)); await one.close(); }
add('memory added to a tab', Math.max(0, median(used) - median(without)), 'MB');
await browser.close();

// ---------- the real YouTube ----------
if (process.argv.includes('--live')) {
  const playing = async (extension) => {
    const live = await launch({ extension, live: true });
    try {
      await live.context.addCookies([{ name: 'SOCS', value: 'CAI', domain: '.youtube.com', path: '/' }]);
      if (extension) await live.store({ quality: 240, ...LOOKED }); // the same quality in both, without decoding 4K
      const tab = await live.context.newPage();
      await tab.addInitScript(() => { if (top === self) localStorage.setItem('yt-player-quality', JSON.stringify({ data: JSON.stringify({ quality: 240, previousQuality: 240 }), expiration: Date.now() + 9e8, creation: Date.now() })); });
      let time;
      const script = await cost(tab, async () => {
        const t = performance.now();
        await tab.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ', { waitUntil: 'commit' });
        await tab.waitForFunction(() => document.querySelector('#movie_player video')?.currentTime > 0, null, { timeout: 40000 });
        time = performance.now() - t;
        await tab.waitForTimeout(3000);
      });
      return { time, script };
    } finally { await live.close(); }
  };
  const all = { with: [], without: [] };
  for (let i = 0; i < 5; i++) { all.with.push(await playing(FOLDER)); all.without.push(await playing(null)); }
  add('YouTube: script time to open a video', median(all.with.map(({ script }) => script)), 'ms');
  add('YouTube: until the video plays, with it', median(all.with.map(({ time }) => time)), 'ms');
  add('YouTube: until the video plays, without', median(all.without.map(({ time }) => time)), 'ms');
}

// ---------- the table ----------
const file = path.join(ROOT, 'bench', 'results.json');
let old = {};
try { old = JSON.parse(fs.readFileSync(file, 'utf8')).results; } catch { /* first run */ }
const { version } = JSON.parse(fs.readFileSync(path.join(FOLDER, 'manifest.json'), 'utf8'));
console.log(`\n\nYT Light ${version}, ${path.basename(BROWSER)}, ${os.cpus()[0].model.trim()}, ${process.platform}\n`);
for (const [name, { value, unit }] of Object.entries(results)) {
  const before = old[name]?.value;
  // Smaller differences between 2 runs are only noise.
  const change = before ? (value / before - 1) * 100 : 0;
  const slower = change > 25 && value - before > 0.5;
  console.log(`${name.padEnd(44)} ${String(value).padStart(8)} ${unit.padEnd(3)} ${before === undefined ? '' : `was ${before}${slower ? '  slower or bigger than before' : ''}`}`);
}
if (process.argv.includes('--save')) { fs.writeFileSync(file, JSON.stringify({ date: new Date().toISOString(), version, results }, null, 1)); console.log('\nSaved. The next run compares with this one.'); }
