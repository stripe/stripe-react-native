require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

if ENV['RCT_NEW_ARCH_ENABLED'] == '0'
  raise 'stripe-react-native-connect requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
end

Pod::Spec.new do |s|
  s.name         = 'stripe-react-native-connect'
  s.module_name  = 'StripeReactNativeConnect'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = package['repository']
  s.license      = 'MIT'
  s.authors      = 'Stripe'
  s.platforms    = { :ios => '15.0' }
  s.source       = { :git => 'https://github.com/stripe/stripe-react-native.git', :tag => s.version.to_s }
  s.source_files = 'ios/**/*.{h,m,mm,swift}'
  s.exclude_files = 'ios/Tests/**'
  # Component headers include C++ and the generated Swift header.
  s.private_header_files = 'ios/**/*.h'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'USE_HEADERMAP' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'HEADER_SEARCH_PATHS' => '$(inherited) $(PODS_TARGET_SRCROOT)/ios',
  }

  install_modules_dependencies(s)
end
