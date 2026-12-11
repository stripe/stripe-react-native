#import <XCTest/XCTest.h>
#import "../StripeSdkEventEmitterCompat.h"

@interface PlatformPayRecordingEmitter : StripeSdkEventEmitterCompat
@property (nonatomic, copy) NSString *lastName;
@property (nonatomic, strong) id lastBody;
@end

@implementation PlatformPayRecordingEmitter
- (void)sendEventWithName:(NSString *)name body:(id)body
{
  self.lastName = name;
  self.lastBody = body;
}
@end

@interface StripeSdkEventEmitterCompatTests : XCTestCase
@end

@implementation StripeSdkEventEmitterCompatTests

- (void)testSupportsExpressCheckoutCompletionEvent
{
  StripeSdkEventEmitterCompat *emitter = [[StripeSdkEventEmitterCompat alloc] init];
  XCTAssertTrue([[emitter supportedEvents] containsObject:@"checkoutExpressCheckoutDidComplete"]);
}

- (void)testEmitsPlatformPayConfirmHandlerCallback
{
  PlatformPayRecordingEmitter *emitter = [[PlatformPayRecordingEmitter alloc] init];
  NSDictionary *body = @{@"paymentIntent" : @"pi_test"};
  [emitter emitOnPlatformPayConfirmHandlerCallback:body];
  XCTAssertEqualObjects(emitter.lastName, @"onPlatformPayConfirmHandlerCallback");
  XCTAssertEqualObjects(emitter.lastBody, body);
}

- (void)testEmitsConfirmHandlerCallback
{
  PlatformPayRecordingEmitter *emitter = [[PlatformPayRecordingEmitter alloc] init];
  NSDictionary *body = @{@"paymentMethod" : @{@"id" : @"pm_test"}, @"shouldSavePaymentMethod" : @NO};
  [emitter emitOnConfirmHandlerCallback:body];
  XCTAssertEqualObjects(emitter.lastName, @"onConfirmHandlerCallback");
  XCTAssertEqualObjects(emitter.lastBody, body);
}

- (void)testDoesNotSupportFinancialConnectionsEvents
{
  StripeSdkEventEmitterCompat *emitter = [[StripeSdkEventEmitterCompat alloc] init];
  XCTAssertFalse([[emitter supportedEvents] containsObject:@"onFinancialConnectionsEvent"]);
  XCTAssertFalse([emitter respondsToSelector:NSSelectorFromString(@"emitOnFinancialConnectionsEvent:")]);
}

@end
