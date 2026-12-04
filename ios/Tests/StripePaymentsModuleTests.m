#import <XCTest/XCTest.h>
#import <React/RCTBridgeModule.h>

// The payments pod keeps StripePaymentsModule.h private, so the test looks the
// class up at runtime and declares the exported method itself.
@protocol StripePaymentsModuleAvailability
- (void)isAvailable:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject;
@end

@interface StripePaymentsModuleTests : XCTestCase
@end

@implementation StripePaymentsModuleTests

- (void)testIsAvailableResolvesTrue
{
  Class moduleClass = NSClassFromString(@"StripePaymentsModule");
  XCTAssertNotNil(moduleClass);
  id<StripePaymentsModuleAvailability> module = [[moduleClass alloc] init];

  __block id resolved = nil;
  __block NSString *rejectedCode = nil;
  [module isAvailable:^(id result) {
    resolved = result;
  }
               reject:^(NSString *code, NSString *message, NSError *error) {
                 rejectedCode = code;
               }];

  XCTAssertEqualObjects(resolved, @YES);
  XCTAssertNil(rejectedCode);
}

@end
