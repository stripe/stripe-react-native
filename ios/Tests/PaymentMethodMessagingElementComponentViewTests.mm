#import <XCTest/XCTest.h>
#import <UIKit/UIKit.h>

#import <React/RCTViewComponentView.h>
#import <react/renderer/components/rnstripepayments/Props.h>

using namespace facebook::react;

/// Fabric component-view coverage without production test sinks.
/// Pending-event enqueue/invalidate/flush behavior is unit-tested in
/// `PMMEDirectEventQueueTests`. Direct configure failures, equal-prop
/// reassignment, and recycle callback clearing are covered by
/// `PaymentMethodMessagingElementViewTests`. Height-only Fabric prop updates
/// are guarded in `updateProps` by comparing appearance/configuration against
/// `_props` before touching Swift setters.
@interface PaymentMethodMessagingElementComponentViewTests : XCTestCase
@end

@implementation PaymentMethodMessagingElementComponentViewTests

- (void)testPrepareForRecycleSwapsContainerAndNilsOutgoingCallbacks
{
  Class componentViewClass = NSClassFromString(@"PaymentMethodMessagingElementViewComponentView");
  XCTAssertNotNil(componentViewClass);

  UIView *componentView = [[componentViewClass alloc] initWithFrame:CGRectZero];
  UIView *oldContainer = componentView.subviews.firstObject;
  XCTAssertNotNil(oldContainer);
  XCTAssertEqualObjects(NSStringFromClass(oldContainer.class), @"PaymentMethodMessagingElementContainerView");

  id retainedOutgoingConfigureCallback = [oldContainer valueForKey:@"onConfigureResult"];
  id retainedOutgoingHeightCallback = [oldContainer valueForKey:@"onHeightChanged"];
  XCTAssertNotNil(retainedOutgoingConfigureCallback);
  XCTAssertNotNil(retainedOutgoingHeightCallback);

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
  [componentView performSelector:@selector(prepareForRecycle)];
#pragma clang diagnostic pop

  XCTAssertNil([oldContainer valueForKey:@"onConfigureResult"]);
  XCTAssertNil([oldContainer valueForKey:@"onHeightChanged"]);

  UIView *newContainer = componentView.subviews.firstObject;
  XCTAssertNotNil(newContainer);
  XCTAssertNotEqualObjects(oldContainer, newContainer);
  XCTAssertNotNil([newContainer valueForKey:@"onConfigureResult"]);
  XCTAssertNotNil([newContainer valueForKey:@"onHeightChanged"]);
}

- (void)testPrepareForRecycleReappliesEqualAppearanceAndConfiguration
{
  Class componentViewClass = NSClassFromString(@"PaymentMethodMessagingElementViewComponentView");
  RCTViewComponentView *componentView = [[componentViewClass alloc] initWithFrame:CGRectZero];
  XCTAssertNotNil(componentView);

  auto props = std::make_shared<PaymentMethodMessagingElementViewProps>();
  props->appearance = folly::dynamic::object("style", "dark");
  // Missing currency keeps create() on the synchronous failure path.
  props->configuration = folly::dynamic::object("amount", 1000)(
      "client", folly::dynamic::object("publishableKey", "pk_test_pmme_props"));
  auto defaultProps = std::make_shared<const PaymentMethodMessagingElementViewProps>();

  [componentView updateProps:props oldProps:defaultProps];

  UIView *firstContainer = componentView.subviews.firstObject;
  XCTAssertNotNil([firstContainer valueForKey:@"appearance"]);
  XCTAssertNotNil([firstContainer valueForKey:@"configuration"]);

  [componentView prepareForRecycle];

  UIView *fresh = componentView.subviews.firstObject;
  XCTAssertNotEqualObjects(firstContainer, fresh);
  XCTAssertNil([fresh valueForKey:@"appearance"]);
  XCTAssertNil([fresh valueForKey:@"configuration"]);

  [componentView updateProps:props oldProps:props];

  XCTAssertEqualObjects([fresh valueForKey:@"appearance"][@"style"], @"dark");
  XCTAssertEqualObjects([fresh valueForKey:@"configuration"][@"amount"], @1000);
  XCTAssertEqualObjects([fresh valueForKey:@"configuration"][@"client"][@"publishableKey"], @"pk_test_pmme_props");
}

@end
