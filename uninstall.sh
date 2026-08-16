#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo ""
echo "██╗  ██╗███████╗██╗     ███████╗██╗  ██╗"
echo "██║ ██╔╝██╔════╝██║     ██╔════╝╚██╗██╔╝"
echo "█████╔╝ █████╗  ██║     █████╗   ╚███╔╝ "
echo "██╔═██╗ ██╔══╝  ██║     ██╔══╝  ██╔██╗ "
echo "██║  ██╗███████╗███████╗███████╗██╔╝ ██╗"
echo "╚═╝  ╚═╝╚══════╝╚══════╝╚══════╝╚═╝  ╚═╝"
echo "        Kelex Uninstaller"
echo ""

confirm() {
  # confirm <prompt> — returns 0 on yes, 1 on no (default: no)
  local reply
  read -r -p "$1 [y/N] " reply
  [[ "$reply" =~ ^[Yy]([Ee][Ss])?$ ]]
}

echo "🛑 1/5 Stopping Kelex backend server..."
PID_FILE="$SCRIPT_DIR/backend/.kelex-backend.pid"
if [[ -f "$PID_FILE" ]]; then
  PID="$(cat "$PID_FILE")"
  if [[ -n "$PID" ]] && kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    echo "   Stopped backend (PID $PID)"
  fi
  rm -f "$PID_FILE"
fi
# Fall back: stop anything still listening on the default port
if command -v lsof >/dev/null 2>&1; then
  PIDS="$(lsof -t -iTCP:3001 -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$PIDS" ]]; then
    kill $PIDS 2>/dev/null || true
    echo "   Stopped process(es) on port 3001: $PIDS"
  fi
fi

echo "🔗 2/5 Removing global CLI links..."
rm -f "$HOME/.local/bin/kelex" "$HOME/.local/bin/kelexd-cli" "$HOME/.local/bin/kelex-cli"
npm unlink -g 2>/dev/null || true
echo "   Removed kelex, kelexd-cli, kelex-cli links"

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
DOWNLOAD_DIR="${DOWNLOAD_DIR:-$HOME/kelex-downloads}"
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
echo "✅ Kelex uninstalled. To finish, delete this folder:"
echo "   rm -rf \"$SCRIPT_DIR\""
echo ""
