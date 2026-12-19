#!/bin/bash
# The core podspec rejects a new-architecture opt-out.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
pod_log=$(mktemp)
set +e
RCT_NEW_ARCH_ENABLED=0 ruby -e '
  begin
    load ARGV[0]
  rescue RuntimeError => e
    if e.message.include?("stripe-react-native-core requires the React Native new architecture")
      exit 0
    end
    warn e.message
    exit 1
  end
  warn "podspec loaded with RCT_NEW_ARCH_ENABLED=0"
  exit 1
' "$root/packages/core/stripe-react-native-core.podspec" >"$pod_log" 2>&1
pod_status=$?
set -e
if [ "$pod_status" -ne 0 ]; then
  echo "core podspec did not reject RCT_NEW_ARCH_ENABLED=0" >&2
  cat "$pod_log" >&2
  exit 1
fi
rm -f "$pod_log"
