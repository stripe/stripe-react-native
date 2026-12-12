#import <PassKit/PassKit.h>
#import <React/RCTBridgeModule.h>
#import <rnstripeissuing/rnstripeissuing.h>

@protocol STPIssuingCardEphemeralKeyProvider;

NS_ASSUME_NONNULL_BEGIN

@interface StripeIssuingModule : NSObject <RCTBridgeModule, NativeStripeIssuingModuleSpec>

@end

NS_ASSUME_NONNULL_END
