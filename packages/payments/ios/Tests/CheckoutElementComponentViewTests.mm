#import <UIKit/UIKit.h>
#import <XCTest/XCTest.h>

@protocol RCTComponentViewProtocol;

Class<RCTComponentViewProtocol> CheckoutCurrencySelectorElementViewCls(void);
Class<RCTComponentViewProtocol> CheckoutExpressCheckoutElementViewCls(void);
Class<RCTComponentViewProtocol> CheckoutPaymentElementViewCls(void);

@interface CheckoutElementComponentViewTests : XCTestCase
@end

@implementation CheckoutElementComponentViewTests

- (void)testAllocatesCheckoutCurrencySelectorElementView
{
  Class cls = CheckoutCurrencySelectorElementViewCls();
  XCTAssertEqual(cls, NSClassFromString(@"CheckoutCurrencySelectorElementViewComponentView"));
  UIView *view = [[cls alloc] initWithFrame:CGRectZero];
  XCTAssertNotNil(view);
  XCTAssertEqualObjects(
      NSStringFromClass([[view valueForKey:@"contentView"] class]),
      @"CheckoutCurrencySelectorElementContainerView");
}

- (void)testAllocatesCheckoutExpressCheckoutElementView
{
  Class cls = CheckoutExpressCheckoutElementViewCls();
  XCTAssertEqual(cls, NSClassFromString(@"CheckoutExpressCheckoutElementViewComponentView"));
  UIView *view = [[cls alloc] initWithFrame:CGRectZero];
  XCTAssertNotNil(view);
  XCTAssertEqualObjects(
      NSStringFromClass([[view valueForKey:@"contentView"] class]),
      @"CheckoutExpressCheckoutElementContainerView");
}

- (void)testAllocatesCheckoutPaymentElementView
{
  Class cls = CheckoutPaymentElementViewCls();
  XCTAssertEqual(cls, NSClassFromString(@"CheckoutPaymentElementViewComponentView"));
  UIView *view = [[cls alloc] initWithFrame:CGRectZero];
  XCTAssertNotNil(view);
  XCTAssertEqualObjects(
      NSStringFromClass([[view valueForKey:@"contentView"] class]),
      @"CheckoutPaymentElementContainerView");
}

@end
