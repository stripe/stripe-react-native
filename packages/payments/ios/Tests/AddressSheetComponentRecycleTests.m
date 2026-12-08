#import <XCTest/XCTest.h>
#import <UIKit/UIKit.h>

@interface AddressSheetComponentRecycleTests : XCTestCase
@end

@implementation AddressSheetComponentRecycleTests

- (void)testPrepareForRecycleReappliesClientOntoTheFreshView
{
  Class componentViewClass = NSClassFromString(@"AddressSheetViewComponentView");
  XCTAssertNotNil(componentViewClass);
  UIView *componentView = [[componentViewClass alloc] initWithFrame:CGRectZero];
  UIView *oldView = componentView.subviews.firstObject;
  NSDictionary *client = @{@"publishableKey" : @"pk_test_address_recycle", @"stripeAccountId" : @"acct_recycle"};
  [oldView setValue:client forKey:@"client"];

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
  [componentView performSelector:@selector(prepareForRecycle)];
#pragma clang diagnostic pop

  UIView *fresh = componentView.subviews.firstObject;
  XCTAssertNotEqualObjects(oldView, fresh);
  XCTAssertEqualObjects([fresh valueForKey:@"client"][@"publishableKey"], @"pk_test_address_recycle");
  XCTAssertEqualObjects([fresh valueForKey:@"client"][@"stripeAccountId"], @"acct_recycle");
}

@end
