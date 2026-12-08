import React
@testable import stripe_react_native
@_spi(STP) import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class CollectBankAccountClientGuardTests: XCTestCase {
    private let processKey = "pk_test_bank_process"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
    }

    override func tearDown() {
        saved.restore()
        super.tearDown()
    }

    func test_collectBankAccount_withADifferentCallClient_resolvesClientMismatchWithoutPresenting() {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        let expectation = expectation(description: "collectBankAccount mismatch")
        sdk.collectBankAccount(
            isPaymentIntent: true,
            clientSecret: "pi_bank_secret",
            params: [
                "paymentMethodType": "USBankAccount",
                "paymentMethodData": [
                    "billingDetails": ["name": "Jenny Rosen", "email": "jenny@example.com"],
                ],
            ],
            client: ["publishableKey": "pk_test_bank_call"],
            resolver: { value in
                resolved = value as? NSDictionary
                expectation.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [expectation], timeout: 1)
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertTrue((error?["message"] as? String)?.contains("collectBankAccount") == true)
    }
}
