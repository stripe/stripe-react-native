@testable import stripe_react_native
import StripePayments
import StripeReactNativeCore
import XCTest

final class ApplePayClientFieldsTests: XCTestCase {
    private var savedKey: String?
    private var savedAccount: String?
    private var savedMerchant: String?

    override func setUp() {
        super.setUp()
        savedKey = STPAPIClient.shared.publishableKey
        savedAccount = STPAPIClient.shared.stripeAccount
        savedMerchant = StripeClientHolder.merchantIdentifier
        STPAPIClient.shared.publishableKey = "pk_test_process_applepay"
        STPAPIClient.shared.stripeAccount = nil
        StripeClientHolder.merchantIdentifier = "merchant.com.process"
    }

    override func tearDown() {
        STPAPIClient.shared.publishableKey = savedKey
        STPAPIClient.shared.stripeAccount = savedAccount
        StripeClientHolder.merchantIdentifier = savedMerchant
        super.tearDown()
    }

    func test_applePay_usesTheCallClientsMerchantIdentifierNotTheProcessClients() {
        let sdk = StripeSdkImpl()
        let callClient: NSDictionary = [
            "publishableKey": "pk_test_call_applepay",
            "merchantIdentifier": "merchant.com.call",
        ]
        XCTAssertEqual(sdk.merchantIdentifier(for: callClient), "merchant.com.call")
        XCTAssertEqual(sdk.merchantIdentifier(for: nil), "merchant.com.process")
        XCTAssertEqual(
            sdk.merchantIdentifier(for: ["publishableKey": "pk_test_process_applepay"] as NSDictionary),
            "merchant.com.process"
        )
    }
}
