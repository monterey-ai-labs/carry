#!/bin/bash
# Build Carry.app: vite build -> dist, then package Electron with dist as a resource. Output: release/Carry-darwin-arm64/Carry.app
set -e
cd "$(dirname "$0")/.."
npx vite build --logLevel warn
rm -rf release
npx electron-packager electron Carry --platform=darwin --arch=arm64 --out=release --overwrite \
  --extra-resource=dist --app-bundle-id=com.carry.golf --app-version=0.9.0 \
  ${ICON:+--icon=$ICON} --electron-version=$(node -p "require('electron/package.json').version") > /dev/null
du -sh release/Carry-darwin-arm64/Carry.app
