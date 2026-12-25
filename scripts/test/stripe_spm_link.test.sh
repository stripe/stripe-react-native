#!/bin/bash
# Records the argv stripe_spm_link.sh forwards to clang.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
link="$root/packages/core/stripe_spm_link.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

toolchain="$work/toolchain"
mkdir -p "$toolchain/usr/bin"
cat > "$toolchain/usr/bin/clang++" << 'EOF'
#!/bin/bash
printf '%s\n' "$@" > "$CLANG_LOG"
for arg in "$@"; do
  if [[ -f "$arg" ]]; then
    cp "$arg" "$CLANG_LOG.filelist"
  fi
done
EOF
chmod 755 "$toolchain/usr/bin/clang++"

export DT_TOOLCHAIN_DIR="$toolchain"
export CLANG_LOG="$work/clang-args"

printf '%s\n' \
  "/tmp/StripePayments.o" \
  "/tmp/StripeCore.o" \
  "/tmp/Stripe3DS2.o" \
  "/tmp/Keep.o" > "$work/inputs"

"$link" -filelist "$work/inputs" "$work/StripePayments_-demo_PackageProduct"
grep -q -- '-reexport_library' "$CLANG_LOG"
grep -q -- "$work/StripePayments_-demo_PackageProduct" "$CLANG_LOG"
filtered=$(grep -v '^-' "$CLANG_LOG" | head -1)
if [[ -e "$filtered" ]]; then
  echo "link left the filtered file list behind: $filtered" >&2
  exit 1
fi
grep -q '/tmp/Keep.o' "$CLANG_LOG.filelist"
if grep -q -E '/tmp/Stripe(Payments|Core|3DS2)\.o' "$CLANG_LOG.filelist"; then
  echo "product link kept a Stripe object" >&2
  exit 1
fi

: > "$CLANG_LOG"
"$link" -o "$work/out" "$work/libFoo.a"
got=$(cat "$CLANG_LOG")
expected=$(printf '%s\n' -o "$work/out" "$work/libFoo.a")
if [ "$got" != "$expected" ]; then
  echo "product-absent link was rewritten" >&2
  printf 'got:\n%s\nexpected:\n%s\n' "$got" "$expected" >&2
  exit 1
fi
