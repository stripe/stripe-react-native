require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native-payments requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

# The legacy stripe-react-native pod also exports StripePayments. An app that
# links both sets STRIPE_LEGACY_PAYMENTS_MODULE=1 so this pod compiles without
# registering a second module under that name.
legacy_root = ENV['STRIPE_LEGACY_PAYMENTS_MODULE'] == '1'
preprocessor_definitions = '$(inherited)'
if legacy_root
  preprocessor_definitions += ' STRIPE_LEGACY_PAYMENTS_MODULE=1'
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
  ]
  s.private_header_files = 'ios/StripePaymentsModule.h'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'GCC_PREPROCESSOR_DEFINITIONS' => preprocessor_definitions,
  }

  install_modules_dependencies(s)
end
