#import "StripeSdk.h"
#import "StripeSwiftInterop.h"

@interface StripeLegacySdkModule () <StripeSdkEmitter>
@end

// Push provisioning and Connect stay on this class until those packages exist.
// The TurboModule name StripePayments belongs to the payments package.
// Financial Connections is StripeFinancialConnections on its own package.
RCT_EXTERN void RCTRegisterModule(Class);

@implementation StripeLegacySdkModule

+ (NSString *)moduleName
{
  return @"StripeUnextracted";
}

+ (void)load
{
  RCTRegisterModule(self);
}

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (NSDictionary *)getConstants
{
  // Used for new arch.
  return [StripeSdkImpl.shared getConstants];
}

- (instancetype)init
{
  self = [super init];
  if (self) {
    StripeSdkImpl.shared.unextractedEmitter = self;
  }
  return self;
}

- (void)invalidate
{
  [super invalidate];
}

// Clang format is really bad at fromatting method with macros.
/* clang-format off */

RCT_EXPORT_METHOD(canAddCardToWallet:(nonnull NSDictionary *)params
                             resolve:(nonnull RCTPromiseResolveBlock)resolve
                              reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkImpl.shared canAddCardToWallet:params resolver:resolve rejecter:reject];
}


RCT_EXPORT_METHOD(isCardInWallet:(nonnull NSDictionary *)params
                         resolve:(nonnull RCTPromiseResolveBlock)resolve
                          reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkImpl.shared isCardInWallet:params resolver:resolve rejecter:reject];
}


RCT_EXPORT_METHOD(openAuthenticatedWebView:(nonnull NSString *)id
                                       url:(nonnull NSString *)url
                                   resolve:(nonnull RCTPromiseResolveBlock)resolve
                                    reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkImpl.shared openAuthenticatedWebView:id url:url resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(downloadAndShareFile:(nonnull NSString *)url
                              filename:(nullable NSString *)filename
                               resolve:(nonnull RCTPromiseResolveBlock)resolve
                                reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkImpl.shared downloadAndShareFile:url
                                    filename:filename
                                    resolver:resolve
                                    rejecter:reject];
}

RCT_EXPORT_METHOD(authWebViewDeepLinkHandled:(nonnull NSString *)id
                                     resolve:(nonnull RCTPromiseResolveBlock)resolve
                                      reject:(nonnull RCTPromiseRejectBlock)reject)
{
  // No-op for iOS since it doesn't have this issue
  resolve(@[]);
}

RCT_EXPORT_METHOD(storeStripeConnectDeepLink:(nonnull NSString *)url
                                     resolve:(nonnull RCTPromiseResolveBlock)resolve
                                      reject:(nonnull RCTPromiseRejectBlock)reject)
{
  // No-op for iOS - iOS doesn't need this mechanism
  resolve([NSNull null]);
}

RCT_EXPORT_METHOD(pollAndClearPendingStripeConnectUrls:(nonnull RCTPromiseResolveBlock)resolve
                                                reject:(nonnull RCTPromiseRejectBlock)reject)
{
  // No-op for iOS - iOS doesn't need this mechanism
  resolve(@[]);
}

/* clang-format on */

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripeSdkModuleSpecJSI>(params);
}

@end
