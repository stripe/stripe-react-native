import Foundation
import StripeCore
import StripeReactNativeCore
import XCTest

final class ProcessClientGuardTests: XCTestCase {
    private let key = "pk_test_process1234"
    private let otherKey = "pk_test_process9876"
    private var savedProcess: StripeClientHolder.Process?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
    }

    override func tearDown() {
        if let savedProcess {
            _ = StripeClientHolder.installProcess(
                savedProcess,
                urlScheme: nil,
                merchantIdentifier: nil
            )
        } else {
            StripeClientHolder.clear()
        }
        super.tearDown()
    }

    func test_callClientOrNull_returnsNilForAnEqualClientAndTheCallForADifferentAccount() {
        install(key, "acct_process")
        XCTAssertNil(ProcessClientGuard.callClientOrNull(args(key, "acct_process"), against: StripeClientHolder.process))
        XCTAssertNil(ProcessClientGuard.callClientOrNull(args(key, ""), against: .init(publishableKey: key, stripeAccountId: nil)))
        XCTAssertEqual(
            ProcessClientGuard.callClientOrNull(args(key, "acct_call"), against: StripeClientHolder.process),
            ProcessClientGuard.CallClient(publishableKey: key, stripeAccountId: "acct_call")
        )
    }

    func test_mismatch_isNilForTheProcessClient() {
        install(key, "acct_process")
        XCTAssertNil(
            ProcessClientGuard.mismatch(
                surface: "confirmPayment",
                call: .init(publishableKey: key, stripeAccountId: "acct_process"),
                against: StripeClientHolder.process!
            )
        )
    }

    func test_mismatch_reportsADifferentKey() {
        install(key, nil)
        let mismatch = ProcessClientGuard.mismatch(
            surface: "confirmPayment",
            call: .init(publishableKey: otherKey, stripeAccountId: nil),
            against: StripeClientHolder.process!
        )
        XCTAssertEqual(
            mismatch?.message,
            "confirmPayment on iOS can only use the installed Stripe client. "
                + "This call's client is pk_test_…9876 (stripeAccountId: none). "
                + "The installed client is pk_test_…1234 (stripeAccountId: none). "
                + "Use the root StripeClientProvider client for this call."
        )
    }

    func test_sharedDriftMismatch_reportsADriftedSharedAccount() {
        install(key, "acct_process")
        let mismatch = ProcessClientGuard.sharedDriftMismatch(
            surface: "confirmPayment",
            sharedPublishableKey: key,
            sharedStripeAccountId: "acct_torn",
            against: StripeClientHolder.process!
        )
        XCTAssertEqual(
            mismatch?.message,
            "confirmPayment on iOS can only use the installed Stripe client. "
                + "STPAPIClient.shared no longer matches the installed client: "
                + "the installed client is pk_test_…1234 (stripeAccountId: acct_process), "
                + "and STPAPIClient.shared holds pk_test_…1234 (stripeAccountId: acct_torn). "
                + "If bank account collection is open, wait for it to finish. "
                + "Otherwise install the client again with installStripeClient."
        )
        XCTAssertNil(
            ProcessClientGuard.sharedDriftMismatch(
                surface: "confirmPayment",
                sharedPublishableKey: key,
                sharedStripeAccountId: "acct_process",
                against: StripeClientHolder.process!
            )
        )
    }

    private func install(_ publishableKey: String, _ stripeAccountId: String?) {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: publishableKey, stripeAccountId: stripeAccountId),
            urlScheme: nil,
            merchantIdentifier: nil
        )
    }

    private func args(_ publishableKey: String, _ stripeAccountId: String?) -> NSDictionary {
        var args: [String: Any] = ["publishableKey": publishableKey]
        if let stripeAccountId {
            args["stripeAccountId"] = stripeAccountId
        }
        return args as NSDictionary
    }
}
