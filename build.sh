#!/usr/bin/env bash
# Packs the extension and its setups into dist/yt-light.zip. The files go in as they are, with your changes that are not committed yet.
# Only a new file has to be known to git first: git add
set -eu
cd "$(dirname "${BASH_SOURCE[0]}")"
mkdir -p dist
changes=$(git stash create)   # makes a snapshot, and leaves your files and stashes alone
git archive --prefix=yt-light/ -o dist/yt-light.zip "${changes:-HEAD}" LICENSE manifest.json ":(glob)*.js" ":(glob)*.css" ":(glob)*.html" icons setup
echo 'Made dist/yt-light.zip'
