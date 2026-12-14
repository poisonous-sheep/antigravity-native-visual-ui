#!/usr/bin/env bash
# bash install.sh --target auto|all|antigravity|codex|dsh [--enable | --disable | --uninstall]
set -euo pipefail
base='https://raw.githubusercontent.com/poisonous-sheep/antigravity-native-visual-ui/main'
if ! command -v node >/dev/null 2>&1; then
  echo 'Install Node.js 18+ before running this installer.' >&2
  exit 1
fi
script="${BASH_SOURCE[0]:-}"
if [[ -n "$script" && -f "$script" ]]; then
  here="$(cd -- "$(dirname -- "$script")" && pwd)"
  node "$here/scripts/install.mjs" "$@"
else
  source_code="$(curl -fsSL "$base/scripts/install.mjs")"
  [[ "$source_code" == *"Native Visual UI installer"* ]] || exit 1
  printf '%s\n' "$source_code" | node --input-type=module - "$@"
fi
