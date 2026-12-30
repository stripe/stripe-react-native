#!/bin/bash
# Fails unless the umbrella script and the core and payments Android builds
# reject a new-architecture opt-out.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
gradlew="$root/example/android/gradlew"
require_msg="stripe-react-native requires the React Native new architecture"
core_msg="stripe-react-native-core requires the React Native new architecture"
payments_msg="stripe-react-native-payments requires the React Native new architecture"

run_off() {
  local project=$1
  local expected=$2
  local log
  log=$(mktemp)
  set +e
  "$gradlew" -p "$here/$project" -PstripeRepoRoot="$root" -PnewArchEnabled=false help >"$log" 2>&1
  local status=$?
  set -e
  if [ "$status" -eq 0 ]; then
    echo "$project accepted newArchEnabled=false" >&2
    cat "$log" >&2
    exit 1
  fi
  if ! grep -q "$expected" "$log"; then
    echo "$project failed without the new-architecture message" >&2
    cat "$log" >&2
    exit 1
  fi
  rm -f "$log"
}

run_on() {
  local project=$1
  local forbidden=$2
  local log
  log=$(mktemp)
  set +e
  "$gradlew" -p "$here/$project" -PstripeRepoRoot="$root" -PnewArchEnabled=true help >"$log" 2>&1
  set -e
  if grep -q "$forbidden" "$log"; then
    echo "$project rejected newArchEnabled=true" >&2
    cat "$log" >&2
    exit 1
  fi
  rm -f "$log"
}

run_off requireOff "$require_msg"
run_on requireOff "$require_msg"
run_off coreOff "$core_msg"
run_on coreOff "$core_msg"
run_off paymentsOff "$payments_msg"
run_on paymentsOff "$payments_msg"
