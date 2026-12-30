#!/usr/bin/env bash
# YT Light setup for Mac and Linux. Run it with:  bash setup/setup.sh
# Run it again to update, repair or remove. On Windows, use "YT Light.cmd" in this folder.
# For automatic checks: --install, --remove or --status. These ask nothing and open nothing.
# It never needs your password. It works with bash 3.2, the version that comes with macOS.
set -eu

say()  { printf '  %s\n' "$*"; }
fail() { printf '\n  %s\n' "$*" >&2; exit 1; }

OPTION=${1:-}
case "$OPTION" in
  ''|--install|--remove|--status) ;;
  *) say 'Options: --install, --remove, --status'; exit 2 ;;
esac

case "$(uname -s)" in
  Darwin) SYSTEM=mac ;;
  Linux)  SYSTEM=linux ;;
  MINGW*|MSYS*|CYGWIN*) fail 'On Windows, double click "YT Light.cmd" in the setup folder.' ;;
  *) fail 'This works on Mac and Linux. For Windows, use "YT Light.cmd".' ;;
esac
[ "$(id -u)" != 0 ] || fail 'Run this as your normal user, not with sudo.'

# This file is in the setup folder, and the extension is one level up.
ROOT=$(CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]:-$0}")/.." && pwd)
WORK=$(mktemp -d "${TMPDIR:-/tmp}/yt-light.XXXXXX")
NEW=
trap 'rm -rf "$WORK" ${NEW:+"$NEW"}' EXIT

# ---------- where it goes ----------

# These folders must never change: the browser loads YT Light from them.
if [ "$SYSTEM" = mac ]; then
  NORMAL="$HOME/Library/Application Support/YT Light"
  FOLDERS=("$NORMAL")
