@_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

final class EmbeddedPaymentElementSurfaceTests: XCTestCase {
    override func tearDown() {
        StripeSdkImpl.shared.embeddedInstance = nil
        StripeSdkImpl.shared.embeddedConfirmSurfaceId = nil
        LiveSheet.shared.reset()
        super.tearDown()
    }

    func test_confirmWithoutAnElementResolvesFailed() {
        let sdk = StripeSdkImpl()
        let answered = expectation(description: "confirm answered")
        var resolved: [String: Any]?
        sdk.confirmEmbeddedPaymentElement(confirmSurfaceId: nil, resolve: { value in
            resolved = value as? [String: Any]
            answered.fulfill()
        }, reject: { _, _, _ in
            XCTFail("confirm should resolve")
        })
        wait(for: [answered], timeout: 1)
        XCTAssertEqual(resolved?["status"] as? String, "failed")
        XCTAssertEqual(
            resolved?["error"] as? String,
            "No EmbeddedPaymentElement instance — did you call create first?"
        )
    }

    func test_confirmWithAnotherIdDoesNotUseTheCurrentElement() {
        let sdk = StripeSdkImpl()
        sdk.embeddedConfirmSurfaceId = "screen-a"
        let answered = expectation(description: "confirm answered")
        var resolved: [String: Any]?
        sdk.confirmEmbeddedPaymentElement(confirmSurfaceId: "screen-b", resolve: { value in
            resolved = value as? [String: Any]
            answered.fulfill()
        }, reject: { _, _, _ in
            XCTFail("confirm should resolve")
        })
        wait(for: [answered], timeout: 1)
        XCTAssertEqual(resolved?["status"] as? String, "failed")
        XCTAssertEqual(
            resolved?["error"] as? String,
            StripeSdkImpl.embeddedReloadMessage
        )
    }

    func test_updateWithAnotherIdResolvesFailed() {
        let sdk = StripeSdkImpl()
        sdk.embeddedConfirmSurfaceId = "screen-a"
        let answered = expectation(description: "update answered")
        var resolved: NSDictionary?
        sdk.updateEmbeddedPaymentElement(
            intentConfig: [
                "confirmSurfaceId": "screen-b",
                "mode": [
                    "type": "payment",
                    "amount": 100,
                    "currencyCode": "USD",
                ],
                "confirmHandler": { (_: Any, _: Any, _: Any) in },
            ],
            resolve: { value in
                resolved = value as? NSDictionary
                answered.fulfill()
            },
            reject: { _, _, _ in
                XCTFail("update should resolve")
            }
        )
        wait(for: [answered], timeout: 1)
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            StripeSdkImpl.embeddedReloadMessage
        )
    }

    func test_createFailureIncludesTheConfirmSurfaceId() {
        let sdk = StripeSdkImpl()
        let emitter = SurfaceEmitter()
        sdk.emitter = emitter
        sdk.createEmbeddedPaymentElement(
            intentConfig: [:],
            configuration: ["confirmSurfaceId": "screen-a"],
            resolve: { _ in },
            reject: { _, _, _ in
                XCTFail("create should resolve nil")
            }
        )
        XCTAssertEqual(
            emitter.loadingFailed.first?["confirmSurfaceId"] as? String,
            "screen-a"
        )
    }

}

private final class SurfaceEmitter: NSObject, StripeSdkEmitter {
    var loadingFailed: [[String: Any]] = []

    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {
        loadingFailed.append(value)
    }

    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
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
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}
