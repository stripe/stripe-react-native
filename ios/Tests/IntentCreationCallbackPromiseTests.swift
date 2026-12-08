import Foundation
@testable import stripe_react_native
import XCTest

@MainActor
final class IntentCreationCallbackPromiseTests: XCTestCase {
    func test_intentCreationCallbackResolvesAfterCompleting() {
        let sdk = StripeSdkImpl()
        var callbackInvoked = false
        sdk.paymentSheetIntentCreationCallback = { result in
            guard case .success("pi_secret_test") = result else {
                XCTFail("Expected success with client secret")
                return
            }
            callbackInvoked = true
        }

        let resolved = expectation(description: "intentCreationCallback resolves")
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_secret_test"],
            resolver: { value in
                XCTAssertTrue(value == nil || value is NSNull)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("intentCreationCallback should not reject")
            }
        )

        wait(for: [resolved], timeout: 1)
        XCTAssertTrue(callbackInvoked)

        var second: NSDictionary?
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_secret_again"],
            resolver: { second = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = second?["error"] as? NSDictionary
        XCTAssertEqual(error?["message"] as? String, "No intent creation callback was set")
        XCTAssertTrue(callbackInvoked)
        XCTAssertNil(sdk.paymentSheetIntentCreationCallback)
    }

    func test_confirmationTokenCreationCallbackResolvesAfterCompleting() {
        let sdk = StripeSdkImpl()
        var callbackInvoked = false
        sdk.paymentSheetConfirmationTokenIntentCreationCallback = { result in
            guard case .success("ct_secret_test") = result else {
                XCTFail("Expected success with client secret")
                return
            }
            callbackInvoked = true
        }

        let resolved = expectation(description: "confirmationTokenCreationCallback resolves")
        sdk.confirmationTokenCreationCallback(
            result: ["clientSecret": "ct_secret_test"],
            resolver: { value in
                XCTAssertTrue(value == nil || value is NSNull)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("confirmationTokenCreationCallback should not reject")
            }
        )

        wait(for: [resolved], timeout: 1)
        XCTAssertTrue(callbackInvoked)

        var second: NSDictionary?
        sdk.confirmationTokenCreationCallback(
            result: ["clientSecret": "ct_secret_again"],
            resolver: { second = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = second?["error"] as? NSDictionary
        XCTAssertEqual(error?["message"] as? String, "No confirmation token intent creation callback was set")
        XCTAssertNil(sdk.paymentSheetConfirmationTokenIntentCreationCallback)
    }

    func test_customPaymentMethodResultCallbackWithoutWaiterResolvesFailed() {
        let sdk = StripeSdkImpl()
        let resolved = expectation(description: "customPaymentMethodResultCallback resolves an error")
        sdk.customPaymentMethodResultCallback(
            result: ["status": "completed"],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertEqual(
                    error?["message"] as? String,
                    "Internal error: no custom payment method callback"
                )
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("customPaymentMethodResultCallback should resolve the error")
            }
        )
        wait(for: [resolved], timeout: 1)
    }

    func test_customPaymentMethodResultCallbackCompletesTheWaitingHandler() {
        let sdk = StripeSdkImpl()
        var completed = false
        sdk.customPaymentMethodResultCallback = { result in
            if case .completed = result {
                completed = true
            }
        }
        let resolved = expectation(description: "customPaymentMethodResultCallback resolves")
        sdk.customPaymentMethodResultCallback(
            result: ["status": "completed"],
            resolver: { value in
                XCTAssertTrue(value is NSNull)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("customPaymentMethodResultCallback should not reject")
            }
        )
        wait(for: [resolved], timeout: 1)
        XCTAssertTrue(completed)
    }

    func test_customerAdapterFetchPaymentMethodsCallbackWithoutWaiterResolvesFailed() {
        let sdk = StripeSdkImpl()
        let resolved = expectation(description: "customerAdapterFetchPaymentMethodsCallback resolves an error")
        sdk.customerAdapterFetchPaymentMethodsCallback(
            paymentMethods: [],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertEqual(
                    error?["message"] as? String,
                    "Internal error: no customer adapter fetch payment methods callback"
                )
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("customerAdapterFetchPaymentMethodsCallback should resolve the error")
            }
        )
        wait(for: [resolved], timeout: 1)
    }

    func test_customerAdapterFetchPaymentMethodsCallbackCompletesTheWaitingHandler() {
        let sdk = StripeSdkImpl()
        var delivered = -1
        sdk.fetchPaymentMethodsCallback = { methods in
            delivered = methods.count
        }
        let resolved = expectation(description: "customerAdapterFetchPaymentMethodsCallback resolves")
        sdk.customerAdapterFetchPaymentMethodsCallback(
            paymentMethods: [],
            resolver: { value in
                XCTAssertTrue(value is NSArray)
                XCTAssertEqual((value as? NSArray)?.count, 0)
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("customerAdapterFetchPaymentMethodsCallback should not reject")
            }
        )
        wait(for: [resolved], timeout: 1)
        XCTAssertEqual(delivered, 0)
    }

