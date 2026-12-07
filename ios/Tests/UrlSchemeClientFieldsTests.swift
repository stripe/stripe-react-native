@testable import stripe_react_native
import StripePayments
import StripeReactNativeCore
import XCTest

final class UrlSchemeClientFieldsTests: XCTestCase {
    private var savedKey: String?
    private var savedAccount: String?
    private var savedScheme: String?

    override func setUp() {
        super.setUp()
        savedKey = STPAPIClient.shared.publishableKey
        savedAccount = STPAPIClient.shared.stripeAccount
        savedScheme = StripeClientHolder.urlScheme
        STPAPIClient.shared.publishableKey = "pk_test_process_urlscheme"
        STPAPIClient.shared.stripeAccount = nil
        StripeClientHolder.urlScheme = "processscheme"
    }

    override func tearDown() {
        STPAPIClient.shared.publishableKey = savedKey
        STPAPIClient.shared.stripeAccount = savedAccount
        StripeClientHolder.urlScheme = savedScheme
        super.tearDown()
    }

    func test_urlScheme_usesTheCallClientsSchemeNotTheProcessClients() {
        let sdk = StripeSdkImpl()
        let callClient: NSDictionary = [
            "publishableKey": "pk_test_call_urlscheme",
            "urlScheme": "callscheme",
        ]
        XCTAssertEqual(sdk.urlScheme(for: callClient), "callscheme")
        XCTAssertEqual(sdk.urlScheme(for: nil), "processscheme")
        XCTAssertEqual(
            sdk.urlScheme(for: ["publishableKey": "pk_test_process_urlscheme"] as NSDictionary),
            "processscheme"
        )
    }
}
