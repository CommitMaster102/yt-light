// Checks the extension without a browser or any package. Run it with:  node tests/check.mjs
// The workflow also uses it to check what a setup left behind:
//   node tests/check.mjs --installed FOLDER   the folder holds exactly the current extension files
//   node tests/check.mjs --removed FOLDER     the folder holds no extension files
//   node tests/check.mjs --unpacked FOLDER    the folder holds what the zip must hold, and nothing else
//   node tests/check.mjs --firefox FOLDER     the same for the zip for Firefox
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { firefoxManifest } from '../firefox.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const fail = (file, reason) => failures.push(`${file}: ${reason}`);
const read = (file, from = root) => readFileSync(join(from, file));
const text = (file) => (existsSync(join(root, file)) ? read(file).toString('utf8') : '');

// Every file below a folder, as paths with forward slashes.
const walk = (folder, prefix = '') => (existsSync(folder) ? readdirSync(folder, { withFileTypes: true }) : []).flatMap((entry) => {
  if (['.git', 'node_modules', 'dist'].includes(entry.name)) return [];
  const path = prefix + entry.name;
  return entry.isDirectory() ? walk(join(folder, entry.name), `${path}/`) : [path];
});

// The extension is manifest.json, the scripts, styles and pages at the root, the icons and the texts.
const extensionFiles = (folder) => walk(folder).filter((file) => file === 'manifest.json' || /^[^/]+\.(js|css|html)$/.test(file) || /^(icons|_locales)\//.test(file));

const finish = (summary) => {
  if (failures.length) {
    console.error(failures.join('\n'));
    console.error(`${failures.length} failed.`);
    process.exit(1);
  }
  console.log(summary);
  process.exit(0);
};

const [mode, target] = process.argv.slice(2);
if (mode === '--unpacked' || mode === '--firefox') {
  if (!target) { fail(mode, 'name the folder to check'); finish(); }
  const firefox = mode === '--firefox';
  const wanted = ['LICENSE', ...extensionFiles(root), ...(firefox ? [] : walk(join(root, 'setup'), 'setup/'))];
  const found = walk(target);
  for (const file of wanted) {
    if (!found.includes(file)) fail(file, 'is not in the zip');
    else if (firefox && file === 'manifest.json') { if (JSON.stringify(JSON.parse(read(file, target))) !== JSON.stringify(firefoxManifest())) fail(file, 'is not the one that firefox.mjs makes'); }
    else if (!read(file).equals(read(file, target))) fail(file, 'differs from the file in the repo');
  }
  for (const file of found) if (!wanted.includes(file)) fail(file, 'must not be in the zip');
  finish(`The zip holds all ${wanted.length} files${firefox ? ' for Firefox' : ', unchanged'}.`);
}
if (mode === '--installed' || mode === '--removed') {
  if (!target) { fail(mode, 'name the folder to check'); finish(); }
  if (mode === '--removed') {
    for (const file of extensionFiles(target)) fail(join(target, file), 'still there after the removal');
    finish(`No extension files left in ${target}.`);
  }
  const wanted = extensionFiles(root);
  for (const file of wanted) {
    if (!existsSync(join(target, file))) fail(join(target, file), 'was not installed');
    else if (!read(file).equals(read(file, target))) fail(join(target, file), 'differs from the file in the repo');
  }
  for (const file of extensionFiles(target)) if (!wanted.includes(file)) fail(join(target, file), 'is not part of this version');
  for (const file of ['README.md', 'LICENSE', 'setup', 'tests', '.github']) if (existsSync(join(target, file))) fail(join(target, file), 'is not an extension file and must not be installed');
  finish(`All ${wanted.length} extension files are installed in ${target}.`);
}
if (mode) { fail(mode, 'unknown option'); finish(); }

// The manifest parses, and every file it names exists.
let manifest = {};
try { manifest = JSON.parse(text('manifest.json')); } catch (error) { fail('manifest.json', `does not parse: ${error.message}`); }
const named = [
  ...Object.values(manifest.icons ?? {}),
  ...[manifest.action?.default_icon ?? []].flatMap((icon) => (typeof icon === 'string' ? [icon] : Object.values(icon))),
  manifest.action?.default_popup,
  manifest.background?.service_worker,
  manifest.options_page,
  manifest.options_ui?.page,
  ...(manifest.content_scripts ?? []).flatMap((script) => [...(script.js ?? []), ...(script.css ?? [])]),
  ...(manifest.web_accessible_resources ?? []).flatMap((entry) => entry.resources ?? []).filter((file) => !file.includes('*')),
].filter(Boolean);
named.push(...firefoxManifest().background.scripts);
if (!manifest.key) fail('manifest.json', 'has no key, so the ID of the extension and its settings depend on the folder');
named.push(...[...text('open.js').matchAll(/importScripts\(([^)]*)\)/g)].flatMap(([, list]) => list.match(/[\w-]+\.js/g)));
for (const file of new Set(named)) if (!existsSync(join(root, file))) fail('manifest.json', `names ${file}, which does not exist`);

