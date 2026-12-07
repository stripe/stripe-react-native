#import "StripeCoreSdk.h"
#import <StripeReactNativeCore/StripeReactNativeCore-Swift.h>

@implementation StripeCoreSdk

RCT_EXPORT_MODULE(StripeSdk)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

RCT_EXPORT_METHOD(initialise:(nonnull NSDictionary *)params
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkModule.shared initialise:params resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(createRadarSession:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkModule.shared createRadarSession:resolve rejecter:reject];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripeCoreSdkModuleSpecJSI>(params);
}

@end
