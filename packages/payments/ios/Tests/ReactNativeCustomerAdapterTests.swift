import Foundation
import StripePayments
@_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class ReactNativeCustomerAdapterTests: XCTestCase {
    func test_fetchPaymentMethodsDecodesTheAnswerForItsRequest() async throws {
        let sdk = StripeSdkImpl()
        let emitter = AdapterRequestEmitter()
        sdk.emitter = emitter
        let adapter = ReactNativeCustomerAdapter(
            fetchPaymentMethods: true,
            attachPaymentMethod: false,
            detachPaymentMethod: false,
            setSelectedPaymentOption: false,
            fetchSelectedPaymentOption: false,
            setupIntentClientSecretForCustomerAttach: false,
            customerId: "cus_test",
            ephemeralKeySecret: "ek_test",
            setupIntentClientSecret: nil,
            stripeSdk: sdk,
            requests: sdk.customerSheetRequests,
            apiClient: .shared
        )

        let task = Task { try await adapter.fetchPaymentMethods() }
        let requestId = try await emitter.waitForRequestId()
        XCTAssertEqual(emitter.eventName, "onCustomerAdapterFetchPaymentMethodsCallback")
        XCTAssertNil(
            bridgeError(
                sdk,
                response: [
                    "requestId": requestId,
                    "paymentMethods": [
                        [
                            "id": "pm_123",
                            "object": "payment_method",
                            "type": "card",
                            "created": 1700000000,
                            "livemode": false,
                            "card": ["brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030],
                        ],
                    ],
                ]
            )
        )
        let methods = try await task.value
        XCTAssertEqual(methods.map(\.stripeId), ["pm_123"])
    }

    func test_unreadablePaymentMethodFailsTheFetch() async throws {
        let sdk = StripeSdkImpl()
        let emitter = AdapterRequestEmitter()
        sdk.emitter = emitter
        let adapter = ReactNativeCustomerAdapter(
            fetchPaymentMethods: true,
            attachPaymentMethod: false,
            detachPaymentMethod: false,
            setSelectedPaymentOption: false,
            fetchSelectedPaymentOption: false,
            setupIntentClientSecretForCustomerAttach: false,
            customerId: "cus_test",
            ephemeralKeySecret: "ek_test",
            setupIntentClientSecret: nil,
            stripeSdk: sdk,
            requests: sdk.customerSheetRequests,
            apiClient: .shared
        )

        let task = Task { try await adapter.fetchPaymentMethods() }
        let requestId = try await emitter.waitForRequestId()
        XCTAssertNil(
            bridgeError(
                sdk,
                response: [
                    "requestId": requestId,
                    "paymentMethods": [["object": "payment_method"]],
                ]
            )
        )
        do {
            _ = try await task.value
            XCTFail("Expected the unreadable payment method to fail the fetch")
        } catch {
            XCTAssertEqual(
                error.localizedDescription,
                "There was an error converting Payment Method JSON to a Stripe Payment Method"
            )
        }
    }

    private func bridgeError(_ sdk: StripeSdkImpl, response: NSDictionary) -> NSDictionary? {
        var result: Any?
        sdk.customerSheetRequestCallback(response: response, resolver: { result = $0 }, rejecter: { _, _, _ in })
        return (result as? NSDictionary)?["error"] as? NSDictionary
    }
}

private final class AdapterRequestEmitter: NSObject, StripeSdkEmitter {
    var eventName: String?
    var requestId: String?
    private let received = XCTestExpectation(description: "adapter request")

    func waitForRequestId() async throws -> String {
        await XCTWaiter.fulfillment(of: [received], timeout: 2)
        return try XCTUnwrap(requestId)
    }

    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) {
        eventName = "onCustomerAdapterFetchPaymentMethodsCallback"
        requestId = value["requestId"] as? String
        received.fulfill()
    }

    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback() {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementWillPresent(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}
