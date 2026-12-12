require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))
# Keep in sync with stripe_version in stripe-react-native.podspec.
stripe_version = '27.0.0'

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native-financial-connections requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

Pod::Spec.new do |s|
  s.name         = 'stripe-react-native-financial-connections'
  s.module_name  = 'StripeReactNativeFinancialConnections'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = package['repository']
  s.license      = 'MIT'
  s.authors      = 'Stripe'
  s.platforms    = { :ios => '15.0' }
  s.source       = { :git => 'https://github.com/stripe/stripe-react-native.git', :tag => s.version.to_s }
  s.source_files = [
    'ios/StripeFinancialConnectionsModule.h',
    'ios/StripeFinancialConnectionsModule.mm',
    'ios/StripeFinancialConnectionsClient.swift',
  ]
  s.private_header_files = 'ios/StripeFinancialConnectionsModule.h'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    # Same as stripe-react-native-core: SPM products land under PackageFrameworks.
    'FRAMEWORK_SEARCH_PATHS' => '$(inherited) $(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks',
    # Bank-account collection calls STPAPIClient. Core links that product.
    # This pod does not declare it again. The module map lets this target compile.
    'OTHER_SWIFT_FLAGS' => '$(inherited) -Xcc -fmodule-map-file=$(OBJROOT)/GeneratedModuleMaps$(EFFECTIVE_PLATFORM_NAME)/StripePayments.modulemap',
  }
  s.dependency 'stripe-react-native-core'

  if defined?(spm_dependency)
    spm_dependency(
      s,
      url: 'https://github.com/stripe/stripe-ios-spm.git',
      requirement: { :kind => 'exactVersion', :version => stripe_version },
      products: ['StripeFinancialConnections']
    )
  else
    s.dependency 'StripeFinancialConnections', stripe_version
  end

  install_modules_dependencies(s)
end
