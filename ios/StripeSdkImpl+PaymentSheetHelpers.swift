import Foundation
@_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativePayments

// Root Onramp still calls this helper.
// The implementation moved with Payment Sheet.
extension StripeSdkImpl {
    static func computeCardBrandAcceptance(params: NSDictionary, key: String = "cardBrandAcceptance") -> PaymentSheet.CardBrandAcceptance {
        StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params, key: key)
    }
}
