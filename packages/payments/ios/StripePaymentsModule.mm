#import "StripePaymentsModule.h"

#if !STRIPE_LEGACY_PAYMENTS_MODULE

@implementation StripePaymentsModule

RCT_EXTERN void RCTRegisterModule(Class);

+ (NSString *)moduleName
{
  return @"StripePayments";
}

+ (void)load
{
  // Register only when the real module is not loaded yet. If this image loads
  // first, StripeLegacySdkModule's +load revokes the registration. If this is
  // the only StripePayments module linked, the registration stands.
  if (NSClassFromString(@"StripeLegacySdkModule") != Nil) {
    return;
  }
  RCTRegisterModule(self);
}

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

/* clang-format off */
RCT_EXPORT_METHOD(isAvailable:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  resolve(@YES);
}
/* clang-format on */

@end

#endif
