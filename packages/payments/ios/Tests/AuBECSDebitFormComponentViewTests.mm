#import <XCTest/XCTest.h>
#import <React/RCTViewComponentView.h>

Class<RCTComponentViewProtocol> AuBECSDebitFormCls(void);

@interface AuBECSDebitFormComponentView : NSObject
@end

@interface AuBECSDebitFormComponentViewTests : XCTestCase
@end

@implementation AuBECSDebitFormComponentViewTests

- (void)testAuBECSDebitFormClsReturnsTheViewComponent
{
  XCTAssertEqual(AuBECSDebitFormCls(), AuBECSDebitFormComponentView.class);
}

@end
