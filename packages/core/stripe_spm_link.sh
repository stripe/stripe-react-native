#!/bin/bash
# Link filter. See StripeSPM.use_single_stripe_payments_image!.
#
# Xcode invokes this as LD / LDPLUSPLUS. StripePayments.o, StripeCore.o, and
# Stripe3DS2.o are the dynamic StripePayments product. Drop them from a link
# file list so this binary does not define a second STPAPIClient.shared.
# When StripePayments_-*_PackageProduct or StripePayments.framework is already
# an argument, re-export that same image. Do not rewrite
# StripePayments.framework to the PackageProduct: StripePaymentsUI and
# StripePaymentSheet load @rpath/StripePayments.framework/StripePayments, and
# a second image makes Swift casts fail. Also re-export StripeCore.framework
# and Stripe3DS2.framework when those binaries are on the link line, because
# StripePayments.framework depends on them and clients of this binary import
# StripeCore.
# A file list that contains none of those objects is forwarded unchanged,
# unless it also contains an object this wrapper reexports.
#
# StripeApplePay, StripePaymentSheet, and StripePaymentsUI are automatic
# libraries. Keep -reexport_framework when Name.framework on a -F path has
# its library or .tbd. When both that name and a hashed PackageProduct name
# exist, re-export the image this link command already names. Xcode can emit
# Name.framework under a hashed PackageProduct name instead; re-export that
# framework and do not fall back to Name.o, which would compile a second
# copy beside the dynamic image. Otherwise reexport
# Name.o from that -F directory or from the products directory that contains
# it, and drop that same path from the link file list so the linker sees it
# once. Expo emits StripePaymentsUI.o with no StripePaymentsUI.framework on
# the -F path. When the dynamic image is already an argument, drop Name.o
# and re-export that image. The umbrella also links
# StripeReactNativePayments.framework, which already re-exports these
# products, so drop the same objects from that link too. A dynamic
# StripePaymentSheet image already contains StripeFinancialConnectionsLite,
# so drop StripeFinancialConnectionsLite.o from that same link.

set -e

if [[ -n "${DT_TOOLCHAIN_DIR:-}" && -x "${DT_TOOLCHAIN_DIR}/usr/bin/clang++" ]]; then
  real="${DT_TOOLCHAIN_DIR}/usr/bin/clang++"
else
  real="$(xcrun --find clang++)"
fi

is_product_binary() {
  [[ "$1" == */StripePayments_-*_PackageProduct && "$1" != *.framework ]] ||
    [[ "$1" == */StripePayments.framework/StripePayments ]]
}

is_product_framework_name() {
  [[ "$1" == StripePayments_-*_PackageProduct && "$1" != */* ]] ||
    [[ "$1" == StripePayments ]]
}

is_automatic_dynamic_binary() {
  local arg="$1"
  local name
  for name in StripeApplePay StripePaymentSheet StripePaymentsUI; do
    if [[ "$arg" == */"$name".framework/"$name" ]]; then
      return 0
    fi
    if [[ "$arg" == */"$name"_-*_PackageProduct && "$arg" != *.framework ]]; then
      return 0
    fi
    if [[ "$arg" == */"$name"_-*_PackageProduct.framework/"$name"_-*_PackageProduct ]]; then
      return 0
    fi
  done
  return 1
}

is_payments_framework_binary() {
  [[ "$1" == */StripeReactNativePayments.framework/StripeReactNativePayments ]]
}

original_args=("$@")
framework_dirs=()
prev=""
for arg in "$@"; do
  if [[ "$prev" == "-F" ]]; then
    framework_dirs+=("$arg")
  elif [[ "$arg" == -F?* ]]; then
    framework_dirs+=("${arg#-F}")
  fi
  prev="$arg"
done

# A folder counts only when the library or the eager-linking .tbd is there.
framework_ready() {
  local fw="$1"
  local base
  [[ -d "$fw" ]] || return 1
  base="$(basename "$fw" .framework)"
  [[ -f "$fw/$base" || -f "$fw/$base.tbd" ]]
}

# True when this link command already names that image, ignoring the
# -reexport_framework flags the pod xcconfig always passes as the plain name.
link_names_image() {
  local want="$1"
  local arg prev=""
  for arg in "${original_args[@]}"; do
    if [[ "$arg" == */"$want".framework/"$want" || "$arg" == */"$want".framework/"$want".tbd ]]; then
      return 0
    fi
    if [[ "$prev" == "-framework" && "$arg" == "$want" ]]; then
      return 0
    fi
    prev="$arg"
  done
  return 1
}

