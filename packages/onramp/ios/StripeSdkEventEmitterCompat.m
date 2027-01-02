#import "StripeSdkEventEmitterCompat.h"

@implementation StripeOnrampSdkEventEmitterCompat

- (NSArray<NSString *> *)supportedEvents
{
  return @[
    @"onCheckoutClientSecretRequested",
  ];
}

- (void)emitOnCheckoutClientSecretRequested:(NSDictionary *)value
{
  [self sendEventWithName:@"onCheckoutClientSecretRequested" body:value];
}

@end