else
  # A terminal inside a Snap or Flatpak app points XDG_DATA_HOME at that app's own folder.
  # That folder can change when the app updates, so it is not used here.
  DATA=${XDG_DATA_HOME:-}
  case "$DATA" in "$HOME"/snap/*|"$HOME"/.var/app/*|[!/]*|'') DATA="$HOME/.local/share" ;; esac
  NORMAL="$DATA/yt-light"
  FOLDERS=("$NORMAL")
  # A Snap browser cannot read hidden folders in the home folder, such as ~/.local, and a Flatpak
  # browser reads only the folders its package lists. Each can always read its own data folder, so
  # its copy goes there and no extra command is needed. The "common" folder of a Snap keeps its
  # path when the Snap updates. The numbered folders next to it do not.
  #   https://snapcraft.io/docs/home-interface
  #   https://snapcraft.io/docs/data-locations
  #   https://docs.flatpak.org/en/latest/sandbox-permissions.html
  snap_folder()    { printf '%s' "$HOME/snap/$1/common/yt-light"; }
  flatpak_folder() { printf '%s' "$HOME/.var/app/$1/data/yt-light"; }
  for id in brave chromium vivaldi opera opera-gx; do FOLDERS+=("$(snap_folder "$id")"); done
  for id in com.brave.Browser com.google.Chrome com.microsoft.Edge org.chromium.Chromium com.vivaldi.Vivaldi com.opera.Opera com.opera.opera-gx; do
    FOLDERS+=("$(flatpak_folder "$id")")
  done
fi

# True when the folder holds a manifest.json that names YT Light.
ours() { grep -Eqs '"name"[[:space:]]*:[[:space:]]*"YT Light"' "$1/manifest.json"; }

version_of() { sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$1/manifest.json" | head -n 1; }

# The files in a folder that can belong to the extension. The manifest goes last. Its version tells the settings page that
# every other file is there, and an update that stops halfway keeps the old version, so it can be done again.
extension_files() {
  (
    cd "$1" || exit 1
    for file in *.js *.css *.html; do
      if [ -f "$file" ]; then printf '%s\n' "$file"; fi
    done
    if [ -d icons ]; then find icons -type f \( -name '*.png' -o -name '*.svg' \) ! -name '.*'; fi
    if [ -d _locales ]; then find _locales -type f -name messages.json; fi
    if [ -f manifest.json ]; then echo manifest.json; fi
  )
}

# The setup keeps a list of the files it put in a folder. An update or a remove deletes only those,
# so your own files stay. The files next to this setup count too, in case the list is missing.
LIST=.yt-light-files
own_files() {
  { cat "$1/$LIST"; extension_files "$ROOT"; } >"$WORK/known" 2>/dev/null || true
  extension_files "$1" | while IFS= read -r file; do
    if grep -Fqx -e "$file" "$WORK/known"; then printf '%s\n' "$file"; fi
  done
}

# True for a folder that this setup made, also when the first copy stopped before the manifest.
made_here() { ours "$1" || [ -f "$1/$LIST" ]; }

for dir in "${FOLDERS[@]}"; do
  [ -d "$dir" ] || continue
  real=$(cd "$dir" && pwd -P) || real=$dir
  here=$(cd "$ROOT" && pwd -P) || here=$ROOT
  case "$here/" in "$real"/*) fail "This copy of the setup is inside the install folder. Move it somewhere else first: $dir" ;; esac
done

# Runs a command and stops it after $1 seconds, because macOS has no "timeout" command.
# It returns 124 when the time is up. INPUT can name a file for the command to read.
limited() {
  local left=$(($1 * 5)) pid
  shift
  "$@" <"${INPUT:-/dev/null}" >"$WORK/out" 2>"$WORK/err" &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$left" -le 0 ]; then
      { kill -9 "$pid" && wait "$pid"; } 2>/dev/null || true
      return 124
    fi
    left=$((left - 1))
    sleep 0.2
  done
  wait "$pid"
}

# ---------- status and remove ----------

INSTALLED=
for dir in "${FOLDERS[@]}"; do if ours "$dir"; then INSTALLED=yes; fi; done

same_files() {
  extension_files "$1" | sort >"$WORK/a"
  own_files "$2" | sort >"$WORK/b"
  cmp -s "$WORK/a" "$WORK/b" || return 1
  while IFS= read -r file; do cmp -s "$1/$file" "$2/$file" || return 1; done <"$WORK/a"
}

status() {
  [ -n "$INSTALLED" ] || { say 'Not installed.'; exit 1; }
  for dir in "${FOLDERS[@]}"; do
    ours "$dir" || continue
    say "Installed, version $(version_of "$dir"): $dir"
    if ours "$ROOT"; then
      if same_files "$ROOT" "$dir"; then say 'It matches this setup.'; else say 'It differs from this setup.'; fi
    fi
  done
}

remove() {
  local left='' gone='' file
  for dir in "${FOLDERS[@]}"; do
    [ -e "$dir" ] || [ -L "$dir" ] || continue
    if [ -L "$dir" ]; then say "This folder is a link, so it was not deleted: $dir"; left=yes
    elif ! made_here "$dir"; then say "This folder does not hold YT Light's manifest, so it was not deleted: $dir"; left=yes
    else
      # The manifest and the list go last, so that a remove that stops halfway can be run again.
      own_files "$dir" | grep -vx 'manifest\.json' >"$WORK/old" || true
      rm -rf "$dir"/.yt-light-new*
      printf '%s\n' manifest.json .DS_Store icons/.DS_Store _locales/.DS_Store "$LIST" >>"$WORK/old"
      while IFS= read -r file; do rm -f "$dir/$file" || { left=yes; continue 2; }; done <"$WORK/old"
      # Folders go only when they are empty.
      for file in icons _locales; do
        if [ -d "$dir/$file" ]; then find "$dir/$file" -depth -type d -exec rmdir {} \; 2>/dev/null || true; fi
      done
      if rmdir "$dir" 2>/dev/null; then say "Removed: $dir"
      else say "Removed. Files that are not part of YT Light were left in: $dir"; fi
      gone=yes
    fi
  done
  if [ -n "$gone" ]; then say 'Now click Remove on YT Light in the extensions page of your browser.'
  elif [ -z "$left" ]; then say 'YT Light is not installed. Nothing to remove.'; fi
  [ -z "$left" ] || exit 1
}

case "$OPTION" in
  --status) status; exit 0 ;;
  --remove) remove; exit 0 ;;
esac

# Without a terminal nobody can answer, so a first install asks nothing and a second run changes nothing.
if [ -z "$OPTION" ] && [ ! -t 0 ]; then
  [ -z "$INSTALLED" ] || fail 'YT Light is already installed, and there is no terminal to ask in. Use --install to update or --remove.'
  OPTION=--install
fi

if [ -z "$OPTION" ]; then
  printf '\n  YT Light setup\n\n'
  if [ -n "$INSTALLED" ]; then
    say 'It is already installed.'; say '  1  Update or repair'; say '  2  Remove'
    printf '  Choose 1 or 2: '; read -r pick || pick=
    case "$pick" in
      1) printf '\n' ;;
      2) remove; exit 0 ;;
      *) exit 0 ;;
    esac
  fi
fi

# ---------- browsers ----------

COUNT=0
# Name, extensions page, folder, and the ID that a Mac uses for the app.
add() { NAMES[COUNT]=$1; PAGES[COUNT]=$2; DIRS[COUNT]=$3; IDS[COUNT]=${4:-}; COUNT=$((COUNT + 1)); }

mac_app() {
  if [ -d "/Applications/$1.app" ] || [ -d "$HOME/Applications/$1.app" ]; then add "$1" "$2" "$NORMAL" "$3"; fi
}

# A normal package. Ubuntu's chromium-browser package is only a script that starts the Snap, so
# commands that lead to a Snap are skipped here and found as a Snap below.
package() {
  local name=$1 page=$2 command path
  shift 2
  for command in "$@"; do
    path=$(command -v "$command") || continue
    case "$path:$(readlink -f "$path" || true)" in */snap/bin/*|*/bin/snap) continue ;; esac
    if head -c 4096 "$path" | grep -aq '/snap/bin/'; then continue; fi
    add "$name" "$page" "$NORMAL"
    return 0
  done
}
snap_app()    { if grep -q "^$3 " "$WORK/snaps"; then add "$1 (Snap)" "$2" "$(snap_folder "$3")"; fi; }
flatpak_app() { if grep -qx "$3" "$WORK/flatpaks"; then add "$1 (Flatpak)" "$2" "$(flatpak_folder "$3")"; fi; }

