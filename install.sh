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
node extension/generate-icons.js

echo "🔗 3/4 Linking the flux command (kelex, kelex-cli and kelexd-cli keep working)..."
CLI="$SCRIPT_DIR/backend/dist/cli/index.js"
mkdir -p "$HOME/.local/bin"
# Other tools ship a `flux` command too (for example the Flux CD CLI). Never shadow one.
EXISTING_FLUX="$(command -v flux 2>/dev/null || true)"
if [[ -z "$EXISTING_FLUX" || "$EXISTING_FLUX" == "$HOME/.local/bin/flux" && "$(readlink "$EXISTING_FLUX")" == "$CLI" ]]; then
  ln -sf "$CLI" "$HOME/.local/bin/flux" || true
  FLUX_COMMAND="flux"
else
  echo "   ⚠️  Another 'flux' command is installed at $EXISTING_FLUX, so it was left alone."
  echo "      Use 'kelex' for this app, or add an alias such as: alias fluxdl=\"$CLI\""
  FLUX_COMMAND="kelex"
fi
for name in kelex kelexd-cli kelex-cli; do
  ln -sf "$CLI" "$HOME/.local/bin/$name" || true
done
# npm link also publishes `flux` to npm's global bin folder, so skip it when another flux exists.
if [[ "$FLUX_COMMAND" == "flux" ]]; then
  npm link || true
fi

echo "🌐 4/4 Opening the browser with the FLUX Capture extension..."
node backend/dist/cli/index.js extension install

echo ""
echo "🖥️  Optional: build the desktop app with 'npm run app:build' (needs Rust + cargo)."
echo ""
echo "✅ FLUX is set up. Run '$FLUX_COMMAND' anywhere in your terminal."
echo ""
