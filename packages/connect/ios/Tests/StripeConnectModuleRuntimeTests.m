#import <React/RCTBridgeModule.h>
#import <XCTest/XCTest.h>

// The connect pod keeps StripeConnectModule.h private, so the test looks the
// class up at runtime.
@protocol StripeConnectModuleRuntime <NSObject>
+ (NSString *)moduleName;
+ (BOOL)requiresMainQueueSetup;
- (void)openAuthenticatedWebView:(NSString *)authId
                             url:(NSString *)url
                         resolve:(RCTPromiseResolveBlock)resolve
                          reject:(RCTPromiseRejectBlock)reject;
- (void)downloadAndShareFile:(NSString *)url
                    filename:(NSString *)filename
                     resolve:(RCTPromiseResolveBlock)resolve
                      reject:(RCTPromiseRejectBlock)reject;
- (void)authWebViewDeepLinkHandled:(NSString *)authId
                           resolve:(RCTPromiseResolveBlock)resolve
                            reject:(RCTPromiseRejectBlock)reject;
- (void)storeStripeConnectDeepLink:(NSString *)url
                           resolve:(RCTPromiseResolveBlock)resolve
                            reject:(RCTPromiseRejectBlock)reject;
- (void)pollAndClearPendingStripeConnectUrls:(RCTPromiseResolveBlock)resolve
                                      reject:(RCTPromiseRejectBlock)reject;
@end

@interface StripeConnectModuleRuntimeTests : XCTestCase
@end

@implementation StripeConnectModuleRuntimeTests

- (Class)moduleClass
{
  Class moduleClass = NSClassFromString(@"StripeConnectModule");
  XCTAssertNotEqual(moduleClass, Nil);
  return moduleClass;
}

- (id<StripeConnectModuleRuntime>)makeModule
{
  return [[[self moduleClass] alloc] init];
}

- (RCTPromiseRejectBlock)unexpectedReject
{
  return ^(NSString *code, NSString *message, __unused NSError *error) {
    XCTFail(@"unexpected reject %@: %@", code, message);
  };
}

- (void)testTheModuleRegistersAsStripeConnectOffTheMainQueue
{
  Class<StripeConnectModuleRuntime> moduleClass = (Class<StripeConnectModuleRuntime>)[self moduleClass];
  XCTAssertEqualObjects([moduleClass moduleName], @"StripeConnect");
  XCTAssertFalse([moduleClass requiresMainQueueSetup]);
  XCTAssertTrue([(id)moduleClass conformsToProtocol:@protocol(RCTBridgeModule)]);
}

- (void)testDeepLinkMethodsResolveWithoutAPendingQueue
{
  id<StripeConnectModuleRuntime> module = [self makeModule];
  NSMutableArray *results = [NSMutableArray array];
  RCTPromiseResolveBlock record = ^(id result) {
    [results addObject:result ?: [NSNull null]];
  };

  [module storeStripeConnectDeepLink:@"stripe-connect://return" resolve:record reject:[self unexpectedReject]];
  [module authWebViewDeepLinkHandled:@"auth-1" resolve:record reject:[self unexpectedReject]];
  [module pollAndClearPendingStripeConnectUrls:record reject:[self unexpectedReject]];

  NSArray *expected = @[ [NSNull null], [NSNull null], @[] ];
  XCTAssertEqualObjects(results, expected);
}

- (void)testOpenAuthenticatedWebViewForwardsToTheAuthSession
{
  id<StripeConnectModuleRuntime> module = [self makeModule];
  __block NSDictionary *resolved = nil;

  [module openAuthenticatedWebView:@"auth-1"
                               url:@""
                           resolve:^(id result) {
                             resolved = result;
                           }
                            reject:[self unexpectedReject]];

  XCTAssertEqualObjects(resolved[@"error"][@"code"], @"Failed");
  XCTAssertEqualObjects(resolved[@"error"][@"message"], @"Invalid URL");
}

- (void)testDownloadAndShareFileForwardsToTheAuthSession
{
  id<StripeConnectModuleRuntime> module = [self makeModule];
  __block NSDictionary *resolved = nil;

  [module downloadAndShareFile:@""
                      filename:@"export.csv"
                       resolve:^(id result) {
                         resolved = result;
                       }
                        reject:[self unexpectedReject]];

  XCTAssertEqualObjects(resolved, (@{@"success" : @NO, @"error" : @"InvalidURL"}));
}

@end
