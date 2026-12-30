// The setup of this computer's system: a first run, an update and a removal, in a new home folder.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WINDOWS = process.platform === 'win32', MAC = process.platform === 'darwin';
const SETUP = WINDOWS ? 'YT Light.cmd' : 'setup.sh';

// The characters in these names break careless scripts.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "yt light & (it's) "));
const home = path.join(temp, 'home');
const dir = path.join(home, WINDOWS ? 'YT Light' : MAC ? 'Library/Application Support/YT Light' : '.local/share/yt-light');
after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const LANGUAGES = fs.readdirSync(path.join(ROOT, '_locales'));
const files = [...fs.readdirSync(ROOT).filter((name) => /\.(js|css|html)$/.test(name)), ...fs.readdirSync(path.join(ROOT, 'icons')).map((name) => `icons/${name}`), ...LANGUAGES.map((name) => `_locales/${name}/messages.json`)];
/** Unpacks a version into a new folder. `more` adds files, and null as the content leaves one out. */
const unpack = (number, more = {}) => {
  const folder = path.join(temp, `${number} & (1)`);
  fs.rmSync(folder, { recursive: true, force: true });
  const list = {
    ...Object.fromEntries([...files, `setup/${SETUP}`].map((name) => [name, fs.readFileSync(path.join(ROOT, name))])),
    'manifest.json': fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8').replace(/"version": "[^"]*"/, `"version": "${number}"`), LICENSE: 'text', ...more,
  };
  for (const [name, data] of Object.entries(list)) if (data !== null) { fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true }); fs.writeFileSync(path.join(folder, name), data); }
  return folder;
};
const run = (folder, option) => new Promise((done) => {
  const file = path.join(folder, 'setup', SETUP), answer = (error, stdout, stderr) => done({ code: error?.code ?? 0, text: `${stdout}\n${stderr}` });
  const env = { ...process.env, HOME: home, LOCALAPPDATA: home, XDG_DATA_HOME: '' };
  (WINDOWS ? execFile('cmd', ['/d', '/s', '/c', `""${file}" ${option}"`], { env, windowsVerbatimArguments: true }, answer) : execFile('bash', [file, option], { env }, answer)).stdin.end();
});
const works = async (...run_) => { const { code, text } = await run(...run_); assert.equal(code, 0, text); return text; };
const installed = () => JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version;
/** Every file below a folder. */
const all = (folder) => fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory()).map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).sort();

describe('the setup', () => {
  beforeEach(async () => {
    fs.rmSync(home, { recursive: true, force: true });
    fs.mkdirSync(home);
    await works(unpack('1.5.0', { 'old.js': '// gone in the next version' }), '--install');
  });

  test('writes only to its own folder', () => {
    const own = path.relative(home, dir).replaceAll('\\', '/');
    // PowerShell keeps a cache of its own there.
    assert.deepEqual(all(home).filter((name) => !name.startsWith('Microsoft/')), [...files, 'manifest.json', 'old.js', '.yt-light-files'].map((name) => `${own}/${name}`).sort());
  });
  test('replaces an older version, and leaves other files alone', async () => {
    fs.writeFileSync(path.join(dir, 'mine.txt'), 'mine');
    const next = unpack('1.10.0', { 'new.js': '// new', '_locales/fr/messages.json': null });
    await works(next, '--install');
    assert.equal(installed(), '1.10.0');
    assert.match(await works(next, '--status'), /It matches this setup\./);
    assert.deepEqual(all(dir), [...files.filter((name) => !name.includes('/fr/')), 'manifest.json', 'new.js', '.yt-light-files', 'mine.txt'].sort());
    // The browser refuses an extension with an empty folder for a language.
    assert.deepEqual(fs.readdirSync(path.join(dir, '_locales')), LANGUAGES.filter((name) => name !== 'fr'));
  });
  test('an update that stops halfway keeps the old version number, so the settings page does not start it', async () => {
    // 1 of the files cannot be written.
    const [block, free] = WINDOWS ? [() => fs.mkdirSync(path.join(dir, 'zz.js')), () => fs.rmdirSync(path.join(dir, 'zz.js'))]
      : [() => fs.chmodSync(path.join(dir, 'icons'), 0o555), () => fs.chmodSync(path.join(dir, 'icons'), 0o755)];
    const next = unpack('1.10.0', { 'light.js': '// the new one', 'zz.js': '' });
    block();
    const { code, text } = await run(next, '--install');
    free();
    assert.equal(code, 1, text);
    assert.equal(fs.readFileSync(path.join(dir, 'light.js'), 'utf8'), '// the new one');
    assert.equal(installed(), '1.5.0');
    await works(next, '--install');
    assert.equal(installed(), '1.10.0');
  });
  test('an update that cannot copy every file changes nothing', async () => {
    const before = fs.readFileSync(path.join(dir, 'bridge.js'), 'utf8');
    const next = unpack('1.10.0', { 'bridge.js': '// the new one' });
    const last = path.join(next, 'valid.js');
    let free;
    if (WINDOWS) {
      // Another program holds 1 of the files.
      const program = spawn('powershell', ['-NoProfile', '-Command', "$file = [IO.File]::Open($env:HELD, 'Open', 'Read', 'None'); 'ready'; $null = [Console]::In.ReadLine()"], { env: { ...process.env, HELD: last } });
      await new Promise((done) => program.stdout.once('data', done));
      free = () => new Promise((done) => { program.once('exit', done); program.stdin.end('\n'); });
    } else {
      fs.chmodSync(last, 0o000);
      free = () => fs.chmodSync(last, 0o644);
    }
    const { code, text } = await run(next, '--install');
    await free();
    assert.equal(code, 1, text);
    assert.deepEqual([fs.readFileSync(path.join(dir, 'bridge.js'), 'utf8'), installed(), all(dir).filter((name) => name.includes('new'))], [before, '1.5.0', []]);
    await works(next, '--install');
    assert.equal(installed(), '1.10.0');
  });
  test('2 that run at the same time both work', async () => {
    const next = unpack('1.10.0');
    await Promise.all([works(next, '--install'), works(next, '--install')]);
    assert.match(await works(next, '--status'), /It matches this setup\./);
    assert.deepEqual(all(dir), [...files, 'manifest.json', '.yt-light-files'].sort());
  });
  test('removes everything that it made', async () => {
    // An update that was stopped by force left this.
    fs.mkdirSync(path.join(dir, '.yt-light-new.abc', 'icons'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.yt-light-new.abc', 'icons', '16.png'), '');
    // And setup.sh of 1.3.2 this.
    if (!WINDOWS) fs.writeFileSync(path.join(dir, '.yt-light-new'), '');
    await works(unpack('1.5.0'), '--remove');
    assert.deepEqual([fs.existsSync(dir), all(home).filter((name) => !name.startsWith('Microsoft/'))], [false, []]);
  });
});
