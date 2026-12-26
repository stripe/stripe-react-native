#import <XCTest/XCTest.h>
#import <StripeReactNativeCore/StripeCoreSdk.h>
#import "ReactTestAppTests-Swift.h"

@interface StripeCoreSdk (LifecycleTest)
- (void)invalidate;
@end

@interface StripeCoreSdkBridgeTests : XCTestCase
@end

@implementation StripeCoreSdkBridgeTests

- (void)test_initialiseConfigureCreateRadarSessionAndConstants {
  [StripeCoreSdkBridgeChecks rememberFraudSignals];
  StripeCoreSdk *sdk = [StripeCoreSdk new];
  XCTAssertFalse([StripeCoreSdk requiresMainQueueSetup]);
  XCTAssertEqual([sdk methodQueue], dispatch_get_main_queue());

  XCTestExpectation *initialiseDone = [self expectationWithDescription:@"initialise"];
  [sdk initialise:@{
    @"publishableKey": @"pk_test_core_bridge",
    @"appInfo": @{
      @"name": @"core-bridge",
      @"version": @"1.0",
      @"url": @"https://example.com",
    },
  }
          resolve:^(id result) {
            XCTAssertEqualObjects(result, [NSNull null]);
            [initialiseDone fulfill];
          }
           reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
             XCTFail(@"initialise rejected");
             [initialiseDone fulfill];
           }];
  [self waitForExpectations:@[ initialiseDone ] timeout:2];
  [StripeCoreSdkBridgeChecks assertInitialisedWithPublishableKey:@"pk_test_core_bridge"
                                                         appName:@"core-bridge"
                                                      appVersion:@"1.0"
                                                          appURL:@"https://example.com"];

  XCTestExpectation *configureDone = [self expectationWithDescription:@"configure"];
  [sdk configure:@{@"advancedFraudSignalsEnabled": @YES}
          resolve:^(id result) {
            XCTAssertEqualObjects(result, [NSNull null]);
            [configureDone fulfill];
          }
           reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
             XCTFail(@"configure rejected");
             [configureDone fulfill];
           }];
  [self waitForExpectations:@[ configureDone ] timeout:2];
  [StripeCoreSdkBridgeChecks assertFraudSignalsEnabled];

  NSDictionary *exported = [sdk constantsToExport];
  NSDictionary *constants = [sdk getConstants];
  [StripeCoreSdkBridgeChecks assertConstantsMatchSdk:exported];
  [StripeCoreSdkBridgeChecks assertConstantsMatchSdk:constants];

  [StripeCoreSdkBridgeChecks clearProcessClient];
  XCTestExpectation *radarDone = [self expectationWithDescription:@"createRadarSession"];
  [sdk createRadarSession:@{@"publishableKey": @"sk_test_secret"}
                  resolve:^(id result) {
                    NSDictionary *error = [result isKindOfClass:[NSDictionary class]] ? result[@"error"] : nil;
                    XCTAssertEqualObjects(error[@"code"], @"Failed");
                    NSString *message = error[@"message"];
                    XCTAssertTrue([message containsString:@"not been initialized"]);
                    XCTAssertNil([StripeCoreSdkBridgeChecks processPublishableKey]);
                    [radarDone fulfill];
                  }
                   reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
                     XCTFail(@"createRadarSession resolves a Failed map when no process client is installed");
                     [radarDone fulfill];
                   }];
  [self waitForExpectations:@[ radarDone ] timeout:2];

  XCTestExpectation *urlDone = [self expectationWithDescription:@"handleURLCallback"];
  [sdk handleURLCallback:@"myapp://return"
                 resolve:^(id result) {
                   XCTAssertEqualObjects(result, @NO);
                   [urlDone fulfill];
                 }
                  reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
                    XCTFail(@"handleURLCallback rejected");
                    [urlDone fulfill];
                  }];
  [self waitForExpectations:@[ urlDone ] timeout:2];
  [StripeCoreSdkBridgeChecks restoreFraudSignals];
}

- (void)test_initClearsUnownedClientAndInvalidateClearsOwnedInstall {
  [StripeCoreSdkBridgeChecks rememberSharedClientState];
  [StripeCoreSdkBridgeChecks clearProcessClient];
  [StripeCoreSdkBridgeChecks installUnownedProcessWithPublishableKey:@"pk_test_unowned"];
  XCTAssertEqualObjects([StripeCoreSdkBridgeChecks processPublishableKey], @"pk_test_unowned");

  StripeCoreSdk *created = [StripeCoreSdk new];
  (void)created;
  XCTAssertNil([StripeCoreSdkBridgeChecks processPublishableKey]);

  StripeCoreSdk *owner = [StripeCoreSdk new];
  XCTestExpectation *initialiseDone = [self expectationWithDescription:@"owned initialise"];
  [owner initialise:@{
    @"publishableKey": @"pk_test_owned",
    @"appInfo": @{@"name": @"lifecycle"},
  }
          resolve:^(id result) {
            XCTAssertEqualObjects(result, [NSNull null]);
            [initialiseDone fulfill];
          }
           reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
             XCTFail(@"initialise rejected");
             [initialiseDone fulfill];
           }];
  [self waitForExpectations:@[ initialiseDone ] timeout:2];
  XCTAssertEqualObjects([StripeCoreSdkBridgeChecks processPublishableKey], @"pk_test_owned");

  StripeCoreSdk *other = [StripeCoreSdk new];
  (void)other;
  XCTAssertEqualObjects([StripeCoreSdkBridgeChecks processPublishableKey], @"pk_test_owned");

  [owner invalidate];
  XCTAssertNil([StripeCoreSdkBridgeChecks processPublishableKey]);

  XCTestExpectation *lateDone = [self expectationWithDescription:@"late initialise"];
  [owner initialise:@{
    @"publishableKey": @"pk_test_after_invalidate",
    @"appInfo": @{@"name": @"lifecycle"},
  }
          resolve:^(id result) {
            NSDictionary *error = [result isKindOfClass:[NSDictionary class]] ? result[@"error"] : nil;
            XCTAssertEqualObjects(error[@"code"], @"Failed");
            [lateDone fulfill];
          }
           reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
             XCTFail(@"late initialise rejected");
             [lateDone fulfill];
           }];
  [self waitForExpectations:@[ lateDone ] timeout:2];
  XCTAssertNil([StripeCoreSdkBridgeChecks processPublishableKey]);
  [StripeCoreSdkBridgeChecks restoreSharedClientState];
}

- (void)test_initialiseLeavesNoOwnerForLaterUnboundInitialise {
  [StripeCoreSdkBridgeChecks rememberSharedClientState];
  [StripeCoreSdkBridgeChecks clearProcessClient];

  StripeCoreSdk *owner = [StripeCoreSdk new];
  XCTestExpectation *initialiseDone = [self expectationWithDescription:@"owned initialise"];
  [owner initialise:@{
    @"publishableKey": @"pk_test_owned",
    @"appInfo": @{@"name": @"lifecycle"},
  }
          resolve:^(__unused id result) {
            [initialiseDone fulfill];
          }
           reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
             XCTFail(@"initialise rejected");
             [initialiseDone fulfill];
           }];
  [self waitForExpectations:@[ initialiseDone ] timeout:2];

  [StripeCoreSdkBridgeChecks initialiseUnboundWithPublishableKey:@"pk_test_unbound"];
  [owner invalidate];
  XCTAssertEqualObjects([StripeCoreSdkBridgeChecks processPublishableKey], @"pk_test_unbound");
  [StripeCoreSdkBridgeChecks restoreSharedClientState];
}

@end
