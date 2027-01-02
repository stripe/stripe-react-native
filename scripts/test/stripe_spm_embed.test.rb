#!/usr/bin/env ruby
# frozen_string_literal: true

require 'fileutils'
require 'open3'
require 'tmpdir'

spm = File.join(File.expand_path('../..', __dir__), 'packages/core/stripe_spm.rb')
text = File.read(spm)
abort 'stripe_spm.rb still documents a core-only install' if text.match?(/core-only/i)
abort 'stripe_spm.rb still says an install can omit the umbrella' if text.include?('not include the umbrella')
script = text[/EMBED_SCRIPT = <<~'SCRIPT'\.freeze\n(.*?)\n  SCRIPT/m, 1]
abort 'EMBED_SCRIPT not found' if script.nil?
script = script.gsub(/^    /, '')

def framework(dir, name, bundle_id)
  FileUtils.mkdir_p(File.join(dir, name))
  binary = File.join(dir, name, File.basename(name, '.framework'))
  FileUtils.cp('/usr/lib/libobjc-trampolines.dylib', binary)
  File.write(File.join(dir, name, 'Info.plist'), <<~XML)
    <?xml version="1.0" encoding="UTF-8"?>
    <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
    <plist version="1.0"><dict>
      <key>CFBundleIdentifier</key><string>#{bundle_id}</string>
    </dict></plist>
  XML
end

Dir.mktmpdir('stripe-spm-embed') do |work|
  search = File.join(work, 'PackageFrameworks')
  dest_root = File.join(work, 'Build')
  framework(search, 'StripePayments.framework', 'com.stripe.payments')
  framework(search, 'StripePayments_demo_PackageProduct.framework', 'com.stripe.payments')
  env = {
    'TARGET_BUILD_DIR' => dest_root,
    'FRAMEWORKS_FOLDER_PATH' => 'Frameworks',
    'BUILT_PRODUCTS_DIR' => work,
    'OBJROOT' => File.join(work, 'missing'),
    'PLATFORM_NAME' => 'iphonesimulator'
  }
  File.write(File.join(work, 'embed.sh'), script)
  _out, err, status = Open3.capture3(env, 'bash', File.join(work, 'embed.sh'))
  abort err unless status.success?
  chosen = File.join(dest_root, 'Frameworks', 'StripePayments.framework')
  rejected = File.join(dest_root, 'Frameworks', 'StripePayments_demo_PackageProduct.framework')
  abort 'StripePayments.framework was not embedded' unless File.directory?(chosen)
  abort 'PackageProduct framework was embedded beside StripePayments.framework' if File.directory?(rejected)
end

Dir.mktmpdir('stripe-spm-embed-product') do |work|
  search = File.join(work, 'PackageFrameworks')
  dest_root = File.join(work, 'Build')
  framework(search, 'StripePayments_demo_PackageProduct.framework', 'com.stripe.payments')
  env = {
    'TARGET_BUILD_DIR' => dest_root,
    'FRAMEWORKS_FOLDER_PATH' => 'Frameworks',
    'BUILT_PRODUCTS_DIR' => work,
    'OBJROOT' => File.join(work, 'missing'),
    'PLATFORM_NAME' => 'iphonesimulator'
  }
  File.write(File.join(work, 'embed.sh'), script)
  _out, err, status = Open3.capture3(env, 'bash', File.join(work, 'embed.sh'))
  abort err unless status.success?
  chosen = File.join(dest_root, 'Frameworks', 'StripePayments_demo_PackageProduct.framework')
  abort 'PackageProduct framework was not embedded' unless File.directory?(chosen)
end

load spm
root = File.expand_path('../..', __dir__)
pinned = File.read(File.join(root, 'stripe-react-native.podspec'))[/^stripe_version = '([^']+)'/, 1]
resolved = StripeSPM.umbrella_stripe_ios_version(File.realpath(File.join(root, 'packages/core')))
abort "core resolved #{resolved}, umbrella pins #{pinned}" unless resolved == pinned
Dir.mktmpdir('stripe-ios-version') do |dir|
  core_dir = File.join(dir, 'react-native-core')
  umbrella = File.join(dir, 'stripe-react-native')
  FileUtils.mkdir_p(core_dir)
  FileUtils.mkdir_p(umbrella)
  File.write(File.join(umbrella, 'stripe-react-native.podspec'), "stripe_version = '28.2.0'\n")
  got = StripeSPM.umbrella_stripe_ios_version(core_dir)
  abort "sibling podspec resolved #{got}" unless got == '28.2.0'
