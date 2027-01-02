#import <rnstripeonramp/rnstripeonramp.h>

#import "StripeSdkEventEmitterCompat.h"

NS_ASSUME_NONNULL_BEGIN

@interface StripeOnrampSdk : StripeOnrampSdkEventEmitterCompat <NativeOnrampSdkModuleSpec>

@end

NS_ASSUME_NONNULL_END
