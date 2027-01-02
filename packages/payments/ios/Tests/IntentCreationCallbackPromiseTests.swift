import Foundation
@_spi(ReactNativeSDK) import StripePayments
@_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class IntentCreationCallbackPromiseTests: XCTestCase {
    func test_intentCreationCallbackResolvesAfterCompleting() async throws {
        let sdk = StripeSdkImpl()
        let pending = sdk.intentCreationResults.begin("req_intent")

        let resolved = expectation(description: "intentCreationCallback resolves")
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_secret_test", "requestId": "req_intent"],
            resolver: { value in
                XCTAssertTrue(value == nil || value is NSNull)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("intentCreationCallback should not reject")
            }
        )

        await fulfillment(of: [resolved], timeout: 1)
        let secret = try await pending.value()
        XCTAssertEqual(secret, "pi_secret_test")
    }

    func test_confirmationTokenCreationCallbackResolvesAfterCompleting() async throws {
        let sdk = StripeSdkImpl()
        let pending = sdk.confirmationTokenCreationResults.begin("req_token")

        let resolved = expectation(description: "confirmationTokenCreationCallback resolves")
        sdk.confirmationTokenCreationCallback(
            result: ["clientSecret": "ct_secret_test", "requestId": "req_token"],
            resolver: { value in
                XCTAssertTrue(value == nil || value is NSNull)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("confirmationTokenCreationCallback should not reject")
            }
        )

        await fulfillment(of: [resolved], timeout: 1)
        let secret = try await pending.value()
        XCTAssertEqual(secret, "ct_secret_test")
    }

    func test_secondAnswerDoesNotReplaceTheFirstSecret() async throws {
        let sdk = StripeSdkImpl()
        let pending = sdk.intentCreationResults.begin("req_intent")

        XCTAssertNil(bridgeIntentError(sdk, result: ["clientSecret": "pi_first", "requestId": "req_intent"]))
        let second = bridgeIntentError(sdk, result: ["clientSecret": "pi_second", "requestId": "req_intent"])
        XCTAssertEqual(second?["code"] as? String, "Failed")
        XCTAssertEqual(second?["message"] as? String, "No intent creation callback was set")

        let secret = try await pending.value()
        XCTAssertEqual(secret, "pi_first")
    }

    func test_unknownRequestIdDoesNotCompleteAWaitingRequest() async throws {
        let sdk = StripeSdkImpl()
        let pending = sdk.intentCreationResults.begin("waiting")

        let error = bridgeIntentError(sdk, result: ["clientSecret": "pi_other", "requestId": "unknown"])
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "No intent creation callback was set")

        XCTAssertNil(bridgeIntentError(sdk, result: ["clientSecret": "pi_waiting", "requestId": "waiting"]))
        let secret = try await pending.value()
        XCTAssertEqual(secret, "pi_waiting")
    }

    func test_invalidateFailsAWaitingIntentRequest() async throws {
        let sdk = StripeSdkImpl()
        let pending = sdk.intentCreationResults.begin("waiting")

        sdk.invalidatePaymentSheetIntentCreationResults()

        do {
            _ = try await pending.value()
            XCTFail("invalidate must fail the waiting intent request")
        } catch let error as CallbackRegistryFailure {
            XCTAssertEqual(error.reason, StripeSdkImpl.unknownPaymentSheetOutcomeMessage)
        }
        XCTAssertEqual(
            StripeSdkImpl.unknownPaymentSheetOutcomeMessage,
            "Check the PaymentIntent or SetupIntent status before retrying."
        )
    }

    func test_invalidateFailsAWaitingConfirmationTokenRequest() async throws {
        let sdk = StripeSdkImpl()
        let pending = sdk.confirmationTokenCreationResults.begin("waiting")

        sdk.invalidatePaymentSheetIntentCreationResults()

        do {
            _ = try await pending.value()
            XCTFail("invalidate must fail the waiting confirmation token request")
        } catch let error as CallbackRegistryFailure {
            XCTAssertEqual(error.reason, StripeSdkImpl.unknownPaymentSheetOutcomeMessage)
        }
    }

    func test_intentConfirmHandlerPutsRequestIdOnTheEmittedEvent() async throws {
        let sdk = StripeSdkImpl()
        let emitter = IntentCreationEmitter()
        sdk.emitter = emitter
        let config = sdk.buildIntentConfiguration(
            modeParams: ["type": "payment", "amount": 1099, "currencyCode": "usd"],
            paymentMethodTypes: nil,
            onBehalfOf: nil,
            captureMethod: .automatic,
            useConfirmationTokenCallback: false
        )
        let confirmHandler = try XCTUnwrap(config.confirmHandler)
        let paymentMethod = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: [
                "id": "pm_test123",
                "type": "card",
                "created": 1234567890,
                "livemode": false,
            ])
        )

        let confirmation = Task {
            try await confirmHandler(paymentMethod, false)
        }

        let deadline = Date().addingTimeInterval(2)
        while emitter.confirmPayload == nil && Date() < deadline {
            await Task.yield()
        }
        let requestId = try XCTUnwrap(emitter.confirmPayload?["requestId"] as? String)
        XCTAssertFalse(requestId.isEmpty)
        XCTAssertEqual(emitter.confirmPayload?["source"] as? String, "paymentSheet")

        XCTAssertNil(bridgeIntentError(sdk, result: ["clientSecret": "pi_from_js", "requestId": requestId]))
        let secret = try await confirmation.value
        XCTAssertEqual(secret, "pi_from_js")
    }

    func test_confirmationTokenHandlerPutsRequestIdOnTheEmittedEvent() async throws {
        let sdk = StripeSdkImpl()
        let emitter = IntentCreationEmitter()
        sdk.emitter = emitter
        let config = sdk.buildIntentConfiguration(
            modeParams: ["type": "payment", "amount": 1099, "currencyCode": "usd"],
            paymentMethodTypes: nil,
            onBehalfOf: nil,
            captureMethod: .automatic,
            useConfirmationTokenCallback: true
        )
        let tokenHandler = try XCTUnwrap(config.confirmationTokenConfirmHandler)
        let confirmationToken = try XCTUnwrap(
            STPConfirmationToken.decodedObject(fromAPIResponse: [
                "id": "ctoken_test123",
                "object": "confirmation_token",
                "created": 1234567890,
                "livemode": false,
            ])
        )

        let confirmation = Task {
            try await tokenHandler(confirmationToken)
        }

        let deadline = Date().addingTimeInterval(2)
        while emitter.tokenPayload == nil && Date() < deadline {
            await Task.yield()
        }
        let requestId = try XCTUnwrap(emitter.tokenPayload?["requestId"] as? String)
        XCTAssertFalse(requestId.isEmpty)
        XCTAssertEqual(emitter.tokenPayload?["source"] as? String, "paymentSheet")

        var resolved: Any?
        sdk.confirmationTokenCreationCallback(
            result: ["clientSecret": "ct_from_js", "requestId": requestId],
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(resolved == nil || resolved is NSNull)
        let secret = try await confirmation.value
        XCTAssertEqual(secret, "ct_from_js")
    }

    func test_embeddedConfirmHandlerPutsEmbeddedSourceOnTheEmittedEvent() async throws {
        let sdk = StripeSdkImpl()
        let emitter = IntentCreationEmitter()
        sdk.emitter = emitter
        let built = sdk.buildIntentConfiguration(
            intentConfigurationParams: [
                "mode": ["type": "payment", "amount": 1099, "currencyCode": "usd"],
                "confirmHandler": true,
            ],
            source: "embedded"
        )
        let config = try XCTUnwrap(try built.get())
        let confirmHandler = try XCTUnwrap(config.confirmHandler)
        let paymentMethod = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: [
                "id": "pm_test123",
                "type": "card",
                "created": 1234567890,
                "livemode": false,
            ])
        )

        let confirmation = Task {
            try await confirmHandler(paymentMethod, false)
        }

        let deadline = Date().addingTimeInterval(2)
        while emitter.confirmPayload == nil && Date() < deadline {
            await Task.yield()
        }
        XCTAssertEqual(emitter.confirmPayload?["source"] as? String, "embedded")
        let requestId = try XCTUnwrap(emitter.confirmPayload?["requestId"] as? String)
        XCTAssertNil(bridgeIntentError(sdk, result: ["clientSecret": "pi_embedded", "requestId": requestId]))
        let secret = try await confirmation.value
        XCTAssertEqual(secret, "pi_embedded")
    }

    func test_embeddedConfirmationTokenHandlerPutsEmbeddedSourceOnTheEmittedEvent() async throws {
        let sdk = StripeSdkImpl()
        let emitter = IntentCreationEmitter()
        sdk.emitter = emitter
        let built = sdk.buildIntentConfiguration(
            intentConfigurationParams: [
                "mode": ["type": "payment", "amount": 1099, "currencyCode": "usd"],
                "confirmationTokenConfirmHandler": true,
            ],
            source: "embedded"
        )
        let config = try XCTUnwrap(try built.get())
        let tokenHandler = try XCTUnwrap(config.confirmationTokenConfirmHandler)
        let confirmationToken = try XCTUnwrap(
            STPConfirmationToken.decodedObject(fromAPIResponse: [
                "id": "ctoken_test123",
                "object": "confirmation_token",
                "created": 1234567890,
                "livemode": false,
            ])
        )

        let confirmation = Task {
            try await tokenHandler(confirmationToken)
        }

        let deadline = Date().addingTimeInterval(2)
        while emitter.tokenPayload == nil && Date() < deadline {
            await Task.yield()
        }
        XCTAssertEqual(emitter.tokenPayload?["source"] as? String, "embedded")
        let requestId = try XCTUnwrap(emitter.tokenPayload?["requestId"] as? String)
        var resolved: Any?
        sdk.confirmationTokenCreationCallback(
            result: ["clientSecret": "ct_embedded", "requestId": requestId],
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(resolved == nil || resolved is NSNull)
        let secret = try await confirmation.value
        XCTAssertEqual(secret, "ct_embedded")
    }

    private func bridgeIntentError(_ sdk: StripeSdkImpl, result: NSDictionary) -> NSDictionary? {
        var resolved: Any?
        sdk.intentCreationCallback(
            result: result,
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        return (resolved as? NSDictionary)?["error"] as? NSDictionary
    }
}

private final class IntentCreationEmitter: NSObject, StripeSdkEmitter {
    private(set) var confirmPayload: [String: Any]?

    private(set) var tokenPayload: [String: Any]?

    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {
        confirmPayload = value
    }

    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {
        tokenPayload = value
    }
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback() {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) {}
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
