#!/usr/bin/env bash
# Packs the extension and its setups into dist/yt-light.zip, and the extension for Firefox into dist/yt-light-firefox.zip. The
# files go in as they are, with your changes that are not committed yet. Only a new file has to be known to git first: git add
set -eu
cd "$(dirname "${BASH_SOURCE[0]}")"
mkdir -p dist
changes=$(git stash create)   # makes a snapshot, and leaves your files and stashes alone
git archive --prefix=yt-light/ -o dist/yt-light.zip "${changes:-HEAD}" LICENSE ":(glob)*.js" ":(glob)*.css" ":(glob)*.html" icons _locales manifest.json setup
# Firefox needs a manifest of its own, and has no setup. It takes the zip as it is, so there is no folder in it.
node firefox.mjs
git archive --add-file=dist/manifest.json -o dist/yt-light-firefox.zip "${changes:-HEAD}" LICENSE ":(glob)*.js" ":(glob)*.css" ":(glob)*.html" icons _locales
rm dist/manifest.json
echo 'Made dist/yt-light.zip and dist/yt-light-firefox.zip'
