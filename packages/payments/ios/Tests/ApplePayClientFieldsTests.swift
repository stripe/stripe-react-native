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
    private var savedUrlScheme: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
        savedMerchant = StripeClientHolder.merchantIdentifier
        savedUrlScheme = StripeClientHolder.urlScheme
        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_process_applepay", stripeAccountId: nil))
        StripeClientHolder.setMerchantIdentifier("merchant.com.process")
        StripeClientHolder.setUrlScheme("process-scheme")
    }

    override func tearDown() {
        StripeClientHolder.installProcess(savedProcess)
        StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
        StripeClientHolder.setMerchantIdentifier(savedMerchant)
        StripeClientHolder.setUrlScheme(savedUrlScheme)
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

    func test_matchingProcessKey_usesTheCallMerchantIdentifierAndUrlSchemeWhenSupplied() {
        let sdk = StripeSdkImpl()
        let callClient: NSDictionary = [
            "publishableKey": "pk_test_process_applepay",
            "merchantIdentifier": "merchant.com.call",
            "urlScheme": "call-scheme",
        ]
        XCTAssertEqual(sdk.merchantIdentifier(for: callClient), "merchant.com.call")
        XCTAssertEqual(sdk.urlScheme(for: callClient), "call-scheme")
        XCTAssertEqual(sdk.urlScheme(for: nil), "process-scheme")
        XCTAssertNil(
            sdk.urlScheme(for: ["publishableKey": "pk_test_process_applepay"] as NSDictionary)
        )
        XCTAssertNil(
            sdk.merchantIdentifier(for: [
                "publishableKey": "pk_test_process_applepay",
                "merchantIdentifier": "",
                "urlScheme": "",
            ] as NSDictionary)
        )
    }
}
