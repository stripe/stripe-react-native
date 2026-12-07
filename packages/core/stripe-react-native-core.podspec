require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))
# Keep in sync with stripe_version in stripe-react-native.podspec.
stripe_version = '26.16.1'

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native-core requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

Pod::Spec.new do |s|
  s.name         = 'stripe-react-native-core'
  s.module_name  = 'StripeReactNativeCore'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = package['repository']
  s.license      = 'MIT'
  s.authors      = 'Stripe'
  s.platforms    = { :ios => '15.0' }
  s.source       = { :git => 'https://github.com/stripe/stripe-react-native.git', :tag => s.version.to_s }
  s.source_files = [
    'ios/StripeCoreSdk.h',
    'ios/StripeCoreSdk.mm',
    'ios/StripeSdkModule.swift',
    'ios/StripeClientHolder.swift',
    'ios/ProcessClientGuard.swift',
    'ios/ThreeDSecureMapper.swift',
  ]
  s.private_header_files = 'ios/StripeCoreSdk.h'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'FRAMEWORK_SEARCH_PATHS' => '$(inherited) $(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks',
  }

  if defined?(spm_dependency)
    spm_dependency(
      s,
      url: 'https://github.com/stripe/stripe-ios-spm.git',
      requirement: { :kind => 'exactVersion', :version => stripe_version },
      products: ['StripePayments', 'StripePaymentsUI']
    )
  else
    s.dependency 'StripePayments', stripe_version
    s.dependency 'StripePaymentsUI', stripe_version
  end

  install_modules_dependencies(s)
end
