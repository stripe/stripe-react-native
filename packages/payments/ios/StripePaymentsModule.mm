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

RCT_EXPORT_METHOD(handleURLCallback:(nonnull NSString *)url
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  (void)url;
  resolve(@NO);
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripePaymentsModuleSpecJSI>(params);
}

@end
