@testable import stripe_react_native
import StripeCore
import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class ApplePayClientFieldsTests: XCTestCase {
    private var savedProcess: StripeClientHolder.Process?
    private var savedDefaultPublishableKey: String?
    private var savedMerchant: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
        savedMerchant = StripeClientHolder.merchantIdentifier
        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_process_applepay", stripeAccountId: nil))
        StripeClientHolder.setMerchantIdentifier("merchant.com.process")
    }

    override func tearDown() {
        StripeClientHolder.installProcess(savedProcess)
        StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
        StripeClientHolder.setMerchantIdentifier(savedMerchant)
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
        XCTAssertNil(
            sdk.merchantIdentifier(for: ["publishableKey": "pk_test_process_applepay"] as NSDictionary)
        )
    }
}
