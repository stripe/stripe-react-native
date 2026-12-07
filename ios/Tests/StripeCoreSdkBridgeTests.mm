#import <XCTest/XCTest.h>
#import <StripeReactNativeCore/StripeCoreSdk.h>

@interface StripeCoreSdkBridgeTests : XCTestCase
@end

@implementation StripeCoreSdkBridgeTests

- (void)test_initialiseConfigureCreateRadarSessionAndConstants {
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
          resolve:^(__unused id result) {
            [initialiseDone fulfill];
          }
           reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
             XCTFail(@"initialise rejected");
             [initialiseDone fulfill];
           }];
  [self waitForExpectations:@[ initialiseDone ] timeout:2];

  XCTestExpectation *configureDone = [self expectationWithDescription:@"configure"];
  [sdk configure:@{@"advancedFraudSignalsEnabled": @YES}
          resolve:^(__unused id result) {
            [configureDone fulfill];
          }
           reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
             XCTFail(@"configure rejected");
             [configureDone fulfill];
           }];
  [self waitForExpectations:@[ configureDone ] timeout:2];

  NSDictionary *exported = [sdk constantsToExport];
  NSDictionary *constants = [sdk getConstants];
  XCTAssertNotNil(exported[@"API_VERSIONS"]);
  XCTAssertNotNil(constants[@"SYSTEM_INFO"]);

  XCTestExpectation *radarDone = [self expectationWithDescription:@"createRadarSession"];
  [sdk createRadarSession:nil
                  resolve:^(__unused id result) {
                    [radarDone fulfill];
                  }
                   reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
                     // Radar may fail without a live key; the ObjC export still ran.
                     [radarDone fulfill];
                   }];
  [self waitForExpectations:@[ radarDone ] timeout:5];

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
}

@end
