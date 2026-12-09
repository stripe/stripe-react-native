#import <XCTest/XCTest.h>
#import <React/RCTViewComponentView.h>

Class<RCTComponentViewProtocol> EmbeddedPaymentElementViewCls(void);

@interface EmbeddedPaymentElementViewComponentView : NSObject
@end

@interface EmbeddedPaymentElementViewComponentViewTests : XCTestCase
@end

@implementation EmbeddedPaymentElementViewComponentViewTests

- (void)testEmbeddedPaymentElementViewClsReturnsTheViewComponent
{
  XCTAssertEqual(EmbeddedPaymentElementViewCls(), EmbeddedPaymentElementViewComponentView.class);
}

@end
