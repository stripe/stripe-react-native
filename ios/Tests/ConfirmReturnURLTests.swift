@testable import stripe_react_native
@testable import StripeReactNativePayments
import XCTest

final class ConfirmReturnURLTests: XCTestCase {
    func test_confirmPayment_prefersOptionsReturnURLOverIosUrlScheme() {
        let sdk = StripeSdkImpl()
        sdk.urlScheme = "processscheme"
        let (_, params) = sdk.createPaymentIntentParams(
            paymentIntentClientSecret: "pi_return_url_secret",
            paymentMethodType: .card,
            paymentMethodData: ["paymentMethodId": "pm_card_visa"],
            options: ["returnURL": "myapp://custom-return"]
        )
        XCTAssertEqual(params.returnURL, "myapp://custom-return")
    }
}
