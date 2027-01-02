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
prev=""
for arg in "$@"; do
  if [[ "$prev" == "-filelist" && -f "$arg" ]]; then
    cp "$arg" "$CLANG_LOG.filelist"
  fi
  prev="$arg"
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

: > "$CLANG_LOG"
"$link" -filelist "$work/inputs" "$work/StripePayments.framework/StripePayments"
grep -q -- '-reexport_library' "$CLANG_LOG"
grep -q -- "$work/StripePayments.framework/StripePayments" "$CLANG_LOG"
grep -q '/tmp/Keep.o' "$CLANG_LOG.filelist"
if grep -q -E '/tmp/Stripe(Payments|Core|3DS2)\.o' "$CLANG_LOG.filelist"; then
  echo "StripePayments.framework link kept a Stripe object" >&2
  exit 1
fi

: > "$CLANG_LOG"
"$link" -filelist "$work/inputs" \
  "$work/StripePayments.framework/StripePayments" \
  "$work/StripeCore.framework/StripeCore" \
  "$work/Stripe3DS2.framework/Stripe3DS2"
grep -q -- "$work/StripeCore.framework/StripeCore" "$CLANG_LOG"
grep -q -- "$work/Stripe3DS2.framework/Stripe3DS2" "$CLANG_LOG"
reexport_count=$(grep -c -- '-reexport_library' "$CLANG_LOG" || true)
if [[ "$reexport_count" -lt 3 ]]; then
  echo "StripeCore and Stripe3DS2 were not re-exported with StripePayments" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi

mkdir -p "$work/PackageFrameworks/StripePayments_-demo_PackageProduct.framework"
: > "$work/PackageFrameworks/StripePayments_-demo_PackageProduct.framework/StripePayments_-demo_PackageProduct"
: > "$CLANG_LOG"
"$link" -F "$work/PackageFrameworks" -filelist "$work/inputs" \
  "$work/StripePayments.framework/StripePayments"
grep -q -- "$work/StripePayments.framework/StripePayments" "$CLANG_LOG"
if grep -q -- "$work/PackageFrameworks/StripePayments_-demo_PackageProduct.framework/StripePayments_-demo_PackageProduct" "$CLANG_LOG"; then
  echo "StripePayments.framework was rewritten to the PackageProduct image" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi

# Hashed StripePaymentSheet PackageProduct is the dynamic image. Do not fall
# back to StripePaymentSheet.o, which would compile a second copy.
mkdir -p "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework"
: > "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework/StripePaymentSheet_-demo_PackageProduct"
: > "$work/StripePaymentSheet.o"
: > "$CLANG_LOG"
"$link" -F "$work/PackageFrameworks" \
  -Wl,-reexport_framework,StripePaymentSheet \
  "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework/StripePaymentSheet_-demo_PackageProduct"
if ! grep -q -- 'StripePaymentSheet_-demo_PackageProduct' "$CLANG_LOG"; then
  echo "hashed PaymentSheet framework was not re-exported" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi
if grep -q -- "$work/StripePaymentSheet.o" "$CLANG_LOG"; then
  echo "hashed PaymentSheet framework fell back to StripePaymentSheet.o" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi
if grep -q -- '-Wl,-reexport_framework,StripePaymentSheet$' "$CLANG_LOG"; then
  echo "hashed PaymentSheet framework kept the unhashed reexport name" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi

printf '%s\n' \
  "/tmp/Keep.o" \
  "$work/StripePaymentSheet.o" > "$work/paymentsheet-inputs"
: > "$CLANG_LOG"
"$link" -filelist "$work/paymentsheet-inputs" \
  "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework/StripePaymentSheet_-demo_PackageProduct"
grep -q '/tmp/Keep.o' "$CLANG_LOG.filelist"
if grep -q 'StripePaymentSheet.o' "$CLANG_LOG.filelist"; then
  echo "dynamic PaymentSheet link kept StripePaymentSheet.o" >&2
  cat "$CLANG_LOG.filelist" >&2
  exit 1
fi
grep -q -- '-reexport_library' "$CLANG_LOG"
grep -q -- 'StripePaymentSheet_-demo_PackageProduct' "$CLANG_LOG"

# Umbrella links StripeReactNativePayments, which already re-exports PaymentSheet.
mkdir -p "$work/StripeReactNativePayments.framework"
: > "$work/StripeReactNativePayments.framework/StripeReactNativePayments"
printf '%s\n' \
  "/tmp/Keep.o" \
  "$work/StripePaymentSheet.o" \
  "$work/StripePaymentsUI.o" \
  "$work/StripeApplePay.o" > "$work/umbrella-inputs"
: > "$CLANG_LOG"
"$link" -filelist "$work/umbrella-inputs" \
  "$work/StripeReactNativePayments.framework/StripeReactNativePayments"
grep -q '/tmp/Keep.o' "$CLANG_LOG.filelist"
if grep -q -E 'Stripe(PaymentSheet|PaymentsUI|ApplePay)\.o' "$CLANG_LOG.filelist"; then
  echo "umbrella link kept a payment product object" >&2
  cat "$CLANG_LOG.filelist" >&2
  exit 1
