#import <React/RCTBridgeModule.h>
#import <rnstripeconnect/rnstripeconnect.h>

NS_ASSUME_NONNULL_BEGIN

@interface StripeConnectModule : NSObject <RCTBridgeModule, NativeStripeConnectModuleSpec>

@end

NS_ASSUME_NONNULL_END
