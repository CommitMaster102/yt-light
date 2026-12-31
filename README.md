# YT Light

[![check](https://github.com/CommitMaster102/yt-light/actions/workflows/check.yml/badge.svg)](https://github.com/CommitMaster102/yt-light/actions/workflows/check.yml)

A small extension for YouTube and YouTube Music that adds quality, volume, speed, mini player and theme controls. It works in Brave, Chrome, Edge, Vivaldi, Opera, Opera GX and Chromium. In [Firefox](#firefox) you have to add it again after each restart. The setup also finds Arc, but YT Light has not been tested there.

Its texts are in English, Spanish, Portuguese, French or German, whichever your browser uses, and in English for any other language.

## Install

Download [yt-light.zip](https://github.com/CommitMaster102/yt-light/releases/latest/download/yt-light.zip), extract all of it, then start the setup.

| System | Run |
|---|---|
| Windows | Double click `setup/YT Light.cmd` |
| Mac, Linux | `bash setup/setup.sh` |

The setup copies YT Light to a folder of its own and puts that path on your clipboard. Then, in your browser:

1. Open `chrome://extensions`, which works in all of these browsers, and turn on **Developer mode**.
2. Click **Load unpacked**.
3. Paste the folder path and choose the folder.

To repair or remove YT Light, run the setup again. Leave the installed folder where it is, because the browser loads YT Light from it.

## Firefox

Firefox needs its own file and no setup. It has to be version 128 or newer.

1. Download [yt-light-firefox.zip](https://github.com/CommitMaster102/yt-light/releases/latest/download/yt-light-firefox.zip). Do not extract it.
2. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on**.
3. Choose the zip.

All features then work until you close Firefox. After a restart it has to be added again, and your settings are still there. A new version is added the same way: **Update** on the settings page downloads the file.

Firefox keeps an add-on after a restart only when Mozilla has signed it. YT Light is not signed. There are 2 ways to keep it:

- **Sign it.** This needs your own account on [addons.mozilla.org](https://addons.mozilla.org/developers/), so nobody can do it for you. Click **Submit a New Add-on**, choose **On your own**, upload `yt-light-firefox.zip`, and open the signed file that you get back in Firefox. Each new version has to be signed again.
- **Turn the check off.** Only Firefox ESR, Developer Edition and Nightly allow this. Set `xpinstall.signatures.required` to `false` in `about:config`, then choose the zip in `about:addons` with **Install Add-on From File**. Firefox then accepts any other unsigned add-on too.

## Update

The settings page says when a new version is out. A red dot on the gear button under a video and the word **new** on the toolbar icon show it too.

1. Click **Update** on the settings page. Your browser downloads `yt-light.zip`.
2. Extract all of it and start the setup in it, as in [Install](#install).
3. Keep the settings page open. It starts the new version by itself and reloads your YouTube tabs at the same place in the video. A tab with a comment that you are writing is left alone.

If you closed the settings page, open it again and click **Update**, or click the reload arrow on YT Light in the extensions page and reload your YouTube tabs yourself.

If you loaded YT Light from another folder, such as this repo, the settings page says so. After the setup, also add the folder that it shows with **Load unpacked**. Your settings stay.

A version below 1.5.0 has no such button. Download the newest zip, run its setup, click the reload arrow on YT Light and reload your YouTube tabs. Your settings come along. The old version can stay in the list of extensions, switched off, until the browser starts again.

## What it does

| Feature | What you get |
|---|---|
| Quality | 4K, or another quality you choose, from the first second |
| Mouse wheel | Volume, and speed while Ctrl is held (Command on a Mac). Trackpads work too |
| Suggestions | The options of loop, volume boost, speed, filters and pop-up suggest what fits the open video: its chapter or most replayed part, the boost a quiet video needs, when it ends at each speed, and corrections for its picture |
| Player size | A miniplayer button in the player's corner, with normal, cinema and window sizes and an animation |
| Comments | A mini player while you read them, in the shape of the video. Drag it anywhere, resize it from its corner, or close it |
| Pop-up | The video in its own window, with the volume of the page and the rest of its playlist |
| Loop | The whole video or a part of it |
| Volume boost | Louder than 100% |
| Filters | Brightness, contrast, saturation and more |
| Playlists | Play in reverse |
| Screenshot | Save the current frame, copy it, or both |
| Keyboard | A shortcut for every button, such as Alt+Shift+L for loop (Option+Shift on a Mac) |
| Channels | Remembers the speed and the volume that you choose on each channel. Both are off at the start |
| Cards | Hide cards and end screens |
| Tabs | Pause other tabs and the pop-up when a video starts, and no autoplay in background tabs |
| Look | Dark mode with an accent color |
| Shorts | One button for speed, volume boost, filters, pop-up and screenshot. Shift and the wheel change the volume |
| YouTube Music | One button for speed, volume boost, loop, filters, pop-up and screenshot. The wheel changes the volume over the picture and over the bar at the bottom. A song without a video has no filters and no screenshot |
| Settings file | Export and import your settings. The file also names the channels that YT Light remembers |
| Sync | The same settings on all your computers. Off at the start |

## Settings

Click the toolbar icon, or the gear button under a video. Changes are saved in the browser. If you remove YT Light and add it again, it takes the settings back from a copy in YouTube's site data. **Reset** clears that copy too, the next time you open YouTube.

- **Shortcuts.** Click a key to change it, or × to remove it. The defaults use Alt and Shift, which YouTube does not. They do nothing while you type in a field. In full screen, the one for speed opens the options over the video. YouTube's own i opens its miniplayer.
- **Mini player.** It keeps the place and the width that you give it. Choosing a corner in the settings undoes a dragged place. Once closed, it stays closed until you scroll back up to the video.
- **Channels.** Only your own changes are remembered, also those made with YouTube's volume bar, speed menu and keys. **Forget them** empties the list.
- **YouTube Music.** It uses the same settings, except **Speed of every video**, dark mode and the accent color. Its videos get the quality you choose if YouTube Music has it.
- **Sync.** The sync of your browser carries the settings, so that has to be on too, with extensions included. Brave starts with extensions off: turn them on in `brave://settings/braveSync/setup`. In Firefox they are called Add-ons. There is room for about 2,500 channels.

## Mac permissions

macOS gives these to the terminal you run the setup in. YT Light itself needs none.

| Permission | Why |
|---|---|
| Files and Folders | To read the setup's files. Needed only when they are in Desktop, Documents, Downloads, iCloud Drive or another cloud folder, or on an external or network drive |
| Automation, optional | To open the extensions page in your browser. Without it you type the address yourself |

Apple does not let an app grant itself permissions. The setup explains each one, tests it, and opens the right settings page if it is blocked.

macOS can ask about Files and Folders before the setup starts, because the terminal has to read `setup.sh` first. Allow it. If you see `Operation not permitted`, run this and turn on the folder under your terminal:

```
open "x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders"
```

Then quit the terminal, open it and start the setup again. Moving the YT Light folder to your home folder in Finder also works.

## Privacy

YT Light has one browser permission, `storage`, to save your settings.

It makes one network call of its own. Once a day at most, while YouTube or the settings page is open, it asks `api.github.com` for the number of the newest version. GitHub sees your IP address, as on any visit, and nothing about you or your videos. **Tell me when a new version is out** on the settings page turns it off. **Update** opens the download on `github.com` in your browser.

## Change something

Edit the files, run this, then reload the extension and your YouTube tabs:

```
node tests/check.mjs
```

| Command | What it does |
|---|---|
| `npm ci` | Once. Gets the browser driver for the tests |
| `npm test` | Uses the extension in your browser, with a new profile, and the setup in a new folder, on stand-ins for YouTube and GitHub. No internet, about 4 minutes |
| `npm run bench` | Speed and memory on your computer, compared with your last `npm run bench -- --save`. Add `-- --live` to measure on YouTube too |

The browser can load the repo folder directly with **Load unpacked**. Firefox cannot, because it needs the manifest that `firefox.mjs` makes: build the zips and add `dist/yt-light-firefox.zip`.

To run the tests in Firefox, set `FIREFOX` to the path of the program, then run `node --test --test-concurrency=1 tests/firefox.test.mjs tests/player.test.mjs`.

Every text is in `_locales`, once for each language. `node tests/check.mjs` fails when a language misses one. For a new language, copy `_locales/en`, translate it, and add its code to `LANGUAGES` in `tests/check.mjs`.

`build.sh` (or `build.cmd`) packs the extension and its setups into `dist/yt-light.zip`, and the one for Firefox into `dist/yt-light-firefox.zip`. It needs Node. To publish a version, raise the number in `manifest.json`, then open Actions, Release, Run workflow. GitHub makes the zips and the release.

Not affiliated with YouTube or Google.
