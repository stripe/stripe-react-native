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
    attr_reader :name, :package_product_dependencies

    def initialize(name)
      @name = name
      @package_product_dependencies = []
    end
  end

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

  def test_apply_pods_project_points_the_umbrella_linker_at_the_single_image_script
    StripeSPM.activate!('27.0.0')
    package = FakePackage.new
    package.define_singleton_method(:repositoryURL) { StripeSPM.package_url }

    native_target = FakeNativeTarget.new(StripeSPM::POD_NAME)
    config = Struct.new(:build_settings).new({})
    native_target.define_singleton_method(:build_configurations) { [config] }
    pods_project = FakePodsProject.new([native_target])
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
    assert_equal(script, config.build_settings['LD'])
    assert_equal(script, config.build_settings['LDPLUSPLUS'])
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

  def test_link_wrapper_leaves_a_static_only_link_unchanged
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
      File.write(list, "/objs/StripePayments.o\n")
      script = File.expand_path('../../packages/core/stripe_spm_link.sh', __dir__)

      assert(system({ 'DT_TOOLCHAIN_DIR' => dir }, script, '-filelist', list, 'keep.o'))

      assert_equal(['-filelist', list, 'keep.o'], File.read(recorded).split("\n"))
      assert_equal("/objs/StripePayments.o\n", File.read(list))
    end
  end
end
