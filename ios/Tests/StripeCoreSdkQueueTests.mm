#import <XCTest/XCTest.h>
#import <StripeReactNativeCore/StripeCoreSdk.h>
#import <pthread.h>

@interface StripeCoreSdkQueueTests : XCTestCase
@end

@implementation StripeCoreSdkQueueTests

- (void)test_initialise_dispatchedViaMethodQueue_runsOnTheMainQueue {
  // StripeCoreSdk.mm pins methodQueue to main so initialise/configure write
  // STPAPIClient.shared and StripeAPI on the same queue sheets read.
  StripeCoreSdk *sdk = [StripeCoreSdk new];
  dispatch_queue_t methodQueue = [sdk methodQueue];
  XCTAssertEqual(methodQueue, dispatch_get_main_queue());

  XCTestExpectation *initialiseDone = [self expectationWithDescription:@"initialise main"];
  __block BOOL startedOffMain = NO;
  __block BOOL ranOnMain = NO;
  __block BOOL wroteOnMain = NO;

  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    startedOffMain = !pthread_main_np();
    // Mimic RN: exported methods are invoked on the module's methodQueue.
    dispatch_async(methodQueue, ^{
      [sdk initialise:@{
        @"publishableKey": @"pk_test_core_queue",
        @"appInfo": @{
          @"name": @"core-queue",
          @"version": @"1.0",
          @"url": @"https://example.com",
        },
      }
              resolve:^(__unused id result) {
                ranOnMain = (BOOL)pthread_main_np();
                wroteOnMain = ranOnMain;
                [initialiseDone fulfill];
              }
               reject:^(__unused NSString *code, __unused NSString *message, __unused NSError *error) {
                 XCTFail(@"unexpected reject");
                 [initialiseDone fulfill];
               }];
    });
  });

  [self waitForExpectations:@[ initialiseDone ] timeout:2];
  XCTAssertTrue(startedOffMain);
  XCTAssertTrue(ranOnMain);
  XCTAssertTrue(wroteOnMain);
}

@end