if [ "$SYSTEM" = mac ]; then
  mac_app 'Brave Browser'  brave://extensions   com.brave.Browser
  mac_app 'Brave Browser Beta' brave://extensions com.brave.Browser.beta
  mac_app 'Brave Browser Nightly' brave://extensions com.brave.Browser.nightly
  mac_app 'Google Chrome'  chrome://extensions  com.google.Chrome
  mac_app 'Microsoft Edge' edge://extensions    com.microsoft.edgemac
  mac_app Chromium         chrome://extensions  org.chromium.Chromium
  mac_app Vivaldi          vivaldi://extensions com.vivaldi.Vivaldi
  mac_app Opera            opera://extensions   com.operasoftware.Opera
  mac_app 'Opera GX'       opera://extensions   com.operasoftware.OperaGX
  mac_app Arc              arc://extensions     company.thebrowser.Browser
else
  package Brave    brave://extensions   brave-browser brave-browser-stable brave
  package 'Brave Beta' brave://extensions brave-browser-beta
  package 'Brave Nightly' brave://extensions brave-browser-nightly
  package Chrome   chrome://extensions  google-chrome-stable google-chrome
  package Edge     edge://extensions    microsoft-edge-stable microsoft-edge
  package Chromium chrome://extensions  chromium chromium-browser
  package Vivaldi  vivaldi://extensions vivaldi-stable vivaldi
  package Opera    opera://extensions   opera-stable opera
  package 'Opera GX' opera://extensions opera-gx-stable opera-gx
  : >"$WORK/snaps"; : >"$WORK/flatpaks"
  if command -v snap >/dev/null && limited 15 snap list; then cp "$WORK/out" "$WORK/snaps"; fi
  if command -v flatpak >/dev/null && limited 15 flatpak list --app --columns=application; then cp "$WORK/out" "$WORK/flatpaks"; fi
  snap_app Brave    brave://extensions   brave
  snap_app Chromium chrome://extensions  chromium
  snap_app Vivaldi  vivaldi://extensions vivaldi
  snap_app Opera    opera://extensions   opera
  snap_app 'Opera GX' opera://extensions opera-gx
  flatpak_app Brave    brave://extensions   com.brave.Browser
  flatpak_app Chrome   chrome://extensions  com.google.Chrome
  flatpak_app Edge     edge://extensions    com.microsoft.Edge
  flatpak_app Chromium chrome://extensions  org.chromium.Chromium
  flatpak_app Vivaldi  vivaldi://extensions com.vivaldi.Vivaldi
  flatpak_app Opera    opera://extensions   com.opera.Opera
  flatpak_app 'Opera GX' opera://extensions com.opera.opera-gx
