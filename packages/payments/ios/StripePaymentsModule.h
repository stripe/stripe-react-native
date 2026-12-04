#import <React/RCTBridgeModule.h>
#import <rnstripepayments/rnstripepayments.h>

NS_ASSUME_NONNULL_BEGIN

@interface StripePaymentsModule : NSObject <RCTBridgeModule, NativeStripePaymentsModuleSpec>

@end

NS_ASSUME_NONNULL_END