choose_reexport() {
  local name="$1"
  local dir parent candidate base hashed=""
  local plain_ready=0 hashed_ready=0
  reexport_choice="-Wl,-reexport_framework,$name"
  for dir in "${framework_dirs[@]}"; do
    if framework_ready "$dir/$name.framework"; then
      plain_ready=1
      break
    fi
  done
  for dir in "${framework_dirs[@]}"; do
    for candidate in "$dir/${name}_-"*_PackageProduct.framework; do
      if framework_ready "$candidate"; then
        hashed="$(basename "$candidate" .framework)"
        hashed_ready=1
        break 2
      fi
    done
    parent="$(dirname "$dir")"
    if [[ -n "$parent" && "$parent" != "$dir" ]]; then
      for candidate in "$parent/${name}_-"*_PackageProduct.framework; do
        if framework_ready "$candidate"; then
          hashed="$(basename "$candidate" .framework)"
          hashed_ready=1
          break 2
        fi
      done
    fi
  done
  if [[ "$plain_ready" -eq 1 && "$hashed_ready" -eq 1 ]]; then
    if link_names_image "$hashed" && ! link_names_image "$name"; then
      reexport_choice="-Wl,-reexport_framework,$hashed"
    fi
    return
  fi
  if [[ "$plain_ready" -eq 1 ]]; then
    return
  fi
  if [[ "$hashed_ready" -eq 1 ]]; then
    reexport_choice="-Wl,-reexport_framework,$hashed"
    return
  fi
  for dir in "${framework_dirs[@]}"; do
    if [[ -f "$dir/$name.o" ]]; then
      reexport_choice="-Wl,-reexport_library,$dir/$name.o"
      return
    fi
    parent="$(dirname "$dir")"
    if [[ -n "$parent" && "$parent" != "$dir" && -f "$parent/$name.o" ]]; then
      reexport_choice="-Wl,-reexport_library,$parent/$name.o"
      return
    fi
  done
}

input=()
reexport_objects=()
for arg in "$@"; do
  case "$arg" in
    -Wl,-reexport_framework,StripeApplePay|-Wl,-reexport_framework,StripePaymentSheet|-Wl,-reexport_framework,StripePaymentsUI)
      choose_reexport "${arg##*,}"
      input+=("$reexport_choice")
      case "$reexport_choice" in
        -Wl,-reexport_library,*)
          reexport_objects+=("${reexport_choice#-Wl,-reexport_library,}")
          ;;
      esac
      ;;
    *)
      input+=("$arg")
      ;;
  esac
done

has_product=0
has_automatic_dynamic=0
has_payments_framework=0
for arg in "${input[@]}"; do
  if is_product_binary "$arg" || is_product_framework_name "$arg"; then
    has_product=1
  fi
  if is_automatic_dynamic_binary "$arg"; then
    has_automatic_dynamic=1
  fi
  if is_payments_framework_binary "$arg"; then
    has_payments_framework=1
  fi
  case "$arg" in
    -Wl,-reexport_framework,StripeApplePay|-Wl,-reexport_framework,StripePaymentSheet|-Wl,-reexport_framework,StripePaymentsUI|-Wl,-reexport_framework,StripeApplePay_-*_PackageProduct|-Wl,-reexport_framework,StripePaymentSheet_-*_PackageProduct|-Wl,-reexport_framework,StripePaymentsUI_-*_PackageProduct)
      has_automatic_dynamic=1
      ;;
  esac
done

