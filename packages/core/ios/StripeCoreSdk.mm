#import "StripeCoreSdk.h"
#import <StripeReactNativeCore/StripeReactNativeCore-Swift.h>

@implementation StripeCoreSdk

RCT_EXPORT_MODULE(StripeCoreSdk)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  self = [super init];
  if (self) {
    // StripeSdkModule.shared and StripeClientHolder survive a JS reload.
    // Clear only when no live runtime owns the install.
    [StripeSdkModule clearProcessClientForNewRuntime];
  }
  return self;
}

- (void)invalidate
{
  [StripeSdkModule clearProcessClientOwnedBy:self];
}

- (dispatch_queue_t)methodQueue
{
  return dispatch_get_main_queue();
}

- (NSDictionary *)constantsToExport
{
  return [StripeSdkModule.shared constantsToExport];
}

- (NSDictionary *)getConstants
{
  return [StripeSdkModule.shared getConstants];
}

RCT_EXPORT_METHOD(initialise:(nonnull NSDictionary *)params
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkModule bindProcessClientOwner:self];
  [StripeSdkModule.shared initialise:params resolver:resolve rejecter:reject];
  [StripeSdkModule bindProcessClientOwner:nil];
}

RCT_EXPORT_METHOD(configure:(nonnull NSDictionary *)params
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkModule.shared configure:params resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(createRadarSession:(nullable NSDictionary *)client
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkModule.shared createRadarSession:client resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(handleURLCallback:(nonnull NSString *)url
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkModule.shared handleURLCallback:url resolver:resolve rejecter:reject];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripeCoreSdkModuleSpecJSI>(params);
}

@end
