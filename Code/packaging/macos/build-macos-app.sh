#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
DIST_DIR="$REPO_ROOT/dist-packages"
APP_NAME="Genesis Research Lab.app"
APP_DIR="$DIST_DIR/$APP_NAME"
DMG_NAME="Genesis-Research-Lab-0.1.0-arm64.dmg"
DMG_PATH="$DIST_DIR/$DMG_NAME"

echo "=== Building Apple Silicon macOS Launcher & DMG Package ==="
rm -rf "$APP_DIR" "$DMG_PATH"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

# Generate crisp .icns from apps/web/src/app/icon.svg using sips/iconutil where possible
ICON_WORK="$DIST_DIR/.iconset_work"
rm -rf "$ICON_WORK"
mkdir -p "$ICON_WORK/Genesis.iconset"
if command -v qlmanage >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  qlmanage -t -s 512 -o "$ICON_WORK" "$REPO_ROOT/apps/web/src/app/icon.svg" >/dev/null 2>&1 || true
  if [[ -f "$ICON_WORK/icon.svg.png" ]]; then
    for sz in 16 32 64 128 256 512; do
      sips -z "$sz" "$sz" "$ICON_WORK/icon.svg.png" --out "$ICON_WORK/Genesis.iconset/icon_${sz}x${sz}.png" >/dev/null 2>&1 || true
    done
    cp "$ICON_WORK/icon.svg.png" "$ICON_WORK/Genesis.iconset/icon_256x256@2x.png" 2>/dev/null || true
    iconutil -c icns "$ICON_WORK/Genesis.iconset" -o "$APP_DIR/Contents/Resources/GenesisIcon.icns" >/dev/null 2>&1 || true
  fi
fi
rm -rf "$ICON_WORK"

cat >"$APP_DIR/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleExecutable</key>
  <string>genesis-launcher</string>
  <key>CFBundleIconFile</key>
  <string>GenesisIcon</string>
  <key>CFBundleIdentifier</key>
  <string>org.genesisresearch.desktop.launcher</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Genesis Research Lab</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>0.1.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSArchitecturePriority</key>
  <array>
    <string>arm64</string>
  </array>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
PLIST

# Bundle strictly safe launcher logic (no credentials, no .env, no user DBs)
cat >"$APP_DIR/Contents/MacOS/genesis-launcher" <<EOF
#!/usr/bin/env bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:\${PATH:-}"
DEFAULT_REPO="$REPO_ROOT"
LOG_DIR="\$HOME/Library/Logs/GenesisResearchLab"
mkdir -p "\$LOG_DIR"
LOG_FILE="\$LOG_DIR/launcher.log"

resolve_repo() {
  if [[ -n "\${GENESIS_REPO_PATH:-}" ]] && [[ -f "\$GENESIS_REPO_PATH/scripts/genesis-start.sh" ]]; then
    echo "\$GENESIS_REPO_PATH"
    return 0
  fi
  if [[ -f "\$DEFAULT_REPO/scripts/genesis-start.sh" ]]; then
    echo "\$DEFAULT_REPO"
    return 0
  fi
  return 1
}

REPO_PATH="\$(resolve_repo || true)"
if [[ -z "\$REPO_PATH" ]]; then
  osascript -e 'display alert "Genesis Research Lab" message "Workspace directory could not be located. Set GENESIS_REPO_PATH to your genesis-research-lab checkout." as critical' >/dev/null 2>&1 || true
  exit 1
fi

case "\${1:-}" in
  --stop)
    bash "\$REPO_PATH/scripts/genesis-stop.sh" >>"\$LOG_FILE" 2>&1
    exit 0
    ;;
  --health-only)
    bash "\$REPO_PATH/scripts/genesis-start.sh" --check-only >>"\$LOG_FILE" 2>&1
    exit 0
    ;;
esac

if ! bash "\$REPO_PATH/scripts/genesis-start.sh" --open >>"\$LOG_FILE" 2>&1; then
  osascript -e 'display alert "Genesis Startup Failed" message "Inspect ~/Library/Logs/GenesisResearchLab/launcher.log for details." as critical' >/dev/null 2>&1 || true
  exit 1
fi
EOF

chmod +x "$APP_DIR/Contents/MacOS/genesis-launcher"

# Stage clean DMG folder with /Applications alias & uninstall instructions
DMG_STAGE="$DIST_DIR/.dmg_stage"
rm -rf "$DMG_STAGE"
mkdir -p "$DMG_STAGE"
cp -R "$APP_DIR" "$DMG_STAGE/"
ln -s /Applications "$DMG_STAGE/Applications"
cat >"$DMG_STAGE/INSTALL_AND_UNINSTALL.txt" <<'NOTE'
GENESIS RESEARCH LAB — macOS Apple Silicon Launcher (v0.1.0)

1. Drag "Genesis Research Lab.app" into Applications (or launch directly).
2. Ensure Docker Desktop, Ollama (with required local models), and a configured local .env exist inside your genesis-research-lab checkout.
3. No credentials, API keys, or local user databases are bundled inside this .app or .dmg.
4. Logs are written to ~/Library/Logs/GenesisResearchLab/launcher.log.
5. Uninstall: Quit running services ("Genesis Research Lab" --stop or `npm run stop:lab`) and move Genesis Research Lab.app to Trash.

Note: This local distribution build is unsigned/unnotarized. Right-click -> Open on first run if macOS Gatekeeper prompts.
NOTE

hdiutil create -volname "Genesis Research Lab" -srcfolder "$DMG_STAGE" -ov -format UDZO "$DMG_PATH" >/dev/null
rm -rf "$DMG_STAGE"

echo "Built macOS .app: $APP_DIR"
echo "Built macOS .dmg: $DMG_PATH"
