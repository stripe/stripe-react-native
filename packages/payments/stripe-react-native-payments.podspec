require 'json'
require 'open3'

# stripe_spm.rb ships in @stripe/react-native-core. This package depends on
# that pod and reads the same Swift-package helpers.
core_package_json, core_resolve_stderr, core_resolve_status = Open3.capture3(
  'node',
  '-e',
  "process.stdout.write(require.resolve('@stripe/react-native-core/package.json', { paths: [process.argv[1]] }))",
  __dir__
)
unless core_resolve_status.success?
  detail = core_resolve_stderr.strip
  detail = " (#{detail})" unless detail.empty?
  raise "stripe-react-native-payments could not resolve @stripe/react-native-core. Install @stripe/react-native-core next to this package.#{detail}"
end
_core_dir = File.realpath(File.dirname(core_package_json.strip))
require File.join(_core_dir, 'stripe_spm.rb')

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))
# The umbrella podspec owns this pin. Reading it here keeps one stripe-ios
# version when the payments pod registers the same package URL.
stripe_version = StripeSPM.umbrella_stripe_ios_version(_core_dir)

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native-payments requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

Pod::Spec.new do |s|
  s.name         = 'stripe-react-native-payments'
  s.module_name  = 'StripeReactNativePayments'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = package['repository']
  s.license      = 'MIT'
  s.authors      = 'Stripe'
  s.platforms    = { :ios => '15.0' }
  s.source       = { :git => 'https://github.com/stripe/stripe-react-native.git', :tag => s.version.to_s }
  s.source_files = [
    'ios/StripePaymentsModule.h',
    'ios/StripePaymentsModule.mm',
    'ios/**/*.{h,m,mm,swift}',
  ]
  s.exclude_files = 'ios/Tests/**'
  # Component headers include C++ and the generated Swift header. Keep them
  # out of the public umbrella.
  s.private_header_files = 'ios/**/*.h'
  s.dependency 'stripe-react-native-core'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'USE_HEADERMAP' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'HEADER_SEARCH_PATHS' => '$(inherited) $(PODS_TARGET_SRCROOT)/ios',
    'FRAMEWORK_SEARCH_PATHS' => '$(inherited) $(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks',
    # Tests link this framework and name StripePaymentSheet types. Reexport
    # the products this pod links so those references resolve. These three
    # are automatic libraries: the example lane emits frameworks, and Expo
    # SDK 58 emits object files for StripePaymentSheet, StripePaymentsUI, and
    # StripeApplePay. stripe_spm_link.sh keeps -reexport_framework when the
    # framework is on a -F path, including a hashed PackageProduct name.
    # Otherwise it reexports the object from the products directory that
    # contains that path.
    'OTHER_LDFLAGS' => '$(inherited) -Wl,-reexport_framework,StripePaymentSheet -Wl,-reexport_framework,StripePaymentsUI -Wl,-reexport_framework,StripeApplePay',
  }

  if defined?(spm_dependency)
    StripeSPM.verify_cocoapods_version!
    StripeSPM.activate!(stripe_version) if stripe_spm_enabled?
    spm_dependency(
      s,
      url: StripeSPM.package_url,
      requirement: StripeSPM.requirement,
      products: ['StripePaymentsUI', 'StripePaymentSheet', 'StripeApplePay']
    )
  else
    s.dependency 'StripePaymentsUI', stripe_version
    s.dependency 'StripePaymentSheet', stripe_version
    s.dependency 'StripeApplePay', stripe_version
  end

  install_modules_dependencies(s)
end
