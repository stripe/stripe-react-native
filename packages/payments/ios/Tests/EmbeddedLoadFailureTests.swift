import Foundation
@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class EmbeddedLoadFailureTests: XCTestCase {
    func test_createFailure_stampsTheSurfaceAndConfigureKind() throws {
        let saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_embedded_load", stripeAccountId: nil))
        defer { saved.restore() }
        let sdk = StripeSdkImpl()
        let emitter = BridgeRecordingEmitter()
        sdk.emitter = emitter
        let intent: NSDictionary = ["confirmHandler": true]
        guard case .failure(let buildError) = sdk.buildIntentConfiguration(intentConfigurationParams: intent) else {
            return XCTFail("an intent without a mode must not build")
        }
        var resolved: Any? = "unresolved"

        sdk.createEmbeddedPaymentElement(
            intentConfig: intent,
            configuration: ["merchantDisplayName": "Example", "confirmSurfaceId": "embedded-ios"],
            client: nil,
            resolve: { resolved = $0 },
            reject: { _, _, _ in XCTFail("create must not reject") }
        )

        XCTAssertNil(resolved)
        let payload = try XCTUnwrap(emitter.events["loadingFailed"] as? [String: Any])
        XCTAssertEqual(payload["message"] as? String, buildError.message)
        XCTAssertEqual(payload["confirmSurfaceId"] as? String, "embedded-ios")
        XCTAssertEqual(payload["failureKind"] as? String, "configure")
    }

    func test_failedUpdateResult_stampsTheSurfaceAndUpdateKind() throws {
        let sdk = StripeSdkImpl()
        let emitter = BridgeRecordingEmitter()
        sdk.emitter = emitter
        let error = NSError(domain: "embedded", code: 1, userInfo: [NSLocalizedDescriptionKey: "update failed"])
        var resolved: Any? = "unresolved"

        sdk.resolveEmbeddedUpdateResult(
            .failed(error: error),
            confirmSurfaceId: "embedded-ios",
            resolve: { resolved = $0 }
        )

        XCTAssertNil(resolved)
        let payload = try XCTUnwrap(emitter.events["loadingFailed"] as? [String: Any])
        XCTAssertEqual(payload["message"] as? String, "update failed")
        XCTAssertEqual(payload["confirmSurfaceId"] as? String, "embedded-ios")
        XCTAssertEqual(payload["failureKind"] as? String, "update")
    }
}
