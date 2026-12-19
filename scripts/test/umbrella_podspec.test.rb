#!/usr/bin/env ruby
# frozen_string_literal: true

require 'open3'
require 'tmpdir'

root = File.expand_path('../..', __dir__)
podspec = File.join(root, 'stripe-react-native.podspec')
text = File.read(podspec)
core_dep = text.each_line.map(&:strip).reject { |line| line.empty? || line.start_with?('#') }
abort 'Core subspec does not depend on stripe-react-native-core' unless core_dep.include?("core.dependency 'stripe-react-native-core'")

Dir.mktmpdir('umbrella-podspec') do |dir|
  node = File.join(dir, 'node')
  File.write(node, "#!/bin/sh\nexit 1\n")
  File.chmod(0o755, node)
  env = { 'PATH' => "#{dir}:#{ENV.fetch('PATH')}" }
  _out, err, status = Open3.capture3(env, 'ruby', '-e', <<~RUBY, podspec)
    begin
      load ARGV[0]
    rescue RuntimeError => e
      if e.message.include?("could not resolve @stripe/react-native-core") &&
         e.message.include?("Install @stripe/react-native-core")
        exit 0
      end
      warn e.message
      exit 1
    end
    warn 'podspec loaded without @stripe/react-native-core'
    exit 1
  RUBY
  abort(err.empty? ? 'umbrella podspec did not raise' : err) unless status.success?
end
