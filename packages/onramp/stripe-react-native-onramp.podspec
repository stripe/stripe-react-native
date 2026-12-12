require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native-onramp requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

# Keep in sync with stripe_version in stripe-react-native.podspec.
stripe_version = '27.0.0'

Pod::Spec.new do |s|
  s.name         = 'stripe-react-native-onramp'
  s.module_name  = 'StripeReactNativeOnramp'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = package['repository']
  s.license      = 'MIT'
  s.authors      = 'Stripe'
  s.platforms    = { :ios => '15.0' }
  s.source       = { :git => 'https://github.com/stripe/stripe-react-native.git', :tag => s.version.to_s }
  s.source_files = 'ios/**/*.{h,m,mm,swift}'
  s.exclude_files = 'ios/Tests/**'
  # The module header imports the codegen umbrella. Keep it out of the public header.
  s.private_header_files = 'ios/**/*.h'
  s.dependency 'stripe-react-native-core'
  # ErrorType is StripeReactNativePayments. The umbrella compile imported that module.
  s.dependency 'stripe-react-native-payments'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'USE_HEADERMAP' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'HEADER_SEARCH_PATHS' => '$(inherited) $(PODS_TARGET_SRCROOT)/ios',
    'FRAMEWORK_SEARCH_PATHS' => '$(inherited) $(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks',
    # Onramp Swift imports StripeReactNativePayments. That generated header
    # @imports StripeApplePay, then StripePayments and StripePaymentsUI.
    # StripeApplePay-Swift.h and StripePayments-Swift.h @import StripeCore.
    # Those clang modules live in GeneratedModuleMaps, not in the product
    # frameworks. Linking the products does not pass the maps to Swift; the
    # umbrella target already lists them in OTHER_SWIFT_FLAGS for the same
    # header. Keep that list here so this target can compile it.
    'OTHER_SWIFT_FLAGS' => '$(inherited) -Xcc -fmodule-map-file=$(OBJROOT)/GeneratedModuleMaps$(EFFECTIVE_PLATFORM_NAME)/StripeApplePay.modulemap -Xcc -fmodule-map-file=$(OBJROOT)/GeneratedModuleMaps$(EFFECTIVE_PLATFORM_NAME)/StripeCore.modulemap -Xcc -fmodule-map-file=$(OBJROOT)/GeneratedModuleMaps$(EFFECTIVE_PLATFORM_NAME)/StripePayments.modulemap -Xcc -fmodule-map-file=$(OBJROOT)/GeneratedModuleMaps$(EFFECTIVE_PLATFORM_NAME)/StripePaymentsUI.modulemap',
  }

  # StripeCryptoOnramp needs the Identity package trait. stripe_spm.rb enables
  # that trait when this pod is installed. Declaring the product here links it
  # on this target. spm_dependency ignores subspecs, which is why Onramp is its
  # own pod. StripeCryptoOnramp stays out of CORE_PRODUCTS.
  if defined?(spm_dependency)
    spm_dependency(
      s,
      url: 'https://github.com/stripe/stripe-ios-spm.git',
      requirement: { :kind => 'exactVersion', :version => stripe_version },
      products: ['StripeCryptoOnramp', 'StripePaymentSheet', 'StripePayments', 'StripePaymentsUI', 'StripeApplePay']
    )
  else
    s.dependency 'StripeCryptoOnramp', stripe_version
    s.dependency 'StripePaymentSheet', stripe_version
    s.dependency 'StripePayments', stripe_version
    s.dependency 'StripePaymentsUI', stripe_version
    s.dependency 'StripeApplePay', stripe_version
  end

  install_modules_dependencies(s)
end