// The only permission is "storage".
if (JSON.stringify(manifest.permissions) !== '["storage"]') fail('manifest.json', `permissions must be ["storage"], found ${JSON.stringify(manifest.permissions)}`);
for (const key of ['optional_permissions', 'host_permissions', 'optional_host_permissions']) if (manifest[key]?.length) fail('manifest.json', `${key} must be empty`);

// Every script parses the way the browser reads it, as a classic script. Nothing is run.
const files = extensionFiles(root);
for (const file of files.filter((name) => name.endsWith('.js'))) {
  try { new vm.Script(text(file), { filename: file }); } catch (error) { fail(file, `does not parse: ${error.message}`); }
}

// The settings page names only files that exist, and only settings that have a default.
const page = text('settings.html');
if (!page) fail('settings.html', 'is missing or empty');
for (const [, name] of page.matchAll(/\s(?:src|href)\s*=\s*["']([^"']*)["']/g)) {
  const file = name.split(/[?#]/)[0];
  if (file && !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(file) && !existsSync(join(root, file))) fail('settings.html', `names ${file}, which does not exist`);
}
let defaults = {}, validSettings = () => ({});
try { ({ defaults, validSettings } = vm.runInNewContext(`${text('defaults.js')}\n${text('valid.js')}\n;({ defaults: DEFAULTS, validSettings })`, {}, { timeout: 1000 })); } catch (error) { fail('valid.js', `cannot be read together with defaults.js: ${error.message}`); }
for (const [, key] of page.matchAll(/\sdata-key\s*=\s*["']([^"']*)["']/g)) if (!Object.hasOwn(defaults, key)) fail('settings.html', `data-key "${key}" is not a key in defaults.js`);

// valid.js accepts what the settings page can make, and nothing outside its limits.
const accepts = (key, value) => Object.hasOwn(validSettings({ [key]: value }), key);
for (const [key, value] of Object.entries(defaults)) if (accepts(key, value) === (key === 'sync')) fail('valid.js', `treats the default of "${key}" wrongly`);
for (const [tag, key] of page.matchAll(/<input type="number" data-key="(\w+)"[^>]*>/g)) {
  const [low, high] = ['min', 'max'].map((name) => Number(tag.match(`${name}="([^"]*)"`)[1]));
  if (!accepts(key, low) || !accepts(key, high) || accepts(key, low - 0.01) || accepts(key, high + 1)) fail('valid.js', `has other limits for "${key}" than settings.html`);
}
for (const [, key, options] of page.matchAll(/<select data-key="(\w+)">(.*?)<\/select>/gs)) for (const [, value] of options.matchAll(/<option value="([^"]*)"/g)) if (!accepts(key, value)) fail('valid.js', `does not know the choice "${value}" of "${key}"`);

// Both build scripts pack the same files.
const packed = ['build.sh', 'build.cmd'].map((file) => [...text(file).matchAll(/^git archive .*? (LICENSE .*?)(?: \|\| exit \/b 1)?\r?$/gm)].map(([, list]) => list).join('\n'));
if (packed[0].split('\n').length !== 2 || packed[0] !== packed[1]) fail('build.cmd', 'does not pack the same files as build.sh');

// Every language has every text of the English one, with the same values in it.
const LANGUAGES = ['de', 'en', 'es', 'fr', 'pt'];
const languages = readdirSync(join(root, '_locales')).sort();
if (languages.join() !== LANGUAGES.join()) fail('_locales', `must have ${LANGUAGES}, found ${languages}`);
const texts = Object.fromEntries(languages.map((language) => {
  const file = `_locales/${language}/messages.json`;
  try { return [language, JSON.parse(text(file))]; } catch (error) { fail(file, `does not parse: ${error.message}`); return [language, {}]; }
}));
const english = texts.en ?? {};
const valuesIn = (entry) => (entry?.message?.match(/\$\d/g) ?? []).sort().join();
for (const [language, entries] of Object.entries(texts)) {
  const file = `_locales/${language}/messages.json`;
  for (const name of Object.keys(english)) {
    if (!entries[name]?.message?.trim()) fail(file, `has no text for "${name}"`);
    else if (valuesIn(entries[name]) !== valuesIn(english[name])) fail(file, `"${name}" must have the values ${valuesIn(english[name]) || 'of none'}`);
  }
  for (const name of Object.keys(entries)) if (!english[name]) fail(file, `has "${name}", which the English texts do not have`);
  // The stores allow 132 characters.
  const description = entries.description?.message ?? '';
  if (!description.includes('GitHub') || description.length > 132) fail(file, 'the description must name GitHub in 132 characters at most');
  if (entries.lang?.message !== language) fail(file, `"lang" must be ${language}`);
}
// The code names only texts that exist, and every text is used. A name can end in the name of a button, such as `tip_${name}`.
const inQuotes = (file) => { const code = text(file).replace(/^\s*\/\/.*$/gm, ''); return [...Object.keys(english).filter((name) => code.includes(`'${name}'`)), ...[...code.matchAll(/`(\w+_)\$\{/g)].flatMap(([, start]) => Object.keys(english).filter((name) => name.startsWith(start)))]; };
const inPage = [...page.matchAll(/ data-text="(\w+)"/g)].map(([, name]) => name);
const inManifest = [...text('manifest.json').matchAll(/__MSG_(\w+)__/g)].map(([, name]) => name);
for (const name of [...inPage, ...inManifest]) if (!english[name]) fail('_locales', `has no text "${name}", which settings.html or manifest.json uses`);
for (const file of ['light.js', 'settings.js', 'update.js', 'open.js']) for (const [, name] of text(file).matchAll(/\bt\('(\w+)'/g)) if (!english[name]) fail(file, `uses the text "${name}", which does not exist`);
for (const [start, names] of [['name_', [...defaults.buttons, ...Object.keys(defaults.shortcuts)]], ['filter_', Object.keys(defaults.filters).map((name) => name.split('-')[0])]]) for (const name of names) if (!english[start + name]) fail('_locales', `has no text "${start}${name}"`);
const used = new Set([...inPage, ...inManifest, ...['light.js', 'settings.js', 'update.js', 'open.js'].flatMap(inQuotes)]);
for (const name of Object.keys(english)) if (!used.has(name)) fail('_locales', `the text "${name}" is not used`);
// bridge.js passes the texts of light.js to it.
const passed = new Set(text('bridge.js').match(/const TEXTS = `([^`]*)`/)?.[1].trim().split(/\s+/)), needed = new Set(inQuotes('light.js'));
for (const name of needed) if (!passed.has(name)) fail('bridge.js', `does not pass the text "${name}" to light.js`);
for (const name of passed) if (!needed.has(name)) fail('bridge.js', `passes the text "${name}", which light.js does not use`);

// The extension makes 1 network call, which asks GitHub for the newest version, and loads no outside code. It can also read its
// own files. A comment that spells out one of these calls fails too.
const CALL = "fetch('https://api.github.com/repos/CommitMaster102/yt-light/releases/latest', { cache: 'no-store', signal: AbortSignal.timeout(20000) })";
if (text('open.js').split(CALL).length !== 2) fail('open.js', `must have this call 1 time: ${CALL}`);
if (!text('README.md').includes('`api.github.com`')) fail('README.md', 'must say that YT Light asks api.github.com');
// The setups go to no address, and write only to the folder of YT Light. The links in their comments are for people.
const outside = /https?:\/\/|HK(CU|LM|CR|EY)|\breg(\.exe)? (add|delete|import)|schtasks|ScheduledTask|New-Service|Startup|SetEnvironmentVariable|\bsetx\b|\.lnk|xdg-(mime|settings|desktop)|\.desktop\b|autostart|systemctl|crontab|launchctl|LaunchAgents|osacompile|lsregister|defaults write|Add-Type/i;
for (const file of ['setup/YT Light.cmd', 'setup/setup.sh']) {
  const [found] = text(file).replace(/^\s*#.*$/gm, '').match(outside) ?? [];
  if (found) fail(file, `uses "${found}", but a setup may only copy YT Light to its own folder`);
}
const banned = [
  [/\bfetch\s*\(/, 'calls fetch'],
  [/\bXMLHttpRequest\b/, 'uses XMLHttpRequest'],
  [/\bWebSocket\b/, 'uses WebSocket'],
  [/\bEventSource\b/, 'uses EventSource'],
  [/\bsendBeacon\b/, 'uses sendBeacon'],
  [/\beval\s*\(/, 'calls eval'],
  [/\bnew\s+Function\s*\(/, 'builds code with new Function'],
  [/\bimportScripts\s*\((?!'[\w-]+\.js'(?:, '[\w-]+\.js')*\))/, 'calls importScripts with something else than its own files'],
  [/\bimport\s*\(/, 'uses a dynamic import'],
  [/\b(?:import|from)\s*["'](?:https?:)?\/\//, 'imports a URL'],
  [/<(?:script|link|img|iframe|source)\b[^>]*\s(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i, 'loads a file from another site'],
  [/(?:@import\s*(?:url\()?|url\()\s*["']?(?:https?:)?\/\//i, 'loads a style or picture from another site'],
];
for (const file of files.filter((name) => /\.(js|css|html|svg)$/.test(name))) {
  text(file).replace(file === 'open.js' ? CALL : /\bfetch\(chrome\.runtime\.getURL\(/g, '').split('\n').forEach((line, index) => {
    for (const [pattern, reason] of banned) if (pattern.test(line)) fail(`${file}:${index + 1}`, reason);
  });
}

// No file in the repo holds a home folder path or an email address.
const personal = [
  [/[A-Za-z]:[\\/]+Users[\\/]+(?!Public\b)[A-Za-z0-9._-]+/, 'holds a Windows home folder path'],
  [/\/[a-z]\/Users\/(?!Public\b)[A-Za-z0-9._-]+/, 'holds a Git Bash home folder path'],
  [/(?<![\w.}~-])\/(?:home|Users)\/(?!Shared\b)[A-Za-z0-9._-]+/, 'holds a home folder path'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/, 'holds an email address'],
];
const all = walk(root);
for (const file of all) {
  read(file).toString('latin1').split('\n').forEach((line, index) => {
    for (const [pattern, reason] of personal) if (pattern.test(line)) fail(`${file}:${index + 1}`, reason);
  });
}

finish(`OK: ${files.length} extension files and ${all.length} files in the repo pass every check.`);