    func test_missingConfirmRequestIdCompletesTheOnlyPendingIntent() {
        let sdk = StripeSdkImpl()
        var secret: String?
        sdk.emitOwnedConfirmHandler(surfaceId: nil, payload: [:]) { result in
            if case .success(let value) = result {
                secret = value
            }
        }
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_root_secret_root"],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(secret, "pi_root_secret_root")
        XCTAssertTrue(sdk.pendingIntentCreations.isEmpty)

        var token: String?
        sdk.emitOwnedConfirmationToken(surfaceId: nil, payload: [:]) { result in
            if case .success(let value) = result {
                token = value
            }
        }
        sdk.confirmationTokenCreationCallback(
            result: ["clientSecret": "ct_root_secret_root"],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(token, "ct_root_secret_root")
        XCTAssertTrue(sdk.pendingConfirmationTokenCreations.isEmpty)
    }

    func test_missingConfirmRequestIdDoesNotCompleteWhenTwoIntentsArePending() {
        let sdk = StripeSdkImpl()
        var completed = 0
        sdk.emitOwnedConfirmHandler(surfaceId: "embedded-1", payload: [:]) { _ in completed += 1 }
        sdk.emitOwnedConfirmHandler(surfaceId: "payment-sheet-1", payload: [:]) { _ in completed += 1 }
        var resolved: NSDictionary?
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_ambiguous_secret_ambiguous"],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(completed, 0)
        XCTAssertEqual(sdk.pendingIntentCreations.count, 2)
        XCTAssertEqual(
            (resolved?["error"] as? NSDictionary)?["message"] as? String,
            "No intent creation callback was set"
        )

        let embeddedRequest = sdk.pendingIntentCreations.first { $0.value.surfaceId == "embedded-1" }?.key
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_embedded_secret_embedded", "confirmRequestId": embeddedRequest as Any],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(completed, 1)
        XCTAssertEqual(sdk.pendingIntentCreations.count, 1)
    }

    func test_missingConfirmRequestIdDoesNotCompleteRootAndSurfacedWaiters() {
        let sdk = StripeSdkImpl()
        var completed = 0
        sdk.emitOwnedConfirmHandler(surfaceId: nil, payload: [:]) { _ in completed += 1 }
        sdk.emitOwnedConfirmHandler(surfaceId: "payment-sheet-1", payload: [:]) { _ in completed += 1 }
        var resolved: NSDictionary?
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_untagged_secret_untagged"],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(completed, 0)
        XCTAssertEqual(sdk.pendingIntentCreations.count, 2)
        XCTAssertEqual(
            Set(sdk.pendingIntentCreations.values.map(\.surfaceId)),
            Set(["", "payment-sheet-1"])
        )
        XCTAssertEqual(
            (resolved?["error"] as? NSDictionary)?["message"] as? String,
            "No intent creation callback was set"
        )
    }

    func test_confirmRequestIdCompletesOnlyTheMatchingIntent() {
        let sdk = StripeSdkImpl()
        var embeddedSecret: String?
        var sheetSecret: String?
        sdk.emitOwnedConfirmHandler(surfaceId: "embedded-1", payload: [:]) { result in
            if case .success(let secret) = result {
                embeddedSecret = secret
            }
        }
        sdk.emitOwnedConfirmHandler(surfaceId: "payment-sheet-1", payload: [:]) { result in
            if case .success(let secret) = result {
                sheetSecret = secret
            }
        }
        let embeddedRequest = sdk.pendingIntentCreations.first { $0.value.surfaceId == "embedded-1" }?.key
        let sheetRequest = sdk.pendingIntentCreations.first { $0.value.surfaceId == "payment-sheet-1" }?.key
        XCTAssertNotEqual(embeddedRequest, sheetRequest)

        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_embedded_secret_embedded", "confirmRequestId": embeddedRequest as Any],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(embeddedSecret, "pi_embedded_secret_embedded")
        XCTAssertNil(sheetSecret)

        var missing: NSDictionary?
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_missing_secret_missing", "confirmRequestId": "req-missing"],
            resolver: { missing = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((missing?["error"] as? NSDictionary)?["message"] as? String, "No intent creation callback was set")
        XCTAssertNil(sheetSecret)

        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_sheet_secret_sheet", "confirmRequestId": sheetRequest as Any],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(sheetSecret, "pi_sheet_secret_sheet")
    }

    func test_customerAdapterCallbackFailedResumesTheMatchingSlot() {
        let sdk = StripeSdkImpl()
        var resumed: String?
        sdk.fetchPaymentMethodsCallback = { _ in
            XCTFail("success callback should not run")
        }
        sdk.fetchPaymentMethodsFailure = { error in
            resumed = error.localizedDescription
        }
        sdk.attachPaymentMethodFailure = { _ in
            XCTFail("attach should stay pending")
        }

        var resolved: Any?
        sdk.customerAdapterCallbackFailed(
            callback: "fetchPaymentMethods",
            message: "fetch failed",
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in XCTFail("should resolve") }
        )
        XCTAssertEqual(resumed, "fetch failed")
        XCTAssertTrue(resolved is NSArray)
        XCTAssertNil(sdk.fetchPaymentMethodsFailure)
        XCTAssertNil(sdk.fetchPaymentMethodsCallback)

        var second: NSDictionary?
        sdk.customerAdapterCallbackFailed(
            callback: "fetchPaymentMethods",
            message: "again",
            resolver: { second = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(
            (second?["error"] as? NSDictionary)?["message"] as? String,
            "Internal error: customer adapter callback is no longer active"
        )
        XCTAssertNotNil(sdk.attachPaymentMethodFailure)
    }
}
