require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native-payments requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

# Keep in sync with stripe_version in stripe-react-native.podspec.
stripe_version = '27.0.0'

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
    # framework is on a -F path. Otherwise it reexports the object from the
    # products directory that contains that path.
    'OTHER_LDFLAGS' => '$(inherited) -Wl,-reexport_framework,StripePaymentSheet -Wl,-reexport_framework,StripePaymentsUI -Wl,-reexport_framework,StripeApplePay',
  }

  if defined?(spm_dependency)
    spm_dependency(
      s,
      url: 'https://github.com/stripe/stripe-ios-spm.git',
      requirement: { :kind => 'exactVersion', :version => stripe_version },
      products: ['StripePaymentsUI', 'StripePaymentSheet', 'StripeApplePay']
    )
  else
    s.dependency 'StripePaymentsUI', stripe_version
    s.dependency 'StripePaymentSheet', stripe_version
    s.dependency 'StripeApplePay', stripe_version
  end

  install_modules_dependencies(s)
end
