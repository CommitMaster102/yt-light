// Checks the extension without a browser or any package. Run it with:  node tests/check.mjs
// The workflow also uses it to check what a setup left behind:
//   node tests/check.mjs --installed FOLDER   the folder holds exactly the current extension files
//   node tests/check.mjs --removed FOLDER     the folder holds no extension files
//   node tests/check.mjs --unpacked FOLDER    the folder holds what the zip must hold, and nothing else
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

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

// The extension is manifest.json, the scripts, styles and pages at the root, and the icons.
const extensionFiles = (folder) => walk(folder).filter((file) => file === 'manifest.json' || /^[^/]+\.(js|css|html)$/.test(file) || file.startsWith('icons/'));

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
if (mode === '--unpacked') {
  if (!target) { fail(mode, 'name the folder to check'); finish(); }
  const wanted = ['LICENSE', ...extensionFiles(root), ...walk(join(root, 'setup'), 'setup/')];
  const found = walk(target);
  for (const file of wanted) {
    if (!found.includes(file)) fail(file, 'is not in the zip');
    else if (!read(file).equals(read(file, target))) fail(file, 'differs from the file in the repo');
  }
  for (const file of found) if (!wanted.includes(file)) fail(file, 'must not be in the zip');
  finish(`The zip holds all ${wanted.length} files, unchanged.`);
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
let defaults = {};
try { defaults = vm.runInNewContext(`${text('defaults.js')}\n;DEFAULTS`, {}, { timeout: 1000 }); } catch (error) { fail('defaults.js', `DEFAULTS cannot be read: ${error.message}`); }
for (const [, key] of page.matchAll(/\sdata-key\s*=\s*["']([^"']*)["']/g)) if (!Object.hasOwn(defaults, key)) fail('settings.html', `data-key "${key}" is not a key in defaults.js`);

// Both build scripts pack the same files.
const packed = ['build.sh', 'build.cmd'].map((file) => text(file).match(/ (LICENSE .*? setup)\s/)?.[1]);
if (!packed[0] || packed[0] !== packed[1]) fail('build.cmd', 'does not pack the same files as build.sh');

// The extension makes no network calls and loads no outside code. A comment that spells out one of these calls fails too.
const banned = [
  [/\bfetch\s*\(/, 'calls fetch'],
  [/\bXMLHttpRequest\b/, 'uses XMLHttpRequest'],
  [/\bWebSocket\b/, 'uses WebSocket'],
  [/\bEventSource\b/, 'uses EventSource'],
  [/\bsendBeacon\b/, 'uses sendBeacon'],
  [/\beval\s*\(/, 'calls eval'],
  [/\bnew\s+Function\s*\(/, 'builds code with new Function'],
  [/\bimportScripts\s*\(/, 'calls importScripts'],
  [/\bimport\s*\(/, 'uses a dynamic import'],
  [/\b(?:import|from)\s*["'](?:https?:)?\/\//, 'imports a URL'],
  [/<(?:script|link|img|iframe|source)\b[^>]*\s(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i, 'loads a file from another site'],
  [/(?:@import\s*(?:url\()?|url\()\s*["']?(?:https?:)?\/\//i, 'loads a style or picture from another site'],
];
for (const file of files.filter((name) => /\.(js|css|html|svg)$/.test(name))) {
  text(file).split('\n').forEach((line, index) => {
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
