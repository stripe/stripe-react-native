#import "StripePaymentsModule.h"

@implementation StripePaymentsModule

#if !STRIPE_LEGACY_PAYMENTS_MODULE
RCT_EXPORT_MODULE(StripePayments)
#endif

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

RCT_EXPORT_METHOD(isAvailable:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  resolve(@YES);
}

@end
