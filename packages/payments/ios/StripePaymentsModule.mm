#import "StripePaymentsModule.h"
#import "StripeSwiftInterop.h"

#import <React/RCTEventEmitter.h>

@interface StripeReactNativePaymentsModule ()
@end

@implementation StripeReactNativePaymentsModule

RCT_EXTERN void RCTRegisterModule(Class);

+ (NSString *)moduleName
{
  return @"StripePayments";
}

+ (void)load
{
  RCTRegisterModule(self);
}

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  return [super init];
}

- (void)invalidate
{
  // No emitter slots yet.
  [StripePaymentsSdkImpl.shared invalidateCustomerSessionRequests];
  [StripePaymentsSdkImpl.shared invalidateCheckoutControllers];
  [super invalidate];
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[];
}

@end
