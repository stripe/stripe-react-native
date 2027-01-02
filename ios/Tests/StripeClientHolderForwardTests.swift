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
}
