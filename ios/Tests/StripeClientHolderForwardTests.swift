@testable import stripe_react_native
import StripeReactNativeCore
import XCTest

final class StripeClientHolderForwardTests: XCTestCase {
    func test_merchantIdentifierAndUrlScheme_readStripeClientHolder() {
        let savedMerchant = StripeClientHolder.merchantIdentifier
        let savedScheme = StripeClientHolder.urlScheme
        defer {
            StripeClientHolder.merchantIdentifier = savedMerchant
            StripeClientHolder.urlScheme = savedScheme
        }

        let sdk = StripeSdkImpl()
        StripeClientHolder.merchantIdentifier = "merchant.com.stripe.holder-read"
        StripeClientHolder.urlScheme = "holder-read-scheme"

        XCTAssertEqual(sdk.merchantIdentifier, "merchant.com.stripe.holder-read")
        XCTAssertEqual(sdk.urlScheme, "holder-read-scheme")
    }
}
