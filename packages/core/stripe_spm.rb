# Resolves the Stripe iOS SDK through Swift Package Manager instead of the
# CocoaPods registry.
#
# == Why this exists
#
# The Stripe native iOS SDK no longer supports CocoaPods. Its releases are
# now published via SPM. The stripe-react-native SDK resolves the Stripe
# products through SPM instead of depending on `Stripe*` pods from stripe-ios.
# The stripe-react-native pod itself is unaffected since it is loaded from
# node_modules rather than the CocoaPods registry.
# This file's job is to replace the `s.dependency 'Stripe*'` commands from
# the stripe-react-native podspec with a Swift Package Manager resolution.
#
# == How it works
#
# There are three cooperating layers, the last of which is this file:
#
# 1. stripe-react-native-core.podspec calls `stripe_spm_enabled?` and
#    `StripeSPM.verify_cocoapods_version!`, then declares the Swift package
#    (SPM mode — which first checks that CocoaPods is new enough, see
#    MINIMUM_COCOAPODS_VERSION) or falls back to the classic
#    `s.dependency 'Stripe*'` pod lines. stripe-react-native.podspec calls
#    `stripe_spm_activate!` for the products that stay on the umbrella.
#    Onramp product linking stays on that pod.
#
# 2. React Native >= 0.75 provides the actual CocoaPods/SPM bridge:
#    `spm_dependency` (react-native/scripts/cocoapods/spm.rb) records the
#    package declaration at podspec-evaluation time, and
#    `react_native_post_install` later writes it into Pods.xcodeproj as real
#    Xcode objects — an XCRemoteSwiftPackageReference on the project plus
#    XCSwiftPackageProductDependency entries on the stripe-react-native-core
#    pod target. Onramp's product entry stays on the stripe-react-native pod
#    target.
#
# 3. This file covers what React Native's bridge doesn't, via hooks installed
#    on `Pod::Installer` (see the bottom of the file). CocoaPods invokes the
#    hooked methods on every install, so users need zero Podfile changes.
#    The work is split across two hooks by which Xcode project it touches:
#
#    `run_podfile_post_install_hooks` (the Pods-project stage; all of it is
#    skipped in the CocoaPods fallback, which creates no project objects and
#    needs nothing from Pods.xcodeproj):
#      - guards CocoaPods' UUID counter before the normal hooks run, so React
#        Native's SPM apply step can't corrupt Pods.xcodeproj (see
#        `ensure_uuid_counter_safe`), and verifies the project's integrity
#        after they ran (see `verify_pods_project_integrity!`),
#      - fails fast unless stripe-react-native-core builds as a dynamic
#        framework, the only linkage React Native's SPM integration supports
#        (see `verify_dynamic_linkage!`). A core-only install runs this check.
#        The umbrella pod does not run it again.
#      - links the StripeCryptoOnramp package product and enables the
#        `Identity` package trait it needs when the Onramp subspec is
#        installed (`spm_dependency` silently ignores subspec declarations;
#        see `link_onramp_product`). That link stays on the umbrella.
#      - points stripe_spm_link.sh at each pod target whose link line
#        contains the dynamic StripePayments product, at the payments pod
#        when StripePaymentSheet, StripePaymentsUI, and StripeApplePay
#        compile StripePayments.o, StripeCore.o, and Stripe3DS2.o into that
#        binary, and at the issuing pod when StripeIssuing does the same
#        (see `use_single_stripe_payments_image!`). Those three objects are
#        the dynamic product. Linking them into a second binary gives the
#        process two STPAPIClient.shared singletons. React Native attaches
#        StripePayments to stripe-react-native-core. StripeIssuing is static
#        and also compiles StripePaymentsUI.o into the issuing binary. The
#        payments pod owns StripePaymentsUI and reexports it. When that pod
#        is installed, the issuing link carries PAYMENTS_POD_LINK_MARKER and
#        the wrapper drops StripePaymentsUI.o, so the app does not link that
#        object twice. Issuing is a dynamic framework, so the wrapper then
#        passes PAYMENTS_UI_RESOLUTION_FLAG and this hook adds the payments
#        framework search path plus a target dependency. ld resolves the
#        symbols from the payments framework, which keeps the object. An
#        install without the payments pod omits the marker and keeps the
#        object, because StripeIssuing depends on StripePaymentsUI and
#        issuing does not declare it. The umbrella declares only
#        StripeFinancialConnections, so its link line does not include the
#        product.
#
#    `run_podfile_post_integrate_hooks` (the user-project stage):
#      - maintains a build phase on the app target that embeds SPM-built
#        dynamic frameworks into the app bundle (see EMBED_SCRIPT), or removes
#        it again when SPM resolution is turned off. The phase is installed
#        when stripe-react-native-core is installed. A missing phase crashes
#        at launch with `Library not loaded: @rpath/Stripe….framework` when
#        Xcode builds those products as dynamic frameworks. The phase embeds
#        one bundle per CFBundleIdentifier. Xcode can leave both
#        StripePayments.framework and StripePayments_-HASH_PackageProduct.framework
#        in PackageFrameworks, and both use stripe-ios-spm.StripePayments.
#        Installing both fails with a duplicate bundle identifier. The pods
#        link the PackageProduct image, so that is the one that is embedded.
#        An already-embedded framework is removed only when it is the other
#        image of a CFBundleIdentifier this phase is about to embed. Pod
#        frameworks such as StripeReactNativeCore.framework stay; CocoaPods
#        copied them in the preceding "[CP] Embed Pods Frameworks" phase.
#
# == Install lifecycle and ordering
#
# During `pod install`, CocoaPods evaluates the podspec (possibly more than
# once — everything here is idempotent), generates the Pods project, runs
# `run_podfile_post_install_hooks` just before writing that project to disk,
# then runs `integrate_user_project` (which adds its own `[CP] Embed Pods
# Frameworks` phase to the app target and saves the *user's* project), and
# finally runs `run_podfile_post_integrate_hooks`.
# NOTE: CocoaPods can evaluate the podspec multiple times, so everything
# here must be idempotent.
#
# That ordering dictates where each piece of our work must live:
#
#   - Everything that touches Pods.xcodeproj has to happen in the
#     post_install stage, while the project is still in memory and unwritten.
#     A mutation made any later is silently lost (CocoaPods does not save
#     the Pods project again after integration).
#   - The embed phase touches the user's project, and runs in the
#     post_integrate stage. CocoaPods documents post_integrate as existing
#     precisely so that hooks "can alter [the user project] after it is
#     written to the disk", which our helpers do. Running
#     there also means the phase is appended after CocoaPods' own `[CP]`
#     phases regardless of whether the app project is fresh (first install,
#     Expo prebuild --clean) or already integrated. post_integrate hooks have
#     existed since CocoaPods 1.10, which is therefore the oldest CocoaPods
#     SPM mode supports (MINIMUM_COCOAPODS_VERSION); older versions are
#     refused up front rather than worked around.
#
# Within the post_install stage, the user's post_install block runs first —
# React Native's `react_native_post_install` writes the Swift package
# references at that point — and our code runs after it, so it can rely on
# the package reference existing (and raise a clear error when it doesn't).
# Raising there aborts the install before anything is saved.
#
# Note that even though Pods.xcodeproj is regenerated from scratch on every
# install, the *user's* .xcodeproj is not, and so the addition of the embed
# phase msut be idempotent, and we must remove it again if SPM resolution
# is turned off.
#
# == Dependency resolution
#
# React Native >= 0.75 resolves Stripe via Swift Package Manager. SPM mode
# additionally requires CocoaPods >= MINIMUM_COCOAPODS_VERSION and fails the
# install with instructions otherwise.
#
# The legacy CocoaPods fallback infrastructure is retained for possible ad hoc
# releases that depend on older stripe-ios versions. The $StripeDisableSPM
# opt-out is rejected for current releases.

