import Foundation
import StripeCore
import StripePayments
import StripeReactNativeCore
import XCTest

/// Owner-scoped clear on `StripeClientHolder`. Two objects stand in for two hosts.
/// A new runtime calls `clearForNewRuntime`. `invalidate` marks the owner, then calls `clearIfOwnedBy`.
final class StripeClientHolderOwnerClearTests: XCTestCase {
    private var savedProcess: StripeClientHolder.Process?
    private var savedScheme: String?
    private var savedMerchant: String?
    private var savedDefaultPublishableKey: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedScheme = StripeClientHolder.urlScheme
        savedMerchant = StripeClientHolder.merchantIdentifier
        savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
    }

    override func tearDown() {
        StripeClientHolder.installProcess(savedProcess)
        StripeClientHolder.setUrlScheme(savedScheme)
        StripeClientHolder.setMerchantIdentifier(savedMerchant)
        StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
        super.tearDown()
    }

    func test_staleInvalidateIsANoOpAfterANewerOwnerInstalls() {
        let first = NSObject()
        let second = NSObject()
        install(first, key: "pk_first", account: "acct_first", scheme: "first", merchant: "merchant.first")
        install(second, key: "pk_second", account: "acct_second", scheme: "second", merchant: "merchant.second")

        StripeClientHolder.markRuntimeInvalidated(first)
        StripeClientHolder.clearIfOwnedBy(first)

        XCTAssertEqual(
            StripeClientHolder.process,
            .init(publishableKey: "pk_second", stripeAccountId: "acct_second")
        )
        XCTAssertEqual(StripeClientHolder.urlScheme, "second")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.second")
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_second")
    }

    func test_secondLiveHostInitDoesNotWipeTheInstall() {
        let first = NSObject()
        install(first, key: "pk_live", account: "acct_live", scheme: "live", merchant: "merchant.live")

        withExtendedLifetime(first) {
            StripeClientHolder.clearForNewRuntime()

            XCTAssertEqual(
                StripeClientHolder.process,
                .init(publishableKey: "pk_live", stripeAccountId: "acct_live")
            )
            XCTAssertEqual(StripeClientHolder.urlScheme, "live")
            XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.live")
        }
    }

    func test_newRuntimeClearsAfterTheOwnerIsInvalidated() {
        let owner = NSObject()
        let second = NSObject()
        install(owner, key: "pk_owner", account: "acct_owner", scheme: "owner", merchant: "merchant.owner")

        StripeClientHolder.markRuntimeInvalidated(owner)
        withExtendedLifetime(owner) {
            StripeClientHolder.clearForNewRuntime()

            assertCleared()
            install(second, key: "pk_next", account: nil, scheme: "next", merchant: "merchant.next")
            XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_next")
        }
    }

    func test_newRuntimeClearsWhenTheOwnerIsGone() {
        let second = NSObject()
        installEphemeralOwner()

        StripeClientHolder.clearForNewRuntime()

        assertCleared()
        install(second, key: "pk_next", account: nil, scheme: nil, merchant: nil)
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_next")
    }

    func test_installProcessFromAnInvalidatedOwnerDoesNotWrite() {
        let owner = NSObject()
        let second = NSObject()
        install(owner, key: "pk_old", account: "acct_old", scheme: "old", merchant: "merchant.old")
        StripeClientHolder.markRuntimeInvalidated(owner)

        withExtendedLifetime(owner) {
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_stolen", stripeAccountId: "acct_stolen"),
                urlScheme: "stolen",
                merchantIdentifier: "merchant.stolen",
                owner: owner
            )

            XCTAssertEqual(
                StripeClientHolder.process,
                .init(publishableKey: "pk_old", stripeAccountId: "acct_old")
            )
            XCTAssertEqual(StripeClientHolder.urlScheme, "old")
            XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.old")
            XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_old")
            XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_old")

            // The owner stayed invalidated, so a new runtime still clears that install.
            StripeClientHolder.clearForNewRuntime()
            assertCleared()
            install(second, key: "pk_next", account: nil, scheme: nil, merchant: nil)
            XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_next")
        }
    }

    func test_installProcessFromTheInvalidatedOwnerDoesNotTakeTheInstallBack() {
        let owner = NSObject()
        let second = NSObject()
        install(owner, key: "pk_old", account: "acct_old", scheme: "old", merchant: "merchant.old")
        install(second, key: "pk_new", account: "acct_new", scheme: "new", merchant: "merchant.new")
        StripeClientHolder.markRuntimeInvalidated(owner)

        StripeClientHolder.installProcess(
            .init(publishableKey: "pk_stolen", stripeAccountId: "acct_stolen"),
            urlScheme: "stolen",
            merchantIdentifier: "merchant.stolen",
            owner: owner
        )

        withExtendedLifetime(second) {
            XCTAssertEqual(
                StripeClientHolder.process,
                .init(publishableKey: "pk_new", stripeAccountId: "acct_new")
            )
            XCTAssertEqual(StripeClientHolder.urlScheme, "new")
            XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.new")

            StripeClientHolder.clearForNewRuntime()
            XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_new")
        }
    }

    func test_initialiseFromAnInvalidatedOwnerLeavesAppInfoAndTheProcessUnchanged() {
        let owner = NSObject()
        let savedAppInfo = STPAPIClient.shared.appInfo
        defer { STPAPIClient.shared.appInfo = savedAppInfo }
        let appInfo = STPAppInfo(
            name: "live-app",
            partnerId: "partner",
            version: "1.0.0",
            url: "https://example.test"
        )
        STPAPIClient.shared.appInfo = appInfo
        install(owner, key: "pk_live", account: "acct_live", scheme: "live", merchant: "merchant.live")
        StripeClientHolder.markRuntimeInvalidated(owner)

        var resolved: Any?
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_stolen",
                "stripeAccountId": "acct_stolen",
                "urlScheme": "stolen",
                "merchantIdentifier": "merchant.stolen",
                "appInfo": [
                    "name": "dead-runtime",
                    "partnerId": "dead",
                    "version": "0.0.1",
                    "url": "https://dead.example",
                ],
            ],
            owner: owner,
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(
            StripeClientHolder.process,
            .init(publishableKey: "pk_live", stripeAccountId: "acct_live")
        )
        XCTAssertTrue(STPAPIClient.shared.appInfo === appInfo)
        let error = (resolved as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }

    private func assertCleared() {
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(StripeClientHolder.urlScheme)
        XCTAssertNil(StripeClientHolder.merchantIdentifier)
        XCTAssertNil(STPAPIClient.shared.publishableKey)
        XCTAssertNil(STPAPIClient.shared.stripeAccount)
        XCTAssertNil(StripeAPI.defaultPublishableKey)
    }

    /// Installs with an owner that is released before this returns, so the holder's weak owner is gone.
    private func installEphemeralOwner() {
        let first = NSObject()
        install(first, key: "pk_gone", account: "acct_gone", scheme: "gone", merchant: "merchant.gone")
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_gone")
    }

    private func install(
        _ owner: NSObject,
        key: String,
        account: String?,
        scheme: String?,
        merchant: String?
    ) {
        StripeClientHolder.installProcess(
            .init(publishableKey: key, stripeAccountId: account),
            urlScheme: scheme,
            merchantIdentifier: merchant,
            owner: owner
        )
    }
}
