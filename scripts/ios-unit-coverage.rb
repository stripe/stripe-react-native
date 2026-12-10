require 'fileutils'

# Four SDK sources compile in the unit run but Clang and Swift emit no
# coverage regions for their own paths (macro bodies land on React
# headers; a protocol and stored properties emit no mapping). Debug
# builds of these three pods give each of those files one region on its
# real path. Clang goes through a wrapper. Swift's Xcode driver does not
# execute SWIFT_EXEC, so the anchor is a VFS overlay on the real swiftc
# command via OTHER_SWIFT_FLAGS.
def stripe_ios_unit_coverage!(installer, repo_root)
  coverage_clang = File.join(repo_root, 'scripts/ios-unit-coverage-clang.sh')
  coverage_dir = File.join(installer.sandbox.root, 'StripeCoverageAnchors')
  FileUtils.mkdir_p(coverage_dir)
  roots = {}
  [
    File.join(repo_root, 'packages/payments/ios/StripeSdkEmitter.swift'),
    File.join(repo_root, 'packages/core/ios/StripeClientHolder.swift'),
  ].each do |src|
    text = File.read(src)
    text += "\n" unless text.end_with?("\n")
    stem = File.basename(src, '.swift')
    text += "\n@used\nfunc stripeRnCoverageAnchor_#{stem}() {}\n"
    external = File.join(coverage_dir, File.basename(src))
    File.write(external, text)
    roots[File.dirname(src)] ||= []
    roots[File.dirname(src)] << [File.basename(src), external]
  end
  overlay_lines = ['version: 0', 'roots:']
  roots.each do |parent, files|
    overlay_lines << "  - name: #{parent}"
    overlay_lines << '    type: directory'
    overlay_lines << '    contents:'
    files.each do |base, external|
      overlay_lines << "    - name: #{base}"
      overlay_lines << '      type: file'
      overlay_lines << "      external-contents: #{external}"
    end
  end
  coverage_overlay = File.join(coverage_dir, 'overlay.yaml')
  File.write(coverage_overlay, overlay_lines.join("\n") + "\n")
  %w[stripe-react-native stripe-react-native-core stripe-react-native-payments stripe-react-native-connect].each do |name|
    target = installer.pods_project.targets.find { |item| item.name == name }
    next unless target

    target.build_configurations.each do |config|
      next unless config.name == 'Debug'

      config.build_settings['CC'] = coverage_clang
      config.build_settings['CLANG_ENABLE_EXPLICIT_MODULES'] = 'NO'
      config.build_settings['SWIFT_ENABLE_EXPLICIT_MODULES'] = 'NO'
      config.build_settings['OTHER_SWIFT_FLAGS'] = "$(inherited) -vfsoverlay #{coverage_overlay}"
    end
  end
end