drop_automatic_objects=0
if [[ "$has_automatic_dynamic" -eq 1 || "$has_payments_framework" -eq 1 || ${#reexport_objects[@]} -gt 0 ]]; then
  drop_automatic_objects=1
fi

drop_fclite_objects=0
for arg in "${input[@]}"; do
  if [[ "$arg" == *StripePaymentSheet_-*_PackageProduct* || "$arg" == */StripePaymentSheet.framework/StripePaymentSheet || "$arg" == -Wl,-reexport_framework,StripePaymentSheet_-*_PackageProduct ]]; then
    drop_fclite_objects=1
  fi
done

has_duplicate_objects=0
if [[ "$has_product" -eq 0 ]]; then
  prev=""
  for arg in "${input[@]}"; do
    if [[ "$prev" == "-filelist" ]]; then
      if grep -q -E '/Stripe(Payments|Core|3DS2)\.o$' "$arg"; then
        has_duplicate_objects=1
        break
      fi
      if [[ "$drop_automatic_objects" -eq 1 ]] && grep -q -E '/Stripe(PaymentSheet|PaymentsUI|ApplePay)\.o$' "$arg"; then
        has_duplicate_objects=1
        break
      fi
      if [[ "$drop_fclite_objects" -eq 1 ]] && grep -q -E '/StripeFinancialConnectionsLite\.o$' "$arg"; then
        has_duplicate_objects=1
        break
      fi
      if [[ ${#reexport_objects[@]} -gt 0 ]] && grep -q -x -F -f <(printf '%s\n' "${reexport_objects[@]}") "$arg"; then
        has_duplicate_objects=1
        break
      fi
    fi
    prev="$arg"
  done
fi

if [[ "$has_product" -eq 0 && "$has_duplicate_objects" -eq 0 && "$has_automatic_dynamic" -eq 0 && "$has_payments_framework" -eq 0 && "$drop_fclite_objects" -eq 0 ]]; then
  exec "$real" "${input[@]}"
fi

filtered_files=()
trap 'if [[ ${#filtered_files[@]} -gt 0 ]]; then rm -f "${filtered_files[@]}"; fi' EXIT
filelist_needs_filter() {
  local src="$1"
  if grep -q -E '/Stripe(Payments|Core|3DS2)\.o$' "$src"; then
    return 0
  fi
  if [[ "$drop_automatic_objects" -eq 1 ]] && grep -q -E '/Stripe(PaymentSheet|PaymentsUI|ApplePay)\.o$' "$src"; then
    return 0
  fi
  if [[ "$drop_fclite_objects" -eq 1 ]] && grep -q -E '/StripeFinancialConnectionsLite\.o$' "$src"; then
    return 0
  fi
  if [[ ${#reexport_objects[@]} -gt 0 ]] && grep -q -x -F -f <(printf '%s\n' "${reexport_objects[@]}") "$src"; then
    return 0
  fi
  return 1
}

filter_filelist() {
  local src="$1"
  local dest
  dest="$(mktemp "${TMPDIR:-/tmp}/stripe-spm-link.XXXXXX")"
  local drop_re='Stripe(Payments|Core|3DS2)'
  if [[ "$drop_automatic_objects" -eq 1 ]]; then
    drop_re='Stripe(Payments|Core|3DS2|PaymentSheet|PaymentsUI|ApplePay)'
  fi
  if [[ "$drop_fclite_objects" -eq 1 ]]; then
    drop_re="${drop_re}|StripeFinancialConnectionsLite"
  fi
  if [[ ${#reexport_objects[@]} -eq 0 ]]; then
    grep -v -E "/(${drop_re})\\.o$" "$src" >"$dest" || true
  else
    grep -v -E "/(${drop_re})\\.o$" "$src" \
      | grep -v -x -F -f <(printf '%s\n' "${reexport_objects[@]}") >"$dest" || true
  fi
  printf '%s\n' "$dest"
}

args=()
prev=""
product_path=""
product_name=""
reexport_paths=()
for arg in "${input[@]}"; do
  if [[ "$prev" == "-filelist" ]]; then
    if filelist_needs_filter "$arg"; then
      filtered="$(filter_filelist "$arg")"
      filtered_files+=("$filtered")
      args+=("$filtered")
    else
      args+=("$arg")
    fi
    prev=""
    continue
  fi
  if [[ "$prev" == "-framework" ]] && is_product_framework_name "$arg"; then
    product_name="$arg"
    args=("${args[@]:0:${#args[@]}-1}")
    prev=""
    continue
  fi
  if [[ "$prev" == "-framework" ]] && { [[ "$arg" == StripeCore ]] || [[ "$arg" == Stripe3DS2 ]]; }; then
    args=("${args[@]:0:${#args[@]}-1}")
    args+=(-Xlinker -reexport_framework -Xlinker "$arg")
    prev=""
    continue
  fi
  if is_product_binary "$arg"; then
    product_path="$arg"
    prev="$arg"
    continue
  fi
  if [[ "$arg" == */StripeCore.framework/StripeCore || "$arg" == */Stripe3DS2.framework/Stripe3DS2 ]]; then
    reexport_paths+=("$arg")
    prev="$arg"
    continue
  fi
  if is_automatic_dynamic_binary "$arg"; then
    reexport_paths+=("$arg")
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

for path in "${reexport_paths[@]}"; do
  args+=(-Xlinker -reexport_library -Xlinker "$path")
done

if [[ ${#filtered_files[@]} -eq 0 ]]; then
  exec "$real" "${args[@]}"
fi

set +e
"$real" "${args[@]}"
status=$?
set -e
rm -f "${filtered_files[@]}"
exit "$status"
