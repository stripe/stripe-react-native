#import "StripeConnectModule.h"
#import "StripeSwiftInterop.h"

@implementation StripeConnectModule

RCT_EXPORT_MODULE(StripeConnect)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (NSDictionary *)getConstants
{
  return [StripeConnectImpl.shared getConstants];
}

RCT_EXPORT_METHOD(openAuthenticatedWebView:(nonnull NSString *)id
                                       url:(nonnull NSString *)url
                                   resolve:(nonnull RCTPromiseResolveBlock)resolve
                                    reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeConnectImpl.shared openAuthenticatedWebView:id url:url resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(downloadAndShareFile:(nonnull NSString *)url
                              filename:(nullable NSString *)filename
                               resolve:(nonnull RCTPromiseResolveBlock)resolve
                                reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeConnectImpl.shared downloadAndShareFile:url
                                    filename:filename
                                    resolver:resolve
                                    rejecter:reject];
}

RCT_EXPORT_METHOD(pollAndClearPendingStripeConnectUrls:(nonnull RCTPromiseResolveBlock)resolve
                                                reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeConnectImpl.shared pollAndClearPendingStripeConnectUrlsWithResolver:resolve rejecter:reject];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripeConnectModuleSpecJSI>(params);
}

@end
