#import <XCTest/XCTest.h>
#import <React/RCTViewComponentView.h>

Class<RCTComponentViewProtocol> CardFieldCls(void);

@interface CardFieldComponentView : NSObject
@end

@interface CardFieldComponentViewTests : XCTestCase
@end

@implementation CardFieldComponentViewTests

- (void)testCardFieldClsReturnsTheViewComponent
{
  XCTAssertEqual(CardFieldCls(), CardFieldComponentView.class);
}

@end