module StripeSPM
  # The lightweight SPM mirror of stripe-ios.
  PACKAGE_URL = 'https://github.com/stripe/stripe-ios-spm.git'.freeze

  # Used when OVERRIDE_STRIPE_IOS_VERSION_GIT_BRANCH is set (for example
  # for CI testing against unreleased stripe-ios). Branches only exist on the full
  # stripe-ios repo — the stripe-ios-spm mirror only receives release tags.
  BRANCH_OVERRIDE_PACKAGE_URL = 'https://github.com/stripe/stripe-ios.git'.freeze

  POD_NAME = 'stripe-react-native'.freeze
  # Every app installs core. The dynamic-linkage check, package-reference
  # check, and embed phase look for this pod, including an install that does
  # not include the umbrella. POD_NAME stays the umbrella for Onramp.
  CORE_POD_NAME = 'stripe-react-native-core'.freeze
  PAYMENTS_POD_NAME = 'stripe-react-native-payments'.freeze
  # On the issuing pod's link line only when the payments pod is installed.
  # stripe_spm_link.sh strips it and drops StripePaymentsUI.o. Keep this
  # string in sync with that script.
  PAYMENTS_POD_LINK_MARKER = '-Wl,-stripe-react-native-payments-pod'.freeze
  # stripe_spm_link.sh appends this after it removes StripePaymentsUI.o from
  # a file list. The payments pod's module is StripeReactNativePayments; that
  # framework owns the object. Keep this string in sync with the script.
  # Issuing does not declare StripePaymentsUI.
  PAYMENTS_UI_RESOLUTION_FLAG = '-Wl,-framework,StripeReactNativePayments'.freeze

  # The oldest CocoaPods release SPM mode works with. The one hard dependency
  # is the post_integrate hook the user-project stage runs from, which
  # CocoaPods added in 1.10.0 (2020-10-20). Everything else this file uses
  # (the build_as_* predicates, Xcodeproj's Swift-package object types, the
  # deterministic-UUID internals the guard below relies on) predates it, and
  # 1.10.0's gemspec requires Xcodeproj >= 1.19.0 — the release that added
  # the build phase's always_out_of_date attribute the embed phase sets — so
  # nothing here needs feature detection beyond this one version check.
  #
  # In practice this floor is never the binding constraint: `spm_dependency`
  # only exists on React Native >= 0.75, and React Native's project template
  # has pinned `cocoapods >= 1.13` since 0.73. The check exists so that an
  # unsupported setup fails at podspec-evaluation time with a clear message
  # (see verify_cocoapods_version!) instead of somewhere deep inside the
  # install.
  MINIMUM_COCOAPODS_VERSION = '1.10'.freeze

  # StripeFinancialConnections stays on the umbrella until that package
  # exists. StripeIssuing is declared by stripe-react-native-issuing. Keep
  # this list in sync with the CocoaPods fallback dependencies in
  # stripe-react-native.podspec. StripePayments stays on
  # stripe-react-native-core. StripePaymentsUI, StripePaymentSheet, and
  # StripeApplePay are declared by stripe-react-native-payments.
  CORE_PRODUCTS = %w[
    StripeFinancialConnections
  ].freeze

  # The extra product required by the opt-in Onramp subspec. Deliberately not
  # part of CORE_PRODUCTS: linking it unconditionally would pull crypto-onramp
  # code (and its StripeIdentity dependency subtree) into every app.
  ONRAMP_PRODUCT = 'StripeCryptoOnramp'.freeze
  ONRAMP_SUBSPEC = "#{POD_NAME}/Onramp".freeze

  # The stripe-ios package trait StripeCryptoOnramp needs. Since stripe-ios
  # 27.0.0, StripeCryptoOnramp depends on StripeIdentity, which fails to
  # compile unless the package reference enables this trait. Like the product
  # itself, it is only enabled for apps that install the Onramp subspec, so
  # other apps don't resolve the Identity dependencies.
  ONRAMP_TRAIT = 'Identity'.freeze

  # Shown in Xcode's build-phases UI; also the key used to find/replace/remove
  # the phase on later installs (if the user moves off of SPM resolution).
  EMBED_PHASE_NAME = '[stripe-react-native] Embed SPM Frameworks'.freeze

  # Embeds SPM-built dynamic frameworks into the app bundle.
  #
  # Why this is needed: stripe-ios's package products are "automatic" linkage
  # libraries, and in some configurations Xcode chooses to build them as real
  # dynamic frameworks (under BUILT_PRODUCTS_DIR/PackageFrameworks for regular
  # builds, and under OBJROOT/UninstalledProducts/<platform> for Archive
  # builds, which never populate PackageFrameworks). Xcode only auto-embeds
  # package frameworks for targets that link them *directly*; frameworks
  # linked by a CocoaPods pod target are invisible to both Xcode's embedding
  # and CocoaPods' "[CP] Embed Pods Frameworks" phase. Without this script the
  # app builds fine and then crashes at launch with
  # "dyld: Library not loaded: @rpath/Stripe....framework".
  #
  # One product, one bundle identifier. Linking StripePayments as a dynamic
  # package product writes StripePayments_-HASH_PackageProduct.framework with
  # CFBundleIdentifier stripe-ios-spm.StripePayments. PackageFrameworks can
  # also still contain StripePayments.framework from an earlier dynamic
  # target, or from Xcode emitting the target framework beside the product,
  # and that bundle uses the same identifier. CocoaPods' embed phase does not
  # copy either one. This script does, and installd rejects the app when both
  # are in Frameworks. The core and umbrella pods link the PackageProduct
  # binary, so that image is the one that stays. Any other image of that
  # identifier is left out of the copy set. A copy already in the app is
  # removed only when its CFBundleIdentifier is one of those chosen
  # identifiers and its basename is not the chosen image. That drops
  # StripePayments.framework when StripePayments_-HASH_PackageProduct.framework
  # is the image being embedded. It leaves StripeReactNativeCore.framework,
  # which "[CP] Embed Pods Frameworks" already copied and whose identifier is
  # not an SPM product this script selects.
  #
  # Script details:
  #   - Filters the scan to Stripe*.framework so we never embed other packages.
  #   - Uses file(1) to skip statically linked frameworks: those are already
  #     linked into their consumers, and embedding a static framework in the
  #     bundle can fail App Store validation.
  #   - Keeps one framework per CFBundleIdentifier, preferring a
  #     *_PackageProduct.framework when both images exist.
  #   - Strips Headers/PrivateHeaders/Modules, which don't belong in a shipped
  #     app bundle.
  #   - Re-signs with --preserve-metadata so the frameworks pick up the app's
  #     signing identity without losing their bundle identifiers/entitlements.
  #   - Synchronizes chosen frameworks on every build. Deletes an
  #     already-embedded Stripe*.framework only when it is the non-chosen
  #     duplicate of a CFBundleIdentifier about to be embedded. Removes
  #     obsolete files within each chosen framework so incremental builds
  #     pick up SDK updates.
  #   - TARGET_BUILD_DIR or FRAMEWORKS_FOLDER_PATH can be unset for build types
  #     with no frameworks folder (some non-app targets); treat that as
  #     "nothing to do".
  #
  # The heredoc is single-quoted (<<~'SCRIPT') so ${...} reaches the shell
  # untouched by Ruby interpolation.
  EMBED_SCRIPT = <<~'SCRIPT'.freeze
    set -e
    if [ -z "${TARGET_BUILD_DIR:-}" ]; then
      exit 0
    fi
    if [ -z "${FRAMEWORKS_FOLDER_PATH:-}" ]; then
      exit 0
    fi
    DEST="${TARGET_BUILD_DIR}/${FRAMEWORKS_FOLDER_PATH}"
    mkdir -p "$DEST"
    work="$(mktemp -d "${TMPDIR:-/tmp}/stripe-spm-embed.XXXXXX")"
    trap 'rm -rf "$work"' EXIT
    : > "$work/candidates"
    scanned=0
    for SEARCH_DIR in "${BUILT_PRODUCTS_DIR}/PackageFrameworks" "${OBJROOT}/UninstalledProducts/${PLATFORM_NAME}"; do
      [ -d "$SEARCH_DIR" ] || continue
      scanned=1
      for FRAMEWORK in "$SEARCH_DIR"/Stripe*.framework; do
        [ -d "$FRAMEWORK" ] || continue
        NAME="$(basename "$FRAMEWORK" .framework)"
        BINARY="$FRAMEWORK/$NAME"
        [ -f "$BINARY" ] || continue
        file -b "$BINARY" | grep -q "dynamically linked" || continue
        printf '%s\n' "$FRAMEWORK" >> "$work/candidates"
      done
    done
    : > "$work/rows"
    while IFS= read -r FRAMEWORK; do
      [ -n "$FRAMEWORK" ] || continue
      ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$FRAMEWORK/Info.plist" 2>/dev/null || true)"
      if [ -z "$ID" ]; then
        ID="path:$FRAMEWORK"
      fi
      NAME="$(basename "$FRAMEWORK" .framework)"
      printf '%s\t%s\t%s\n' "$ID" "$NAME" "$FRAMEWORK" >> "$work/rows"
    done < "$work/candidates"
    : > "$work/product_ids"
    while IFS="$(printf '\t')" read -r ID NAME _PATH; do
      [ -n "$ID" ] || continue
      case "$NAME" in
        *_PackageProduct)
          printf '%s\n' "$ID" >> "$work/product_ids"
          ;;
      esac
    done < "$work/rows"
    sort -u "$work/product_ids" -o "$work/product_ids"
    : > "$work/chosen"
    : > "$work/chosen_ids"
    while IFS="$(printf '\t')" read -r ID NAME FRAMEWORK; do
      [ -n "$FRAMEWORK" ] || continue
      if grep -Fxq "$ID" "$work/product_ids"; then
        case "$NAME" in
          *_PackageProduct) ;;
          *) continue ;;
        esac
      fi
      if grep -Fxq "$ID" "$work/chosen_ids"; then
        continue
      fi
      printf '%s\n' "$ID" >> "$work/chosen_ids"
      printf '%s\n' "$FRAMEWORK" >> "$work/chosen"
    done < "$work/rows"
    if [ "$scanned" -eq 1 ]; then
      for OLD in "$DEST"/Stripe*.framework; do
        [ -d "$OLD" ] || continue
        BASE="$(basename "$OLD")"
        chosen_image=0
        while IFS= read -r FRAMEWORK; do
          [ -n "$FRAMEWORK" ] || continue
          if [ "$(basename "$FRAMEWORK")" = "$BASE" ]; then
            chosen_image=1
            break
          fi
        done < "$work/chosen"
        if [ "$chosen_image" -eq 1 ]; then
          continue
        fi
        # Pod frameworks such as StripeReactNativeCore.framework share the
        # Stripe*.framework glob but a different CFBundleIdentifier. Remove
        # only the non-chosen image of an identifier this script embeds.
        OLD_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$OLD/Info.plist" 2>/dev/null || true)"
        if [ -n "$OLD_ID" ] && grep -Fxq "$OLD_ID" "$work/chosen_ids"; then
          rm -rf "$OLD"
        fi
      done
    fi
    while IFS= read -r FRAMEWORK; do
      [ -n "$FRAMEWORK" ] || continue
      NAME="$(basename "$FRAMEWORK" .framework)"
      # No trailing slash on the source: --delete stays inside this framework.
      rsync -a --delete --exclude Headers --exclude PrivateHeaders --exclude Modules "$FRAMEWORK" "$DEST/"
      if [ -n "${EXPANDED_CODE_SIGN_IDENTITY:-}" ] && [ "${CODE_SIGNING_ALLOWED:-NO}" = "YES" ]; then
        codesign --force --sign "$EXPANDED_CODE_SIGN_IDENTITY" --preserve-metadata=identifier,entitlements "$DEST/$NAME.framework"
      fi
    done < "$work/chosen"
  SCRIPT

  class << self

    # Fails the install when the running CocoaPods predates
    # MINIMUM_COCOAPODS_VERSION. Called from stripe-react-native-core.podspec,
    # and from stripe_spm_activate! when the umbrella podspec evaluates —
    # that is, only when SPM mode is about to turn on — so it runs while
    # CocoaPods is still evaluating the podspec, before anything has been
    # resolved, downloaded, or generated, and it never affects the CocoaPods
    # fallback.
    #
    # Skipped rather than failed when the version can't be determined
    # (Pod::VERSION missing or unparseable): that isn't evidence of an old
    # CocoaPods, and inside `pod install` neither case can actually occur.
    #
    # Two presentation details follow from raising inside a podspec. CocoaPods
    # wraps any exception escaping podspec evaluation in a DSLError ("Invalid
    # `stripe-react-native-core.podspec` file: <message>" when core raised,
    # followed by the offending podspec line), and DSLError#message prepends the "[!]" marker
    # itself and appends a full stop — so this raises PlainInformative (whose
    # message is unadorned) rather than Informative (which would add a second
    # "[!]"), and the message ends without a trailing period.
    def verify_cocoapods_version!
      return unless defined?(Pod::VERSION) && Gem::Version.correct?(Pod::VERSION)
      return if Gem::Version.new(Pod::VERSION) >= Gem::Version.new(MINIMUM_COCOAPODS_VERSION)

      raise Pod::PlainInformative, <<~MESSAGE.chomp
        [stripe-react-native] Resolving the Stripe iOS SDK through Swift Package
        Manager requires CocoaPods #{MINIMUM_COCOAPODS_VERSION} or newer, but this
        install is running CocoaPods #{Pod::VERSION}. Update CocoaPods (React
        Native's project template requires 1.13 or newer; if your project has a
        Gemfile, run `bundle exec pod install` to use the version it pins)
      MESSAGE
    end

    # Records that SPM mode is on for this install and which stripe-ios
    # version to pin.
    def activate!(version)
      @version = version
    end

    # True when the podspec declared the Swift package this install.
    def active?
      !@version.nil?
    end

    def package_url
      override_branch ? BRANCH_OVERRIDE_PACKAGE_URL : PACKAGE_URL
    end

    # The version requirement Xcode stores in the package reference. Pinned to
    # the exact patch release to mirror.
    def requirement
      if override_branch
        { kind: 'branch', branch: override_branch }
      else
        { kind: 'exactVersion', version: @version }
      end
    end

    # Pods-project stage. Called by the post_install hook at the bottom of
    # this file after all regular post_install hooks have run — while
    # Pods.xcodeproj is still in memory and unwritten, which everything here
    # depends on.
    #   1. verify_dynamic_linkage! first, so an unsupported configuration
    #      fails with our actionable message
    #   2. find_package_reference! next, because the remaining steps need the
    #      package reference React Native's SPM integration should have
    #      created by now
    #   3. mutations last
    def apply_pods_project(installer)
      # No-op for installs that don't include this SDK (e.g. another project
      # in a monorepo sharing the same CocoaPods process).
      core_target = pod_target_named(installer, CORE_POD_NAME)
      umbrella_target = pod_target_named(installer, POD_NAME)
      return if core_target.nil? && umbrella_target.nil?
      return unless active?

      # Once, against core. The umbrella does not repeat these checks.
      # Onramp linking stays on the umbrella and uses the package reference
      # found for core. The umbrella Core subspec depends on core, so a
      # missing core pod is not a second lookup.
      return if core_target.nil?

      verify_dynamic_linkage!(core_target)
      package = find_package_reference!(installer)
      use_single_stripe_payments_image!(installer)
      return if umbrella_target.nil?

      link_onramp_product(installer, umbrella_target, package)
    end

    # User-project stage. Called by the post_integrate hook at the bottom of
    # this file. The helpers save the user's project themselves, because
    # CocoaPods has already saved it by post_integrate time.
    def apply_user_project(installer)
      # Core-only installs still need the embed phase. The umbrella does not
      # add a second one.
      return if pod_target_named(installer, CORE_POD_NAME).nil?

      if active?
        add_embed_phase(installer)
      else
        # SPM mode is off, but a previous install may have left the embed
        # phase in the user's project (which, unlike Pods.xcodeproj, is not
        # regenerated on each install). Clean it up so opting out is complete.
        remove_embed_phase(installer)
      end
    end

    # Guards against a UUID-collision bug that corrupts Pods.xcodeproj when a
    # post_install hook creates new project objects. This is provided by
    # React Native on later React Native versions but we need to provide it
    # ourselves for earlier ones.
    #
    # Background, verified against CocoaPods 1.16.2: `Pod::Project` overrides
    # `generate_available_uuid_list` to mint deterministic UUIDs — a 6-char
    # project prefix, a 7-hex-digit counter, and a trailing '0' — with, per
    # its own comment, *no collision check* against existing objects, "as the
    # Pods project is regenerated each time, and thus all UUIDs will have
    # come from this method". Whenever that freshly-generated assumption
    # breaks (an incremental-installation project loaded from cache, UUID
    # postprocessing that sweeps the counters), the counter restarts near
    # zero while the object table is already full of counter-format UUIDs,
    # and the next `project.new` silently *overwrites* an existing entry in
    # objects_by_uuid — observed in the wild overwriting the root PBXProject
    # itself, after which Xcode refuses to open the Pods project
    # ("The project 'Pods' is damaged and cannot be opened",
    # `-[XCRemoteSwiftPackageReference _setSavedArchiveVersion:]`).
    #
    # React Native fixed this inside its own SPM manager in facebook/
    # react-native#57576, but the fix only ships in RN >= 0.88; every earlier
    # spm_dependency-capable release (0.75–0.87) carries the latent bug.
    #
    # To solve this: before any post_install hook runs, raise the generated-
    # UUID high-water mark past every counter-format UUID already in the
    # project, so newly minted UUIDs can't land on an existing object. This
    # protects React Native's writes as well as our own. Only runs in SPM
    # mode: in the CocoaPods fallback this SDK creates no project objects, so
    # it has no reason to reach into CocoaPods internals on that install
    # (other libraries' `spm_dependency` writes are theirs to guard).
    # Idempotent, so it composes with other libraries' equivalent guards.
    #
    # Reads/writes @generated_uuids/@available_uuids/@uuid_prefix — private
    # internals of Pod::Project/Xcodeproj::Project — which is why the caller
    # wraps this in a rescue: if a future CocoaPods restructures them, the
    # install must degrade to a warning, not break.
    def ensure_uuid_counter_safe(installer)
      return unless active?

      project = installer.pods_project
      return unless project

      prefix = project.instance_variable_get(:@uuid_prefix)
      return unless prefix.is_a?(String) && prefix.length >= 6

      counter_prefix = prefix[0, 6]
      max_index = -1
      project.objects_by_uuid.each_key do |uuid|
        # Only counter-format UUIDs participate: prefix + 7 hex digits + '0'.
        next unless uuid.is_a?(String) && uuid.length == 14 &&
                    uuid.start_with?(counter_prefix) && uuid.end_with?('0')

        index = uuid[6, 7].to_i(16)
        max_index = index if index > max_index
      end
      return if max_index < 0

      generated = project.instance_variable_get(:@generated_uuids)
      generated = [] unless generated.is_a?(Array)
      already_safe = generated.size > max_index
      while generated.size <= max_index
        generated << format('%.6s%07X0', prefix, generated.size)
      end
      project.instance_variable_set(:@generated_uuids, generated)
      # Discard pre-minted UUIDs too — they may date from before the raise.
      project.instance_variable_set(:@available_uuids, [])

      # Padding actually happening means the freshly-generated assumption was
      # broken on this install — the load-bearing case, worth one log line.
      if !already_safe && defined?(Pod::UI)
        Pod::UI.puts "[stripe-react-native] Raised the Pods project's UUID counter past " \
                     "index #{max_index} before Swift Package references are written."
      end
    end

    # Post-condition check for the failure class ensure_uuid_counter_safe
    # defends against: after the regular post_install hooks (React Native's
    # SPM writes included) have run, the Pods project's rootObject UUID must
    # still resolve to that same PBXProject. If a `project.new` reused its
    # UUID, objects_by_uuid holds the new object at that key while
    # @root_object still points at the original — and saving would write a
    # pbxproj whose rootObject points at a non-project object, which Xcode
    # cannot open. There is no safe way to continue past that, so this raises
    # (aborting the install before the corrupt project is written) rather
    # than warning like the soft guard above.
    def verify_pods_project_integrity!(installer)
      return unless active?

      project = installer.pods_project
      return unless project
      return unless project.respond_to?(:root_object) && project.respond_to?(:objects_by_uuid)

      root = project.root_object
      resolved = root && project.objects_by_uuid[root.uuid]
      return if root &&
                resolved.equal?(root) &&
                resolved.respond_to?(:isa) &&
                resolved.isa == 'PBXProject'

      raise Pod::Informative, <<~MESSAGE
        [stripe-react-native] The Pods project failed an integrity check.
        Saving this project would leave Pods.xcodeproj unopenable by Xcode.

        Delete `ios/Pods` and re-run `pod install`. If the error persists,
        please report it at
        https://github.com/stripe/stripe-react-native/issues (including your
        React Native and CocoaPods versions).
      MESSAGE
    end

    private

    def pod_target_named(installer, name)
      installer.pod_targets.find { |target| target.pod_name == name }
    end

    def override_branch
      branch = ENV['OVERRIDE_STRIPE_IOS_VERSION_GIT_BRANCH']
      branch && !branch.empty? ? branch : nil
    end

    # SPM resolution only works when stripe-react-native-core builds as a dynamic
    # framework, so fail `pod install` with instructions otherwise.
    # 
    # Note: in the future we could explore a potential solutions that supports
    # static linkage, but for now we require host apps to use dynamic.
    #
    # Note: Pod::Target#build_type is a *private* reader in CocoaPods; only
    # the build_as_* predicates are public API.
    def verify_dynamic_linkage!(pod_target)
      return if pod_target.build_as_dynamic_framework?

      current = if pod_target.build_as_framework?
                  'a static framework'
                elsif pod_target.build_as_dynamic?
                  'a dynamic library'
                else
                  'a static library'
                end
      raise Pod::Informative, <<~MESSAGE
        [stripe-react-native] Resolving the Stripe iOS SDK through Swift Package
        Manager requires dynamic frameworks, but #{pod_target.pod_name} is building as
        #{current}. To fix, add `use_frameworks! :linkage => :dynamic` to your Podfile
        (for Expo, set `"useFrameworks": "dynamic"` via the expo-build-properties plugin).

        If Expo still reports static linkage with dynamic frameworks enabled,
        upgrade to Expo 58.0.19 or later (expo-modules-autolinking 58.0.15 or later).
        Earlier Expo versions with precompiled modules enabled can override
        the dynamic-framework setting. Update your dependencies and lockfile,
        then rerun `npx expo prebuild --platform ios`, keeping dynamic frameworks enabled.
      MESSAGE
    end

    # Locates the XCRemoteSwiftPackageReference that React Native's
    # `react_native_post_install` should have written into Pods.xcodeproj
    # (triggered by the `spm_dependency` call in our podspec). Its absence
    # means the Podfile's post_install never called react_native_post_install
    # (which is possible if the user made changes to the Podfile), and the build
    # would otherwise fail later.
    def find_package_reference!(installer)
      url = package_url
      package = installer.pods_project.root_object.package_references.find do |ref|
        # Local package references respond to :path instead of :repositoryURL;
        # guard so a mixed project can't crash the lookup.
        ref.respond_to?(:repositoryURL) && ref.repositoryURL == url
      end
      return package if package

      raise Pod::Informative, <<~MESSAGE
        [stripe-react-native] The Stripe iOS Swift package was not added to the
        Pods project. Make sure your Podfile's post_install block calls
        `react_native_post_install` (this is part of the standard React Native
        template).
      MESSAGE
    end

    # Adds the StripeCryptoOnramp product dependency to the pod's native
    # target when (and only when) the app installs the Onramp subspec.
    #
    # This can't live in the podspec because React Native's SPM manager keys
    # `spm_dependency` registrations by spec name and later looks up Pods
    # project targets by that same name. Subspecs don't get their own targets
    # (they merge into the root pod target), so a registration made against
    # "stripe-react-native/Onramp" never matches a target and is silently
    # dropped. Declaring the product at the root instead would link Onramp
    # into every app. The Onramp-only fallback pod dependency in the podspec
    # has the same conditionality via subspec selection; this reproduces it
    # for SPM by inspecting which subspecs the installer actually resolved.
    #
    # This mirrors what react-native/scripts/cocoapods/spm.rb does when it
    # links products (find-or-create the reference, then attach), so the
    # object shapes stay consistent with the core-product entries.
    def link_onramp_product(installer, pod_target, package)
      return unless pod_target.specs.any? { |spec| spec.name == ONRAMP_SUBSPEC }

      enable_package_trait(package, ONRAMP_TRAIT)

      native_target = installer.pods_project.targets.find { |target| target.name == pod_target.label }
      return if native_target.nil?
      # Idempotency: podspecs can be evaluated multiple times per install, and
      # nothing prevents this hook from running against a project that already
      # has the product attached.
      return if native_target.package_product_dependencies.any? { |dep| dep.product_name == ONRAMP_PRODUCT }

      product = installer.pods_project.new(Xcodeproj::Project::Object::XCSwiftPackageProductDependency)
      product.package = package
      product.product_name = ONRAMP_PRODUCT
      native_target.package_product_dependencies << product
    end

    # React Native's spm.rb attaches each product to the pod target whose name
    # is the spec name. StripePayments therefore lands on stripe-react-native-core,
    # and that target's link line is the one that contains
    # StripePayments_-*_PackageProduct. stripe_spm_link.sh re-exports that token
    # when it is already an argument. It also drops StripePayments.o, StripeCore.o,
    # and Stripe3DS2.o from a link file list when the token is absent, so the
    # payments binary does not keep a second image. A file list with none of
    # those objects is forwarded unchanged, unless it already lists an object
    # the wrapper reexports. StripeApplePay, StripePaymentSheet, and
    # StripePaymentsUI are automatic: the wrapper keeps -reexport_framework
    # when Name.framework is on a -F path. Otherwise it reexports Name.o from
    # that directory or from the products directory that contains it, and
    # drops that path from the link file list so the linker sees it once.
    # The umbrella declares StripeFinancialConnections only and is not
    # pointed at the wrapper.
    #
    # StripePaymentSheet, StripePaymentsUI, and StripeApplePay are static and
    # depend on StripePayments, StripeCore, and Stripe3DS2. Linking them compiles
    # those same objects into the payments binary, so that target gets the
    # wrapper too. StripeIssuing is static and depends on StripeCore,
    # StripePayments, and StripePaymentsUI. Linking that one product compiles
    # StripePayments.o, StripeCore.o, and Stripe3DS2.o into the issuing binary,
    # which would define a second STPAPIClient.shared beside core's dynamic
    # image, and it also compiles StripePaymentsUI.o. The wrapper drops the
    # dynamic product's objects. The payments pod owns StripePaymentsUI and
    # reexports it, so when that pod is present the issuing link also drops
    # StripePaymentsUI.o. Issuing's product is a dynamic framework (SPM mode
    # refuses static linkage; CocoaPods sets MACH_O_TYPE=staticlib only for
    # static frameworks). ld's default is -undefined error, so the wrapper
    # then links the payments framework that owns the object. When the
    # payments pod is absent the issuing link keeps StripePaymentsUI.o. The
    # issuing pod declares only StripeIssuing, so this does not attach
    # StripePayments or StripePaymentsUI to that target.
    def use_single_stripe_payments_image!(installer)
      script = File.expand_path('stripe_spm_link.sh', __dir__)
      watched = %w[StripePayments StripePaymentSheet StripePaymentsUI StripeApplePay StripeIssuing]
      payments_native = installer.pods_project.targets.find do |target|
        target.respond_to?(:name) && target.name == PAYMENTS_POD_NAME
      end
      installer.pods_project.targets.each do |native|
        next unless native.respond_to?(:package_product_dependencies)
        next unless native.respond_to?(:build_configurations)

        product_names = native.package_product_dependencies.map(&:product_name)
        next if (product_names & watched).empty?

        issuing = product_names.include?('StripeIssuing')
        # The payments framework must exist before ld reads it. This is not a
        # podspec dependency, so an issuing-only install does not pull the
        # payments pod in.
        if issuing && payments_native && native != payments_native && native.respond_to?(:add_dependency)
          native.add_dependency(payments_native)
        end
        native.build_configurations.each do |config|
          config.build_settings['LD'] = script
          config.build_settings['LDPLUSPLUS'] = script
          next unless issuing && payments_native

          mark_issuing_link_for_payments_pod!(config)
        end
      end
    end

    # Tells stripe_spm_link.sh that stripe-react-native-payments is installed.
    # $(inherited) keeps the xcconfig's flags; the marker is not a linker option.
    # The search path is the payments pod's configuration build directory,
    # which contains StripeReactNativePayments.framework. The wrapper's
    # resolution flag looks there and does not copy StripePaymentsUI.o.
    def mark_issuing_link_for_payments_pod!(config)
      append_inherited_build_setting(config, 'OTHER_LDFLAGS', PAYMENTS_POD_LINK_MARKER)
      append_inherited_build_setting(
        config,
        'FRAMEWORK_SEARCH_PATHS',
        "$(PODS_CONFIGURATION_BUILD_DIR)/#{PAYMENTS_POD_NAME}"
      )
    end

    def append_inherited_build_setting(config, key, flag)
      current = config.build_settings[key].to_s
      return if current.include?(flag)

      inherited = current.include?('$(inherited)') ? current : "$(inherited) #{current}".strip
      config.build_settings[key] = "#{inherited} #{flag}".strip
    end

    # Enables a package trait on the Swift package reference, written the way
    # Xcode 26.4+ stores it (`traits = ( Identity, );`). stripe-ios defines no
    # default traits, so the list only needs the traits we enable.
    def enable_package_trait(package, trait)
      define_package_traits_attribute
      traits = package.traits || []
      package.traits = traits + [trait] unless traits.include?(trait)
    end

    # Xcodeproj (as of 1.28) doesn't model package traits, and only reads and
    # writes the attributes a class declares, so declare `traits` on
    # XCRemoteSwiftPackageReference. The class memoizes its attribute lists,
    # which must be reset for the new attribute to be serialized.
    def define_package_traits_attribute
      klass = Xcodeproj::Project::Object::XCRemoteSwiftPackageReference
      return if klass.method_defined?(:traits)

      klass.send(:attribute, :traits, Array)
      %i[@full_attributes @simple_attributes].each do |cache|
        klass.remove_instance_variable(cache) if klass.instance_variable_defined?(cache)
      end
    end

    # Installs (or refreshes) the embed phase on every app target that links
    # stripe-react-native-core. Comparing shell_script means a new SDK version that changes
    # EMBED_SCRIPT rewrites the phase in place, while an unchanged script
    # leaves the user's project untouched (keeping repeat `pod install` runs
    # diff-free).
    def add_embed_phase(installer)
      each_user_app_target(installer) do |user_target|
        phase = user_target.shell_script_build_phases.find { |p| p.name == EMBED_PHASE_NAME }
        next false if phase && phase.shell_script == EMBED_SCRIPT

        phase ||= user_target.new_shell_script_build_phase(EMBED_PHASE_NAME)
        phase.shell_path = '/bin/sh'
        phase.shell_script = EMBED_SCRIPT
        # The phase has no input/output file lists (the set of frameworks
        # isn't knowable statically), so mark it always-run to avoid Xcode's
        # "will be run during every build" warning turning into a skipped
        # phase under build-phase fingerprinting. (The attribute exists on
        # every Xcodeproj a supported CocoaPods can load — see
        # MINIMUM_COCOAPODS_VERSION.)
        phase.always_out_of_date = '1'
        true
      end
    end

    # Inverse of add_embed_phase, used when SPM mode is off. Needed so that
    # if the user opts out of SPM resolution they aren't left with a harmless
    # but confusing dead build phase in their project.
    def remove_embed_phase(installer)
      each_user_app_target(installer) do |user_target|
        phase = user_target.shell_script_build_phases.find { |p| p.name == EMBED_PHASE_NAME }
        next false if phase.nil?

        phase.remove_from_project
        true
      end
    end

    # Yields every application target that links stripe-react-native-core;
    # saves the containing project when the block returns true for any target.
    #
    # Only :application targets are considered: unit-test and extension
    # targets don't embed these frameworks (tests load them from the host
    # app). Saving only on change keeps no-op installs from rewriting the
    # user's project file.
    def each_user_app_target(installer)
      installer.aggregate_targets.each do |aggregate_target|
        next unless aggregate_target.pod_targets.any? { |target| target.pod_name == CORE_POD_NAME }

        # user_project is nil for non-integrating installs (e.g.
        # `integrate_targets: false` setups); nothing to embed into there.
        project = aggregate_target.user_project
        next if project.nil?

        changed = false
        aggregate_target.user_targets.each do |user_target|
          next unless user_target.respond_to?(:symbol_type) && user_target.symbol_type == :application

          changed = true if yield(user_target)
        end
        project.save if changed
      end
    end
  end
