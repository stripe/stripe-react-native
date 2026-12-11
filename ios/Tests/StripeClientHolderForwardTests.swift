@testable import stripe_react_native
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class StripeClientHolderForwardTests: XCTestCase {
    func test_merchantIdentifierAndUrlScheme_readStripeClientHolder() {
        let savedMerchant = StripeClientHolder.merchantIdentifier
        let savedScheme = StripeClientHolder.urlScheme
        defer {
            StripeClientHolder.setMerchantIdentifier(savedMerchant)
            StripeClientHolder.setUrlScheme(savedScheme)
        }

        let sdk = StripeSdkImpl()
        StripeClientHolder.setMerchantIdentifier("merchant.com.stripe.holder-read")
        StripeClientHolder.setUrlScheme("holder-read-scheme")

        XCTAssertEqual(sdk.merchantIdentifier, "merchant.com.stripe.holder-read")
        XCTAssertEqual(sdk.urlScheme, "holder-read-scheme")
    }
}
