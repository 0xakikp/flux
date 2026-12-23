#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo ""
echo "  ███████╗██╗     ██╗   ██╗██╗  ██╗"
echo "  ██╔════╝██║     ██║   ██║╚██╗██╔╝"
echo "  █████╗  ██║     ██║   ██║ ╚███╔╝"
echo "  ██╔══╝  ██║     ██║   ██║ ██╔██╗"
echo "  ██║     ███████╗╚██████╔╝██╔╝ ██╗"
echo "  ╚═╝     ╚══════╝ ╚═════╝ ╚═╝  ╚═╝"
echo "  Uninstaller"
echo ""

confirm() {
  # confirm <prompt> — returns 0 on yes, 1 on no (default: no)
  local reply
  read -r -p "$1 [y/N] " reply
  [[ "$reply" =~ ^[Yy]([Ee][Ss])?$ ]]
}

echo "🛑 1/5 Stopping FLUX Engine..."
# .kelex-backend.pid was written before the FLUX rename.
for PID_FILE in "$SCRIPT_DIR/backend/.flux-backend.pid" "$SCRIPT_DIR/backend/.kelex-backend.pid"; do
  if [[ -f "$PID_FILE" ]]; then
    PID="$(cat "$PID_FILE")"
    if [[ -n "$PID" ]] && kill -0 "$PID" 2>/dev/null; then
      kill "$PID" 2>/dev/null || true
      echo "   Stopped the engine (PID $PID)"
    fi
    rm -f "$PID_FILE"
  fi
done
# Fall back to whatever listens on the default port, but only if it identifies as the FLUX Engine:
# port 3001 is a common development port and may belong to something else.
if command -v lsof >/dev/null 2>&1 && curl -s --max-time 2 http://127.0.0.1:3001/health | grep -Eq '"service":"(flux|kelex)"'; then
  PIDS="$(lsof -t -iTCP:3001 -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$PIDS" ]]; then
    kill $PIDS 2>/dev/null || true
    echo "   Stopped the FLUX Engine on port 3001: $PIDS"
  fi
fi

echo "🔗 2/5 Removing global CLI links..."
CLI="$SCRIPT_DIR/backend/dist/cli/index.js"
for name in flx fluxctrl flux kelex kelexd-cli kelex-cli; do
  LINK="$HOME/.local/bin/$name"
  # Only remove links that point into this folder; another tool may own the name.
  if [[ -L "$LINK" && "$(readlink "$LINK")" == "$CLI" ]]; then
    rm -f "$LINK"
    echo "   Removed $name"
  fi
done
npm unlink -g 2>/dev/null || true

echo "🌐 3/5 Browser extension..."
echo "   The extension is loaded 'unpacked' directly from this folder —"
echo "   remove it in your browser at chrome://extensions (or brave://extensions)."
echo "   It stops working on its own once this folder is deleted."

echo "🍺 4/5 System dependencies (yt-dlp, aria2, ffmpeg)..."
if command -v brew >/dev/null 2>&1; then
  if confirm "   Uninstall yt-dlp, aria2, and ffmpeg via Homebrew?"; then
    brew uninstall yt-dlp aria2 ffmpeg || true
    echo "   Removed brew packages"
  else
    echo "   Kept brew packages"
  fi
else
  echo "   Homebrew not found — skipping (remove yt-dlp/aria2/ffmpeg manually if desired)"
fi

echo "📁 5/5 Downloaded files & state..."
# Same rule as the engine: FLUX_DOWNLOAD_DIR, DOWNLOAD_DIR, an existing ~/kelex-downloads, else ~/flux-downloads.
DOWNLOAD_DIR="${FLUX_DOWNLOAD_DIR:-${DOWNLOAD_DIR:-}}"
if [[ -z "$DOWNLOAD_DIR" ]]; then
  if [[ -d "$HOME/kelex-downloads" && ! -d "$HOME/flux-downloads" ]]; then
    DOWNLOAD_DIR="$HOME/kelex-downloads"
  else
    DOWNLOAD_DIR="$HOME/flux-downloads"
  fi
fi
if [[ -d "$DOWNLOAD_DIR" ]]; then
  if confirm "   Delete $DOWNLOAD_DIR (ALL downloaded files will be lost)?"; then
    rm -rf "$DOWNLOAD_DIR"
    echo "   Deleted $DOWNLOAD_DIR"
  else
    echo "   Kept $DOWNLOAD_DIR"
  fi
else
  echo "   No download directory found at $DOWNLOAD_DIR"
fi

echo ""
if confirm "🗑️  Delete build artifacts and node_modules in this folder?"; then
  rm -rf node_modules backend/node_modules frontend/node_modules backend/dist
  echo "   Removed node_modules and backend/dist"
fi

echo ""
echo "✅ FLUX uninstalled. To finish, delete this folder:"
echo "   rm -rf \"$SCRIPT_DIR\""
echo ""
