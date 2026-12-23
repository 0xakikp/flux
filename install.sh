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
echo "  Control the flow.  ·  Installer"
echo ""

echo "⚙️ 0/4 Installing Native System Dependencies (yt-dlp, aria2, ffmpeg)..."
if [[ "$OSTYPE" == "darwin"* ]]; then
  if command -v brew >/dev/null 2>&1; then
    brew install yt-dlp aria2 ffmpeg || true
  else
    echo "⚠️  Homebrew not found! Please install Homebrew or manually install: yt-dlp aria2 ffmpeg"
  fi
elif command -v apt-get >/dev/null 2>&1; then
  sudo apt-get update || true
  sudo apt-get install -y yt-dlp aria2 ffmpeg || true
else
  echo "⚠️  Unsupported package manager. Please manually install: yt-dlp aria2 ffmpeg"
fi
echo ""

echo "📦 1/4 Installing Node dependencies..."
npm install --quiet
cd backend && npm install --quiet && cd ..
cd frontend && npm install --quiet && cd ..
cd desktop && npm install --quiet && cd ..

echo "🔨 2/4 Building FLUX Engine and CLI..."
npm run build

echo "🔗 3/4 Linking the flx command (fluxctrl, kelex, kelex-cli and kelexd-cli also work)..."
CLI="$SCRIPT_DIR/backend/dist/cli/index.js"
mkdir -p "$HOME/.local/bin"
# Never shadow a command from another tool. A plain `flux` is not linked by default because Flux CD's
# `flux` manages Kubernetes clusters; set FLUX_LINK_FLUX=1 to add it when no other `flux` exists.
link() {
  local existing
  existing="$(command -v "$1" 2>/dev/null || true)"
  if [[ -z "$existing" || "$(readlink "$existing" 2>/dev/null)" == "$CLI" ]]; then
    ln -sf "$CLI" "$HOME/.local/bin/$1" || true
  else
    echo "   ⚠️  '$1' already belongs to $existing, so it was left alone."
  fi
}
for name in flx fluxctrl kelex kelexd-cli kelex-cli; do link "$name"; done
if [[ "${FLUX_LINK_FLUX:-0}" == "1" ]]; then link flux; fi
npm link || true

echo "🌐 4/4 Opening the browser with the FLUX Capture extension..."
node backend/dist/cli/index.js extension install

echo ""
echo "🖥️  Optional: build the desktop app with 'npm run app:build' (needs Rust + cargo)."
echo ""
echo "✅ FLUX is set up. Run 'flx' anywhere in your terminal."
echo ""
