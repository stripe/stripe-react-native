#import <XCTest/XCTest.h>
#import <UIKit/UIKit.h>

@protocol RCTComponentViewProtocol;
// PaymentMethodMessagingElementViewComponentView.mm defines this with C++ linkage.
extern Class<RCTComponentViewProtocol> PaymentMethodMessagingElementViewCls(void)
    __asm("__Z36PaymentMethodMessagingElementViewClsv");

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

- (void)testPaymentMethodMessagingElementViewClsAndComponentDescriptorProvider
{
  Class cls = PaymentMethodMessagingElementViewCls();
  XCTAssertEqual(cls, NSClassFromString(@"PaymentMethodMessagingElementViewComponentView"));
  [self assertComponentDescriptorName:@"PaymentMethodMessagingElementView" onClass:cls];
}

- (void)assertComponentDescriptorName:(NSString *)expectedName onClass:(Class)cls
{
  // +componentDescriptorProvider returns a C++ struct, so call it through NSInvocation.
  SEL selector = @selector(componentDescriptorProvider);
  NSMethodSignature *signature = [cls methodSignatureForSelector:selector];
  XCTAssertNotNil(signature);
  XCTAssertGreaterThanOrEqual(signature.methodReturnLength, sizeof(int64_t) + sizeof(const char *));

  NSInvocation *invocation = [NSInvocation invocationWithMethodSignature:signature];
  invocation.target = cls;
  invocation.selector = selector;
  [invocation invoke];

  NSMutableData *storage = [NSMutableData dataWithLength:signature.methodReturnLength];
  [invocation getReturnValue:storage.mutableBytes];
  const char *name = NULL;
  [storage getBytes:&name range:NSMakeRange(sizeof(int64_t), sizeof(name))];
  XCTAssertTrue(name != NULL);
  XCTAssertEqualObjects([NSString stringWithUTF8String:name], expectedName);
}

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

- (void)testPrepareForRecycleResetsClientAppearanceAndConfiguration
{
  Class componentViewClass = NSClassFromString(@"PaymentMethodMessagingElementViewComponentView");
  UIView *componentView = [[componentViewClass alloc] initWithFrame:CGRectZero];
  UIView *oldContainer = componentView.subviews.firstObject;
  NSDictionary *client = @{@"publishableKey" : @"pk_test_pmme_recycle"};
  NSDictionary *appearance = @{@"style" : @"alwaysDark"};
  NSDictionary *configuration = @{@"amount" : @1000};
  [oldContainer setValue:client forKey:@"client"];
  [oldContainer setValue:appearance forKey:@"appearance"];
  [oldContainer setValue:configuration forKey:@"configuration"];

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
  [componentView performSelector:@selector(prepareForRecycle)];
#pragma clang diagnostic pop

  UIView *fresh = componentView.subviews.firstObject;
  XCTAssertNotEqualObjects(oldContainer, fresh);
  XCTAssertNil([fresh valueForKey:@"client"]);
  XCTAssertNil([fresh valueForKey:@"appearance"]);
  XCTAssertNil([fresh valueForKey:@"configuration"]);
  XCTAssertEqualObjects([oldContainer valueForKey:@"client"][@"publishableKey"], @"pk_test_pmme_recycle");
}

@end
