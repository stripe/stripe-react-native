#!/bin/bash
# Umbrella link filter. See StripeSPM.use_single_stripe_payments_image!.
#
# Xcode invokes this as LD / LDPLUSPLUS. When the link already includes the
# dynamic StripePayments package product, the static StripePayments, StripeCore,
# and Stripe3DS2 objects are the same object files the product was built from.
# Drop them and re-export the product so this binary does not define a second
# STPAPIClient.shared. Any other link is forwarded unchanged.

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

if [[ "$has_product" -eq 0 ]]; then
  exec "$real" "$@"
fi

filtered_files=()
trap 'if [[ ${#filtered_files[@]} -gt 0 ]]; then rm -f "${filtered_files[@]}"; fi' EXIT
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
    filtered_files+=("$filtered")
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

if [[ ${#filtered_files[@]} -eq 0 ]]; then
  exec "$real" "${args[@]}"
fi

set +e
"$real" "${args[@]}"
status=$?
set -e
rm -f "${filtered_files[@]}"
exit "$status"
