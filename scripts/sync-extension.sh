#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
rm -rf "${ROOT_DIR}/extension/app"
mkdir -p "${ROOT_DIR}/extension/app"
cp -R "${ROOT_DIR}/web/styles" "${ROOT_DIR}/extension/app/styles"
cp -R "${ROOT_DIR}/web/js" "${ROOT_DIR}/extension/app/js"
if [ -d "${ROOT_DIR}/web/fonts" ]; then
  cp -R "${ROOT_DIR}/web/fonts" "${ROOT_DIR}/extension/app/fonts"
fi
echo "Synced web frontend (styles, js, fonts) into extension/app/"
