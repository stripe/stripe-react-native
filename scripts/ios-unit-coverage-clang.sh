#!/bin/bash
# Debug unit builds of the Stripe pods use this as CC. Sources whose only
# executable code is a React macro get a kept anchor so the coverage map
# names the .m file, then the real clang runs.
set -euo pipefail

src=""
src_index=-1
for ((i = 1; i <= $#; i++)); do
  if [[ ${!i} == -c ]]; then
    next=$((i + 1))
    if ((next <= $#)); then
      src=${!next}
      src_index=$next
    fi
  fi
done

case "$src" in
  */ios/PaymentMethodMessagingElementHandler.m | */ios/ConnectAccountOnboarding/ConnectAccountOnboardingViewManager.m)
    ;;
  *)
    exec env -u CC -u SWIFT_EXEC xcrun clang "$@"
    ;;
esac

args=("$@")
dir=$(mktemp -d "${TMPDIR:-/tmp}/stripe-rn-cov.XXXXXX")
dir=$(cd "$dir" && pwd)
base=$(basename "$src")
cp "$src" "$dir/$base"
printf '\n__attribute__((used)) static void stripe_rn_coverage_anchor(void) {}\n' >>"$dir/$base"
args[$((src_index - 1))]="$dir/$base"
args=("-fcoverage-prefix-map=${dir}=$(dirname "$src")" "${args[@]}")
exec env -u CC -u SWIFT_EXEC xcrun clang "${args[@]}"
