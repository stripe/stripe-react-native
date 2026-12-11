require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))
# Keep in sync with stripe_version in stripe-react-native.podspec.
stripe_version = '27.0.0'

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native-issuing requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

Pod::Spec.new do |s|
  s.name         = 'stripe-react-native-issuing'
  s.module_name  = 'StripeReactNativeIssuing'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = package['repository']
  s.license      = 'MIT'
  s.authors      = 'Stripe'
  s.platforms    = { :ios => '15.0' }
  s.source       = { :git => 'https://github.com/stripe/stripe-react-native.git', :tag => s.version.to_s }
  s.source_files = [
    'ios/StripeIssuingModule.h',
    'ios/StripeIssuingModule.mm',
    'ios/StripeSwiftInterop.h',
    'ios/StripeIssuingAddToWalletButtonComponentView.h',
    'ios/StripeIssuingAddToWalletButtonComponentView.mm',
    'ios/IssuingWallet.swift',
    'ios/IssuingAddToWalletButtonView.swift',
    'ios/StripeIssuingClient.swift',
  ]
  # RCTViewComponentView.h includes Fabric C++ (<atomic>, <tuple>). A public
  # header puts that include in the umbrella, and Swift then fails to build
  # the Objective-C module. Keep every header out of the umbrella.
  s.private_header_files = 'ios/**/*.h'
  s.frameworks = 'PassKit'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    # Same as stripe-react-native-core: SPM products land under PackageFrameworks.
    'FRAMEWORK_SEARCH_PATHS' => '$(inherited) $(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks',
  }
  s.dependency 'stripe-react-native-core'

  if defined?(spm_dependency)
    spm_dependency(
      s,
      url: 'https://github.com/stripe/stripe-ios-spm.git',
      requirement: { :kind => 'exactVersion', :version => stripe_version },
      products: ['StripeIssuing']
    )
  else
    s.dependency 'StripeIssuing', stripe_version
  end

  install_modules_dependencies(s)
end
