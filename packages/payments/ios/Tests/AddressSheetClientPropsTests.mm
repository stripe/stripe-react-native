#import <XCTest/XCTest.h>
#import <UIKit/UIKit.h>

#import <React/RCTViewComponentView.h>
#import <react/renderer/components/rnstripepayments/Props.h>

using namespace facebook::react;

static folly::dynamic DynamicObject(NSDictionary *values)
{
  folly::dynamic object = folly::dynamic::object();
  for (NSString *key in values) {
    id value = values[key];
    if ([value isKindOfClass:[NSString class]]) {
      object[[key UTF8String]] = std::string([(NSString *)value UTF8String]);
    } else if ([value isKindOfClass:[NSNumber class]]) {
      object[[key UTF8String]] = [(NSNumber *)value intValue];
    }
  }
  return object;
}

@interface AddressSheetClientPropsTests : XCTestCase
@end

@implementation AddressSheetClientPropsTests

- (void)testUpdatePropsAppliesClientThenClearsANullClient
{
  Class componentViewClass = NSClassFromString(@"AddressSheetViewComponentView");
  XCTAssertNotNil(componentViewClass);
  RCTViewComponentView *componentView = [[componentViewClass alloc] initWithFrame:CGRectZero];
  UIView *sheet = componentView.contentView;

  auto props = std::make_shared<AddressSheetViewProps>();
  props->client = DynamicObject(@{
    @"publishableKey" : @"pk_test_address_props",
    @"stripeAccountId" : @"acct_props",
  });
  [componentView updateProps:props oldProps:props];
  XCTAssertEqualObjects([sheet valueForKey:@"client"][@"publishableKey"], @"pk_test_address_props");
  XCTAssertEqualObjects([sheet valueForKey:@"client"][@"stripeAccountId"], @"acct_props");

  auto cleared = std::make_shared<AddressSheetViewProps>();
  cleared->client = folly::dynamic(nullptr);
  [componentView updateProps:cleared oldProps:props];
  XCTAssertNil([sheet valueForKey:@"client"]);
}

@end
