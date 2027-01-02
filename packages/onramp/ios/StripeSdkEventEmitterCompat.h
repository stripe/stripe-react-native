// This is a compat layer for new architecture event emitters on React Native < 0.80.
// It avoids crashes when setting the generated event emitter callback by using RCTEventEmitter.

#import <React/RCTEventEmitter.h>

@interface StripeOnrampSdkEventEmitterCompat : RCTEventEmitter

- (void)emitOnCheckoutClientSecretRequested:(NSDictionary *)value;
@end