fi
if [ "$COUNT" = 0 ]; then
  say 'No known browser was found. Other Chromium browsers may work. Firefox needs yt-light-firefox.zip instead.'
  add 'your browser' chrome://extensions "$NORMAL"
  [ -n "$OPTION" ] || printf '\n'
fi

# ---------- Mac permissions ----------

# macOS gives permissions to the app this runs in, not to this file.
case "${TERM_PROGRAM:-}" in
  Apple_Terminal) APP=Terminal ;;
  iTerm.app) APP=iTerm ;;
  *) APP='your terminal app' ;;
esac
SETTINGS='x-apple.systempreferences:com.apple.preference.security'

PLACE=
if [ "$SYSTEM" = mac ]; then
  # Links are followed, and upper or lower case is ignored, as a Mac disk normally does.
  here=$(cd "$ROOT" 2>/dev/null && pwd -P) || here=$ROOT
  home=$(cd "$HOME" && pwd -P) || home=$HOME
  shopt -s nocasematch
  case "$here/" in
    "$home"/Desktop/*) PLACE='your Desktop folder' ;;
    "$home"/Documents/*) PLACE='your Documents folder' ;;
    "$home"/Downloads/*) PLACE='your Downloads folder' ;;
    "$home/Library/Mobile Documents"/*) PLACE='iCloud Drive' ;;
    "$home/Library/CloudStorage"/*) PLACE='a cloud storage folder' ;;
    /Volumes/*) PLACE='an external or network drive' ;;
  esac
  shopt -u nocasematch
fi

if [ "$SYSTEM" = mac ] && [ -z "$OPTION" ]; then
  say 'What this needs from your Mac:'
  if [ -n "$PLACE" ]; then
    say "  - Files and Folders: this copy of YT Light is in $PLACE, which macOS protects."
    say "    It lets $APP read the files here, to copy them. If macOS asks, allow it."
  fi
  if [ -n "${IDS[0]}" ]; then
    say "  - Automation, optional: it lets $APP open the extensions page in your browser."
    say '    Without it you type the address yourself.'
  elif [ -z "$PLACE" ]; then
    say '  - No permissions.'
  fi
  say 'YT Light itself needs no Mac permission, and this setup needs no password.'
  printf '\n'
fi

# Reads the folder the way the copy will. On a Mac this is the test for Files and Folders.
# macOS needs the same permission to start this file, so it is usually there already. It can be
# missing when you drag setup.sh into the terminal, because that allows this one file only.
# macOS answers "Operation not permitted" when its privacy settings refuse. A file that belongs
# to somebody else gives "Permission denied", and the settings page would not help there.
# shellcheck disable=SC2016 # The inner shell expands $1.
can_read() { LC_ALL=C limited 120 sh -c 'ls "$1/" "$1/icons/" && cat "$1/manifest.json"' sh "$ROOT"; }
tried=
while :; do
  code=0; can_read || code=$?
  [ "$code" != 0 ] || break
  if [ "$code" = 124 ]; then fail 'Reading the files here took more than 2 minutes. If macOS shows a question, answer it and run this again.'; fi
  if [ "$SYSTEM" = mac ] && grep -q 'Operation not permitted' "$WORK/err"; then
    if [ -n "$OPTION" ] || [ -n "$tried" ]; then
      fail "macOS does not let $APP read this folder. Allow it in System Settings, Privacy & Security, Files & Folders. Then quit $APP, open it and run this again."
    fi
    say "macOS does not let $APP read this folder. In the settings page that opens, turn on the folder under $APP."
    open "$SETTINGS?Privacy_FilesAndFolders" || true
    printf '  Press Enter to test it again: '; read -r pick || true
    tried=yes
    continue
  fi
  break
done
if [ "$code" != 0 ]; then sed 's/^/  /' "$WORK/err" >&2; fi
ours "$ROOT" || fail 'The extension files were not found next to this setup. Download all of YT Light, extract it, and run setup/setup.sh from there.'

# ---------- files ----------

# All files are first copied to a folder beside the old ones, and then renamed into their places. So a full disk or a stop while
# they are copied leaves the old version as it was. Each run has a folder of its own, because 2 can run at once.
copy_to() {
  local dir=$1 file
  if [ -e "$dir" ] && ! made_here "$dir" && [ -n "$(ls -A "$dir")" ]; then
    fail "This folder holds other files, so nothing was changed there. Move them away and run this again: $dir"
  fi
  extension_files "$ROOT" >"$WORK/new"
  # The new names join the list before the first file is copied, and the old ones leave it at the end.
  { mkdir -p "$dir" && cat "$WORK/new" >>"$dir/$LIST" && NEW=$(mktemp -d "$dir/.yt-light-new.XXXXXX"); } || fail "This folder cannot be written to: $dir"
  while IFS= read -r file; do
    { mkdir -p "$(dirname "$NEW/$file")" && cp "$ROOT/$file" "$NEW/$file"; } || fail "$file could not be copied, so nothing was changed. See the message above."
  done <"$WORK/new"
  while IFS= read -r file; do
    { mkdir -p "$(dirname "$dir/$file")" && mv -f "$NEW/$file" "$dir/$file"; } || fail "$file could not be replaced. See the message above."
  done <"$WORK/new"
  rm -rf "$NEW"
  NEW=
  # What a run left here that was stopped by force.
  find "$dir" -maxdepth 1 -name '.yt-light-new*' -mmin +60 -exec rm -rf {} +
  # Files that this version no longer has. The browser refuses an extension with an empty folder for a language.
  own_files "$dir" >"$WORK/old"
  while IFS= read -r file; do
    if ! grep -Fqx -e "$file" "$WORK/new"; then rm -f "$dir/$file"; rmdir "$(dirname "$dir/$file")" 2>/dev/null || true; fi
  done <"$WORK/old"
  cp "$WORK/new" "$dir/$LIST"
}

if [ -n "$PLACE" ] && [ -z "$OPTION" ]; then say 'Files and Folders: tested, it works.'; fi
[ -n "$OPTION" ] || say 'Copying the extension'
n=0
while [ "$n" -lt "$COUNT" ]; do
  UPDATED[n]=
  if ours "${DIRS[n]}"; then UPDATED[n]=yes; fi
  n=$((n + 1))
done
# Folders of browsers that are here now, and folders from an earlier run.
for dir in "${FOLDERS[@]}"; do
  wanted=
  if ours "$dir"; then wanted=yes; fi
  for used in "${DIRS[@]}"; do if [ "$used" = "$dir" ]; then wanted=yes; fi; done
  [ -n "$wanted" ] || continue
  copy_to "$dir"
  if [ -n "$OPTION" ]; then say "Installed: $dir"; fi
done
if [ -n "$OPTION" ]; then exit 0; fi

# ---------- add it to the browser ----------

pick=1
if [ "$COUNT" -gt 1 ]; then
  printf '\n'
  say 'Which browser do you want to finish in now?'
  n=0
  while [ "$n" -lt "$COUNT" ]; do say "  $((n + 1))  ${NAMES[n]}"; n=$((n + 1)); done
  while :; do
    printf '  Number: '; read -r pick || pick=1
    case "$pick" in [1-9]) if [ "$pick" -le "$COUNT" ]; then break; fi ;; 1[0-9]) if [ "$pick" -le "$COUNT" ]; then break; fi ;; esac
  done
fi
n=$((pick - 1))
NAME=${NAMES[n]} PAGE=${PAGES[n]} DIR=${DIRS[n]} ID=${IDS[n]}

copy_path() {
  printf '%s' "$DIR" >"$WORK/path"
  if [ "$SYSTEM" = mac ]; then INPUT="$WORK/path" limited 5 env LC_ALL=en_US.UTF-8 pbcopy
  elif [ -n "${WAYLAND_DISPLAY:-}" ] && command -v wl-copy >/dev/null; then INPUT="$WORK/path" limited 5 wl-copy
  elif [ -n "${DISPLAY:-}" ] && command -v xclip >/dev/null; then INPUT="$WORK/path" limited 5 xclip -selection clipboard
  elif [ -n "${DISPLAY:-}" ] && command -v xsel >/dev/null; then INPUT="$WORK/path" limited 5 xsel --clipboard --input
  else return 1; fi
}

# Browsers do not open their extensions page from a command line, on any system. On a Mac,
# AppleScript can open it, and that is what the Automation permission is for.
ask_browser() {
  limited 60 osascript -e "tell application id \"$ID\"
    activate
    if (count windows) is 0 then
      make new window
      set URL of active tab of window 1 to \"chrome://extensions/\"
    else
      tell window 1 to make new tab with properties {URL:\"chrome://extensions/\"}
    end if
  end tell"
}

# osascript waits for as long as the macOS question stays open, so ask_browser has a time limit.
# Error -1743 means that the answer was no, now or earlier. macOS does not ask a second time.
open_page() {
  local code=0 reply
  [ -n "$ID" ] || return 1
  printf '\n'
  say "Opening the extensions page in $NAME. If macOS asks whether $APP may control it, allow it."
  ask_browser || code=$?
  if [ "$code" != 0 ] && grep -q -e '-1743' "$WORK/err"; then
    say "macOS blocks this. In the settings page that opens, turn on $NAME under $APP."
    open "$SETTINGS?Privacy_Automation" || true
    printf '  Press Enter to test it again, or type s to skip it: '; read -r reply || reply=s
    case "$reply" in s|S) return 1 ;; esac
    code=0; ask_browser || code=$?
    if [ "$code" != 0 ] && grep -q -e '-1743' "$WORK/err"; then say 'It is still blocked. You can go on without it.'; return 1; fi
  fi
  if [ "$code" = 124 ]; then say 'There was no answer after 60 seconds. You can go on without it.'
  elif [ "$code" != 0 ]; then say "The page did not open: $(head -n 1 "$WORK/err")"
  else say 'Automation: tested, it works. The page is open.'; fi
  return "$code"
}

COPIED=; if copy_path; then COPIED=yes; fi
OPENED=; if open_page; then OPENED=yes; fi
if [ "$SYSTEM" = mac ]; then KEYS='Command+Shift+G'; else KEYS='Ctrl+L'; fi

printf '\n'
say 'YT Light is in this folder. Keep it there:'
say "  $DIR"
if [ -n "$COPIED" ]; then say 'The folder path is on your clipboard.'; fi
printf '\n'
if [ -n "${UPDATED[n]}" ]; then say 'If the settings page of YT Light shows the new version, you are done.'; printf '\n'; fi
if [ -z "$OPENED" ]; then say "Type this in the address bar of $NAME:"; say "  $PAGE"; fi
if [ -n "${UPDATED[n]}" ]; then
  say 'Click the reload arrow on YT Light and reload your YouTube tabs.'
  if [ "$COUNT" -gt 1 ]; then say 'Do the same in every other browser that has YT Light.'; fi
  printf '\n'
  say 'If YT Light is not in the list, add it:'
else
  say 'Then, one time only:'
fi
say '  1  Turn on Developer mode.'
say '  2  Click Load unpacked.'
say "  3  Press $KEYS, paste the folder path, press Enter, then choose the folder."
if [ -z "${UPDATED[n]}" ]; then
  say 'Reload the YouTube tabs that are already open.'
  if [ "$COUNT" -gt 1 ]; then say 'To add it to another browser, run this again and choose that browser.'; fi
fi
