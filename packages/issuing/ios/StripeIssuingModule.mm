#import "StripeIssuingModule.h"
#import "StripeSwiftInterop.h"

@implementation StripeIssuingModule

RCT_EXPORT_MODULE(StripeIssuing)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (NSDictionary *)constantsToExport
{
  return [self getConstants];
}

- (NSDictionary *)getConstants
{
  return @{
    @"API_VERSIONS": @{
      @"ISSUING": [StripeIssuingClient issuingApiVersion],
    },
  };
}

RCT_EXPORT_METHOD(canAddCardToWallet:(nonnull NSDictionary *)params
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeIssuingClient.shared canAddCardToWallet:params resolver:resolve rejecter:reject];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripeIssuingModuleSpecJSI>(params);
}

@end
