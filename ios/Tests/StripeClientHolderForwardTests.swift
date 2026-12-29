@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripeCore
@testable import StripeReactNativeCore
import XCTest

final class StripeClientHolderForwardTests: XCTestCase {
    private var savedProcess: StripeClientHolder.Process?
    private var savedUrlScheme: String?
    private var savedMerchantIdentifier: String?
    private var savedOwner: AnyObject?
    private var savedPublishableKey: String?
    private var savedStripeAccount: String?
    private var savedDefaultPublishableKey: String?
    private var savedAppInfo: STPAppInfo?
    private var savedIsNewArchitecture: Bool?
    private var savedReactNativeVersion: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedUrlScheme = StripeClientHolder.urlScheme
        savedMerchantIdentifier = StripeClientHolder.merchantIdentifier
        savedOwner = StripeClientHolder.recordedOwner
        savedPublishableKey = STPAPIClient.shared.publishableKey
        savedStripeAccount = STPAPIClient.shared.stripeAccount
        savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
        savedAppInfo = STPAPIClient.shared.appInfo
        savedIsNewArchitecture = ReactNativeAnalytics.isNewArchitecture
        savedReactNativeVersion = ReactNativeAnalytics.reactNativeVersion
    }

    override func tearDown() {
        if let savedProcess {
            StripeClientHolder.installProcess(
                savedProcess,
                urlScheme: savedUrlScheme,
                merchantIdentifier: savedMerchantIdentifier,
                owner: savedOwner
            )
        } else if savedOwner != nil {
            StripeClientHolder.installProcess(
                nil,
                urlScheme: savedUrlScheme,
                merchantIdentifier: savedMerchantIdentifier,
                owner: savedOwner
            )
        } else {
            StripeClientHolder.clear()
        }
        STPAPIClient.shared.publishableKey = savedPublishableKey
        STPAPIClient.shared.stripeAccount = savedStripeAccount
        StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
        STPAPIClient.shared.appInfo = savedAppInfo
        ReactNativeAnalytics.isNewArchitecture = savedIsNewArchitecture
        ReactNativeAnalytics.reactNativeVersion = savedReactNativeVersion
        super.tearDown()
    }

    func test_merchantIdentifierAndUrlScheme_readStripeClientHolder() {
        let sdk = StripeSdkImpl()
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_holder_read", stripeAccountId: nil),
                urlScheme: "holder-read-scheme",
                merchantIdentifier: "merchant.com.stripe.holder-read"
            )
        )

        XCTAssertEqual(sdk.merchantIdentifier, "merchant.com.stripe.holder-read")
        XCTAssertEqual(sdk.urlScheme, "holder-read-scheme")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.com.stripe.holder-read")
        XCTAssertEqual(StripeClientHolder.urlScheme, "holder-read-scheme")
    }

    func test_replaceThenClearDropsKeySchemeAndMerchant() {
        let owner = NSObject()

        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_a", stripeAccountId: "acct_a"),
                urlScheme: "scheme-a",
                merchantIdentifier: "merchant.a",
                owner: owner
            )
        )
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_b", stripeAccountId: "acct_b"),
                urlScheme: "scheme-b",
                merchantIdentifier: "merchant.b",
                owner: owner
            )
        )
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_b")
        XCTAssertEqual(StripeClientHolder.process?.stripeAccountId, "acct_b")
        XCTAssertEqual(StripeClientHolder.urlScheme, "scheme-b")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.b")
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_b")
        XCTAssertEqual(StripeAPI.defaultPublishableKey, "pk_b")
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_b")

        StripeClientHolder.clear()

        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(StripeClientHolder.urlScheme)
        XCTAssertNil(StripeClientHolder.merchantIdentifier)
        XCTAssertNil(StripeAPI.defaultPublishableKey)
        // stripe-ios has no public nil setter. Assigning nil through
        // publishableKey succeeds only under XCTest and assertionFailures in the
        // app. After clear the getter still returns the last stored key, and
        // stripeAccount stays with that key.
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_b")
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_b")
    }

    func test_installProcessAfterInvalidationDoesNotWrite() {
        let owner = NSObject()

        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_live", stripeAccountId: "acct_live"),
                urlScheme: "scheme-live",
                merchantIdentifier: "merchant.live",
                owner: owner
            )
        )
        StripeClientHolder.markRuntimeInvalidated(owner)

        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(StripeClientHolder.urlScheme)
        XCTAssertNil(StripeClientHolder.merchantIdentifier)
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_live")

        let wrote = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_dead", stripeAccountId: "acct_dead"),
            urlScheme: "scheme-dead",
            merchantIdentifier: "merchant.dead",
            owner: owner
        )

        XCTAssertFalse(wrote)
        XCTAssertFalse(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_dead_again", stripeAccountId: nil),
                urlScheme: nil,
                merchantIdentifier: nil,
                owner: owner
            )
        )
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(StripeClientHolder.urlScheme)
        XCTAssertNil(StripeClientHolder.merchantIdentifier)
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_live")
    }

    func test_emptyStripeAccountIdStoresNil() {
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_acct", stripeAccountId: "acct_live"),
                urlScheme: "scheme-acct",
                merchantIdentifier: "merchant.acct"
            )
        )
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_live")

        let process = StripeClientHolder.Process(
            publishableKey: "pk_empty",
            stripeAccountId: ""
        )
        XCTAssertNil(process.stripeAccountId)
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                process,
                urlScheme: "scheme-empty",
                merchantIdentifier: "merchant.empty"
            )
        )

        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_empty")
        XCTAssertNil(StripeClientHolder.process?.stripeAccountId)
        XCTAssertNil(STPAPIClient.shared.stripeAccount)
        XCTAssertEqual(StripeClientHolder.urlScheme, "scheme-empty")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.empty")
    }

    func test_installProcessNilClearsSchemeAndMerchant() {
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_nil", stripeAccountId: "acct_nil"),
                urlScheme: "scheme-nil",
                merchantIdentifier: "merchant.nil"
            )
        )
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                nil,
                urlScheme: "scheme-ignored",
                merchantIdentifier: "merchant.ignored"
            )
        )

        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(StripeClientHolder.urlScheme)
        XCTAssertNil(StripeClientHolder.merchantIdentifier)
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_nil")
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_nil")
    }

    func test_clearIfOwnedByDropsOnlyThatOwner() {
        let owner = NSObject()
        let other = NSObject()

        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_own", stripeAccountId: "acct_own"),
                urlScheme: "scheme-own",
                merchantIdentifier: "merchant.own",
                owner: owner
            )
        )
        StripeClientHolder.clearIfOwnedBy(other)
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_own")
        XCTAssertEqual(StripeClientHolder.urlScheme, "scheme-own")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.own")

        StripeClientHolder.clearIfOwnedBy(owner)
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(StripeClientHolder.urlScheme)
        XCTAssertNil(StripeClientHolder.merchantIdentifier)
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_own")
    }

    func test_clearForNewRuntimeKeepsALiveOwnerAndDropsAnUnownedClient() {
        let owner = NSObject()

        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_live", stripeAccountId: "acct_live"),
                urlScheme: "scheme-live",
                merchantIdentifier: "merchant.live",
                owner: owner
            )
        )
        StripeClientHolder.clearForNewRuntime()
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_live")
        XCTAssertEqual(StripeClientHolder.urlScheme, "scheme-live")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.live")

        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_none", stripeAccountId: "acct_none"),
                urlScheme: "scheme-none",
                merchantIdentifier: "merchant.none",
                owner: nil
            )
        )
        StripeClientHolder.clearForNewRuntime()
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(StripeClientHolder.urlScheme)
        XCTAssertNil(StripeClientHolder.merchantIdentifier)
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_none")
    }

    func test_nilOwnerReinstallIgnoresStaleOwnerInvalidation() {
        let ownerA = NSObject()

        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_owner_a", stripeAccountId: "acct_owner_a"),
                urlScheme: "scheme-owner-a",
                merchantIdentifier: "merchant.owner-a",
                owner: ownerA
            )
        )
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_nil_owner", stripeAccountId: "acct_nil_owner"),
                urlScheme: "scheme-nil-owner",
                merchantIdentifier: "merchant.nil-owner",
                owner: nil
            )
        )

        StripeClientHolder.markRuntimeInvalidated(ownerA)

        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_nil_owner")
        XCTAssertEqual(StripeClientHolder.process?.stripeAccountId, "acct_nil_owner")
        XCTAssertEqual(StripeClientHolder.urlScheme, "scheme-nil-owner")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.nil-owner")
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_nil_owner")
    }

    func test_initialiseInstallsTheProcessClient() {
        let finished = expectation(description: "initialise")
        var resolved: Any?
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_init",
                "appInfo": ["name": "test", "partnerId": "", "version": "", "url": ""],
                "stripeAccountId": "acct_init",
                "urlScheme": "scheme-init",
                "merchantIdentifier": "merchant.init",
            ],
            resolver: { value in
                resolved = value
                finished.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("initialise should resolve success, not reject")
                finished.fulfill()
            }
        )
        wait(for: [finished], timeout: 2)

        XCTAssertTrue(resolved is NSNull)
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_init")
        XCTAssertEqual(StripeClientHolder.process?.stripeAccountId, "acct_init")
        XCTAssertEqual(StripeClientHolder.urlScheme, "scheme-init")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.init")
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_init")
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_init")
        XCTAssertEqual(STPAPIClient.shared.appInfo?.name, "test")
        XCTAssertEqual(STPAPIClient.shared.appInfo?.partnerId, "")
        XCTAssertEqual(STPAPIClient.shared.appInfo?.version, "")
        XCTAssertEqual(STPAPIClient.shared.appInfo?.url, "")
    }

    func test_initialiseEmptyStripeAccountIdStoresNil() {
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_acct", stripeAccountId: "acct_live"),
                urlScheme: "scheme-acct",
                merchantIdentifier: "merchant.acct"
            )
        )
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_live")

        let finished = expectation(description: "initialise")
        var resolved: Any?
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_empty",
                "appInfo": ["name": "test", "partnerId": "", "version": "", "url": ""],
                "stripeAccountId": "",
                "urlScheme": "scheme-empty",
                "merchantIdentifier": "merchant.empty",
            ],
            resolver: { value in
                resolved = value
                finished.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("initialise should resolve success, not reject")
                finished.fulfill()
            }
        )
        wait(for: [finished], timeout: 2)

        XCTAssertTrue(resolved is NSNull)
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_empty")
        XCTAssertNil(StripeClientHolder.process?.stripeAccountId)
        XCTAssertNil(STPAPIClient.shared.stripeAccount)
    }

    func test_initialiseAfterInvalidationDoesNotReportSuccess() {
        let owner = NSObject()
        let live = NSObject()

        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_live", stripeAccountId: "acct_live"),
                urlScheme: "scheme-live",
                merchantIdentifier: "merchant.live",
                owner: live
            )
        )
        StripeClientHolder.markRuntimeInvalidated(owner)
        StripeSdkModule.bindProcessClientOwner(owner)

        let appInfoBefore = STPAPIClient.shared.appInfo
        let finished = expectation(description: "initialise")
        var resolved: Any?
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_dead",
                "appInfo": ["name": "test", "partnerId": "", "version": "", "url": ""],
                "stripeAccountId": "acct_dead",
                "urlScheme": "scheme-dead",
                "merchantIdentifier": "merchant.dead",
            ],
            resolver: { value in
                resolved = value
                finished.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("initialise should resolve a Failed error, not reject")
                finished.fulfill()
            }
        )
        wait(for: [finished], timeout: 2)
        StripeSdkModule.bindProcessClientOwner(nil)

        let payload = resolved as? NSDictionary
        let error = payload?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_live")
        XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_live")
        XCTAssertEqual(STPAPIClient.shared.appInfo?.name, appInfoBefore?.name)
        XCTAssertEqual(STPAPIClient.shared.appInfo?.partnerId, appInfoBefore?.partnerId)
        XCTAssertEqual(STPAPIClient.shared.appInfo?.version, appInfoBefore?.version)
        XCTAssertEqual(STPAPIClient.shared.appInfo?.url, appInfoBefore?.url)
    }
}
