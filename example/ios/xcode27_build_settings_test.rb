#!/usr/bin/env ruby
# frozen_string_literal: true

require 'fileutils'
require 'pathname'
require 'tmpdir'
require_relative 'xcode27_build_settings'

Config = Struct.new(:build_settings)

def assert(condition, message)
  raise "assertion failed: #{message}" unless condition
end

def flag_line(config, key)
  value = config.build_settings[key]
  return "#{key} unset" if value.nil?

  "#{key} = #{Array(value).join(' ')}"
end

def apply(prebuilt)
  previous = ENV['RCT_USE_PREBUILT_RNCORE']
  ENV['RCT_USE_PREBUILT_RNCORE'] = prebuilt
  config = Config.new({})
  apply_xcode27_incomplete_umbrella_fixes(config)
  config
ensure
  if previous.nil?
    ENV.delete('RCT_USE_PREBUILT_RNCORE')
  else
    ENV['RCT_USE_PREBUILT_RNCORE'] = previous
  end
end

prebuilt = apply('1')
puts flag_line(prebuilt, 'OTHER_CFLAGS')
puts flag_line(prebuilt, 'OTHER_CPLUSPLUSFLAGS')
puts flag_line(prebuilt, 'OTHER_SWIFT_FLAGS')
puts flag_line(prebuilt, 'SWIFT_ENABLE_EXPLICIT_MODULES')
puts flag_line(prebuilt, 'CLANG_ENABLE_EXPLICIT_MODULES')

assert prebuilt.build_settings['OTHER_CFLAGS'].include?('-Wno-incomplete-umbrella'),
       'OTHER_CFLAGS must include -Wno-incomplete-umbrella'
assert prebuilt.build_settings['OTHER_CPLUSPLUSFLAGS'].include?('-Wno-incomplete-umbrella'),
       'OTHER_CPLUSPLUSFLAGS must include -Wno-incomplete-umbrella so .mm compiles see it'
swift = prebuilt.build_settings['OTHER_SWIFT_FLAGS']
assert swift.each_cons(2).include?(['-Xcc', '-Wno-incomplete-umbrella']),
       'pod Swift targets need -Xcc -Wno-incomplete-umbrella on OTHER_SWIFT_FLAGS'
assert !prebuilt.build_settings.key?('SWIFT_ENABLE_EXPLICIT_MODULES'),
       'prebuilt core must not force SWIFT_ENABLE_EXPLICIT_MODULES off'
assert !prebuilt.build_settings.key?('CLANG_ENABLE_EXPLICIT_MODULES'),
       'prebuilt core must not force CLANG_ENABLE_EXPLICIT_MODULES off'

from_source = apply('0')
assert from_source.build_settings['SWIFT_ENABLE_EXPLICIT_MODULES'] == 'NO',
       'from-source builds still turn SWIFT_ENABLE_EXPLICIT_MODULES off'
assert from_source.build_settings['CLANG_ENABLE_EXPLICIT_MODULES'] == 'NO',
       'from-source builds still turn CLANG_ENABLE_EXPLICIT_MODULES off'
assert from_source.build_settings['OTHER_CPLUSPLUSFLAGS'].include?('-Wno-incomplete-umbrella'),
       'from-source builds still pass the umbrella warning to C++'

# Default fetch is prebuilt on, matching the Podfile's ENV.fetch default.
ENV.delete('RCT_USE_PREBUILT_RNCORE')
default_config = Config.new({})
apply_xcode27_incomplete_umbrella_fixes(default_config)
assert !default_config.build_settings.key?('CLANG_ENABLE_EXPLICIT_MODULES'),
       'unset RCT_USE_PREBUILT_RNCORE matches the fetch default of 1'

Dir.mktmpdir('xcode27-headers') do |dir|
  react_native = File.join(dir, 'react-native')
  headers = File.join(dir, 'Headers', 'Public')
  android_header = File.join(react_native, 'ReactAndroid', 'src', 'main', 'jni', 'RCTAssert.h')
  public_header = File.join(headers, 'React', 'RCTAssert.h')
  FileUtils.mkdir_p(File.dirname(android_header))
  FileUtils.mkdir_p(File.dirname(public_header))
  File.write(android_header, "android-copy\n")
  File.write(public_header, "pods-copy\n")

  ENV['RCT_USE_PREBUILT_RNCORE'] = '1'
  rewrite_public_react_headers_for_source_build(headers, react_native)
  assert File.file?(public_header) && !File.symlink?(public_header),
         'prebuilt core must not rewrite Headers/Public'
  assert File.read(public_header) == "pods-copy\n",
         'prebuilt core must leave the public header bytes alone'
  puts "prebuilt header rewrite: skipped (#{public_header})"

  ENV['RCT_USE_PREBUILT_RNCORE'] = '0'
  rewrite_public_react_headers_for_source_build(headers, react_native)
  assert File.symlink?(public_header),
         'the source-build rewrite still runs when prebuilt core is off'
  puts "source header rewrite: symlink -> #{File.readlink(public_header)}"
end

podfile = File.read(File.expand_path('Podfile', __dir__))
assert podfile.include?("require_relative 'xcode27_build_settings'"),
       'Podfile must apply the shared Xcode 27 settings'
assert podfile.include?('rewrite_public_react_headers_for_source_build('),
       'Podfile must call the gated header rewrite'
refute_inline = podfile.include?("config.build_settings['SWIFT_ENABLE_EXPLICIT_MODULES'] = 'NO'")
assert !refute_inline,
       'Podfile must not force explicit modules off inline'

puts 'xcode27_build_settings_test: PASS'
