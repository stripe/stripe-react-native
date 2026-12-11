#import <rnstripe/rnstripe.h>

#import "StripeSdkEventEmitterCompat.h"

NS_ASSUME_NONNULL_BEGIN

@class StripeSdkImpl;

// This is a temporary compat layer for event emitters on new arch.
// Versions before RN 0.80 crash sometimes when setting the event emitter callback.
// Use NativeStripeSdkModuleSpecBase once we drop support for RN < 0.80.
//
// The class must not be named StripeSdk. RCTTurboModuleManager resolves a
// requested module with NSClassFromString before the exported module name,
// and the core module exports StripeSdk.
// The class must not be named StripePaymentsModule. StripePayments is the
// payments package. This class registers as StripeUnextracted.
@interface StripeLegacySdkModule : StripeSdkEventEmitterCompat <NativeStripeSdkModuleSpec>

@end

NS_ASSUME_NONNULL_END

