# YT Light

[![check](https://github.com/CommitMaster102/yt-light/actions/workflows/check.yml/badge.svg)](https://github.com/CommitMaster102/yt-light/actions/workflows/check.yml)

A small extension for YouTube that adds quality, volume, speed, mini player and theme controls. It works in Brave, Chrome, Edge, Vivaldi, Opera, Opera GX and Chromium, not in Firefox. The setup also finds Arc, but YT Light has not been tested there.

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

To update, do the same with the newest zip. To repair or remove, run the setup again. After an update, click the reload arrow on YT Light and reload your YouTube tabs. Leave the installed folder where it is, because your settings are tied to its path.

## What it does

| Feature | What you get |
|---|---|
| Quality | 4K, or another quality you choose, from the first second |
| Mouse wheel | Volume, and speed while Ctrl is held (Command on a Mac). Trackpads work too |
| Player size | A miniplayer button in the player's corner, with normal, cinema and window sizes and an animation |
| Comments | A mini player while you read them |
| Pop-up | The video in its own window |
| Loop | The whole video or a part of it |
| Volume boost | Louder than 100% |
| Filters | Brightness, contrast, saturation and more |
| Playlists | Play in reverse |
| Screenshot | Save the current frame |
| Cards | Hide cards and end screens |
| Tabs | Pause other tabs when a video starts, and no autoplay in background tabs |
| Look | Dark mode with an accent color |
| Shorts | One button for speed, volume boost, filters, pop-up and screenshot. Shift and the wheel change the volume |
| Settings file | Export and import your settings |

## Settings

Click the toolbar icon, or the gear button under a video. Changes are saved in the browser.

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

YT Light has one browser permission, `storage`, to save your settings. It makes no network calls of its own.

## Change something

Edit the files, run this, then reload the extension and your YouTube tabs:

```
node tests/check.mjs
```

The browser can load the repo folder directly with **Load unpacked**.

`build.sh` (or `build.cmd`) packs the extension and its setups into `dist/yt-light.zip`. To publish a version, raise the number in `manifest.json`, then open Actions, Release, Run workflow. GitHub makes the zip and the release.

Not affiliated with YouTube or Google.
