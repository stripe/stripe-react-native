#import <XCTest/XCTest.h>
#import <React/RCTViewComponentView.h>

Class<RCTComponentViewProtocol> StripeContainerCls(void);

@interface StripeContainerComponentView : NSObject
@end

@interface StripeContainerComponentViewTests : XCTestCase
@end

@implementation StripeContainerComponentViewTests

- (void)testStripeContainerClsReturnsTheViewComponent
{
  XCTAssertEqual(StripeContainerCls(), StripeContainerComponentView.class);
}

@end
