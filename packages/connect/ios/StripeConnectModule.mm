#import "StripeConnectModule.h"
#import "ConnectSwiftInterop.h"

@implementation StripeConnectModule

RCT_EXPORT_MODULE(StripeConnect);

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

RCT_EXPORT_METHOD(openAuthenticatedWebView:(nonnull NSString *)authId
                  url:(nonnull NSString *)url
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeConnectAuthSession openAuthenticatedWebView:authId
                                                 url:url
                                            resolver:resolve
                                            rejecter:reject];
}

RCT_EXPORT_METHOD(downloadAndShareFile:(nonnull NSString *)url
                  filename:(NSString *_Nullable)filename
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeConnectAuthSession downloadAndShareFile:url
                                        filename:filename
                                        resolver:resolve
                                        rejecter:reject];
}

RCT_EXPORT_METHOD(authWebViewDeepLinkHandled:(nonnull NSString *)authId
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  resolve(nil);
}

RCT_EXPORT_METHOD(storeStripeConnectDeepLink:(nonnull NSString *)url
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  resolve(nil);
}

RCT_EXPORT_METHOD(pollAndClearPendingStripeConnectUrls:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  resolve(@[]);
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripeConnectModuleSpecJSI>(params);
}

@end
