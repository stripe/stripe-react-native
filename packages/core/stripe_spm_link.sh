#!/bin/bash
# Link filter. See StripeSPM.use_single_stripe_payments_image!.
#
# Xcode invokes this as LD / LDPLUSPLUS. StripePayments.o, StripeCore.o, and
# Stripe3DS2.o are the dynamic StripePayments product. Drop them from a link
# file list so this binary does not define a second STPAPIClient.shared.
# When StripePayments_-*_PackageProduct is already an argument, re-export it.
# A file list that contains none of those objects is forwarded unchanged,
# unless it also contains an object this wrapper reexports.
#
# StripeApplePay, StripePaymentSheet, and StripePaymentsUI are automatic
# libraries. Keep -reexport_framework when Name.framework exists on a -F
# path. Otherwise reexport Name.o from that -F directory or from the
# products directory that contains it, and drop that same path from the
# link file list so the linker sees it once. Expo emits StripePaymentsUI.o
# with no StripePaymentsUI.framework on the -F path.
#
# -Wl,-stripe-react-native-payments-pod is not a linker option. The issuing
# pod passes it when stripe-react-native-payments is installed. Strip it and
# also drop StripePaymentsUI.o. That pod owns StripePaymentsUI and reexports
# it, so a both-installed app must not keep a second copy in the issuing
# binary. Issuing is linked as a dynamic framework, so ld rejects the
# undefined StripePaymentsUI symbols that drop leaves behind. When a file
# list contained StripePaymentsUI.o, pass
# -Wl,-framework,StripeReactNativePayments. That framework is the owner of
# the object; linking it resolves the symbols and does not copy the object
# into the issuing binary. Without the marker, keep StripePaymentsUI.o. An
# issuing-only install needs the object, and this wrapper does not declare
# the product.
# Keep the marker and the framework flag in sync with
# StripeSPM::PAYMENTS_POD_LINK_MARKER and
# StripeSPM::PAYMENTS_UI_RESOLUTION_FLAG.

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

choose_reexport() {
  local name="$1"
  local dir parent
  reexport_choice="-Wl,-reexport_framework,$name"
  for dir in "${framework_dirs[@]}"; do
    if [[ -d "$dir/$name.framework" ]]; then
      return
    fi
  done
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
drop_payments_ui=0
for arg in "$@"; do
  if [[ "$arg" == "-Wl,-stripe-react-native-payments-pod" ]]; then
    drop_payments_ui=1
    continue
  fi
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

object_re='/Stripe(Payments|Core|3DS2)\.o$'
if [[ "$drop_payments_ui" -eq 1 ]]; then
  object_re='/Stripe(PaymentsUI|Payments|Core|3DS2)\.o$'
fi

# Set when a filtered file list actually contained StripePaymentsUI.o. The
# payments framework flag is added only then, so a framework build that never
# put the object on this link line does not gain an extra -framework.
resolve_payments_ui=0

has_product=0
for arg in "${input[@]}"; do
  if is_product_binary "$arg" || is_product_framework_name "$arg"; then
    has_product=1
    break
  fi
done

has_duplicate_objects=0
if [[ "$has_product" -eq 0 ]]; then
  prev=""
  for arg in "${input[@]}"; do
    if [[ "$prev" == "-filelist" ]]; then
      if grep -q -E "$object_re" "$arg"; then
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

if [[ "$has_product" -eq 0 && "$has_duplicate_objects" -eq 0 ]]; then
  exec "$real" "${input[@]}"
fi

filter_filelist() {
  local src="$1"
  local dest
  dest="$(mktemp "${TMPDIR:-/tmp}/stripe-spm-link.XXXXXX")"
  if [[ ${#reexport_objects[@]} -eq 0 ]]; then
    grep -v -E "$object_re" "$src" >"$dest" || true
  else
    grep -v -E "$object_re" "$src" \
      | grep -v -x -F -f <(printf '%s\n' "${reexport_objects[@]}") >"$dest" || true
  fi
  printf '%s\n' "$dest"
}

args=()
prev=""
product_path=""
product_name=""
for arg in "${input[@]}"; do
  if [[ "$prev" == "-filelist" ]]; then
    # filter_filelist runs in a command substitution, so this check has to
    # stay in the parent shell. Otherwise the flag assignment is discarded.
    if [[ "$drop_payments_ui" -eq 1 ]] && grep -q -E '/StripePaymentsUI\.o$' "$arg"; then
      resolve_payments_ui=1
    fi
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

if [[ "$resolve_payments_ui" -eq 1 ]]; then
  # StripeReactNativePayments is the payments pod module name. It reexports
  # the StripePaymentsUI object this filter just removed.
  args+=("-Wl,-framework,StripeReactNativePayments")
fi

exec "$real" "${args[@]}"