end
Dir.mktmpdir('stripe-ios-version-missing') do |dir|
  begin
    StripeSPM.umbrella_stripe_ios_version(dir)
    abort 'missing umbrella podspec did not raise'
  rescue RuntimeError => e
    abort e.message unless e.message.include?('Install @stripe/stripe-react-native')
  end
end
StripeSPM.activate!('27.0.0')

Target = Struct.new(:pod_name)
BuildConfig = Struct.new(:build_settings)
FakeProduct = Struct.new(:product_name)
UmbrellaNativeTarget = Struct.new(:name, :build_configurations, :package_product_dependencies)
PodsProject = Struct.new(:targets)
Installer = Struct.new(:pod_targets, :pods_project)
$embed_calls = []

class << StripeSPM
  def verify_dynamic_linkage!(*)
    $embed_calls << :verify
  end

  def find_package_reference!(*)
    $embed_calls << :find
    :package
  end

  def enable_package_trait(*)
    $embed_calls << :trait
  end
end

def installer_with(*pod_names)
  products = []
  products << FakeProduct.new('StripePayments') if pod_names.include?('stripe-react-native')
  native = UmbrellaNativeTarget.new(
    'stripe-react-native',
    [BuildConfig.new({})],
    products
  )
  Installer.new(
    pod_names.map { |name| Target.new(name) },
    PodsProject.new([native])
  )
end

# The umbrella package owns the pin. This only checks the hook when the
# Onramp pod is absent: the Onramp trait stays off.
absent_onramp = installer_with('stripe-react-native-core')
StripeSPM.apply_pods_project(absent_onramp)
abort "absent Onramp pod enabled the Onramp trait: #{$embed_calls.inspect}" unless $embed_calls == %i[verify find]
abort 'absent Onramp pod set LD' unless absent_onramp.pods_project.targets[0].build_configurations[0].build_settings['LD'].nil?
$embed_calls.clear
umbrella_install = installer_with('stripe-react-native-core', 'stripe-react-native')
StripeSPM.apply_pods_project(umbrella_install)
abort "umbrella install without the Onramp pod enabled the Onramp trait: #{$embed_calls.inspect}" unless $embed_calls == %i[verify find]
$embed_calls.clear
onramp_install = installer_with('stripe-react-native-core', 'stripe-react-native', 'stripe-react-native-onramp')
StripeSPM.apply_pods_project(onramp_install)
abort "Onramp pod install skipped the Onramp trait: #{$embed_calls.inspect}" unless $embed_calls == %i[verify find trait]
link_script = File.expand_path('packages/core/stripe_spm_link.sh', root)
settings = umbrella_install.pods_project.targets[0].build_configurations[0].build_settings
abort "umbrella LD is #{settings['LD'].inspect}, not #{link_script}" unless settings['LD'] == link_script
abort "umbrella LDPLUSPLUS is #{settings['LDPLUSPLUS'].inspect}, not #{link_script}" unless settings['LDPLUSPLUS'] == link_script
$embed_calls.clear
StripeSPM.apply_pods_project(installer_with)
abort 'missing pods did not return' unless $embed_calls.empty?

phase_added = false
user_target = Object.new
def user_target.symbol_type
  :application
end

def user_target.shell_script_build_phases
  @phases ||= []
end

def user_target.new_shell_script_build_phase(name)
  phase = Struct.new(:name, :shell_path, :shell_script, :always_out_of_date).new(name)
  shell_script_build_phases << phase
  phase
end

project = Object.new
def project.save
  @saved = true
end

def project.saved?
  @saved == true
end

aggregate = Object.new
def aggregate.pod_targets
  @pod_targets
end

def aggregate.user_project
  @project
end

def aggregate.user_targets
  @user_targets
end

aggregate.instance_variable_set(:@pod_targets, [Target.new('stripe-react-native-core')])
aggregate.instance_variable_set(:@project, project)
aggregate.instance_variable_set(:@user_targets, [user_target])
user_installer = Object.new
def user_installer.aggregate_targets
  @aggregate_targets
end

def user_installer.pod_targets
  @pod_targets
end

user_installer.instance_variable_set(:@aggregate_targets, [aggregate])
user_installer.instance_variable_set(:@pod_targets, [Target.new('stripe-react-native-core')])
StripeSPM.apply_user_project(user_installer)
phase = user_target.shell_script_build_phases.find { |item| item.name == StripeSPM::EMBED_PHASE_NAME }
abort 'embed phase was not added' if phase.nil?
abort 'embed phase script is not EMBED_SCRIPT' unless phase.shell_script == StripeSPM::EMBED_SCRIPT
abort 'user project was not saved' unless project.saved?
