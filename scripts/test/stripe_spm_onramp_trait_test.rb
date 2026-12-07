require 'minitest/autorun'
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

require_relative '../../stripe_spm'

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
end
