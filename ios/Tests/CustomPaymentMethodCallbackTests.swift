import Foundation
@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class CustomPaymentMethodCallbackTests: XCTestCase {
    func test_missingRequestIdResolvesAnErrorAndCompletesNothing() async throws {
        let sdk = stripe_react_native.StripeSdkImpl()
        let pending = sdk.customPaymentMethodResults.begin("waiting")
        let error = bridgeError(sdk, result: ["status": "completed"])
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "Internal error: no custom payment method callback")

        XCTAssertTrue(sdk.customPaymentMethodResults.resolve("waiting", .completed))
        let result = try await pending.value()
        XCTAssertTrue(isCompleted(result))
    }

    func test_unknownRequestIdResolvesAnErrorAndCompletesNothing() async throws {
        let sdk = stripe_react_native.StripeSdkImpl()
        let pending = sdk.customPaymentMethodResults.begin("waiting")
        let error = bridgeError(sdk, result: ["status": "completed", "requestId": "unknown"])
        XCTAssertEqual(error?["code"] as? String, "Failed")

        XCTAssertTrue(sdk.customPaymentMethodResults.resolve("waiting", .canceled))
        let result = try await pending.value()
        XCTAssertTrue(isCanceled(result))
    }

    func test_customPaymentMethodCallbacksCompleteInReverseOrder() async throws {
        let sdk = stripe_react_native.StripeSdkImpl()
        let first = sdk.customPaymentMethodResults.begin("first")
        let second = sdk.customPaymentMethodResults.begin("second")

        XCTAssertNil(bridgeError(sdk, result: ["status": "canceled", "requestId": "second"]))
        XCTAssertNil(bridgeError(sdk, result: ["status": "completed", "requestId": "first"]))

        let secondResult = try await second.value()
        let firstResult = try await first.value()
        XCTAssertTrue(isCanceled(secondResult))
        XCTAssertTrue(isCompleted(firstResult))
    }

    func test_confirmHandlerPutsRequestIdOnTheEmittedEvent() async throws {
        let sdk = stripe_react_native.StripeSdkImpl()
        let emitter = CustomPaymentMethodConfirmEmitter()
        sdk.emitter = emitter
        let handler = StripeSdkImpl.createCustomPaymentMethodConfirmHandler(sdkImpl: sdk)
        let method = PaymentSheet.CustomPaymentMethodConfiguration.CustomPaymentMethod(id: "cpmt_test")
        let billingDetails = STPPaymentMethodBillingDetails()

        let confirmation = Task {
            await handler(method, billingDetails)
        }

        let deadline = Date().addingTimeInterval(2)
        while emitter.payload == nil && Date() < deadline {
            await Task.yield()
        }
        let requestId = try XCTUnwrap(emitter.payload?["requestId"] as? String)
        XCTAssertFalse(requestId.isEmpty)

        XCTAssertNil(bridgeError(sdk, result: ["status": "canceled", "requestId": requestId]))
        let paymentResult = await confirmation.value
        XCTAssertTrue(isCanceled(paymentResult))
    }

    func test_teardownWhileWaitingFailsThePendingRequest() async throws {
        let sdk = stripe_react_native.StripeSdkImpl()
        let pending = sdk.customPaymentMethodResults.begin("waiting")

        sdk.invalidateCustomPaymentMethodResults()

        do {
            _ = try await pending.value()
            XCTFail("Teardown must fail the waiting custom payment method request")
        } catch let error as CallbackRegistryFailure {
            XCTAssertEqual(error.reason, "Stripe SDK was invalidated.")
        }
    }

    private func bridgeError(_ sdk: stripe_react_native.StripeSdkImpl, result: NSDictionary) -> NSDictionary? {
        var resolved: Any?
        sdk.customPaymentMethodResultCallback(
            result: result,
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        return (resolved as? NSDictionary)?["error"] as? NSDictionary
    }

    private func isCompleted(_ result: PaymentSheetResult) -> Bool {
        if case .completed = result { return true }
        return false
    }

    private func isCanceled(_ result: PaymentSheetResult) -> Bool {
        if case .canceled = result { return true }
        return false
    }
}

private final class CustomPaymentMethodConfirmEmitter: NSObject, StripeSdkEmitter {
    private(set) var payload: [String: Any]?

    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {
        payload = value
    }

    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback() {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback() {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback() {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback() {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret() {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementWillPresent() {}
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementRowSelectionImmediateAction() {}
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}
