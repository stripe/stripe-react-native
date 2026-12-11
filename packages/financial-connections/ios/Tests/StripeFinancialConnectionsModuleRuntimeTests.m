#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>
#import <XCTest/XCTest.h>
#import <objc/runtime.h>

// The Financial Connections pod keeps StripeFinancialConnectionsModule.h
// private, so the test looks the class up at runtime.
@protocol StripeFinancialConnectionsClientAccess
+ (NSObject *)shared;
@end

@protocol StripeFinancialConnectionsModuleRuntime <NSObject>
+ (BOOL)requiresMainQueueSetup;
- (NSArray<NSString *> *)supportedEvents;
- (void)emitFinancialConnectionsEvent:(NSDictionary *)body;
- (void)addListener:(NSString *)eventName;
- (void)removeListeners:(double)count;
- (void)setFinancialConnectionsForceNativeFlow:(BOOL)enabled
                                       resolve:(RCTPromiseResolveBlock)resolve
                                        reject:(RCTPromiseRejectBlock)reject;
- (void)collectFinancialConnectionsAccounts:(NSString *)clientSecret
                                     params:(NSDictionary *)params
                                     client:(NSDictionary *)client
                                    resolve:(RCTPromiseResolveBlock)resolve
                                     reject:(RCTPromiseRejectBlock)reject;
- (void)collectBankAccountToken:(NSString *)clientSecret
                         params:(NSDictionary *)params
                         client:(NSDictionary *)client
                        resolve:(RCTPromiseResolveBlock)resolve
                         reject:(RCTPromiseRejectBlock)reject;
- (void)collectBankAccount:(BOOL)isPaymentIntent
              clientSecret:(NSString *)clientSecret
                    params:(NSDictionary *)params
                    client:(NSDictionary *)client
                   resolve:(RCTPromiseResolveBlock)resolve
                    reject:(RCTPromiseRejectBlock)reject;
- (void)verifyMicrodeposits:(BOOL)isPaymentIntent
               clientSecret:(NSString *)clientSecret
                     params:(NSDictionary *)params
                     client:(NSDictionary *)client
                    resolve:(RCTPromiseResolveBlock)resolve
                     reject:(RCTPromiseRejectBlock)reject;
@end

static NSString *const FCForceNativeKey = @"FINANCIAL_CONNECTIONS_EXAMPLE_APP_ENABLE_NATIVE";
static NSString *FCRecordedEventName = nil;
static id FCRecordedEventBody = nil;
static NSUInteger FCStartObservingCount = 0;
static NSUInteger FCStopObservingCount = 0;

static Class FCRecordingClass(void)
{
  static Class recordingClass = Nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    Class existing = NSClassFromString(@"StripeFinancialConnectionsModuleRecordingEmitter");
    if (existing != Nil) {
      recordingClass = existing;
      return;
    }
    Class base = NSClassFromString(@"StripeFinancialConnectionsModule");
    if (base == Nil) {
      return;
    }
    recordingClass = objc_allocateClassPair(base, "StripeFinancialConnectionsModuleRecordingEmitter", 0);
    class_addMethod(
        recordingClass,
        @selector(sendEventWithName:body:),
        imp_implementationWithBlock(^(__unused id self, NSString *name, id body) {
          FCRecordedEventName = name;
          FCRecordedEventBody = body;
        }),
        "v@:@@");
    class_addMethod(
        recordingClass,
        @selector(startObserving),
        imp_implementationWithBlock(^(__unused id self) {
          FCStartObservingCount += 1;
        }),
        "v@:");
    class_addMethod(
        recordingClass,
        @selector(stopObserving),
        imp_implementationWithBlock(^(__unused id self) {
          FCStopObservingCount += 1;
        }),
        "v@:");
    objc_registerClassPair(recordingClass);
  });
  return recordingClass;
}

static NSObject *FCSharedClient(void)
{
  Class clientClass = NSClassFromString(@"StripeFinancialConnectionsClient");
  return [(id<StripeFinancialConnectionsClientAccess>)clientClass shared];
}

@interface StripeFinancialConnectionsModuleRuntimeTests : XCTestCase
@property (nonatomic, strong) id savedEmitter;
@property (nonatomic, strong) id savedForceNative;
@end

@implementation StripeFinancialConnectionsModuleRuntimeTests

