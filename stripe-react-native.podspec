require 'json'
require 'open3'

# stripe_spm.rb ships in @stripe/react-native-core, beside that package's
# podspec. This package does not include that script. The app has to install
# @stripe/react-native-core.
core_package_json, core_resolve_stderr, core_resolve_status = Open3.capture3(
  'node',
  '-e',
  "process.stdout.write(require.resolve('@stripe/react-native-core/package.json', { paths: [process.argv[1]] }))",
  __dir__
)
unless core_resolve_status.success?
  detail = core_resolve_stderr.strip
  detail = " (#{detail})" unless detail.empty?
  raise "stripe-react-native could not resolve @stripe/react-native-core. Install @stripe/react-native-core next to this package.#{detail}"
end
_core_dir = File.dirname(core_package_json.strip)
_spm = File.join(_core_dir, 'stripe_spm.rb')
require _spm

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))
# Keep stripe_version in sync with https://github.com/stripe/stripe-identity-react-native/blob/main/stripe-identity-react-native.podspec
stripe_version = '27.2.0'

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

Pod::Spec.new do |s|
  s.name         = 'stripe-react-native'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = package['homepage']
  s.license      = package['license']
  s.authors      = package['author']

  s.platforms    = { ios: '15.0' }
  s.source       = { git: 'https://github.com/stripe/stripe-react-native.git', tag: s.version.to_s }

  # On React Native >= 0.75 the Stripe iOS SDK is resolved through Swift
  # Package Manager. The legacy CocoaPods dependency blocks below are retained
  # for possible ad hoc releases, but `$StripeDisableSPM = true` is rejected
  # because current Stripe iOS releases no longer support CocoaPods.
  # stripe_spm.rb documents the full mechanism.
  # `stripe_version` pins both paths to the same stripe-ios release.
  # This declares CORE_PRODUCTS on the umbrella. The dynamic-linkage check,
  # package-reference check, and embed phase run once from the core pod.
  # Onramp product linking stays here.
  stripe_spm_activate!(s, version: stripe_version) if stripe_spm_enabled?

  s.header_dir = 'stripe_react_native'
  s.pod_target_xcconfig = {
    'USE_HEADERMAP' => 'YES',
    'DEFINES_MODULE' => 'YES',
    'FRAMEWORK_SEARCH_PATHS' => '$(inherited) "${PODS_CONFIGURATION_BUILD_DIR}/PackageFrameworks" "${OBJROOT}/UninstalledProducts/${PLATFORM_NAME}" $(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++20',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
  }

  s.default_subspecs = 'Core', 'NewArch'

  s.subspec 'Core' do |core|
    core.source_files = 'ios/**/*.{h,m,mm,swift}'
    core.exclude_files = [ 'ios/Tests/', 'ios/NewArch/', 'ios/StripeOnrampSdk.h', 'ios/StripeOnrampSdk.mm', 'ios/OnrampErrors.swift' ]
    # Headers listed here stay out of the public umbrella header, for two
    # reasons:
    # - StripeSdk.h and StripeSwiftInterop.h contain c++ code, and the umbrella
    #   header is used by swift interop; StripeSwiftInterop.h in the umbrella
    #   will cause circular dependency issues.
    # - StripeSdkEventEmitterCompat.h imports React headers, which are
    #   non-modular. When the pod builds as a framework, a public header that
    #   imports React breaks every target that imports the module from native
    #   code (unit tests, for example) with "include of non-modular header
    #   inside framework module", unless that target sets
    #   CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES. Keeping every
    #   React-importing header private keeps the framework module
    #   self-contained.
    core.private_header_files = [ 'ios/StripeSdk.h', 'ios/StripeSwiftInterop.h', 'ios/StripeSdkEventEmitterCompat.h' ]
    core.dependency 'React-Core'
    core.dependency 'stripe-react-native-core'
    core.dependency 'stripe-react-native-payments'
    core.dependency 'stripe-react-native-connect'
    unless stripe_spm_enabled?
      # Legacy CocoaPods fallback, retained for possible ad hoc releases.
      # Keep in sync with StripeSPM::CORE_PRODUCTS in stripe_spm.rb — these are
      # two spellings of the same dependency set.
      core.dependency 'Stripe', stripe_version
      core.dependency 'StripePaymentSheet', stripe_version
      core.dependency 'StripePayments', stripe_version
      core.dependency 'StripePaymentsUI', stripe_version
      core.dependency 'StripeApplePay', stripe_version
      core.dependency 'StripeFinancialConnections', stripe_version
    end
  end

  s.subspec 'Onramp' do |onramp|
    onramp.source_files = [ 'ios/StripeOnrampSdk.h', 'ios/StripeOnrampSdk.mm', 'ios/OnrampErrors.swift' ]
    # Private for the same reasons as Core's StripeSdk.h: the header imports
    # the codegen umbrella (<rnstripe/rnstripe.h>, c++) and the React-importing
    # event emitter compat header, so exporting it would put non-modular
    # includes in the public umbrella header (see Core's private_header_files
    # comment).
    onramp.private_header_files = 'ios/StripeOnrampSdk.h'
    onramp.dependency 'stripe-react-native/Core'
    unless stripe_spm_enabled?
      # CocoaPods fallback. In SPM mode the StripeCryptoOnramp product is
      # linked at install time by stripe_spm.rb (link_onramp_product), because
      # spm_dependency declarations on subspecs are silently ignored.
      onramp.dependency 'StripeCryptoOnramp', stripe_version
    end
  end

  install_modules_dependencies(s)

  s.subspec "NewArch" do |ss|
    ss.source_files = "ios/NewArch/**/*.{h,m,mm}"
    # These headers contain c++ code so make sure they are private to avoid
    # being exported to the umbrella header, which is used by swift interop.
    # The pattern must stay scoped to this subspec's own files: CocoaPods
    # globs private_header_files against the entire pod root (for a
    # development pod, the whole repo), and an unscoped '**/*.h' can match
    # dangling header-store symlinks in example/ios/Pods left from a
    # previous install, crashing `pod install` on realpath.
    ss.private_header_files = 'ios/NewArch/**/*.h'
  end
end
