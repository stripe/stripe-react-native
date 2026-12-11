@testable import stripe_react_native
@_spi(STP) import StripeCore
import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class FinancialConnectionsClientTests: XCTestCase {
    private let processKey = "pk_test_fc_process"
    private let callKey = "pk_test_fc_call"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: "acct_fc_process"))
        STPAPIClient.shared.appInfo = STPAppInfo(name: "fc-tests", partnerId: nil, version: "1.2.3", url: nil)
    }

    override func tearDown() {
        saved.restore()
        super.tearDown()
    }

    func test_apiClient_isSharedOnlyWithoutAClientOrAConnectedAccount() {
        XCTAssertTrue(FinancialConnections.apiClient(client: nil, connectedAccountId: nil) === STPAPIClient.shared)
        let equal: NSDictionary = ["publishableKey": processKey, "stripeAccountId": "acct_fc_process"]
        let own = FinancialConnections.apiClient(client: equal, connectedAccountId: nil)
        XCTAssertTrue(own === CallAPIClients.client(for: equal))
        XCTAssertFalse(own === STPAPIClient.shared)
        XCTAssertEqual(own.publishableKey, processKey)
        XCTAssertEqual(own.stripeAccount, "acct_fc_process")
    }

    func test_apiClient_carriesTheConnectedAccountOnTheProcessKey() {
        let apiClient = FinancialConnections.apiClient(client: nil, connectedAccountId: "acct_fc_connected")

        XCTAssertFalse(apiClient === STPAPIClient.shared)
        XCTAssertEqual(apiClient.publishableKey, processKey)
        XCTAssertEqual(apiClient.stripeAccount, "acct_fc_connected")
        XCTAssertEqual(apiClient.appInfo?.name, "fc-tests")
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_fc_process")
    }

    func test_apiClient_usesADifferentCallClient() {
        let withAccount = FinancialConnections.apiClient(
            client: ["publishableKey": callKey, "stripeAccountId": "acct_fc_call"],
            connectedAccountId: nil
        )
        XCTAssertEqual(withAccount.publishableKey, callKey)
        XCTAssertEqual(withAccount.stripeAccount, "acct_fc_call")
        XCTAssertEqual(withAccount.appInfo?.version, "1.2.3")

        let withoutAccount = FinancialConnections.apiClient(client: ["publishableKey": callKey], connectedAccountId: nil)
        XCTAssertEqual(withoutAccount.publishableKey, callKey)
        XCTAssertNil(withoutAccount.stripeAccount)
    }

    func test_apiClient_usesTheEmptyClientForAConnectedAccountWhenNothingIsInstalled() {
        let savedDefaultKey = StripeAPI.defaultPublishableKey
        defer { StripeAPI.defaultPublishableKey = savedDefaultKey }
        StripeClientHolder.installProcess(nil)
        StripeAPI.defaultPublishableKey = nil

        let apiClient = FinancialConnections.apiClient(client: nil, connectedAccountId: "acct_fc_connected")
        XCTAssertFalse(apiClient === STPAPIClient.shared)
        XCTAssertTrue(apiClient === CallAPIClients.client(for: nil))
        XCTAssertTrue(apiClient.publishableKey?.isEmpty ?? true)
        XCTAssertNil(apiClient.stripeAccount)
    }

    func test_apiClient_prefersTheConnectedAccountOverTheCallClientAccount() {
        let apiClient = FinancialConnections.apiClient(
            client: ["publishableKey": callKey, "stripeAccountId": "acct_fc_call"],
            connectedAccountId: "acct_fc_connected"
        )
        XCTAssertEqual(apiClient.publishableKey, callKey)
        XCTAssertEqual(apiClient.stripeAccount, "acct_fc_connected")
    }

    func test_collectCalls_leaveTheSharedAccountUnchanged() {
        // An invalid preCollectedConsent resolves before the sheet is presented.
        let params: NSDictionary = ["connectedAccountId": "acct_fc_connected", "preCollectedConsent": ["consent": ""]]
        var results: [Any?] = []
        let sdk = StripeSdkImpl()

        sdk.collectBankAccountToken(
            clientSecret: "las_fc_secret",
            params: params,
            client: ["publishableKey": callKey],
            resolver: { results.append($0) },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_fc_process")
        sdk.collectFinancialConnectionsAccounts(
            clientSecret: "fcsess_fc_secret",
            params: params,
            client: nil,
            resolver: { results.append($0) },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(results.count, 2)
        XCTAssertEqual(STPAPIClient.shared.publishableKey, processKey)
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_fc_process")
    }

    func test_mapFromTokenResult_mapsAnAbsentToken() {
        let mapped = FinancialConnections.mapFromTokenResult(nil)

        XCTAssertTrue(mapped["bankAccount"] is NSNull)
        XCTAssertEqual(mapped["livemode"] as? Bool, false)
        XCTAssertTrue(mapped["id"] is NSNull)
        XCTAssertEqual(mapped["used"] as? Bool, false)
        XCTAssertEqual(mapped["type"] as? String, "BankAccount")
        XCTAssertTrue(mapped["created"] is NSNull)
        XCTAssertNil(FinancialConnections.mapFromBankAccount(bankAccount: nil))
    }

    func test_setFinancialConnectionsForceNativeFlow_persistsTheExampleFlag() {
        let key = "FINANCIAL_CONNECTIONS_EXAMPLE_APP_ENABLE_NATIVE"
        let previous = UserDefaults.standard.object(forKey: key)
        defer {
            if let previous {
                UserDefaults.standard.set(previous, forKey: key)
            } else {
                UserDefaults.standard.removeObject(forKey: key)
            }
        }

        var resolved: Any? = "unset"
        StripeSdkImpl().setFinancialConnectionsForceNativeFlow(
            enabled: true,
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )

        XCTAssertNil(resolved)
        XCTAssertEqual(UserDefaults.standard.bool(forKey: key), true)
    }

    func test_bankAccountCollectorStyle_mapsKnownAndUnknownValues() {
        XCTAssertEqual(STPBankAccountCollectorUserInterfaceStyle(from: [:]), .automatic)
        XCTAssertEqual(
            STPBankAccountCollectorUserInterfaceStyle(from: ["style": "automatic"]),
            .automatic
        )
        XCTAssertEqual(
            STPBankAccountCollectorUserInterfaceStyle(from: ["style": "alwaysLight"]),
            .alwaysLight
        )
        XCTAssertEqual(
            STPBankAccountCollectorUserInterfaceStyle(from: ["style": "alwaysDark"]),
            .alwaysDark
        )
        XCTAssertEqual(
            STPBankAccountCollectorUserInterfaceStyle(from: ["style": "nope"]),
            .automatic
        )
    }
}
