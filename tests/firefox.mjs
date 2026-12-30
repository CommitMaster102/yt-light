// Starts Firefox with the extension, for youtube.mjs. The browser driver cannot add an extension there or run code in its pages.
// The protocol of Firefox's own developer tools can, and it works beside the driver.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { firefox } from 'playwright-core';
import { firefoxManifest } from '../firefox.mjs';

// Firefox gives each installation a random address for its own pages. Here it is always this one.
const ADDRESS = '11111111-2222-4333-8444-555555555555';

/** Turns a copy of the extension into the one for Firefox. */
export const forFirefox = (folder) => fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(firefoxManifest(folder)));

/** Starts Firefox with a new profile. `prefs` are its own settings from about:config. */
export async function startFirefox(profile, { prefs = {} } = {}) {
  const port = await new Promise((done) => { const server = net.createServer().listen(0, '127.0.0.1', () => { const { port: free } = server.address(); server.close(() => done(free)); }); });
  const context = await firefox.launchPersistentContext(profile, {
    channel: 'moz-firefox', executablePath: process.env.FIREFOX, headless: true, viewport: { width: 1280, height: 800 },
    args: [`--start-debugger-server=${port}`],
    // Without this, Firefox lets no driver open the pages of an extension.
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    firefoxUserPrefs: {
      'devtools.debugger.remote-enabled': true, 'devtools.debugger.prompt-connection': false, 'devtools.chrome.enabled': true, 'intl.locale.requested': 'en-US',
      'extensions.webextensions.uuids': JSON.stringify({ [firefoxManifest().browser_specific_settings.gecko.id]: ADDRESS }), 'media.autoplay.default': 0, 'media.volume_scale': '0.0', 'dom.events.testing.asyncClipboard': true,
      // The driver does not see what the part in the background asks GitHub, so no question leaves this computer. That part
      // also stays loaded, so a test can change it.
      'network.dns.localDomains': 'api.github.com', 'extensions.background.idle.timeout': 600000, ...prefs,
    },
  });

  // Each message is its length, a colon and JSON. An answer comes from the part that was asked, and an event has a type.
  const socket = net.connect(port, '127.0.0.1');
  const listeners = new Set();
  let data = Buffer.alloc(0);
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    data = Buffer.concat([data, chunk]);
    for (;;) {
      const colon = data.indexOf(':'), end = colon + 1 + Number(data.subarray(0, Math.max(0, colon)));
      if (colon < 0 || data.length < end) return;
      const message = JSON.parse(data.subarray(colon + 1, end));
      data = data.subarray(end);
      for (const listener of [...listeners]) listener(message);
    }
  });
  const heard = (test) => new Promise((done) => { const listener = (message) => { if (test(message)) { listeners.delete(listener); done(message); } }; listeners.add(listener); });
  const ask = async (to, type, more = {}) => {
    const answer = heard((message) => message.from === to && !message.type);
    const text = JSON.stringify({ to, type, ...more });
    socket.write(`${Buffer.byteLength(text)}:${text}`);
    const message = await answer;
    if (message.error) throw new Error(`${message.error}: ${message.message}`);
    return message;
  };
  await heard((message) => message.applicationType);

  const pages = new Map(); // The open pages of the extension, by the name of their file.
  listeners.add(({ type, target }) => {
    if (type === 'target-available-form') pages.set(target.url.split('/').pop(), target);
    if (type === 'target-destroyed-form') for (const [file, { actor }] of pages) if (actor === target.actor) pages.delete(file);
  });
  /** Adds the extension in this folder, or a new version of it. */
  const install = async (folder) => {
    const { addonsActor } = await ask('root', 'getRoot');
    const { addon } = await ask(addonsActor, 'installTemporaryAddon', { addonPath: folder, openDevTools: false });
    const { addons } = await ask('root', 'listAddons');
    const { actor, warnings } = addons.find(({ id }) => id === addon.id);
    const { actor: watcher } = await ask(actor, 'getWatcher', { isServerTargetSwitchingEnabled: true });
    await ask(watcher, 'watchTargets', { targetType: 'frame' });
    return { warnings };
  };
  /** Runs a function in an open page of the extension, as page.evaluate does. Use one at a time. */
  const evaluate = async (file, work, value) => {
    const answer = heard((message) => message.type === 'evaluationResult');
    await ask(pages.get(file).consoleActor, 'evaluateJSAsync', { text: `(async () => JSON.stringify(await (${work})(${JSON.stringify(value)})) ?? 'null')()`, mapped: { await: true } });
    const { result, exceptionMessage } = await answer;
    if (exceptionMessage) throw new Error(exceptionMessage);
    return JSON.parse(result);
  };
  /** Opens the settings page. Its page object can do less than one of the driver. */
  const openSettings = async () => {
    const page = await context.newPage();
    pages.delete('settings.html');
    await page.goto(`moz-extension://${ADDRESS}/settings.html`, { waitUntil: 'commit' });
    while (!pages.has('settings.html')) await new Promise((done) => setTimeout(done, 50));
    await evaluate('settings.html', () => new Promise((done) => { if (document.readyState === 'complete') done(); else window.addEventListener('load', () => done()); }));
    let closed = false;
    return {
      evaluate: (work, value) => evaluate('settings.html', work, value), isClosed: () => closed,
      // The driver would wait here for ever.
      close: () => { closed = true; return evaluate('settings.html', () => { chrome.tabs.getCurrent().then(({ id }) => chrome.tabs.remove(id)); }); },
    };
  };
  return { context, install, openSettings, isOpen: (file) => pages.has(file), inBackground: (work, value) => evaluate('_generated_background_page.html', work, value), end: () => socket.destroy() };
}
