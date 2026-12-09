#import <XCTest/XCTest.h>
#import <React/RCTViewComponentView.h>

Class<RCTComponentViewProtocol> GooglePayButtonCls(void);

@interface GooglePayButtonComponentViewTests : XCTestCase
@end

@implementation GooglePayButtonComponentViewTests

- (void)testGooglePayButtonClsReturnsTheViewComponent
{
  XCTAssertEqual(GooglePayButtonCls(), RCTViewComponentView.class);
}

@end
