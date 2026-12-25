#!/bin/bash
# Try a FLUX release build on this Mac without touching your own FLUX: its queue, settings,
# logins, downloads, engine and WebKit data stay as they are.
#
#   scripts/release-tools/try-isolated.sh start <FLUX-….dmg | FLUX Desktop.app>
#   scripts/release-tools/try-isolated.sh stop      quit the copy (its engine stops with it)
#   scripts/release-tools/try-isolated.sh clean     quit it and delete everything it made
#
# How it stays apart from your FLUX:
# - It runs a copy of the app, re-identified as com.flux.trytest and named "FLUX Try". macOS keys
#   WebKit storage, caches, saved window state and preferences to the identifier, so those go to
#   com.flux.trytest folders; `clean` deletes them. The binaries are the release's, unchanged; the
#   copy is re-signed ad hoc because its Info.plist changed.
# - HOME and DOWNLOAD_DIR point into ~/flux-try (FLUX_TRY_DIR), so the engine's queue, token,
#   logins and downloads live there. FLUX_ISOLATED=1 makes the engine refuse to start if a folder
#   it would use holds real FLUX data.
# - The engine listens on port 3321 (FLUX_TRY_PORT), not your FLUX's 3001 or 3002.
set -euo pipefail

ID=com.flux.trytest
NAME="FLUX Try"
BASE="${FLUX_TRY_DIR:-$HOME/flux-try}"
PORT="${FLUX_TRY_PORT:-3321}"
APP="$BASE/$NAME.app"
case "$PORT" in 3000 | 3001 | 3002) echo "Use a port other than 3000–3002: those are your own FLUX's." >&2; exit 2 ;; esac
case "$BASE" in "$HOME" | "$HOME/" | "$HOME/kelex-downloads"* | "$HOME/flux-downloads"* | "$HOME/.kelex"* | "$HOME/.flux"*)
  echo "FLUX_TRY_DIR must be a folder of its own, not $BASE." >&2; exit 2 ;;
esac

T_DIR=$(getconf DARWIN_USER_TEMP_DIR)
C_DIR=$(getconf DARWIN_USER_CACHE_DIR)
LIBRARY=(
  "$HOME/Library/WebKit/$ID"
  "$HOME/Library/Caches/$ID"
  "$HOME/Library/HTTPStorages/$ID"
  "$HOME/Library/HTTPStorages/$ID.binarycookies"
  "$HOME/Library/Saved Application State/$ID.savedState"
  "$HOME/Library/Preferences/$ID.plist"
  "${T_DIR%/}/$ID"
  "${C_DIR%/}/$ID"
)

running() { pgrep -f "$APP/Contents/MacOS/flux-desktop" >/dev/null 2>&1; }

stop() {
  if running; then
    # An Apple Event to the copy only (by its identifier): it quits as with ⌘Q.
    osascript -e "tell application id \"$ID\" to quit" >/dev/null 2>&1 || true
    for _ in $(seq 1 40); do running || break; sleep 0.25; done
  fi
  if running; then echo "FLUX Try is still running; quit it from its menu." >&2; return 1; fi
  if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Something still listens on port $PORT." >&2; return 1
  fi
  echo "FLUX Try is not running, and nothing listens on port $PORT."
}

case "${1:-}" in
start)
  source="${2:-}"
  [ -n "$source" ] && [ -e "$source" ] || { echo "Give the release's .dmg or its FLUX Desktop.app." >&2; exit 2; }
  running && { echo "FLUX Try is already running. Use: $0 stop" >&2; exit 1; }
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 && { echo "Port $PORT is in use; set FLUX_TRY_PORT." >&2; exit 1; }
  for path in "${LIBRARY[@]}"; do
    [ -e "$path" ] && { echo "Left from an earlier try: $path. Run: $0 clean" >&2; exit 1; }
  done
  mkdir -p "$BASE/home" "$BASE/downloads"
  rm -rf "$APP"
  if [[ "$source" == *.dmg ]]; then
    mount=$(mktemp -d)
    hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$mount" "$source" >/dev/null
    trap 'hdiutil detach "$mount" -force >/dev/null 2>&1 || true; rmdir "$mount" 2>/dev/null || true' EXIT
    ditto "$mount/FLUX Desktop.app" "$APP"
  else
    ditto "$source" "$APP"
  fi
  plist="$APP/Contents/Info.plist"
  echo "Release build: $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist") $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")"
  /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $ID" -c "Set :CFBundleName $NAME" "$plist"
  /usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName $NAME" "$plist" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string $NAME" "$plist"
  xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
  codesign --force --deep --sign - --preserve-metadata=entitlements,flags "$APP" 2>/dev/null
  codesign --verify --deep --strict "$APP"
  open -n ${FLUX_TRY_BACKGROUND:+-g} "$APP" --env HOME="$BASE/home" --env DOWNLOAD_DIR="$BASE/downloads" \
    --env FLUX_ISOLATED=1 --env PORT="$PORT" --env FLUX_PORT="$PORT"
  for _ in $(seq 1 120); do
    curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break
    sleep 0.25
  done
  health=$(curl -fsS "http://127.0.0.1:$PORT/health" 2>/dev/null || true)
  [ -n "$health" ] || { echo "The engine did not answer on port $PORT. Its log: $BASE/home/Library/Logs/" >&2; exit 1; }
  echo "Engine: $health"
  log=$(find "$BASE/home/Library/Logs" -name engine.log 2>/dev/null | head -1)
  [ -n "$log" ] && grep -h '"Data folders"' "$log" | tail -1 | sed 's/^/Folders: /'
  echo "FLUX Try is running from $APP, with its data in $BASE."
  echo "When you are done: $0 clean"
  ;;
stop)
  stop
  ;;
clean)
  stop
  for path in "${LIBRARY[@]}"; do [ -e "$path" ] && rm -rf "$path" && echo "removed $path"; done
  rm -rf "$BASE" && echo "removed $BASE"
  ;;
*)
  sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
  ;;
esac
