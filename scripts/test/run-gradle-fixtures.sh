#!/bin/bash
# Android fixtures for the new-architecture guard and the minSdk floor.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
bash "$here/newArchGuard/check.sh"
"$root/example/android/gradlew" -p "$here/stripeMinSdkFloor" -PstripeRepoRoot="$root" checkFloor

app_log=$(mktemp)
set +e
"$root/example/android/gradlew" -p "$here/stripeMinSdkApp" -PstripeRepoRoot="$root" :app:processDebugMainManifest >"$app_log" 2>&1
app_status=$?
set -e
if [ "$app_status" -eq 0 ]; then
  echo "minSdk 23 app merged against the Stripe minSdk floor" >&2
  cat "$app_log" >&2
  exit 1
fi
if ! grep -q -E 'minSdkVersion 23 cannot be smaller than version 24|uses-sdk:minSdkVersion 23' "$app_log"; then
  echo "minSdk 23 app failed without a manifest merger minSdk error" >&2
  cat "$app_log" >&2
  exit 1
fi
rm -f "$app_log"
