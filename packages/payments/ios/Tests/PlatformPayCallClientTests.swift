import Foundation
import PassKit
@_spi(STP) @_spi(ReactNativeSDK) import StripeCore
@_spi(STP) import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class PlatformPayCallClientTests: XCTestCase {
    private let processKey = "pk_test_platform_pay_process"
    private let callKey = "pk_test_platform_pay_call"
    private var saved: ProcessAPIClientState!
    private var savedMerchant: String?

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        savedMerchant = StripeClientHolder.merchantIdentifier
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: processKey, stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: "merchant.com.stripe.installed"
        )
        STPAPIClient.shared.publishableKey = processKey
        STPAPIClient.shared.stripeAccount = nil
        RecordingAPI.stub(STPAPIClient.shared, host: "shared.test")
    }

    override func tearDown() {
        saved.restore()
        if let process = StripeClientHolder.process {
            _ = StripeClientHolder.installProcess(
                process,
                urlScheme: StripeClientHolder.urlScheme,
                merchantIdentifier: savedMerchant
            )
        }
        RecordingAPI.reset()
        super.tearDown()
    }

    func test_passedClient_usesItsMerchantIdentifierWhenTheInstalledOneIsMissing() throws {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: processKey, stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: [
                "publishableKey": callKey,
                "stripeAccountId": "acct_platform_pay_call",
                "merchantIdentifier": "merchant.com.stripe.call",
            ],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        XCTAssertNil(resolved)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertEqual(sdk.createPlatformPayPaymentMethodApiClient?.publishableKey, callKey)
        XCTAssertEqual(sdk.createPlatformPayPaymentMethodApiClient?.stripeAccount, "acct_platform_pay_call")
        sdk.dismissPlatformPay(resolver: { _ in }, rejecter: { _, _, _ in })
    }

    func test_merchantIdentifierForPlatformPayCreate_usesThePassedClientWhenBothAreSet() {
        let sdk = StripeSdkImpl()
        XCTAssertEqual(
            sdk.merchantIdentifierForPlatformPayCreate([
                "publishableKey": callKey,
                "merchantIdentifier": "merchant.com.stripe.call",
            ]),
            "merchant.com.stripe.call"
        )
        XCTAssertEqual(sdk.merchantIdentifierForPlatformPayCreate(nil), "merchant.com.stripe.installed")
        XCTAssertNil(sdk.merchantIdentifierForPlatformPayCreate(["publishableKey": callKey]))
    }

    func test_passedClientWithoutMerchantIdentifier_failsEvenWhenInstalledHasOne() throws {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: ["publishableKey": callKey, "stripeAccountId": "acct_platform_pay_call"],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Failed")
        XCTAssertTrue((error["message"] as? String)?.contains("merchantIdentifier") == true)
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.applePaymentAuthorizationController)
    }

    func test_passedClient_createPaymentMethodUsesTheCallKeyAndAccount() throws {
        let account = "acct_platform_pay_api"
        let callClient = CallAPIClients.client(publishableKey: callKey, stripeAccountId: account)
        RecordingAPI.stub(callClient, host: "call-platform-pay.test")

        let sdk = StripeSdkImpl()
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: [
                "publishableKey": callKey,
                "stripeAccountId": account,
                "merchantIdentifier": "merchant.com.stripe.installed",
            ],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(sdk.createPlatformPayPaymentMethodApiClient?.publishableKey, callKey)
        XCTAssertEqual(sdk.createPlatformPayPaymentMethodApiClient?.stripeAccount, account)

        let controller = try XCTUnwrap(sdk.applePaymentAuthorizationController)
        let sent = RecordingAPI.requests { done in
            sdk.paymentAuthorizationViewController(
                controller,
                didAuthorizePayment: PKPayment(),
                handler: { _ in done() }
            )
        }

        XCTAssertEqual(sent.map(\.host), ["call-platform-pay.test"])
        XCTAssertEqual(sent.first?.authorization, "Bearer \(callKey)")
        XCTAssertEqual(sent.first?.account, account)
        XCTAssertEqual(STPAPIClient.shared.publishableKey, processKey)
        XCTAssertNil(STPAPIClient.shared.stripeAccount)
    }

    func test_absentClient_createPaymentMethodUsesTheSharedClient() throws {
        let sdk = StripeSdkImpl()
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(sdk.createPlatformPayPaymentMethodApiClient === STPAPIClient.shared)

        let controller = try XCTUnwrap(sdk.applePaymentAuthorizationController)
        let sent = RecordingAPI.requests { done in
            sdk.paymentAuthorizationViewController(
                controller,
                didAuthorizePayment: PKPayment(),
                handler: { _ in done() }
            )
        }

        XCTAssertEqual(sent.map(\.host), ["shared.test"])
        XCTAssertEqual(sent.first?.authorization, "Bearer \(processKey)")
        XCTAssertNil(sent.first?.account)
    }

    func test_passedClientWithEmptyKey_failsBeforeTheSheetOpens() throws {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: ["publishableKey": ""],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Failed")
        XCTAssertEqual(error["message"] as? String, "You must provide publishableKey")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.createPlatformPayPaymentMethodApiClient)
        XCTAssertNil(sdk.applePaymentAuthorizationController)
    }

    private func applePayCreateParams() -> NSDictionary {
        [
            "applePay": [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [
                    [
                        "paymentType": "Immediate",
                        "label": "Example, Inc.",
                        "amount": "0.00",
                    ],
                ],
            ],
        ]
    }
}
