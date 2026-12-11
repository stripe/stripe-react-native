@testable import stripe_react_native
import StripeCore
import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class UrlSchemeClientFieldsTests: XCTestCase {
    private var savedProcess: StripeClientHolder.Process?
    private var savedDefaultPublishableKey: String?
    private var savedScheme: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
        savedScheme = StripeClientHolder.urlScheme
        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_process_urlscheme", stripeAccountId: nil))
        StripeClientHolder.setUrlScheme("processscheme")
    }

    override func tearDown() {
        StripeClientHolder.installProcess(savedProcess)
        StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
        StripeClientHolder.setUrlScheme(savedScheme)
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
        XCTAssertNil(
            sdk.urlScheme(for: ["publishableKey": "pk_test_process_urlscheme"] as NSDictionary)
        )
    }

    func test_matchingCallClient_usesItsOwnMerchantIdentifierAndUrlScheme() {
        let savedMerchant = StripeClientHolder.merchantIdentifier
        defer { StripeClientHolder.setMerchantIdentifier(savedMerchant) }

        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_fields", stripeAccountId: nil))
        StripeClientHolder.setMerchantIdentifier("merchant.process")
        StripeClientHolder.setUrlScheme("processscheme")

        let sdk = StripeSdkImpl()
        XCTAssertEqual(
            sdk.merchantIdentifier(for: [
                "publishableKey": "pk_test_fields",
                "merchantIdentifier": "merchant.call",
            ] as NSDictionary),
            "merchant.call"
        )
        XCTAssertEqual(
            sdk.urlScheme(for: [
                "publishableKey": "pk_test_fields",
                "urlScheme": "callscheme",
            ] as NSDictionary),
            "callscheme"
        )

        let matchingKeyOnly: NSDictionary = ["publishableKey": "pk_test_fields"]
        XCTAssertNil(sdk.merchantIdentifier(for: matchingKeyOnly))
        XCTAssertNil(sdk.urlScheme(for: matchingKeyOnly))

        XCTAssertEqual(sdk.merchantIdentifier(for: nil), "merchant.process")
        XCTAssertEqual(sdk.urlScheme(for: nil), "processscheme")
    }
}
