import StripeCore
@_spi(InternalOnlyAPI) import StripeFinancialConnections
import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativeFinancialConnections
import UIKit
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

    func test_collectToken_completedWithoutAToken_resolvesTheSessionAndANullToken() throws {
        let session = try decodedSession()
        let resolved = collectToken(.completed(result: (session: session, token: nil)))
        let mappedSession = resolved?["session"] as? NSDictionary
        XCTAssertEqual(mappedSession?["id"] as? String, "fcsess_present_sheet")
        XCTAssertEqual(mappedSession?["clientSecret"] as? String, "fcsess_present_sheet_secret")
        XCTAssertEqual((mappedSession?["accounts"] as? [Any])?.count, 0)
        XCTAssertTrue(resolved?["token"] is NSNull)
    }

    func test_collectToken_completedWithAToken_resolvesTheMappedToken() throws {
        let session = try decodedSession()
        let token = try JSONDecoder().decode(
            StripeAPI.BankAccountToken.self,
            from: Data("""
            {
              "id": "btok_present_sheet",
              "livemode": false,
              "used": false,
              "object": "token",
              "created": 1700000000,
              "type": "bank_account",
              "bankAccount": {
                "id": "ba_present_sheet",
                "bankName": "STRIPE TEST BANK",
                "country": "US",
                "currency": "usd",
                "last4": "6789",
                "routingNumber": "110000000",
                "status": "new",
                "object": "bank_account"
              }
            }
            """.utf8)
        )
        let resolved = collectToken(.completed(result: (session: session, token: token)))
        XCTAssertEqual((resolved?["session"] as? NSDictionary)?["id"] as? String, "fcsess_present_sheet")
        let mappedToken = resolved?["token"] as? NSDictionary
        XCTAssertEqual(mappedToken?["id"] as? String, "btok_present_sheet")
        XCTAssertEqual(mappedToken?["livemode"] as? Bool, false)
        XCTAssertEqual(mappedToken?["used"] as? Bool, false)
        XCTAssertEqual(mappedToken?["type"] as? String, "BankAccount")
        XCTAssertTrue(mappedToken?["created"] is NSNull)
        let bankAccount = mappedToken?["bankAccount"] as? NSDictionary
        XCTAssertEqual(bankAccount?["id"] as? String, "ba_present_sheet")
        XCTAssertEqual(bankAccount?["last4"] as? String, "6789")
        XCTAssertEqual(bankAccount?["status"] as? String, "New")
        XCTAssertTrue(bankAccount?["accountHolderName"] is NSNull)
    }

    private func decodedSession() throws -> StripeAPI.FinancialConnectionsSession {
        try JSONDecoder().decode(
            StripeAPI.FinancialConnectionsSession.self,
            from: Data("""
            {
              "id": "fcsess_present_sheet",
              "client_secret": "fcsess_present_sheet_secret",
              "livemode": false,
              "accounts": { "data": [], "hasMore": false }
            }
            """.utf8)
        )
    }

    private func collectToken(_ result: FinancialConnectionsSheet.TokenResult) -> NSDictionary? {
        let savedViewController = FinancialConnectionsPresentation.viewController
        let savedPresentToken = FinancialConnectionsPresentation.presentToken
        defer {
            FinancialConnectionsPresentation.viewController = savedViewController
            FinancialConnectionsPresentation.presentToken = savedPresentToken
        }
        FinancialConnectionsPresentation.viewController = { UIViewController() }
        FinancialConnectionsPresentation.presentToken = { _, _, _, _, _, _, _, completion in
            completion(result)
        }
        var resolved: NSDictionary?
        let expectation = expectation(description: "financial connections token sheet")
        StripeFinancialConnectionsClient.shared.collectToken(
            "fcsess_present_sheet_secret",
            params: [:],
            client: ["publishableKey": "pk_test_fc_call"],
            resolver: { value in
                resolved = value as? NSDictionary
                expectation.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [expectation], timeout: 1)
        return resolved
    }
}
