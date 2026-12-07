#import <XCTest/XCTest.h>
#import <objc/runtime.h>
#import <React/RCTBridgeModule.h>
@import StripeReactNativeCore;

/// `StripeOnrampSdk.initialise` must forward to the core module. The coverage
/// harness links the Core subspec, which excludes this file, so a reverted
/// forward still leaves the line-hit report empty.
@interface OnrampInitialiseForwardTests : XCTestCase
@end

@interface NSObject (OnrampInitialiseForward)
- (void)initialise:(NSDictionary *)params
           resolve:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject;
- (void)initialise:(NSDictionary *)params
             owner:(id)owner
          resolver:(RCTPromiseResolveBlock)resolve
          rejecter:(RCTPromiseRejectBlock)reject;
@end

@implementation OnrampInitialiseForwardTests

- (void)test_initialise_callsStripeSdkModuleShared
{
  Class onrampClass = NSClassFromString(@"StripeOnrampSdk");
  XCTAssertNotNil(onrampClass, "StripeOnrampSdk is compiled into the Onramp subspec this target links");

  SEL moduleSelector = @selector(initialise:owner:resolver:rejecter:);
  Method method = class_getInstanceMethod([StripeSdkModule class], moduleSelector);
  XCTAssertTrue(method != NULL, "StripeSdkModule.initialise:owner:resolver:rejecter: is missing");

  IMP original = method_getImplementation(method);
  __block id receiver = nil;
  __block id seenOwner = nil;
  __block NSDictionary *seenParams = nil;
  IMP replacement = imp_implementationWithBlock(^void(id selfObject, NSDictionary *params, id owner, RCTPromiseResolveBlock resolve, RCTPromiseRejectBlock reject) {
    (void)reject;
    receiver = selfObject;
    seenOwner = owner;
    seenParams = [params copy];
    if (resolve) {
      resolve([NSNull null]);
    }
  });
  method_setImplementation(method, replacement);

  @try {
    id onramp = [[onrampClass alloc] init];
    XCTAssertNotNil(onramp);
    NSDictionary *params = @{@"publishableKey": @"pk_test_onramp_forward"};
    [onramp initialise:params
               resolve:^(id result) {
               }
                reject:^(NSString *code, NSString *message, NSError *error) {
                }];

    XCTAssertEqual(receiver, [StripeSdkModule shared]);
    XCTAssertEqual(seenOwner, onramp);
    XCTAssertEqualObjects(seenParams[@"publishableKey"], @"pk_test_onramp_forward");
  } @finally {
    method_setImplementation(method, original);
    imp_removeBlock(replacement);
  }
}

@end
