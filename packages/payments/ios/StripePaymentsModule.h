#import <React/RCTEventEmitter.h>
#import <rnstripepayments/rnstripepayments.h>

NS_ASSUME_NONNULL_BEGIN

// The root module already uses the class name StripePaymentsModule.
// Two classes with that name cannot load in one process.
@interface StripeReactNativePaymentsModule : RCTEventEmitter <NativeStripePaymentsModuleSpec>

@end

NS_ASSUME_NONNULL_END
