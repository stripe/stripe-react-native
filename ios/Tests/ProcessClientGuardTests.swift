import StripePayments
import StripeReactNativeCore
import XCTest

final class ProcessClientGuardTests: XCTestCase {
    private let key = "pk_test_process1234"
    private let otherKey = "pk_test_call9876"
    private var savedKey: String?
    private var savedAccount: String?

    override func setUp() {
        super.setUp()
        savedKey = STPAPIClient.shared.publishableKey
        savedAccount = STPAPIClient.shared.stripeAccount
    }

    override func tearDown() {
        STPAPIClient.shared.publishableKey = savedKey
        STPAPIClient.shared.stripeAccount = savedAccount
        super.tearDown()
    }

    func test_callClientOrNull_isNilForAbsentArgs() {
        install(key, nil)
        XCTAssertNil(ProcessClientGuard.callClientOrNull(nil))
        XCTAssertNil(ProcessClientGuard.callClientOrNull([:]))
    }

    func test_callClientOrNull_isNilForTheProcessClient() {
        install(key, "acct_process")
        XCTAssertNil(ProcessClientGuard.callClientOrNull(args(key, "acct_process")))
    }

    func test_callClientOrNull_treatsAMissingAndAnEmptyAccountAsEqual() {
        install(key, nil)
        XCTAssertNil(ProcessClientGuard.callClientOrNull(args(key, "")))
        install(key, "")
        XCTAssertNil(ProcessClientGuard.callClientOrNull(args(key, nil)))
    }

    func test_callClientOrNull_dropsAnEmptyAccountFromADifferentClient() {
        install(key, "acct_process")
        XCTAssertEqual(
            ProcessClientGuard.callClientOrNull(args(otherKey, "")),
            ProcessClientGuard.CallClient(publishableKey: otherKey, stripeAccountId: nil)
        )
    }

    func test_callClientOrNull_returnsADifferentKey() {
        install(key, nil)
        XCTAssertEqual(
            ProcessClientGuard.callClientOrNull(args(otherKey, nil)),
            ProcessClientGuard.CallClient(publishableKey: otherKey, stripeAccountId: nil)
        )
    }

    func test_callClientOrNull_returnsADifferentAccount() {
        install(key, "acct_process")
        XCTAssertEqual(
            ProcessClientGuard.callClientOrNull(args(key, "acct_call")),
            ProcessClientGuard.CallClient(publishableKey: key, stripeAccountId: "acct_call")
        )
        XCTAssertEqual(
            ProcessClientGuard.callClientOrNull(args(key, nil)),
            ProcessClientGuard.CallClient(publishableKey: key, stripeAccountId: nil)
        )
    }

    func test_callClientOrNull_parsesMerchantIdentifierAndUrlScheme() {
        install(key, nil)
        let parsed = ProcessClientGuard.callClientOrNull([
            "publishableKey": otherKey,
            "merchantIdentifier": "merchant.com.call",
            "urlScheme": "callscheme",
        ] as NSDictionary)
        XCTAssertEqual(parsed?.publishableKey, otherKey)
        XCTAssertEqual(parsed?.merchantIdentifier, "merchant.com.call")
        XCTAssertEqual(parsed?.urlScheme, "callscheme")
        XCTAssertEqual(
            parsed,
            ProcessClientGuard.CallClient(
                publishableKey: otherKey,
                stripeAccountId: nil,
                merchantIdentifier: "other",
                urlScheme: "ignored-for-equality"
            )
        )
    }

    func test_mismatch_isNilForTheProcessClient() {
        install(key, "acct_process")
        XCTAssertNil(ProcessClientGuard.mismatch(surface: "CustomerSheet", call: nil))
        XCTAssertNil(ProcessClientGuard.mismatch(
            surface: "CustomerSheet",
            call: .init(publishableKey: key, stripeAccountId: "acct_process")
        ))
    }

    func test_mismatch_treatsAMissingAndAnEmptyAccountAsEqual() {
        install(key, "")
        XCTAssertNil(ProcessClientGuard.mismatch(
            surface: "Checkout",
            call: .init(publishableKey: key, stripeAccountId: nil)
        ))
    }

    func test_mismatch_reportsADifferentKey() {
        install(key, nil)
        let mismatch = ProcessClientGuard.mismatch(
            surface: "Checkout",
            call: .init(publishableKey: otherKey, stripeAccountId: nil)
        )
        XCTAssertEqual(mismatch?.notInitialized, false)
        XCTAssertEqual(
            mismatch?.message,
            "Checkout on iOS can only use the installed Stripe client. "
                + "This call's client is pk_test_…9876 (stripeAccountId: none). "
                + "The installed client is pk_test_…1234 (stripeAccountId: none). "
                + "Use the root StripeClientProvider client for this call."
        )
    }

    func test_mismatch_reportsADifferentAccount() {
        install(key, "acct_process")
        XCTAssertEqual(
            ProcessClientGuard.mismatch(
                surface: "CustomerSheet",
                call: .init(publishableKey: key, stripeAccountId: "acct_call")
            )?.message,
            "CustomerSheet on iOS can only use the installed Stripe client. "
                + "This call's client is pk_test_…1234 (stripeAccountId: acct_call). "
                + "The installed client is pk_test_…1234 (stripeAccountId: acct_process). "
                + "Use the root StripeClientProvider client for this call."
        )
    }

    func test_mismatch_isNotInitializedWithoutASharedKey() {
        for missing in [nil, ""] as [String?] {
            install(missing, nil)
            let mismatch = ProcessClientGuard.mismatch(
                surface: "Checkout",
                call: .init(publishableKey: otherKey, stripeAccountId: nil)
            )
            XCTAssertEqual(mismatch?.notInitialized, true)
            XCTAssertEqual(
                mismatch?.message,
                "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
            )
        }
    }

    func test_mismatch_truncatesLiveAndShortKeys() {
        install("pk_live_abcdefgh5678", nil)
        XCTAssertEqual(
            ProcessClientGuard.mismatch(
                surface: "Checkout",
                call: .init(publishableKey: "pk_x", stripeAccountId: "acct_short")
            )?.message,
            "Checkout on iOS can only use the installed Stripe client. "
                + "This call's client is …pk_x (stripeAccountId: acct_short). "
                + "The installed client is pk_live_…5678 (stripeAccountId: none). "
                + "Use the root StripeClientProvider client for this call."
        )
        XCTAssertTrue(
            ProcessClientGuard.mismatch(
                surface: "Checkout",
                call: .init(publishableKey: "pk_test_ab", stripeAccountId: nil)
            )?.message.contains("This call's client is pk_test_…ab (stripeAccountId: none).") ?? false
        )
    }

    private func install(_ publishableKey: String?, _ stripeAccountId: String?) {
        STPAPIClient.shared.publishableKey = publishableKey
        STPAPIClient.shared.stripeAccount = stripeAccountId
    }

    private func args(_ publishableKey: String, _ stripeAccountId: String?) -> NSDictionary {
        var args: [String: Any] = ["publishableKey": publishableKey]
        if let stripeAccountId {
            args["stripeAccountId"] = stripeAccountId
        }
        return args as NSDictionary
    }
}
