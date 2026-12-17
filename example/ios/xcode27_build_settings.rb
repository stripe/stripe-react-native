# Xcode 27 build settings for the example app.
#
# .mm files are compiled as Objective-C++, so they read OTHER_CPLUSPLUSFLAGS
# and never see a warning flag that was only appended to OTHER_CFLAGS. Swift
# pods pass clang flags through OTHER_SWIFT_FLAGS (-Xcc), including targets
# in the Pods project, not only the app project written in post_integrate.
#
# React Native 0.87's prebuilt core (RCT_USE_PREBUILT_RNCORE default '1')
# keeps explicit modules on. Forcing them off fights that default.

def prebuilt_rn_core_enabled?
  ENV.fetch('RCT_USE_PREBUILT_RNCORE', '1') == '1'
end

# Appends a flag sequence without dropping an earlier -Xcc that belongs to a
# different argument. `include?` on -Xcc alone would skip the warning flag's
# own -Xcc once the Stripe module-map flags are present.
def append_flag_sequence(config, key, extra)
  flags = Array(config.build_settings[key] || '$(inherited)')
  flags = flags.flat_map { |flag| flag.to_s.split(' ') }
  flags << '$(inherited)' unless flags.include?('$(inherited)')
  flags.concat(extra) unless flags.each_cons(extra.length).include?(extra)
  config.build_settings[key] = flags
end

def apply_xcode27_incomplete_umbrella_fixes(config)
  config.build_settings['CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES'] = 'YES'
  unless prebuilt_rn_core_enabled?
    config.build_settings['SWIFT_ENABLE_EXPLICIT_MODULES'] = 'NO'
    config.build_settings['CLANG_ENABLE_EXPLICIT_MODULES'] = 'NO'
  end
  append_flag_sequence(config, 'OTHER_CFLAGS', ['-Wno-incomplete-umbrella'])
  append_flag_sequence(config, 'OTHER_CPLUSPLUSFLAGS', ['-Wno-incomplete-umbrella'])
  append_flag_sequence(config, 'OTHER_SWIFT_FLAGS', ['-Xcc', '-Wno-incomplete-umbrella'])
end

# RCTAssert.h has no include guard. Building Core from source compiles
# RCTUtils.mm against both the source tree and Pods/Headers/Public, so those
# copies must be the same file. Prebuilt core does not compile those sources.
# This is the existing basename rewrite, skipped entirely when prebuilt core
# is on. It is not a separate from-source mode.
def rewrite_public_react_headers_for_source_build(headers_root, react_native)
  return if prebuilt_rn_core_enabled?

  react_native_files = {}
  Dir.glob(File.join(react_native, '**', '*.{h,hpp}')).each do |candidate|
    next unless File.file?(candidate)

    base = File.basename(candidate)
    (react_native_files[base] ||= []) << candidate
  end
  %w[React React-Core].each do |namespace|
    dir = File.join(headers_root, namespace)
    next unless File.directory?(dir)

    Dir.glob(File.join(dir, '**', '*')).each do |entry|
      next unless File.file?(entry) || File.symlink?(entry)

      real = File.realpath(entry) rescue nil
      if real&.start_with?(react_native + File::SEPARATOR)
        next
      end

      base = File.basename(entry)
      matches = react_native_files[base] || []
      source = if real
        matches.find { |candidate| FileUtils.compare_file(candidate, real) }
      end
      source ||= matches.first if matches.length == 1
      next unless source

      relative = Pathname.new(source).relative_path_from(Pathname.new(File.dirname(entry)))
      FileUtils.ln_sf(relative, entry)
    end
  end
end
