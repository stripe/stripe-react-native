import React
@testable import stripe_react_native
import StripeCore
import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class ProcessClientGuardTests: XCTestCase {
    private let key = "pk_test_process1234"
    private let otherKey = "pk_test_call9876"
    private var savedProcess: StripeClientHolder.Process?
    private var savedDefaultPublishableKey: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
    }

    override func tearDown() {
        StripeClientHolder.installProcess(savedProcess)
        StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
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

    func test_hardFailSurface_rejectsSharedDriftFromTheProcessSnapshot() {
        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_snapshot", stripeAccountId: "acct_snapshot"))
        STPAPIClient.shared.stripeAccount = "acct_torn"
        let client = [
            "publishableKey": "pk_test_snapshot",
            "stripeAccountId": "acct_snapshot",
        ] as NSDictionary
        XCTAssertNil(ProcessClientGuard.callClientOrNull(client))

        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        let finished = expectation(description: "confirmPayment")
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_snapshot_secret",
            params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
            options: [:],
            client: client,
            resolver: { value in
                resolved = value as? NSDictionary
                finished.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [finished], timeout: 1)

        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertEqual(
            error?["message"] as? String,
            "confirmPayment on iOS can only use the installed Stripe client. "
                + "STPAPIClient.shared no longer matches the installed client: "
                + "the installed client is pk_test_…shot (stripeAccountId: acct_snapshot), "
                + "and STPAPIClient.shared holds pk_test_…shot (stripeAccountId: acct_torn). "
                + "Something outside the Stripe client changed STPAPIClient.shared; "
                + "install the client again with installStripeClient."
        )
    }

    func test_confirmPayment_afterTheProcessClientIsCleared_resolvesNotInitialized() {
        StripeClientHolder.installProcess(.init(publishableKey: key, stripeAccountId: "acct_process"))
        StripeClientHolder.installProcess(nil)

        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        let finished = expectation(description: "confirmPayment")
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_cleared_secret",
            params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
            options: [:],
            client: ["publishableKey": key, "stripeAccountId": "acct_process"],
            resolver: { value in
                resolved = value as? NSDictionary
                finished.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [finished], timeout: 1)

        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }

    func test_installProcess_writesSharedAndSnapshotTogether() {
        let snapshot = StripeClientHolder.Process(publishableKey: "pk_test_snapshot", stripeAccountId: "acct_snapshot")
        StripeClientHolder.installProcess(snapshot)
        XCTAssertEqual(StripeClientHolder.process, snapshot)
        XCTAssertEqual(STPAPIClient.shared.publishableKey, snapshot.publishableKey)
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, snapshot.stripeAccountId)
        XCTAssertEqual(StripeAPI.defaultPublishableKey, snapshot.publishableKey)

        StripeClientHolder.installProcess(nil)
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(STPAPIClient.shared.publishableKey)
        XCTAssertNil(STPAPIClient.shared.stripeAccount)
        XCTAssertNil(StripeAPI.defaultPublishableKey)
    }

    func test_installProcess_writesUrlSchemeAndMerchantIdentifier_andNilClearsBoth() {
        let savedScheme = StripeClientHolder.urlScheme
        let savedMerchant = StripeClientHolder.merchantIdentifier
        defer {
            StripeClientHolder.setUrlScheme(savedScheme)
            StripeClientHolder.setMerchantIdentifier(savedMerchant)
        }
        let sdk = StripeSdkImpl()

        StripeClientHolder.installProcess(
            .init(publishableKey: key, stripeAccountId: nil),
            urlScheme: "myapp",
            merchantIdentifier: "merchant.x"
        )
        XCTAssertEqual(sdk.urlScheme(for: nil), "myapp")
        XCTAssertEqual(sdk.merchantIdentifier(for: nil), "merchant.x")
        XCTAssertEqual(STPAPIClient.shared.publishableKey, key)

        StripeClientHolder.installProcess(nil, urlScheme: "myapp", merchantIdentifier: "merchant.x")
        XCTAssertNil(sdk.urlScheme(for: nil))
        XCTAssertNil(sdk.merchantIdentifier(for: nil))
        XCTAssertNil(StripeClientHolder.process)
    }

    private func install(_ publishableKey: String?, _ stripeAccountId: String?) {
        guard let publishableKey else {
            StripeClientHolder.installProcess(nil)
            return
        }
        StripeClientHolder.installProcess(.init(publishableKey: publishableKey, stripeAccountId: stripeAccountId))
    }

    private func args(_ publishableKey: String, _ stripeAccountId: String?) -> NSDictionary {
        var args: [String: Any] = ["publishableKey": publishableKey]
        if let stripeAccountId {
            args["stripeAccountId"] = stripeAccountId
        }
        return args as NSDictionary
    }
}