end

# True when the Stripe iOS SDK should be resolved through Swift Package
# Manager for this install. Evaluated by the podspec.
#
# All supported React Native versions provide `spm_dependency`.
#
# Reject the legacy opt-out explicitly so existing Podfiles fail with migration
# instructions before attempting to resolve Stripe pods that no longer exist.
# A value of false still gets SPM resolution as expected.
def stripe_spm_enabled?
  if defined?($StripeDisableSPM) && $StripeDisableSPM == true
    raise Pod::PlainInformative, <<~MESSAGE.chomp
      [stripe-react-native] $StripeDisableSPM is no longer supported because the
      Stripe iOS SDK no longer supports CocoaPods resolution. Remove
      `$StripeDisableSPM = true` from your Podfile and add
      `use_frameworks! :linkage => :dynamic` to use Swift Package Manager
    MESSAGE
  end

  true
end

# Declares the stripe-ios Swift package on the given (root) spec and switches
# this file's installer hooks into active mode. Called from the podspec. The
# CocoaPods version check comes first so that an unsupported CocoaPods fails
# the install before anything is activated or declared.
def stripe_spm_activate!(spec, version:)
  StripeSPM.verify_cocoapods_version!
  StripeSPM.activate!(version)
  spm_dependency(
    spec,
    url: StripeSPM.package_url,
    requirement: StripeSPM.requirement,
    products: StripeSPM::CORE_PRODUCTS
  )
