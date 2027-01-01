require 'json'
# CocoaPods loads this file through example/node_modules, so __dir__ is the
# symlink. realpath is the package directory.
_here = File.realpath(__dir__)
_spm = File.join(_here, 'stripe_spm.rb')
require _spm

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))
# The umbrella podspec owns this pin. Reading it here keeps one stripe-ios
# version when both pods register the same package URL.
stripe_version = StripeSPM.umbrella_stripe_ios_version(_here)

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
    'ios/IntentResultMappers.swift',
    'ios/Errors.swift',
  ]
  s.private_header_files = 'ios/StripeCoreSdk.h'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'FRAMEWORK_SEARCH_PATHS' => '$(inherited) $(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks',
  }

  # stripe-ios does not publish a StripeCore product. The StripePayments
  # product depends on the StripeCore target, and that is how core links
  # STPAPIClient and the rest of that surface.
  if defined?(spm_dependency)
    StripeSPM.verify_cocoapods_version!
    StripeSPM.activate!(stripe_version) if stripe_spm_enabled?
    spm_dependency(
      s,
      url: StripeSPM.package_url,
      requirement: StripeSPM.requirement,
      products: ['StripePayments']
    )
  else
    s.dependency 'StripePayments', stripe_version
  end

  install_modules_dependencies(s)
end
