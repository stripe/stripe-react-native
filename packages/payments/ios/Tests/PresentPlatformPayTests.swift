import Foundation
import PassKit
import StripeApplePay
@testable @_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class PresentPlatformPayTests: XCTestCase {
    private var savedMerchant: String?

    override func setUp() {
        super.setUp()
        savedMerchant = StripeClientHolder.merchantIdentifier
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_present_platform_pay", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: "merchant.com.stripe.installed"
        )
    }

    override func tearDown() {
        if let process = StripeClientHolder.process {
            _ = StripeClientHolder.installProcess(
                process,
                urlScheme: StripeClientHolder.urlScheme,
                merchantIdentifier: savedMerchant
            )
        }
        super.tearDown()
    }

    func test_presentPlatformPay_withoutApplePay_resolvesMissingParameter() {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.presentPlatformPay(
            params: [:],
            client: nil,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["message"] as? String, "You must provide the `applePay` parameter.")
    }

    func test_presentPlatformPay_usesThePassedClientMerchantIdentifier() {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.presentPlatformPay(
            params: applePayParams(),
            client: [
                "publishableKey": "pk_test_call",
            ],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(
            error?["message"] as? String,
            "`merchantIdentifier` is required, but none was found. Set `iosMerchantIdentifier` on the Stripe client this call uses."
        )
        XCTAssertNil(sdk.confirmApplePayResolver)

        sdk.presentPlatformPay(
            params: applePayParams(),
            client: [
                "publishableKey": "pk_test_call",
                "merchantIdentifier": "merchant.com.stripe.call",
            ],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(sdk.platformPaySheet?.context?.apiClient.publishableKey, "pk_test_call")
        XCTAssertTrue(sdk.platformPaySheet?.deferredIntent == true)
        XCTAssertNotNil(sdk.confirmApplePayResolver)
    }

    func test_presentPlatformPay_whileCreateIsOpen_failsAlreadyInProgress() {
        let sdk = StripeSdkImpl()
        sdk.createPlatformPayPaymentMethodResolver = { _ in }
        var resolved: NSDictionary?
        sdk.presentPlatformPay(
            params: applePayParams(),
            client: nil,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["message"] as? String, "Apple Pay is already in progress")
        XCTAssertNil(sdk.confirmApplePayResolver)
    }

    func test_fromPaymentsApi_doesNotCallAnOldButtonCallback() {
        let sdk = StripeSdkImpl()
        var called = false
        sdk.shippingContactUpdateJSCallback = { _ in called = true }
        sdk.applyPlatformPayApiFlags([
            "fromPaymentsApi": true,
            "applePay": ["hasShippingContactCallback": false],
        ])
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.com.stripe.test"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = [.capability3DS]
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Total", amount: 10)]
        let controller = PKPaymentAuthorizationViewController(paymentRequest: request)!
        sdk.applePaymentAuthorizationController = controller
        let answered = expectation(description: "shipping contact")
        sdk.paymentAuthorizationViewController(
            controller,
            didSelectShippingContact: PKContact(),
            handler: { _ in answered.fulfill() }
        )
        wait(for: [answered], timeout: 1)
        XCTAssertFalse(called)
        XCTAssertTrue(sdk.platformPaySheet?.typedHandlers == true)
    }

    func test_platformPayIntentCreationCallback_resolvesTheRequest() async throws {
        let sdk = StripeSdkImpl()
        let pending = sdk.platformPayIntentCreationResults.begin("req_pay")
        sdk.platformPayIntentCreationCallback(
            result: ["requestId": "req_pay", "clientSecret": "pi_secret"],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        let secret = try await pending.value()
        XCTAssertEqual(secret, "pi_secret")
    }

    func test_deferredConfirm_asksJavaScriptForTheClientSecret() async throws {
        let sdk = StripeSdkImpl()
        let emitter = RecordingPlatformPayEmitter()
        sdk.paymentsTypedEmitter = emitter
        let context = try makeContext(sdk: sdk)
        sdk.platformPaySheet = PlatformPaySheet(
            context: context,
            isPaymentIntent: true,
            deferredIntent: true,
            typedHandlers: true,
            hasShippingContactCallback: false,
            hasShippingMethodCallback: false,
            hasCouponCodeCallback: false,
            hasOrderTrackingCallback: false
        )
        let paymentMethod = try StripeJSONDecoder().decode(
            StripeAPI.PaymentMethod.self,
            from: JSONSerialization.data(withJSONObject: [
                "id": "pm_apple",
                "created": 0,
                "livemode": false,
                "type": "card",
            ])
        )
        let method = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: paymentMethod.allResponseFields)
        )
        let answered = expectation(description: "client secret")
        sdk.applePayContext(
            context,
            didCreatePaymentMethod: method,
            paymentInformation: PKPayment()
        ) { secret, error in
            XCTAssertNil(error)
            XCTAssertEqual(secret, "pi_deferred")
            answered.fulfill()
        }
        let payload = try XCTUnwrap(emitter.confirmPayload)
        let requestId = try XCTUnwrap(payload["requestId"] as? String)
        sdk.platformPayIntentCreationCallback(
            result: ["requestId": requestId, "clientSecret": "pi_deferred"],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        await fulfillment(of: [answered], timeout: 2)
    }

    func test_deferredConfirm_afterTheSheetEnds_doesNotKeepTheSecret() async throws {
        let sdk = StripeSdkImpl()
        let emitter = RecordingPlatformPayEmitter()
        sdk.paymentsTypedEmitter = emitter
        let context = try makeContext(sdk: sdk)
        sdk.platformPaySheet = PlatformPaySheet(
            context: context,
            isPaymentIntent: true,
            deferredIntent: true,
            typedHandlers: true,
            hasShippingContactCallback: false,
            hasShippingMethodCallback: false,
            hasCouponCodeCallback: false,
            hasOrderTrackingCallback: false
        )
        let paymentMethod = try StripeJSONDecoder().decode(
            StripeAPI.PaymentMethod.self,
            from: JSONSerialization.data(withJSONObject: [
                "id": "pm_apple",
                "created": 0,
                "livemode": false,
                "type": "card",
            ])
        )
        let method = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: paymentMethod.allResponseFields)
        )
        let answered = expectation(description: "canceled")
        sdk.applePayContext(
            context,
            didCreatePaymentMethod: method,
            paymentInformation: PKPayment()
        ) { secret, error in
            XCTAssertNil(secret)
            XCTAssertNotNil(error)
            answered.fulfill()
        }
        let payload = try XCTUnwrap(emitter.confirmPayload)
        let requestId = try XCTUnwrap(payload["requestId"] as? String)
        sdk.platformPaySheet = nil
        sdk.platformPayIntentCreationCallback(
            result: ["requestId": requestId, "clientSecret": "pi_deferred"],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        await fulfillment(of: [answered], timeout: 2)
        XCTAssertNil(sdk.confirmApplePayPaymentClientSecret)
    }

    func test_shippingMethodUpdate_appliesReturnedShippingMethods() {
        let sdk = StripeSdkImpl()
        sdk.applePaySummaryItems = [
            PKPaymentSummaryItem(label: "Total", amount: 10),
        ]
        let update = sdk.shippingMethodUpdate(from: [
            "cartItems": [
                [
                    "paymentType": "Immediate",
                    "label": "Example, Inc.",
                    "amount": "15.99",
                ],
            ],
            "shippingMethods": [
                [
                    "identifier": "express",
                    "label": "Express",
                    "amount": "5.00",
                ],
            ],
        ])
        XCTAssertEqual(update.paymentSummaryItems.last?.amount, 15.99)
        XCTAssertEqual(update.shippingMethods.map(\.identifier), ["express"])
        XCTAssertEqual(update.status, .success)
    }

    func test_shippingMethodUpdate_invalidCartItems_failsTheUpdate() {
        let sdk = StripeSdkImpl()
        sdk.applePaySummaryItems = [
            PKPaymentSummaryItem(label: "Total", amount: 10),
        ]
        let update = sdk.shippingMethodUpdate(from: [
            "cartItems": [
                [
                    "paymentType": "NotARealType",
                    "label": "Example, Inc.",
                    "amount": "15.99",
                ],
            ],
        ])
        XCTAssertEqual(update.status, .failure)
        XCTAssertEqual(update.paymentSummaryItems.last?.amount, 10)
    }

    func test_shippingContactUpdate_failedAnswer_keepsTheHandlerMessage() {
        let sdk = StripeSdkImpl()
        sdk.applePaySummaryItems = [
            PKPaymentSummaryItem(label: "Total", amount: 10),
        ]
        let update = sdk.shippingContactUpdate(from: [
            "failed": true,
            "errors": [
                [
                    "errorType": "UnserviceableShippingAddress",
                    "message": "We don't ship there.",
                ],
            ],
        ])
        XCTAssertEqual(update.status, .failure)
        XCTAssertEqual(update.errors?.first?.localizedDescription, "We don't ship there.")
    }

    func test_couponUpdate_failedAnswer_keepsTheHandlerMessage() {
        let sdk = StripeSdkImpl()
        sdk.applePaySummaryItems = [
            PKPaymentSummaryItem(label: "Total", amount: 10),
        ]
        let update = sdk.couponUpdate(from: [
            "failed": true,
            "errors": [
                [
                    "errorType": "InvalidCouponCode",
                    "message": "That code expired.",
                ],
            ],
        ])
        XCTAssertEqual(update.errors?.first?.localizedDescription, "That code expired.")
    }

    func test_dismissRootConfirm_leavesTheSheetAlone() throws {
        let sdk = StripeSdkImpl()
        sdk.platformPaySheet = PlatformPaySheet(
            context: try makeContext(sdk: sdk),
            isPaymentIntent: true,
            deferredIntent: false,
            typedHandlers: false,
            hasShippingContactCallback: false,
            hasShippingMethodCallback: false,
            hasCouponCodeCallback: false,
            hasOrderTrackingCallback: false
        )
        sdk.confirmApplePayPaymentClientSecret = "pi_secret"
        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        XCTAssertFalse(sdk.maybeDismissApplePay())
        XCTAssertNotNil(sdk.confirmApplePayResolver)
        XCTAssertNil(resolved)
        XCTAssertNotNil(sdk.platformPaySheet?.context)
    }

    func test_dismissAfterDeferredSecret_leavesTheConfirmRunning() throws {
        let sdk = StripeSdkImpl()
        sdk.platformPaySheet = PlatformPaySheet(
            context: try makeContext(sdk: sdk),
            isPaymentIntent: true,
            deferredIntent: true,
            typedHandlers: true,
            hasShippingContactCallback: false,
            hasShippingMethodCallback: false,
            hasCouponCodeCallback: false,
            hasOrderTrackingCallback: false
        )
        sdk.confirmApplePayPaymentClientSecret = "pi_secret"
        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        XCTAssertFalse(sdk.maybeDismissApplePay())
        XCTAssertNotNil(sdk.confirmApplePayResolver)
        XCTAssertNil(resolved)
        XCTAssertNotNil(sdk.platformPaySheet?.context)
    }

    func test_dismissBeforeDeferredSecret_failsTheOpenQuestion() async throws {
        let sdk = StripeSdkImpl()
        sdk.platformPaySheet = PlatformPaySheet(
            context: try makeContext(sdk: sdk),
            isPaymentIntent: true,
            deferredIntent: true,
            typedHandlers: true,
            hasShippingContactCallback: false,
            hasShippingMethodCallback: false,
            hasCouponCodeCallback: false,
            hasOrderTrackingCallback: false
        )
        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        let pending = sdk.platformPayIntentCreationResults.begin("req_open")
        XCTAssertTrue(sdk.maybeDismissApplePay())
        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        do {
            _ = try await pending.value()
            XCTFail("the open question should fail")
        } catch {
            XCTAssertFalse(error.localizedDescription.isEmpty)
        }
    }

    func test_dismissCreateSheet_failsTheOpenSheetQuestion() async throws {
        let sdk = StripeSdkImpl()
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.com.stripe.test"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = [.capability3DS]
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Total", amount: 10)]
        sdk.applePaymentAuthorizationController = try XCTUnwrap(
            PKPaymentAuthorizationViewController(paymentRequest: request)
        )
        sdk.applePaymentMethodFlowCanBeCanceled = true
        sdk.createPlatformPayPaymentMethodResolver = { _ in }
        let pending = sdk.platformPaySheetUpdateResults.begin("req_open")
        XCTAssertTrue(sdk.maybeDismissApplePay())
        do {
            _ = try await pending.value()
            XCTFail("the open sheet question should fail")
        } catch {
            XCTAssertFalse(error.localizedDescription.isEmpty)
        }
    }

    func test_configureOrderTracking_answersApple() {
        let sdk = StripeSdkImpl()
        var answered = false
        sdk.orderTrackingHandler = (
            PKPaymentAuthorizationResult(status: .success, errors: nil),
            { _ in answered = true }
        )
        sdk.configureOrderTracking(
            orderTypeIdentifier: "com.example.order",
            orderIdentifier: "order_1",
            webServiceUrl: "https://example.com/order",
            authenticationToken: "token",
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(answered)
        XCTAssertNil(sdk.orderTrackingHandler)
    }

    func test_deferredSuccess_resolvesWithoutRetrievingTheIntent() throws {
        let sdk = StripeSdkImpl()
        let context = try makeContext(sdk: sdk)
        sdk.platformPaySheet = PlatformPaySheet(
            context: context,
            isPaymentIntent: true,
            deferredIntent: true,
            typedHandlers: true,
            hasShippingContactCallback: false,
            hasShippingMethodCallback: false,
            hasCouponCodeCallback: false,
            hasOrderTrackingCallback: false
        )
        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        sdk.confirmApplePayPaymentClientSecret = "pi_secret"
        sdk.applePayContext(context, didCompleteWith: .success, error: nil)
        XCTAssertNotNil(resolved)
        XCTAssertNil(resolved?["error"])
        XCTAssertNil(resolved?["paymentIntent"])
    }

    func test_lateCallbacksFromThePreviousContext_doNotReachTheNextSheet() async throws {
        let sdk = StripeSdkImpl()
        let emitter = RecordingPlatformPayEmitter()
        sdk.paymentsTypedEmitter = emitter
        let first = try makeContext(sdk: sdk)
        let second = try makeContext(sdk: sdk)
        sdk.platformPaySheet = PlatformPaySheet(
            context: second,
            isPaymentIntent: true,
            deferredIntent: true,
            typedHandlers: true,
            hasShippingContactCallback: false,
            hasShippingMethodCallback: true,
            hasCouponCodeCallback: false,
            hasOrderTrackingCallback: false
        )
        let paymentMethod = try StripeJSONDecoder().decode(
            StripeAPI.PaymentMethod.self,
            from: JSONSerialization.data(withJSONObject: [
                "id": "pm_apple",
                "created": 0,
                "livemode": false,
                "type": "card",
            ])
        )
        let method = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: paymentMethod.allResponseFields)
        )
        let answered = expectation(description: "stale confirm")
        sdk.applePayContext(
            first,
            didCreatePaymentMethod: method,
            paymentInformation: PKPayment()
        ) { secret, error in
            XCTAssertNil(secret)
            XCTAssertNotNil(error)
            answered.fulfill()
        }
        await fulfillment(of: [answered], timeout: 2)
        XCTAssertNil(emitter.confirmPayload)

        let shipping = expectation(description: "stale shipping")
        sdk.applePayContext(
            first,
            didSelect: PKShippingMethod(),
            handler: { _ in shipping.fulfill() }
        )
        await fulfillment(of: [shipping], timeout: 1)

        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        sdk.applePayContext(first, didCompleteWith: .userCancellation, error: nil)
        XCTAssertNil(resolved)
        XCTAssertNotNil(sdk.confirmApplePayResolver)
    }

    func test_lateCallbacksFromThePreviousCreateController_doNotReachTheNextSheet() {
        let sdk = StripeSdkImpl()
        var called = false
        sdk.shippingContactUpdateJSCallback = { _ in called = true }
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.com.stripe.test"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = [.capability3DS]
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Total", amount: 10)]
        let first = PKPaymentAuthorizationViewController(paymentRequest: request)!
        let second = PKPaymentAuthorizationViewController(paymentRequest: request)!
        sdk.applePaymentAuthorizationController = second
        sdk.applyPlatformPayApiFlags([
            "fromPaymentsApi": true,
            "applePay": ["hasShippingContactCallback": true],
        ])
        let answered = expectation(description: "stale create shipping")
        sdk.paymentAuthorizationViewController(
            first,
            didSelectShippingContact: PKContact(),
            handler: { _ in answered.fulfill() }
        )
        wait(for: [answered], timeout: 1)
        XCTAssertFalse(called)
        XCTAssertTrue(sdk.applePaymentAuthorizationController === second)
    }

    private func applePayParams() -> NSDictionary {
        [
            "fromPaymentsApi": true,
            "isPaymentIntent": true,
            "applePay": [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [
                    [
                        "paymentType": "Immediate",
                        "label": "Example, Inc.",
                        "amount": "10.99",
                    ],
                ],
            ],
        ]
    }

    private func makeContext(sdk: StripeSdkImpl) throws -> STPApplePayContext {
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.com.stripe.test"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = [.capability3DS]
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Total", amount: 10)]
        return try XCTUnwrap(
            STPApplePayContext(paymentRequest: request, delegate: sdk.applePayContextHandler)
        )
    }
}

private final class RecordingPlatformPayEmitter: NSObject, StripePaymentsTypedEmitter {
    var confirmPayload: [String: Any]?
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback(_ value: [String: Any]) {}
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any]) {
        confirmPayload = value
    }
    func emitOnPlatformPayShippingContactSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingMethodSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayCouponCodeEntered(_ value: [String: Any]) {}
    func emitOnPlatformPayOrderTracking(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementConfirmComplete(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) {}
}