- (void)setUp
{
  [super setUp];
  self.savedEmitter = [FCSharedClient() valueForKey:@"emitter"];
  self.savedForceNative = [NSUserDefaults.standardUserDefaults objectForKey:FCForceNativeKey];
  FCRecordedEventName = nil;
  FCRecordedEventBody = nil;
  FCStartObservingCount = 0;
  FCStopObservingCount = 0;
}

- (void)tearDown
{
  [FCSharedClient() setValue:self.savedEmitter forKey:@"emitter"];
  if (self.savedForceNative != nil) {
    [NSUserDefaults.standardUserDefaults setObject:self.savedForceNative forKey:FCForceNativeKey];
  } else {
    [NSUserDefaults.standardUserDefaults removeObjectForKey:FCForceNativeKey];
  }
  self.savedEmitter = nil;
  self.savedForceNative = nil;
  [super tearDown];
}

- (id<StripeFinancialConnectionsModuleRuntime>)makeModule
{
  Class moduleClass = NSClassFromString(@"StripeFinancialConnectionsModule");
  XCTAssertNotEqual(moduleClass, Nil);
  return [[moduleClass alloc] init];
}

- (void)testInitAssignsTheSharedEmitterAndDeclaresItsEvent
{
  Class moduleClass = NSClassFromString(@"StripeFinancialConnectionsModule");
  id<StripeFinancialConnectionsModuleRuntime> module = [self makeModule];

  XCTAssertTrue([FCSharedClient() valueForKey:@"emitter"] == module);
  XCTAssertFalse([(Class<StripeFinancialConnectionsModuleRuntime>)moduleClass requiresMainQueueSetup]);
  XCTAssertEqualObjects([module supportedEvents], @[ @"onFinancialConnectionsEvent" ]);
}

- (void)testEmitAndListenerRegistrationGoThroughRCTEventEmitter
{
  id<StripeFinancialConnectionsModuleRuntime> recorder = [[FCRecordingClass() alloc] init];
  NSDictionary *body = @{@"name" : @"open"};

  [recorder emitFinancialConnectionsEvent:body];
  XCTAssertEqualObjects(FCRecordedEventName, @"onFinancialConnectionsEvent");
  XCTAssertEqualObjects(FCRecordedEventBody, body);

  [recorder addListener:@"onFinancialConnectionsEvent"];
  XCTAssertEqual(FCStartObservingCount, 1u);
  [recorder removeListeners:1];
  XCTAssertEqual(FCStopObservingCount, 1u);
}

- (void)testSynchronousMethodsResolveThroughTheClient
{
  id<StripeFinancialConnectionsModuleRuntime> module = [self makeModule];
  RCTPromiseRejectBlock reject = ^(NSString *code, NSString *message, NSError *error) {
    XCTFail(@"unexpected reject %@: %@", code, message);
  };

  __block BOOL forceResolved = NO;
  [module setFinancialConnectionsForceNativeFlow:YES
                                         resolve:^(__unused id result) {
                                           forceResolved = YES;
                                         }
                                          reject:reject];
  XCTAssertTrue(forceResolved);
  XCTAssertTrue([NSUserDefaults.standardUserDefaults boolForKey:FCForceNativeKey]);

  // Every collect and verify call resolves an error synchronously, before it
  // presents UI or reaches the network. An empty client map carries no
  // publishable key for the session and verify calls. collectBankAccount
  // resolves its error from the process-client guard or the payment method
  // type check.
  NSMutableArray *results = [NSMutableArray array];
  RCTPromiseResolveBlock record = ^(id result) {
    [results addObject:result ?: [NSNull null]];
  };
  [module collectFinancialConnectionsAccounts:@"fcsess_secret" params:@{} client:@{} resolve:record reject:reject];
  [module collectBankAccountToken:@"fcsess_secret" params:@{} client:@{} resolve:record reject:reject];
  [module collectBankAccount:YES clientSecret:@"pi_secret" params:@{} client:@{} resolve:record reject:reject];
  [module verifyMicrodeposits:NO clientSecret:@"seti_secret" params:@{} client:@{} resolve:record reject:reject];

  XCTAssertEqual(results.count, 4u);
  for (id result in results) {
    XCTAssertTrue([result isKindOfClass:[NSDictionary class]], @"%@", result);
    XCTAssertNotNil(result[@"error"], @"%@", result);
  }
}

@end
