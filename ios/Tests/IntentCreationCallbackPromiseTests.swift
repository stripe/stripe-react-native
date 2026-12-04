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
}
