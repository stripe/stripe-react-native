import Foundation
import StripeCore
import StripePayments
import StripeReactNativeCore
import XCTest

/// `StripeOnrampSdk` owns the process client through `initialise:owner:` and
/// drops its own install from `invalidate`.
final class OnrampInvalidateOwnerClearTests: XCTestCase {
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

    func test_stripeOnrampSdkInvalidateClearsItsInstallAndLeavesASecondOwner() throws {
        let onramp = try makeModule("StripeOnrampSdk")
        install(onramp, key: "pk_onramp", account: "acct_onramp", scheme: "onramp", merchant: "merchant.onramp")

        invalidate(onramp)

        assertCleared()

        let reloaded = try makeModule("StripeOnrampSdk")
        let second = NSObject()
        install(reloaded, key: "pk_reloaded", account: "acct_reloaded", scheme: "reloaded", merchant: "merchant.reloaded")
        install(second, key: "pk_second", account: "acct_second", scheme: "second", merchant: "merchant.second")

        invalidate(reloaded)

        withExtendedLifetime(second) {
            XCTAssertEqual(
                StripeClientHolder.process,
                .init(publishableKey: "pk_second", stripeAccountId: "acct_second")
            )
            XCTAssertEqual(StripeClientHolder.urlScheme, "second")
            XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.second")
            XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_second")
            XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_second")
            XCTAssertEqual(StripeAPI.defaultPublishableKey, "pk_second")
        }
    }

    private func assertCleared() {
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertNil(StripeClientHolder.urlScheme)
        XCTAssertNil(StripeClientHolder.merchantIdentifier)
        XCTAssertNil(STPAPIClient.shared.publishableKey)
        XCTAssertNil(STPAPIClient.shared.stripeAccount)
        XCTAssertNil(StripeAPI.defaultPublishableKey)
    }

    private func invalidate(_ module: NSObject) {
        let invalidate = NSSelectorFromString("invalidate")
        XCTAssertTrue(module.responds(to: invalidate))
        module.perform(invalidate)
    }

    private func makeModule(_ className: String) throws -> NSObject {
        let moduleClass = try XCTUnwrap(
            NSClassFromString(className) as? NSObject.Type,
            "\(className) is compiled into the test host"
        )
        return moduleClass.init()
    }

    private func install(
        _ owner: NSObject,
        key: String,
        account: String?,
        scheme: String?,
        merchant: String?
    ) {
        var params: [String: Any] = [
            "publishableKey": key,
            "appInfo": [
                "name": "owner-clear",
                "partnerId": "partner",
                "version": "1.0.0",
                "url": "https://example.test",
            ],
        ]
        if let account {
            params["stripeAccountId"] = account
        }
        if let scheme {
            params["urlScheme"] = scheme
        }
        if let merchant {
            params["merchantIdentifier"] = merchant
        }

        var resolved: Any?
        StripeSdkModule.shared.initialise(
            params: params as NSDictionary,
            owner: owner,
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(resolved is NSNull)
    }
}
