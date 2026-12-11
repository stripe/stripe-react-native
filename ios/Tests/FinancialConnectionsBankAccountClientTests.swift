import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativeFinancialConnections
import XCTest

final class FinancialConnectionsBankAccountClientTests: XCTestCase {
    private let processKey = "pk_test_fc_process"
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

    func test_collectBankAccount_withADifferentCallClient_resolvesClientMismatch() {
        var resolved: NSDictionary?
        let expectation = expectation(description: "financial connections bank mismatch")
        StripeFinancialConnectionsClient.shared.collectBankAccount(
            true,
            clientSecret: "pi_bank_secret",
            params: [
                "paymentMethodType": "USBankAccount",
                "paymentMethodData": [
                    "billingDetails": ["name": "Jenny Rosen"],
                ],
            ],
            client: ["publishableKey": "pk_test_fc_call"],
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

    func test_verifyMicrodeposits_resolvesMissingInitWhenNothingIsInstalled() {
        StripeClientHolder.installProcess(nil)
        var resolved: NSDictionary?
        StripeFinancialConnectionsClient.shared.verifyMicrodeposits(
            true,
            clientSecret: "pi_missing_secret_abc",
            params: ["descriptorCode": "SM11AA"],
            client: nil,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }

    func test_verifyMicrodeposits_usesTheCallClient() {
        let callKey = "pk_test_fc_call"
        let account = "acct_fc_call"
        let call: NSDictionary = ["publishableKey": callKey, "stripeAccountId": account]
        var seen: [(key: String?, account: String?, secret: String)] = []
        let savedAmounts = FinancialConnectionsPresentation.verifyPaymentAmounts
        let savedDescriptor = FinancialConnectionsPresentation.verifySetupDescriptor
        defer {
            FinancialConnectionsPresentation.verifyPaymentAmounts = savedAmounts
            FinancialConnectionsPresentation.verifySetupDescriptor = savedDescriptor
        }
        FinancialConnectionsPresentation.verifyPaymentAmounts = { apiClient, clientSecret, _, _, completion in
            seen.append((apiClient.publishableKey, apiClient.stripeAccount, clientSecret))
            completion(nil, NSError(domain: "FinancialConnectionsBankAccountClientTests", code: 1))
        }
        FinancialConnectionsPresentation.verifySetupDescriptor = { apiClient, clientSecret, _, completion in
            seen.append((apiClient.publishableKey, apiClient.stripeAccount, clientSecret))
            completion(nil, NSError(domain: "FinancialConnectionsBankAccountClientTests", code: 1))
        }

        let client = StripeFinancialConnectionsClient.shared
        client.verifyMicrodeposits(
            true,
            clientSecret: "pi_callapi_secret_abc",
            params: ["amounts": [NSNumber(value: 32), NSNumber(value: 45)]],
            client: call,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        client.verifyMicrodeposits(
            false,
            clientSecret: "seti_callapi_secret_abc",
            params: ["descriptorCode": "SM11AA"],
            client: call,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(seen.map(\.key), [callKey, callKey])
        XCTAssertEqual(seen.map(\.account), [account, account])
        XCTAssertEqual(seen.map(\.secret), ["pi_callapi_secret_abc", "seti_callapi_secret_abc"])
    }
}
