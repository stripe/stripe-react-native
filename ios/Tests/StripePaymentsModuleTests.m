#import <React/RCTBridge+Private.h>
#import <React/RCTBridgeModule.h>
#import <XCTest/XCTest.h>

// The payments pod keeps StripePaymentsModule.h private, so the test looks the
// class up at runtime and declares the exported method itself.
@protocol StripePaymentsModuleAvailability
- (void)isAvailable:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject;
@end

// Stands in for StripePaymentsModule registering from its own image before
// StripeLegacySdkModule is loaded.
@interface StripePaymentsEarlyStub : NSObject <RCTBridgeModule>
@end

@implementation StripePaymentsEarlyStub

+ (NSString *)moduleName
{
  return @"StripePayments";
}

@end

@interface StripePaymentsModuleTests : XCTestCase
@end

@implementation StripePaymentsModuleTests

- (void)testStubRegisteredFirstDoesNotRemainOwner
{
  Class payments = NSClassFromString(@"StripePaymentsModule");
  Class legacy = NSClassFromString(@"StripeLegacySdkModule");
  XCTAssertNotEqual(legacy, Nil);
  XCTAssertEqualObjects([legacy moduleName], @"StripePayments");

  // RCTTurboModuleManager keeps the first moduleName match. Register the stub
  // the way its +load does when it runs first, then let the real class load.
  RCTRegisterModule([StripePaymentsEarlyStub class]);
  if (payments != Nil) {
    RCTRegisterModule(payments);
  }
  [legacy load];

  NSUInteger owners = 0;
  Class owner = Nil;
  for (Class cls in RCTGetModuleClasses()) {
    if (![cls respondsToSelector:@selector(moduleName)]) {
      continue;
    }
    if (![[cls moduleName] isEqualToString:@"StripePayments"]) {
      continue;
    }
    if (owner == Nil) {
      owner = cls;
    }
    owners += 1;
  }

  XCTAssertEqual(owners, 1u);
  XCTAssertEqual(owner, legacy);
  XCTAssertNotEqual(owner, [StripePaymentsEarlyStub class]);
  if (payments != Nil) {
    XCTAssertNotEqual(owner, payments);
  }
}

- (void)testIsAvailableResolvesTrue
{
  Class moduleClass = NSClassFromString(@"StripePaymentsModule");
  if (moduleClass == Nil) {
    XCTSkip(@"StripePaymentsModule is not linked into this test host.");
  }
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