fi

printf '%s\n' \
  "/tmp/Keep.o" \
  "$work/StripeFinancialConnectionsLite.o" > "$work/fclite-inputs"
: > "$work/StripeFinancialConnectionsLite.o"
: > "$CLANG_LOG"
"$link" -filelist "$work/fclite-inputs" \
  "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework/StripePaymentSheet_-demo_PackageProduct"
grep -q '/tmp/Keep.o' "$CLANG_LOG.filelist"
if grep -q 'StripeFinancialConnectionsLite.o' "$CLANG_LOG.filelist"; then
  echo "dynamic PaymentSheet link kept StripeFinancialConnectionsLite.o" >&2
  cat "$CLANG_LOG.filelist" >&2
  exit 1
fi

# A leftover folder with only Info.plist is not a framework.
mkdir -p "$work/PackageFrameworks/StripePaymentSheet.framework"
: > "$work/PackageFrameworks/StripePaymentSheet.framework/Info.plist"
: > "$CLANG_LOG"
"$link" -F "$work/PackageFrameworks" \
  -Wl,-reexport_framework,StripePaymentSheet \
  "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework/StripePaymentSheet_-demo_PackageProduct"
if ! grep -q -- 'StripePaymentSheet_-demo_PackageProduct' "$CLANG_LOG"; then
  echo "Info.plist leftover hid the hashed PaymentSheet framework" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi
if grep -q -- '-Wl,-reexport_framework,StripePaymentSheet$' "$CLANG_LOG"; then
  echo "Info.plist leftover kept the unhashed reexport name" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi

# Xcode links early against the .tbd, before the library exists.
mkdir -p "$work/TbdFrameworks/StripePaymentSheet.framework"
: > "$work/TbdFrameworks/StripePaymentSheet.framework/StripePaymentSheet.tbd"
: > "$CLANG_LOG"
"$link" -F "$work/TbdFrameworks" \
  -Wl,-reexport_framework,StripePaymentSheet
if ! grep -q -- '-Wl,-reexport_framework,StripePaymentSheet$' "$CLANG_LOG"; then
  echo "PaymentSheet .tbd was not treated as a framework" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi

# Both names exist: take the image this link command already names.
: > "$work/PackageFrameworks/StripePaymentSheet.framework/StripePaymentSheet"
: > "$CLANG_LOG"
"$link" -F "$work/PackageFrameworks" \
  -Wl,-reexport_framework,StripePaymentSheet \
  "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework/StripePaymentSheet_-demo_PackageProduct"
if ! grep -q -- 'StripePaymentSheet_-demo_PackageProduct' "$CLANG_LOG"; then
  echo "both PaymentSheet names existed and the hashed link argument was ignored" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi
if grep -q -- '-Wl,-reexport_framework,StripePaymentSheet$' "$CLANG_LOG"; then
  echo "both PaymentSheet names existed and the leftover unhashed name was kept" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi

: > "$CLANG_LOG"
"$link" -F "$work/PackageFrameworks" \
  -Wl,-reexport_framework,StripePaymentSheet \
  "$work/PackageFrameworks/StripePaymentSheet.framework/StripePaymentSheet"
if ! grep -q -- '-Wl,-reexport_framework,StripePaymentSheet$' "$CLANG_LOG"; then
  echo "both PaymentSheet names existed and the plain link argument was ignored" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi
if grep -q -- 'reexport_framework,StripePaymentSheet_-demo_PackageProduct' "$CLANG_LOG"; then
  echo "plain PaymentSheet link argument was rewritten to the hashed name" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi

: > "$CLANG_LOG"
"$link" -F "$work/PackageFrameworks" \
  -Wl,-reexport_framework,StripePaymentSheet \
  -framework StripePaymentSheet_-demo_PackageProduct
if ! grep -q -- 'StripePaymentSheet_-demo_PackageProduct' "$CLANG_LOG"; then
  echo "both PaymentSheet names existed and -framework hashed was ignored" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi
if grep -q -- '-Wl,-reexport_framework,StripePaymentSheet$' "$CLANG_LOG"; then
  echo "both PaymentSheet names existed and -framework hashed kept the unhashed name" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi

: > "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework/StripePaymentSheet_-demo_PackageProduct.tbd"
: > "$CLANG_LOG"
"$link" -F "$work/PackageFrameworks" \
  -Wl,-reexport_framework,StripePaymentSheet \
  "$work/PackageFrameworks/StripePaymentSheet_-demo_PackageProduct.framework/StripePaymentSheet_-demo_PackageProduct.tbd"
if ! grep -q -- 'StripePaymentSheet_-demo_PackageProduct' "$CLANG_LOG"; then
  echo "both PaymentSheet names existed and the hashed .tbd path was ignored" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi
if grep -q -- '-Wl,-reexport_framework,StripePaymentSheet$' "$CLANG_LOG"; then
  echo "both PaymentSheet names existed and the hashed .tbd path kept the unhashed name" >&2
  cat "$CLANG_LOG" >&2
  exit 1
fi
