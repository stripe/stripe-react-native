import Foundation
import PassKit
@testable import stripe_react_native
import StripeApplePay
@_spi(ReactNativeSDK) import StripeCore
import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class ConfirmPlatformPayDeferredTests: XCTestCase {
    private let processKey = "pk_test_deferred_process"
    private let processState = ProcessAPIClientState()
    private var savedMerchantIdentifier: String?

    override func setUp() {
        super.setUp()
        savedMerchantIdentifier = StripeSdkImpl().merchantIdentifier
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
        RecordingAPI.reset()
        RecordingAPI.stub(STPAPIClient.shared, host: "shared-deferred.test")
    }

    override func tearDown() {
        StripeSdkImpl().merchantIdentifier = savedMerchantIdentifier
        RecordingAPI.reset()
        processState.restore()
        super.tearDown()
    }

    func test_confirmPlatformPayDeferred_applePayContextUsesCallClientNotPaymentHandler() throws {
        let sdk = StripeSdkImpl()
        let emitter = BridgeRecordingEmitter()
        sdk.emitter = emitter
        let (_, request) = ApplePayUtils.createPaymentRequest(
            merchantIdentifier: "merchant.com.stripe.deferred",
            params: Self.validApplePayParams(label: "Deferred")
        )
        let paymentRequest = try XCTUnwrap(request)
        let call: NSDictionary = ["publishableKey": "pk_test_deferred_call", "stripeAccountId": "acct_deferred_call"]

        let context = try XCTUnwrap(sdk.applePayContext(for: paymentRequest, client: call))
        XCTAssertTrue(context.apiClient === CallAPIClients.client(for: call))
        XCTAssertTrue(STPPaymentHandler.shared().apiClient === STPAPIClient.shared)

        sdk.confirmApplePayUsesDeferredIntent = true
        sdk.confirmApplePayIsPaymentIntent = true
        let paymentMethod = try Self.apiPaymentMethod(id: "pm_deferred_test")
        let pending = beginDeferredCreate(sdk: sdk, context: context, paymentMethod: paymentMethod)

        XCTAssertNotNil(sdk.platformPayIntentCreationCallback)
        let emit = try XCTUnwrap(emitter.events["onPlatformPayConfirmHandlerCallback"] as? [String: Any])
        let emittedMethod = try XCTUnwrap(emit["paymentMethod"] as? NSDictionary)
        XCTAssertEqual(emittedMethod["id"] as? String, "pm_deferred_test")

        let resolved = expectation(description: "platformPayIntentCreationCallback resolves")
        sdk.platformPayIntentCreationCallback(
            result: ["clientSecret": "pi_deferred_secret"],
            resolver: { value in
                XCTAssertTrue(value == nil || value is NSNull)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in XCTFail("platformPayIntentCreationCallback should not reject") }
        )
        wait(for: [resolved], timeout: 1)

        wait(for: [pending.finished], timeout: 1)
        XCTAssertEqual(pending.secret, "pi_deferred_secret")
        XCTAssertNil(pending.error)
        XCTAssertEqual(sdk.confirmApplePayPaymentClientSecret, "pi_deferred_secret")
        XCTAssertNil(sdk.confirmApplePaySetupClientSecret)
        XCTAssertTrue(STPPaymentHandler.shared().apiClient === STPAPIClient.shared)
    }

    func test_confirmPlatformPayDeferred_setupIntentSecretRoutesSeparately() throws {
        let sdk = StripeSdkImpl()
        let emitter = BridgeRecordingEmitter()
        sdk.emitter = emitter
        let context = try XCTUnwrap(Self.applePayContext(on: sdk))
        sdk.confirmApplePayUsesDeferredIntent = true
        sdk.confirmApplePayIsPaymentIntent = false
        let paymentMethod = try Self.apiPaymentMethod(id: "pm_deferred_setup")
        let pending = beginDeferredCreate(sdk: sdk, context: context, paymentMethod: paymentMethod)

        let resolved = expectation(description: "setup intent callback resolves")
        sdk.platformPayIntentCreationCallback(
            result: ["clientSecret": "seti_deferred_secret"],
            resolver: { value in
                XCTAssertTrue(value == nil || value is NSNull)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in XCTFail("platformPayIntentCreationCallback should not reject") }
        )
        wait(for: [resolved], timeout: 1)

        wait(for: [pending.finished], timeout: 1)
        XCTAssertEqual(pending.secret, "seti_deferred_secret")
        XCTAssertNil(pending.error)
        XCTAssertEqual(sdk.confirmApplePaySetupClientSecret, "seti_deferred_secret")
        XCTAssertNil(sdk.confirmApplePayPaymentClientSecret)
    }

    func test_platformPayIntentCreationCallback_errorCompletesWithNilSecret() throws {
        let sdk = StripeSdkImpl()
        let emitter = BridgeRecordingEmitter()
        sdk.emitter = emitter
        let context = try XCTUnwrap(Self.applePayContext(on: sdk))
        sdk.confirmApplePayUsesDeferredIntent = true
        sdk.confirmApplePayIsPaymentIntent = true
        let paymentMethod = try Self.apiPaymentMethod(id: "pm_deferred_error")
        let pending = beginDeferredCreate(sdk: sdk, context: context, paymentMethod: paymentMethod)

        let resolved = expectation(description: "error callback resolves")
        sdk.platformPayIntentCreationCallback(
            result: ["error": ["localizedMessage": "x"]],
            resolver: { value in
                XCTAssertTrue(value == nil || value is NSNull)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in XCTFail("platformPayIntentCreationCallback should not reject") }
        )
        wait(for: [resolved], timeout: 1)

        wait(for: [pending.finished], timeout: 1)
        XCTAssertNil(pending.secret)
        XCTAssertEqual(pending.error?.localizedDescription, "x")
        XCTAssertNil(sdk.platformPayIntentCreationCallback)
    }

    func test_didCompleteWith_retrievesThroughConfirmApplePayRetrieveApiClientNotShared() throws {
        let callClient = STPAPIClient(publishableKey: "pk_test_retrieve_call")
        RecordingAPI.stub(callClient, host: "call-retrieve.test")

        let sdk = StripeSdkImpl()
        let context = try XCTUnwrap(Self.applePayContext(on: sdk))
        sdk.confirmApplePayRetrieveApiClient = callClient
        sdk.confirmApplePayPaymentClientSecret = "pi_retrievecall_secret_abc"
        sdk.confirmApplePayPaymentMethod = try XCTUnwrap(Self.paymentMethod(id: "pm_retrieve_call"))

        let sent = RecordingAPI.requests { done in
            sdk.confirmApplePayResolver = { _ in done() }
            sdk.applePayContext(context, didCompleteWith: .success, error: nil)
        }

        XCTAssertEqual(sent.map(\.host), ["call-retrieve.test"])
        XCTAssertEqual(sent.first?.path, "/payment_intents/pi_retrievecall")
        XCTAssertFalse(sent.contains(where: { $0.host == "shared-deferred.test" }))
    }

    func test_updatePlatformPaySheet_withoutPendingCompletion_appliesCartShippingAndCoupon() throws {
        let sdk = StripeSdkImpl()
        var resolved: Any?
        sdk.updatePlatformPaySheet(
            summaryItems: [[
                "paymentType": "Immediate",
                "label": "Updated total",
                "amount": "19.00",
            ],
            ],
            shippingMethods: [[
                "identifier": "ground",
                "label": "Ground",
                "amount": "3.00",
                "detail": "Five days",
            ],
            ],
            errors: [
                ["errorType": "InvalidShippingAddress", "message": "Bad street", "field": "street"],
                ["errorType": "InvalidCouponCode", "message": "Bad coupon"],
            ],
            resolver: { resolved = $0 },
            rejecter: { _, message, _ in
                XCTFail(message ?? "updatePlatformPaySheet should resolve")
            }
        )

        XCTAssertEqual((resolved as? NSArray)?.count, 0)
        XCTAssertNil(sdk.shippingMethodUpdateCompletion)
        XCTAssertNil(sdk.shippingContactUpdateCompletion)
        XCTAssertEqual(sdk.applePaySummaryItems.map(\.label), ["Updated total"])
        XCTAssertEqual(sdk.applePaySummaryItems.first?.amount, NSDecimalNumber(string: "19.00"))
        XCTAssertEqual(sdk.applePayShippingMethods.map(\.identifier), ["ground"])
        XCTAssertEqual(sdk.applePayShippingAddressErrors?.count, 1)
        XCTAssertEqual(sdk.applePayCouponCodeErrors?.count, 1)

        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.com.stripe.deferred"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = .capability3DS
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Old", amount: NSDecimalNumber(string: "1.00"))]
        let controller = try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))

        var contactUpdate: PKPaymentRequestShippingContactUpdate?
        sdk.paymentAuthorizationViewController(controller, didSelectShippingContact: PKContact()) {
            contactUpdate = $0
        }
        let appliedContact = try XCTUnwrap(contactUpdate)
        XCTAssertEqual(appliedContact.paymentSummaryItems.map(\.label), ["Updated total"])
        XCTAssertEqual(appliedContact.paymentSummaryItems.first?.amount, NSDecimalNumber(string: "19.00"))
        XCTAssertEqual(appliedContact.shippingMethods.map(\.identifier), ["ground"])
        XCTAssertEqual(appliedContact.errors.count, 1)

        if #available(iOS 15.0, *) {
            XCTAssertNil(sdk.couponCodeUpdateCompletion)
            var couponUpdate: PKPaymentRequestCouponCodeUpdate?
            sdk.paymentAuthorizationViewController(controller, didChangeCouponCode: "SAVE") {
                couponUpdate = $0
            }
            let appliedCoupon = try XCTUnwrap(couponUpdate)
            XCTAssertEqual(appliedCoupon.paymentSummaryItems.first?.amount, NSDecimalNumber(string: "19.00"))
            XCTAssertEqual(appliedCoupon.shippingMethods.map(\.identifier), ["ground"])
            XCTAssertEqual(appliedCoupon.errors.count, 1)
        }

        var methodUpdate: PKPaymentRequestShippingMethodUpdate?
        sdk.shippingMethodUpdateCompletion = { methodUpdate = $0 }
        sdk.updatePlatformPaySheet(
            summaryItems: [["paymentType": "Immediate", "label": "Pending total", "amount": "4.00"]],
            shippingMethods: [],
            errors: [],
            resolver: { resolved = $0 },
            rejecter: { _, message, _ in
                XCTFail(message ?? "pending updatePlatformPaySheet should resolve")
            }
        )
        XCTAssertEqual((resolved as? NSArray)?.count, 0)
        XCTAssertEqual(methodUpdate?.paymentSummaryItems.map(\.label), ["Pending total"])
        XCTAssertEqual(methodUpdate?.paymentSummaryItems.first?.amount, NSDecimalNumber(string: "4.00"))
        XCTAssertNil(sdk.shippingMethodUpdateCompletion)
        XCTAssertNil(sdk.shippingContactUpdateCompletion)
    }

    func test_confirmPlatformPayDeferred_nilContextResetsDeferredState() {
        let sdk = StripeSdkImpl()
        sdk.merchantIdentifier = "merchant.com.stripe.deferred"
        // Empty supportedNetworks keeps merchantIdentifier set (avoids STPApplePayContext's
        // debug assert) but makes PKPaymentAuthorizationViewController init fail → nil context.
        let applePay: NSDictionary = [
            "merchantCountryCode": "US",
            "currencyCode": "USD",
            "cartItems": [["paymentType": "Immediate", "label": "Nil context", "amount": "1.00"]],
            "supportedNetworks": [] as [String],
        ]

        var resolved: Any?
        let finished = expectation(description: "nil context resolves")
        sdk.confirmPlatformPayDeferred(
            params: ["applePay": applePay],
            isPaymentIntent: true,
            client: nil,
            resolver: { value in
                resolved = value
                finished.fulfill()
            },
            rejecter: { _, _, _ in XCTFail("confirmPlatformPayDeferred should resolve, not reject") }
        )
        wait(for: [finished], timeout: 1)

        let error = (resolved as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "Payment not completed")
        XCTAssertNil(sdk.confirmApplePayResolver)
        XCTAssertFalse(sdk.confirmApplePayUsesDeferredIntent)
        XCTAssertNil(sdk.confirmApplePayRetrieveApiClient)
    }

    func test_confirmPlatformPay_nilContextResetsSoTheNextConfirmIsNotAlreadyInProgress() {
        let sdk = StripeSdkImpl()
        sdk.merchantIdentifier = "merchant.com.stripe.deferred"
        // Empty supportedNetworks keeps merchantIdentifier set (avoids STPApplePayContext's
        // debug assert) but makes PKPaymentAuthorizationViewController init fail → nil context.
        let applePay: NSDictionary = [
            "merchantCountryCode": "US",
            "currencyCode": "USD",
            "cartItems": [["paymentType": "Immediate", "label": "Nil context", "amount": "1.00"]],
            "supportedNetworks": [] as [String],
        ]

        func confirm(description: String) -> NSDictionary? {
            var resolved: Any?
            let finished = expectation(description: description)
            sdk.confirmPlatformPay(
                clientSecret: "pi_nil_context_secret",
                params: ["applePay": applePay],
                isPaymentIntent: true,
                client: nil,
                resolver: { value in
                    resolved = value
                    finished.fulfill()
                },
                rejecter: { _, _, _ in XCTFail("confirmPlatformPay should resolve, not reject") }
            )
            wait(for: [finished], timeout: 1)
            return (resolved as? NSDictionary)?["error"] as? NSDictionary
        }

        let first = confirm(description: "first nil context resolves")
        XCTAssertEqual(first?["code"] as? String, "Failed")
        XCTAssertEqual(first?["message"] as? String, "Payment not completed")
        XCTAssertNil(sdk.confirmApplePayResolver)
        XCTAssertNil(sdk.confirmApplePayPaymentClientSecret)
        XCTAssertNil(sdk.confirmApplePaySetupClientSecret)

        let second = confirm(description: "second nil context resolves")
        XCTAssertNotEqual(second?["message"] as? String, "Apple Pay is already in progress")
        XCTAssertEqual(second?["code"] as? String, "Failed")
        XCTAssertEqual(second?["message"] as? String, "Payment not completed")
        XCTAssertNil(sdk.confirmApplePayResolver)
    }

    private static func applePayContext(on sdk: StripeSdkImpl) throws -> STPApplePayContext {
        let (_, request) = ApplePayUtils.createPaymentRequest(
            merchantIdentifier: "merchant.com.stripe.deferred",
            params: validApplePayParams(label: "Deferred")
        )
        return try XCTUnwrap(sdk.applePayContext(for: try XCTUnwrap(request), client: nil))
    }

    private final class DeferredCreateHandle {
        var secret: String?
        var error: Error?
        let finished: XCTestExpectation
        init(finished: XCTestExpectation) {
            self.finished = finished
        }
    }

    private func beginDeferredCreate(
        sdk: StripeSdkImpl,
        context: STPApplePayContext,
        paymentMethod: StripeAPI.PaymentMethod
    ) -> DeferredCreateHandle {
        let handle = DeferredCreateHandle(finished: expectation(description: "apple pay method returned"))
        Task { @MainActor in
            do {
                handle.secret = try await sdk.applePayContext(
                    context,
                    didCreatePaymentMethod: paymentMethod,
                    paymentInformation: PKPayment()
                )
            } catch {
                handle.error = error
            }
            handle.finished.fulfill()
        }
        let armed = expectation(description: "deferred callback armed")
        DispatchQueue.main.async {
            func check() {
                if sdk.platformPayIntentCreationCallback != nil {
                    armed.fulfill()
                } else {
                    DispatchQueue.main.async(execute: check)
                }
            }
            check()
        }
        wait(for: [armed], timeout: 1)
        return handle
    }

    private static func apiPaymentMethod(id: String) throws -> StripeAPI.PaymentMethod {
        let payload: [String: Any] = [
            "id": id,
            "object": "payment_method",
            "type": "card",
            "livemode": false,
            "created": 1_700_000_000,
            "card": ["brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030],
        ]
        let data = try JSONSerialization.data(withJSONObject: payload)
        return try StripeJSONDecoder().decode(StripeAPI.PaymentMethod.self, from: data)
    }

    private static func paymentMethod(id: String) -> STPPaymentMethod? {
        STPPaymentMethod.decodedObject(fromAPIResponse: [
            "id": id,
            "object": "payment_method",
            "type": "card",
            "livemode": false,
            "created": 1_700_000_000,
            "card": ["brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030],
        ])
    }

    private static func validApplePayParams(label: String) -> NSDictionary {
        [
            "merchantCountryCode": "US",
            "currencyCode": "USD",
            "cartItems": [["paymentType": "Immediate", "label": label, "amount": "1.00"]],
        ]
    }
}
