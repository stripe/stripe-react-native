#!/bin/bash
# Link filter. See StripeSPM.use_single_stripe_payments_image!.
#
# Xcode invokes this as LD / LDPLUSPLUS. StripePayments.o, StripeCore.o, and
# Stripe3DS2.o are the dynamic StripePayments product. Drop them from a link
# file list so this binary does not define a second STPAPIClient.shared.
# When StripePayments_-*_PackageProduct is already an argument, re-export it.
# A file list that contains none of those objects is forwarded unchanged.

set -e

if [[ -n "${DT_TOOLCHAIN_DIR:-}" && -x "${DT_TOOLCHAIN_DIR}/usr/bin/clang++" ]]; then
  real="${DT_TOOLCHAIN_DIR}/usr/bin/clang++"
else
  real="$(xcrun --find clang++)"
fi

is_product_binary() {
  [[ "$1" == */StripePayments_-*_PackageProduct && "$1" != *.framework ]]
}

is_product_framework_name() {
  [[ "$1" == StripePayments_-*_PackageProduct && "$1" != */* ]]
}

has_product=0
for arg in "$@"; do
  if is_product_binary "$arg" || is_product_framework_name "$arg"; then
    has_product=1
    break
  fi
done

has_duplicate_objects=0
if [[ "$has_product" -eq 0 ]]; then
  prev=""
  for arg in "$@"; do
    if [[ "$prev" == "-filelist" ]] && grep -q -E '/Stripe(Payments|Core|3DS2)\.o$' "$arg"; then
      has_duplicate_objects=1
      break
    fi
    prev="$arg"
  done
fi

if [[ "$has_product" -eq 0 && "$has_duplicate_objects" -eq 0 ]]; then
  exec "$real" "$@"
fi

filter_filelist() {
  local src="$1"
  local dest
  dest="$(mktemp "${TMPDIR:-/tmp}/stripe-spm-link.XXXXXX")"
  grep -v -E '/Stripe(Payments|Core|3DS2)\.o$' "$src" >"$dest" || true
  printf '%s\n' "$dest"
}

args=()
prev=""
product_path=""
product_name=""
for arg in "$@"; do
  if [[ "$prev" == "-filelist" ]]; then
    filtered="$(filter_filelist "$arg")"
    args+=("$filtered")
    prev=""
    continue
  fi
  if [[ "$prev" == "-framework" ]] && is_product_framework_name "$arg"; then
    product_name="$arg"
    args=("${args[@]:0:${#args[@]}-1}")
    prev=""
    continue
  fi
  if is_product_binary "$arg"; then
    product_path="$arg"
    prev="$arg"
    continue
  fi
  args+=("$arg")
  prev="$arg"
done

if [[ -n "$product_path" ]]; then
  args+=(-Xlinker -reexport_library -Xlinker "$product_path")
elif [[ -n "$product_name" ]]; then
  args+=(-Xlinker -reexport_framework -Xlinker "$product_name")
fi

exec "$real" "${args[@]}"
