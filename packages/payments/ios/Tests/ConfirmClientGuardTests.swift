import React
@testable import stripe_react_native
@_spi(STP) import StripeCore
@_spi(STP) import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class ConfirmClientGuardTests: XCTestCase {
    private let processKey = "pk_test_handler_process"
    private let callArgs: NSDictionary = ["publishableKey": "pk_test_handler_call", "stripeAccountId": "acct_handler_call"]
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
        RecordingAPI.stub(STPAPIClient.shared, host: "shared.test")
    }

    override func tearDown() {
        saved.restore()
        RecordingAPI.reset()
        super.tearDown()
    }

    func test_confirmPayment_withADifferentCallClient_resolvesClientMismatch() {
        assertMismatch(
            surface: "confirmPayment",
            call: { sdk, resolve in
                sdk.confirmPayment(
                    paymentIntentClientSecret: "pi_handler_secret_abc",
                    params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
                    options: [:],
                    client: self.callArgs,
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    func test_confirmPayment_withTheProcessClient_usesSharedPaymentHandler() {
        assertSharedHandler(
            call: { sdk, resolve in
                sdk.confirmPayment(
                    paymentIntentClientSecret: "pi_handler_secret_abc",
                    params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
                    options: [:],
                    client: ["publishableKey": self.processKey],
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    func test_confirmSetupIntent_withADifferentCallClient_resolvesClientMismatch() {
        assertMismatch(
            surface: "confirmSetupIntent",
            call: { sdk, resolve in
                sdk.confirmSetupIntent(
                    setupIntentClientSecret: "seti_handler_secret_abc",
                    params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
                    options: [:],
                    client: self.callArgs,
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    func test_confirmSetupIntent_withTheProcessClient_usesSharedPaymentHandler() {
        assertSharedHandler(
            call: { sdk, resolve in
                sdk.confirmSetupIntent(
                    setupIntentClientSecret: "seti_handler_secret_abc",
                    params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
                    options: [:],
                    client: ["publishableKey": self.processKey],
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    func test_handleNextAction_withADifferentCallClient_resolvesClientMismatch() {
        assertMismatch(
            surface: "handleNextAction",
            call: { sdk, resolve in
                sdk.handleNextAction(
                    paymentIntentClientSecret: "pi_handler_secret_abc",
                    returnURL: "bridgecontracts://safepay",
                    client: self.callArgs,
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    func test_handleNextAction_withTheProcessClient_usesSharedPaymentHandler() {
        assertSharedHandler(
            call: { sdk, resolve in
                sdk.handleNextAction(
                    paymentIntentClientSecret: "pi_handler_secret_abc",
                    returnURL: "bridgecontracts://safepay",
                    client: ["publishableKey": self.processKey],
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    func test_handleNextActionForSetup_withADifferentCallClient_resolvesClientMismatch() {
        assertMismatch(
            surface: "handleNextActionForSetup",
            call: { sdk, resolve in
                sdk.handleNextActionForSetup(
                    setupIntentClientSecret: "seti_handler_secret_abc",
                    returnURL: "bridgecontracts://safepay",
                    client: self.callArgs,
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    func test_handleNextActionForSetup_withTheProcessClient_usesSharedPaymentHandler() {
        assertSharedHandler(
            call: { sdk, resolve in
                sdk.handleNextActionForSetup(
                    setupIntentClientSecret: "seti_handler_secret_abc",
                    returnURL: "bridgecontracts://safepay",
                    client: ["publishableKey": self.processKey],
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    private func assertMismatch(
        surface: String,
        call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock) -> Void
    ) {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        let expectation = expectation(description: surface)
        call(sdk) { value in
            resolved = value as? NSDictionary
            expectation.fulfill()
        }
        wait(for: [expectation], timeout: 1)
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertTrue((error?["message"] as? String)?.contains(surface) == true)
    }

    private func assertSharedHandler(
        call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock) -> Void
    ) {
        let sdk = StripeSdkImpl()
        let requests = RecordingAPI.requests { done in
            call(sdk) { _ in done() }
        }
        XCTAssertFalse(requests.isEmpty)
        XCTAssertEqual(Set(requests.map(\.host)), ["shared.test"])
        XCTAssertTrue(STPPaymentHandler.shared().apiClient === STPAPIClient.shared)
    }
}
