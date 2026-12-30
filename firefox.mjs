// The manifest for Firefox, made from manifest.json. Every other file of YT Light is the same in all browsers.
//   node firefox.mjs    writes it to dist/manifest.json, where the build scripts take it
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

/** The manifest for Firefox of the YT Light in this folder. */
export const firefoxManifest = (folder = root) => {
  // Firefox does not know the first 2, and Chrome reports the "scripts" below as an error, so 1 manifest cannot be for both.
  const { key, minimum_chrome_version, ...manifest } = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
  // Firefox has no service workers for extensions. There the files that open.js loads by itself are listed before it.
  const [, list] = readFileSync(join(folder, 'open.js'), 'utf8').match(/importScripts\(([^)]*)\)/);
  manifest.background = { scripts: [...list.match(/[\w-]+\.js/g), 'open.js'] };
  // Settings and updates belong to this ID, so it never changes. 128 is the first version that can run light.js in the page.
  manifest.browser_specific_settings = { gecko: { id: '{cfaf658d-4ead-4f48-888b-d0a258fa2edf}', strict_min_version: '128.0', data_collection_permissions: { required: ['none'] } } };
  return manifest;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'dist', 'manifest.json'), `${JSON.stringify(firefoxManifest(), null, 2)}\n`);
}