end

# Install the Pod::Installer hooks (once) as soon as the podspec requires
# this file.
#
# The re-hook guards check both public and private visibility: the original
# methods are private in CocoaPods, and `alias_method` preserves visibility,
# so a plain `method_defined?` check would miss the alias and re-hook on a
# second load. (`require` normally dedupes by path; this protects against the
# same file being loaded from two paths.) The wrappers are made private again
# afterwards to leave the class shaped as CocoaPods defined it.
if defined?(Pod::Installer)
  installer_class = Pod::Installer

  # CocoaPods has invoked post_integrate hooks (at the end of
  # integrate_user_project) since 1.10 (MINIMUM_COCOAPODS_VERSION). On older
  # CocoaPods the method doesn't exist, so it can't be hooked — and nothing
  # is lost by not hooking it: SPM mode refuses to activate there
  # (verify_cocoapods_version!), and the CocoaPods fallback's only work at
  # this stage is removing an embed phase left behind by an earlier SPM-mode
  # install, which can't have happened on a CocoaPods this old. So this
  # existence check is not a second code path; it only keeps the file
  # loadable — and the fallback usable — on CocoaPods versions SPM mode
  # doesn't support.
  #
  # Podfiles that set `integrate_targets: false` never reach post_integrate
  # either (CocoaPods skips integrate_user_project entirely), which is fine:
  # without integration there is no user project to embed into.
  post_integrate_supported =
    installer_class.method_defined?(:run_podfile_post_integrate_hooks) ||
    installer_class.private_method_defined?(:run_podfile_post_integrate_hooks)

  unless installer_class.method_defined?(:stripe_spm_original_run_podfile_post_install_hooks) ||
         installer_class.private_method_defined?(:stripe_spm_original_run_podfile_post_install_hooks)
    post_install_was_private = installer_class.private_method_defined?(:run_podfile_post_install_hooks)
    installer_class.class_eval do
      alias_method :stripe_spm_original_run_podfile_post_install_hooks, :run_podfile_post_install_hooks

      define_method(:run_podfile_post_install_hooks) do
        # The UUID guard must run before the regular hooks: it is defending
        # against object creation *inside* react_native_post_install. (It
        # no-ops in the CocoaPods fallback, like the rest of this stage.)
        # Soft failure only — it pokes CocoaPods internals, and a CocoaPods
        # release changing those must not break `pod install`.
        begin
          StripeSPM.ensure_uuid_counter_safe(self)
        rescue StandardError => e
          if defined?(Pod::UI)
            Pod::UI.warn "[stripe-react-native] Couldn't guard the Pods project's UUID counter " \
                         "(#{e.class}: #{e.message}). If this install leaves Pods.xcodeproj " \
                         'unopenable by Xcode, delete ios/Pods and report the error at ' \
                         'https://github.com/stripe/stripe-react-native/issues.'
          end
        end
        # Run the regular hooks next: react_native_post_install (called from
        # the user's post_install block) writes the Swift package references
        # that the integrity check and the Pods-project stage build on.
        result = stripe_spm_original_run_podfile_post_install_hooks
        # We deliberately fail because continuing past a corrupted project would
        # still cause an Xcode error later.
        StripeSPM.verify_pods_project_integrity!(self)
        StripeSPM.apply_pods_project(self)
        result
      end
    end
    installer_class.send(:private, :run_podfile_post_install_hooks) if post_install_was_private
  end

  if post_integrate_supported &&
     !installer_class.method_defined?(:stripe_spm_original_run_podfile_post_integrate_hooks) &&
     !installer_class.private_method_defined?(:stripe_spm_original_run_podfile_post_integrate_hooks)
    post_integrate_was_private = installer_class.private_method_defined?(:run_podfile_post_integrate_hooks)
    installer_class.class_eval do
      alias_method :stripe_spm_original_run_podfile_post_integrate_hooks, :run_podfile_post_integrate_hooks

      define_method(:run_podfile_post_integrate_hooks) do
        # Apply and save our changes first so the user's post_integrate block
        # (if any) can customize the result.
        StripeSPM.apply_user_project(self)
        stripe_spm_original_run_podfile_post_integrate_hooks
      end
    end
    installer_class.send(:private, :run_podfile_post_integrate_hooks) if post_integrate_was_private
  end
end
