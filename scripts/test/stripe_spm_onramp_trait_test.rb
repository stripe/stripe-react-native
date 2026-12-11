require 'minitest/autorun'
require 'fileutils'
require 'tmpdir'
require 'xcodeproj'

# CocoaPods is optional at require-time for this unit. Stub Installer with the
# private hooks stripe_spm.rb aliases so requiring the file does not need a full
# CocoaPods install.
module Pod
  class Informative < StandardError; end
  class PlainInformative < StandardError; end

  class Installer
    private

    def run_podfile_post_install_hooks; end

    def run_podfile_post_integrate_hooks; end
  end unless const_defined?(:Installer, false)
end

require_relative '../../packages/core/stripe_spm'

class StripeSpmOnrampTraitTest < Minitest::Test
  Spec = Struct.new(:name)
  PodTarget = Struct.new(:specs, :label)

  class FakePackage
    attr_accessor :traits
  end

  class FakeNativeTarget
    attr_reader :name, :package_product_dependencies, :dependencies

    def initialize(name)
      @name = name
      @package_product_dependencies = []
      @dependencies = []
    end

    def add_dependency(target)
      @dependencies << target unless @dependencies.include?(target)
    end
  end

  FakeProduct = Struct.new(:product_name)

  class FakePodsProject
    attr_reader :targets, :created_products

    def initialize(targets)
      @targets = targets
      @created_products = []
    end

    def new(klass)
      raise "unexpected class #{klass}" unless klass == Xcodeproj::Project::Object::XCSwiftPackageProductDependency

      product = Object.new
      product.define_singleton_method(:package=) { |value| @package = value }
      product.define_singleton_method(:package) { @package }
      product.define_singleton_method(:product_name=) { |value| @product_name = value }
      product.define_singleton_method(:product_name) { @product_name }
      @created_products << product
      product
    end
  end

  class FakeInstaller
    attr_reader :pods_project

    def initialize(pods_project)
      @pods_project = pods_project
    end
  end

  def setup
    @package = FakePackage.new
    @native_target = FakeNativeTarget.new('stripe-react-native')
    @installer = FakeInstaller.new(FakePodsProject.new([@native_target]))
  end

  def link_onramp(pod_target)
    StripeSPM.send(:link_onramp_product, @installer, pod_target, @package)
  end

  def test_link_onramp_product_skips_without_onramp_subspec
    pod_target = PodTarget.new([Spec.new('stripe-react-native/Core')], 'stripe-react-native')

    link_onramp(pod_target)

    assert_nil(@package.traits)
    assert_empty(@native_target.package_product_dependencies)
  end

  def test_link_onramp_product_enables_identity_trait_from_nil_traits
    pod_target = PodTarget.new(
      [Spec.new('stripe-react-native/Core'), Spec.new(StripeSPM::ONRAMP_SUBSPEC)],
      'stripe-react-native'
    )

    link_onramp(pod_target)

    assert_equal([StripeSPM::ONRAMP_TRAIT], @package.traits)
    assert_equal(1, @native_target.package_product_dependencies.length)
    assert_equal(StripeSPM::ONRAMP_PRODUCT, @native_target.package_product_dependencies.first.product_name)
  end

  def test_link_onramp_product_is_idempotent_for_traits_and_product
    pod_target = PodTarget.new([Spec.new(StripeSPM::ONRAMP_SUBSPEC)], 'stripe-react-native')

    link_onramp(pod_target)
    link_onramp(pod_target)

    assert_equal([StripeSPM::ONRAMP_TRAIT], @package.traits)
    assert_equal(1, @native_target.package_product_dependencies.length)
    assert_equal(1, @installer.pods_project.created_products.length)
  end

  def test_apply_pods_project_links_onramp_with_the_core_package
    StripeSPM.activate!('27.0.0')
    lookups = 0
    package = FakePackage.new
    package.define_singleton_method(:repositoryURL) do
      lookups += 1
      StripeSPM.package_url
    end

    native_target = FakeNativeTarget.new(StripeSPM::POD_NAME)
    pods_project = FakePodsProject.new([native_target])
    root = Object.new
    root.define_singleton_method(:package_references) { [package] }
    pods_project.define_singleton_method(:root_object) { root }

    core_target = Object.new
    core_target.define_singleton_method(:pod_name) { StripeSPM::CORE_POD_NAME }
    core_target.define_singleton_method(:build_as_dynamic_framework?) { true }

    umbrella = PodTarget.new([Spec.new(StripeSPM::ONRAMP_SUBSPEC)], StripeSPM::POD_NAME)
    umbrella.define_singleton_method(:pod_name) { StripeSPM::POD_NAME }

    installer = FakeInstaller.new(pods_project)
    installer.define_singleton_method(:pod_targets) { [core_target, umbrella] }

    StripeSPM.apply_pods_project(installer)

    assert_equal(1, lookups)
    assert_equal([StripeSPM::ONRAMP_TRAIT], package.traits)
    linked = native_target.package_product_dependencies
    assert_equal(1, linked.length)
    assert_equal(StripeSPM::ONRAMP_PRODUCT, linked.first.product_name)
    assert_same(package, linked.first.package)
  ensure
    StripeSPM.instance_variable_set(:@version, nil)
  end

  def test_apply_pods_project_does_not_look_up_a_package_without_core
    StripeSPM.activate!('27.0.0')
    pods_project = FakePodsProject.new([])
    umbrella = PodTarget.new([Spec.new(StripeSPM::ONRAMP_SUBSPEC)], StripeSPM::POD_NAME)
    umbrella.define_singleton_method(:pod_name) { StripeSPM::POD_NAME }
    installer = FakeInstaller.new(pods_project)
    installer.define_singleton_method(:pod_targets) { [umbrella] }

    StripeSPM.apply_pods_project(installer)

    assert_empty(pods_project.created_products)
  ensure
    StripeSPM.instance_variable_set(:@version, nil)
  end

  def test_apply_pods_project_points_the_product_targets_linker_at_the_single_image_script
    StripeSPM.activate!('27.0.0')
    package = FakePackage.new
    package.define_singleton_method(:repositoryURL) { StripeSPM.package_url }

    umbrella_native = FakeNativeTarget.new(StripeSPM::POD_NAME)
    umbrella_config = Struct.new(:build_settings).new({})
    umbrella_native.define_singleton_method(:build_configurations) { [umbrella_config] }
    %w[StripeFinancialConnections].each do |product|
      umbrella_native.package_product_dependencies << FakeProduct.new(product)
    end

    core_native = FakeNativeTarget.new(StripeSPM::CORE_POD_NAME)
    core_config = Struct.new(:build_settings).new({})
    core_native.define_singleton_method(:build_configurations) { [core_config] }
    core_native.package_product_dependencies << FakeProduct.new('StripePayments')

    payments_native = FakeNativeTarget.new('stripe-react-native-payments')
    payments_config = Struct.new(:build_settings).new({})
    payments_native.define_singleton_method(:build_configurations) { [payments_config] }
    %w[StripePaymentSheet StripePaymentsUI StripeApplePay].each do |product|
      payments_native.package_product_dependencies << FakeProduct.new(product)
    end

    issuing_native = FakeNativeTarget.new('stripe-react-native-issuing')
    issuing_config = Struct.new(:build_settings).new({})
    issuing_native.define_singleton_method(:build_configurations) { [issuing_config] }
    issuing_native.package_product_dependencies << FakeProduct.new('StripeIssuing')

    pods_project = FakePodsProject.new([umbrella_native, core_native, payments_native, issuing_native])
    root = Object.new
    root.define_singleton_method(:package_references) { [package] }
    pods_project.define_singleton_method(:root_object) { root }

    core_target = Object.new
    core_target.define_singleton_method(:pod_name) { StripeSPM::CORE_POD_NAME }
    core_target.define_singleton_method(:build_as_dynamic_framework?) { true }
    umbrella = PodTarget.new([], StripeSPM::POD_NAME)
    umbrella.define_singleton_method(:pod_name) { StripeSPM::POD_NAME }
    installer = FakeInstaller.new(pods_project)
    installer.define_singleton_method(:pod_targets) { [core_target, umbrella] }

    StripeSPM.apply_pods_project(installer)

    script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)
    assert_equal(script, core_config.build_settings['LD'])
    assert_equal(script, core_config.build_settings['LDPLUSPLUS'])
    assert_equal(script, payments_config.build_settings['LD'])
    assert_equal(script, payments_config.build_settings['LDPLUSPLUS'])
    assert_equal(script, issuing_config.build_settings['LD'])
    assert_equal(script, issuing_config.build_settings['LDPLUSPLUS'])
    assert_equal(
      "$(inherited) #{StripeSPM::PAYMENTS_POD_LINK_MARKER}",
      issuing_config.build_settings['OTHER_LDFLAGS']
    )
    assert_equal(
      "$(inherited) $(PODS_CONFIGURATION_BUILD_DIR)/#{StripeSPM::PAYMENTS_POD_NAME}",
      issuing_config.build_settings['FRAMEWORK_SEARCH_PATHS']
    )
    assert_equal([payments_native], issuing_native.dependencies)
    assert_empty(payments_native.dependencies)
    assert_nil(payments_config.build_settings['OTHER_LDFLAGS'])
    assert_nil(core_config.build_settings['OTHER_LDFLAGS'])
    assert_equal(['StripeIssuing'], issuing_native.package_product_dependencies.map(&:product_name))
    assert_nil(umbrella_config.build_settings['LD'])
    assert_nil(umbrella_config.build_settings['LDPLUSPLUS'])
  ensure
    StripeSPM.instance_variable_set(:@version, nil)
  end

  def test_apply_pods_project_filters_the_core_product_without_the_umbrella
    StripeSPM.activate!('27.0.0')
    package = FakePackage.new
    package.define_singleton_method(:repositoryURL) { StripeSPM.package_url }

    core_native = FakeNativeTarget.new(StripeSPM::CORE_POD_NAME)
    core_config = Struct.new(:build_settings).new({})
    core_native.define_singleton_method(:build_configurations) { [core_config] }
    core_native.package_product_dependencies << FakeProduct.new('StripePayments')

    pods_project = FakePodsProject.new([core_native])
    root = Object.new
    root.define_singleton_method(:package_references) { [package] }
    pods_project.define_singleton_method(:root_object) { root }

    core_target = Object.new
    core_target.define_singleton_method(:pod_name) { StripeSPM::CORE_POD_NAME }
    core_target.define_singleton_method(:build_as_dynamic_framework?) { true }
    installer = FakeInstaller.new(pods_project)
    installer.define_singleton_method(:pod_targets) { [core_target] }

    StripeSPM.apply_pods_project(installer)

    script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)
    assert_equal(script, core_config.build_settings['LD'])
    assert_equal(script, core_config.build_settings['LDPLUSPLUS'])
  ensure
    StripeSPM.instance_variable_set(:@version, nil)
  end

  def test_apply_pods_project_leaves_the_issuing_link_unmarked_without_the_payments_pod
    StripeSPM.activate!('27.0.0')
    package = FakePackage.new
    package.define_singleton_method(:repositoryURL) { StripeSPM.package_url }

    core_native = FakeNativeTarget.new(StripeSPM::CORE_POD_NAME)
    core_config = Struct.new(:build_settings).new({})
    core_native.define_singleton_method(:build_configurations) { [core_config] }
    core_native.package_product_dependencies << FakeProduct.new('StripePayments')

    issuing_native = FakeNativeTarget.new('stripe-react-native-issuing')
    issuing_config = Struct.new(:build_settings).new({})
    issuing_native.define_singleton_method(:build_configurations) { [issuing_config] }
    issuing_native.package_product_dependencies << FakeProduct.new('StripeIssuing')

    pods_project = FakePodsProject.new([core_native, issuing_native])
    root = Object.new
    root.define_singleton_method(:package_references) { [package] }
    pods_project.define_singleton_method(:root_object) { root }

    core_target = Object.new
    core_target.define_singleton_method(:pod_name) { StripeSPM::CORE_POD_NAME }
    core_target.define_singleton_method(:build_as_dynamic_framework?) { true }
    installer = FakeInstaller.new(pods_project)
    installer.define_singleton_method(:pod_targets) { [core_target] }

    StripeSPM.apply_pods_project(installer)

    script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)
    assert_equal(script, issuing_config.build_settings['LD'])
    assert_nil(issuing_config.build_settings['OTHER_LDFLAGS'])
    assert_nil(issuing_config.build_settings['FRAMEWORK_SEARCH_PATHS'])
    assert_empty(issuing_native.dependencies)
    assert_equal(['StripeIssuing'], issuing_native.package_product_dependencies.map(&:product_name))
  ensure
    StripeSPM.instance_variable_set(:@version, nil)
  end

  def test_link_wrapper_reexports_the_dynamic_product_and_drops_its_objects
    Dir.mktmpdir do |dir|
      bindir = File.join(dir, 'usr', 'bin')
      FileUtils.mkdir_p(bindir)
      recorded = File.join(dir, 'args')
      File.write(File.join(bindir, 'clang++'), <<~SH)
        #!/bin/bash
        printf '%s\\n' "$@" > '#{recorded}'
      SH
      FileUtils.chmod(0o755, File.join(bindir, 'clang++'))

      list = File.join(dir, 'link.list')
      File.write(list, <<~LIST)
        /keep/App.o
        /objs/StripePayments.o
        /objs/StripeCore.o
        /objs/Stripe3DS2.o
        /objs/StripePaymentsUI.o
      LIST
      product = File.join(dir, 'StripePayments_-ABC_PackageProduct')
      FileUtils.touch(product)
      script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)

      status = system({ 'DT_TOOLCHAIN_DIR' => dir }, script, '-filelist', list, product, 'keep.o')
      assert(status, 'wrapper should exec the toolchain clang++')

      args = File.read(recorded).split("\n")
      refute_includes(args[0..-5], product)
      assert_equal(['-Xlinker', '-reexport_library', '-Xlinker', product], args[-4, 4])

      filtered = args[args.index('-filelist') + 1]
      assert_equal(
        ['/keep/App.o', '/objs/StripePaymentsUI.o'],
        File.read(filtered).lines.map(&:strip)
      )
    end
  end

  def test_link_wrapper_drops_the_framework_flag_and_reexports_the_package_product
    Dir.mktmpdir do |dir|
      bindir = File.join(dir, 'usr', 'bin')
      FileUtils.mkdir_p(bindir)
      recorded = File.join(dir, 'args')
      File.write(File.join(bindir, 'clang++'), <<~SH)
        #!/bin/bash
        printf '%s\\n' "$@" > '#{recorded}'
      SH
      FileUtils.chmod(0o755, File.join(bindir, 'clang++'))

      product = 'StripePayments_-ABC_PackageProduct'
      script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)

      status = system(
        { 'DT_TOOLCHAIN_DIR' => dir },
        script,
        '-framework',
        product,
        'keep.o'
      )
      assert(status, 'wrapper should exec the toolchain clang++')

      args = File.read(recorded).split("\n")
      refute_includes(args, '-framework')
      assert_equal(
        ['keep.o', '-Xlinker', '-reexport_framework', '-Xlinker', product],
        args
      )
    end
  end

  def test_embed_script_keeps_one_bundle_identifier
    Dir.mktmpdir do |dir|
      products = File.join(dir, 'Products')
      frameworks = File.join(products, 'PackageFrameworks')
      app = File.join(products, 'ReactTestApp.app', 'Frameworks')
      FileUtils.mkdir_p(frameworks)
      FileUtils.mkdir_p(app)

      source = File.join(dir, 'stub.c')
      File.write(source, "int stripe_embed_stub(void) { return 1; }\n")
      write_dynamic = lambda do |framework_dir, bundle_id|
        name = File.basename(framework_dir, '.framework')
        FileUtils.mkdir_p(framework_dir)
        binary = File.join(framework_dir, name)
        system('clang', '-dynamiclib', '-o', binary, source, exception: true)
        File.write(File.join(framework_dir, 'Info.plist'), <<~PLIST)
          <?xml version="1.0" encoding="UTF-8"?>
          <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
          <plist version="1.0"><dict>
            <key>CFBundleIdentifier</key><string>#{bundle_id}</string>
            <key>CFBundleExecutable</key><string>#{name}</string>
            <key>CFBundlePackageType</key><string>FMWK</string>
          </dict></plist>
        PLIST
      end

      write_dynamic.call(
        File.join(frameworks, 'StripePayments.framework'),
        'stripe-ios-spm.StripePayments'
      )
      write_dynamic.call(
        File.join(frameworks, 'StripePayments_-ABC_PackageProduct.framework'),
        'stripe-ios-spm.StripePayments'
      )
      write_dynamic.call(
        File.join(frameworks, 'StripeCore.framework'),
        'stripe-ios-spm.StripeCore'
      )
      # Same identifier as the PackageProduct image already in the app.
      # The script must remove this non-chosen duplicate.
      write_dynamic.call(
        File.join(app, 'StripePayments.framework'),
        'stripe-ios-spm.StripePayments'
      )
      # CocoaPods copies this before the SPM phase. Its name matches
      # Stripe*.framework, but its bundle id is not an SPM product.
      write_dynamic.call(
        File.join(app, 'StripeReactNativeCore.framework'),
        'org.cocoapods.StripeReactNativeCore'
      )

      script = File.join(dir, 'embed.sh')
      File.write(script, StripeSPM::EMBED_SCRIPT)
      FileUtils.chmod(0o755, script)
      status = system(
        {
          'TARGET_BUILD_DIR' => products,
          'FRAMEWORKS_FOLDER_PATH' => 'ReactTestApp.app/Frameworks',
          'BUILT_PRODUCTS_DIR' => products,
          'OBJROOT' => File.join(dir, 'missing-objroot'),
          'PLATFORM_NAME' => 'iphonesimulator',
          'CODE_SIGNING_ALLOWED' => 'NO',
        },
        '/bin/sh',
        script
      )
      assert(status, 'embed script should succeed')

      embedded = Dir.children(app).select { |name| name.end_with?('.framework') }.sort
      assert_equal(
        [
          'StripeCore.framework',
          'StripePayments_-ABC_PackageProduct.framework',
          'StripeReactNativeCore.framework',
        ],
        embedded
      )
      identifier = `/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' #{app}/StripePayments_-ABC_PackageProduct.framework/Info.plist`.strip
      assert_equal('stripe-ios-spm.StripePayments', identifier)
      core_identifier = `/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' #{app}/StripeReactNativeCore.framework/Info.plist`.strip
      assert_equal('org.cocoapods.StripeReactNativeCore', core_identifier)
      payments = embedded.select do |name|
        id = `/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' #{File.join(app, name, 'Info.plist')}`.strip
        id == 'stripe-ios-spm.StripePayments'
      end
      assert_equal(['StripePayments_-ABC_PackageProduct.framework'], payments)
    end
  end

  def test_link_wrapper_drops_static_payments_objects_without_the_product_token
    Dir.mktmpdir do |dir|
      bindir = File.join(dir, 'usr', 'bin')
      FileUtils.mkdir_p(bindir)
      recorded = File.join(dir, 'args')
      File.write(File.join(bindir, 'clang++'), <<~SH)
        #!/bin/bash
        printf '%s\\n' "$@" > '#{recorded}'
      SH
      FileUtils.chmod(0o755, File.join(bindir, 'clang++'))
      script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)

      payments = File.join(dir, 'payments.list')
      File.write(payments, <<~LIST)
        /keep/App.o
        /objs/StripePayments.o
        /objs/StripeCore.o
        /objs/Stripe3DS2.o
        /objs/StripePaymentsUI.o
      LIST
      assert(system({ 'DT_TOOLCHAIN_DIR' => dir }, script, '-filelist', payments, 'keep.o'))

      args = File.read(recorded).split("\n")
      refute_equal(['-filelist', payments, 'keep.o'], args)
      assert_equal('-filelist', args[0])
      assert_equal('keep.o', args[2])
      assert_equal(3, args.length)
      refute_includes(args, '-reexport_library')
      refute_includes(args, '-reexport_framework')
      assert_equal(
        ['/keep/App.o', '/objs/StripePaymentsUI.o'],
        File.read(args[1]).lines.map(&:strip)
      )

      # Payments pod installed: the issuing link drops StripePaymentsUI.o too.
      both = File.join(dir, 'both.list')
      File.write(both, File.read(payments))
      assert(system(
        { 'DT_TOOLCHAIN_DIR' => dir },
        script,
        '-filelist',
        both,
        StripeSPM::PAYMENTS_POD_LINK_MARKER,
        'keep.o'
      ))
      both_args = File.read(recorded).split("\n")
      refute_includes(both_args, StripeSPM::PAYMENTS_POD_LINK_MARKER)
      assert_equal('-filelist', both_args[0])
      assert_equal('keep.o', both_args[2])
      assert_equal(StripeSPM::PAYMENTS_UI_RESOLUTION_FLAG, both_args[3])
      assert_equal(4, both_args.length)
      assert_equal(['/keep/App.o'], File.read(both_args[1]).lines.map(&:strip))
      refute_includes(File.read(both_args[1]), 'StripePaymentsUI.o')

      core_only = File.join(dir, 'core-only.list')
      File.write(core_only, "/objs/StripeCore.o\n/keep/Other.o\n")
      assert(system({ 'DT_TOOLCHAIN_DIR' => dir }, script, '-filelist', core_only, 'keep.o'))
      core_args = File.read(recorded).split("\n")
      refute_equal(['-filelist', core_only, 'keep.o'], core_args)
      assert_equal(["/keep/Other.o"], File.read(core_args[1]).lines.map(&:strip))

      plain = File.join(dir, 'plain.list')
      File.write(plain, "/keep/App.o\n/objs/StripePaymentsUI.o\n")
      assert(system({ 'DT_TOOLCHAIN_DIR' => dir }, script, '-filelist', plain, 'keep.o'))
      assert_equal(['-filelist', plain, 'keep.o'], File.read(recorded).split("\n"))
      assert_equal("/keep/App.o\n/objs/StripePaymentsUI.o\n", File.read(plain))

      assert(system(
        { 'DT_TOOLCHAIN_DIR' => dir },
        script,
        '-filelist',
        plain,
        StripeSPM::PAYMENTS_POD_LINK_MARKER,
        'keep.o'
      ))
      marked = File.read(recorded).split("\n")
      refute_includes(marked, StripeSPM::PAYMENTS_POD_LINK_MARKER)
      assert_equal('-filelist', marked[0])
      refute_equal(plain, marked[1])
      assert_equal('keep.o', marked[2])
      assert_equal(StripeSPM::PAYMENTS_UI_RESOLUTION_FLAG, marked[3])
      assert_equal(4, marked.length)
      assert_equal(['/keep/App.o'], File.read(marked[1]).lines.map(&:strip))
      refute_includes(File.read(marked[1]), 'StripePaymentsUI.o')
      assert_equal("/keep/App.o\n/objs/StripePaymentsUI.o\n", File.read(plain))
    end
  end

  def test_link_wrapper_reexports_the_framework_when_it_exists_and_the_object_otherwise
    Dir.mktmpdir do |dir|
      bindir = File.join(dir, 'usr', 'bin')
      FileUtils.mkdir_p(bindir)
      recorded = File.join(dir, 'args')
      File.write(File.join(bindir, 'clang++'), <<~SH)
        #!/bin/bash
        printf '%s\\n' "$@" > '#{recorded}'
      SH
      FileUtils.chmod(0o755, File.join(bindir, 'clang++'))
      script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)

      products = File.join(dir, 'Products', 'Release-iphonesimulator')
      frameworks = File.join(products, 'PackageFrameworks')
      FileUtils.mkdir_p(File.join(frameworks, 'StripeApplePay.framework'))
      FileUtils.mkdir_p(File.join(frameworks, 'StripePaymentSheet.framework'))
      FileUtils.mkdir_p(File.join(frameworks, 'StripePaymentsUI.framework'))
      FileUtils.touch(File.join(products, 'StripeApplePay.o'))
      FileUtils.touch(File.join(products, 'StripePaymentSheet.o'))
      flags = [
        '-F', frameworks,
        '-Wl,-reexport_framework,StripeApplePay',
        '-Wl,-reexport_framework,StripePaymentSheet',
        '-Wl,-reexport_framework,StripePaymentsUI',
        'keep.o'
      ]

      assert(system({ 'DT_TOOLCHAIN_DIR' => dir }, script, *flags))
      assert_equal(flags, File.read(recorded).split("\n"))

      FileUtils.rm_rf(File.join(frameworks, 'StripeApplePay.framework'))
      FileUtils.rm_rf(File.join(frameworks, 'StripePaymentSheet.framework'))
      plain = File.join(dir, 'plain.list')
      File.write(plain, "/keep/App.o\n")
      assert(system(
        { 'DT_TOOLCHAIN_DIR' => dir },
        script,
        '-filelist', plain,
        "-F#{frameworks}",
        '-Wl,-reexport_framework,StripeApplePay',
        '-Wl,-reexport_framework,StripePaymentSheet',
        '-Wl,-reexport_framework,StripePaymentsUI'
      ))
      assert_equal(
        [
          '-filelist', plain,
          "-F#{frameworks}",
          "-Wl,-reexport_library,#{products}/StripeApplePay.o",
          "-Wl,-reexport_library,#{products}/StripePaymentSheet.o",
          '-Wl,-reexport_framework,StripePaymentsUI'
        ],
        File.read(recorded).split("\n")
      )

      FileUtils.rm_rf(File.join(frameworks, 'StripePaymentsUI.framework'))
      FileUtils.touch(File.join(products, 'StripePaymentsUI.o'))
      assert(system(
        { 'DT_TOOLCHAIN_DIR' => dir },
        script,
        '-filelist', plain,
        "-F#{frameworks}",
        '-Wl,-reexport_framework,StripeApplePay',
        '-Wl,-reexport_framework,StripePaymentSheet',
        '-Wl,-reexport_framework,StripePaymentsUI'
      ))
      assert_equal(
        [
          '-filelist', plain,
          "-F#{frameworks}",
          "-Wl,-reexport_library,#{products}/StripeApplePay.o",
          "-Wl,-reexport_library,#{products}/StripePaymentSheet.o",
          "-Wl,-reexport_library,#{products}/StripePaymentsUI.o"
        ],
        File.read(recorded).split("\n")
      )
      refute_includes(File.read(recorded), '-reexport_framework')

      payments = File.join(dir, 'payments.list')
      File.write(payments, "/keep/App.o\n/objs/StripePayments.o\n")
      assert(system(
        { 'DT_TOOLCHAIN_DIR' => dir },
        script,
        '-filelist', payments,
        "-F#{frameworks}",
        '-Wl,-reexport_framework,StripeApplePay'
      ))
      filtered_args = File.read(recorded).split("\n")
      assert_equal('-filelist', filtered_args[0])
      refute_equal(payments, filtered_args[1])
      assert_equal(["/keep/App.o"], File.read(filtered_args[1]).lines.map(&:strip))
      assert_equal(
        ["-F#{frameworks}", "-Wl,-reexport_library,#{products}/StripeApplePay.o"],
        filtered_args[2, 2]
      )
    end
  end

  def test_link_wrapper_reexports_a_parent_object_once_when_the_file_list_already_contains_it
    Dir.mktmpdir do |dir|
      bindir = File.join(dir, 'usr', 'bin')
      FileUtils.mkdir_p(bindir)
      recorded = File.join(dir, 'args')
      File.write(File.join(bindir, 'clang++'), <<~SH)
        #!/bin/bash
        printf '%s\\n' "$@" > '#{recorded}'
      SH
      FileUtils.chmod(0o755, File.join(bindir, 'clang++'))
      script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)

      products = File.join(dir, 'Products', 'Release-iphonesimulator')
      frameworks = File.join(products, 'PackageFrameworks')
      FileUtils.mkdir_p(File.join(frameworks, 'StripePaymentsUI.framework'))
      FileUtils.touch(File.join(products, 'StripeApplePay.o'))
      FileUtils.touch(File.join(products, 'StripePaymentSheet.o'))
      list = File.join(dir, 'link.list')
      File.write(list, <<~LIST)
        /keep/App.o
        #{products}/StripeApplePay.o
        #{products}/StripePaymentSheet.o
      LIST

      assert(system(
        { 'DT_TOOLCHAIN_DIR' => dir },
        script,
        '-filelist', list,
        "-F#{frameworks}",
        '-Wl,-reexport_framework,StripeApplePay',
        '-Wl,-reexport_framework,StripePaymentSheet',
        '-Wl,-reexport_framework,StripePaymentsUI'
      ))

      args = File.read(recorded).split("\n")
      filtered = args[args.index('-filelist') + 1]
      refute_equal(list, filtered)
      listed = File.read(filtered).lines.map(&:strip)
      assert_equal(['/keep/App.o'], listed)
      %w[StripeApplePay StripePaymentSheet].each do |name|
        object = "#{products}/#{name}.o"
        assert_equal(1, args.count { |arg| arg == "-Wl,-reexport_library,#{object}" })
        refute_includes(listed, object)
      end
      assert_includes(args, '-Wl,-reexport_framework,StripePaymentsUI')
      refute_includes(args, '-Wl,-reexport_framework,StripeApplePay')
      refute_includes(args, '-Wl,-reexport_framework,StripePaymentSheet')

      FileUtils.rm_rf(File.join(frameworks, 'StripePaymentsUI.framework'))
      FileUtils.touch(File.join(products, 'StripePaymentsUI.o'))
      File.write(list, <<~LIST)
        /keep/App.o
        #{products}/StripeApplePay.o
        #{products}/StripePaymentSheet.o
        #{products}/StripePaymentsUI.o
      LIST
      assert(system(
        { 'DT_TOOLCHAIN_DIR' => dir },
        script,
        '-filelist', list,
        "-F#{frameworks}",
        '-Wl,-reexport_framework,StripeApplePay',
        '-Wl,-reexport_framework,StripePaymentSheet',
        '-Wl,-reexport_framework,StripePaymentsUI'
      ))

      args = File.read(recorded).split("\n")
      filtered = args[args.index('-filelist') + 1]
      refute_equal(list, filtered)
      listed = File.read(filtered).lines.map(&:strip)
      assert_equal(['/keep/App.o'], listed)
      %w[StripeApplePay StripePaymentSheet StripePaymentsUI].each do |name|
        object = "#{products}/#{name}.o"
        assert_equal(1, args.count { |arg| arg == "-Wl,-reexport_library,#{object}" })
        refute_includes(listed, object)
        refute_includes(args, "-Wl,-reexport_framework,#{name}")
      end
    end
  end
end
