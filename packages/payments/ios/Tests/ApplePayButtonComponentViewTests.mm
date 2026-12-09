#import <XCTest/XCTest.h>
#import <React/RCTViewComponentView.h>

Class<RCTComponentViewProtocol> ApplePayButtonCls(void);

@interface ApplePayButtonComponentView : NSObject
@end

@interface ApplePayButtonComponentViewTests : XCTestCase
@end

@implementation ApplePayButtonComponentViewTests

- (void)testApplePayButtonClsReturnsTheViewComponent
{
  XCTAssertEqual(ApplePayButtonCls(), ApplePayButtonComponentView.class);
}

@end
