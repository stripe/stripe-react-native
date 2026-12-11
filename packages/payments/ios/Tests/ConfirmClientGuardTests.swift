import React
@testable import stripe_react_native
@_spi(STP) import StripeCore
@_spi(STP) import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import UIKit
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

    func test_paymentHandlerSlotIsSharedAndReleased() {
        let sdk = StripeSdkImpl()
        let processClient = ["publishableKey": processKey] as NSDictionary
        let cardParams = [
            "paymentMethodType": "Card",
            "paymentMethodData": ["paymentMethodId": "pm_card_visa"],
        ] as NSDictionary
        let busy = "A confirmation is already in progress"

        XCTAssertTrue(sdk.claimPaymentHandler { _ in })
        assertMessage(
            confirmPayment(sdk, client: processClient, params: cardParams),
            code: "Failed",
            message: busy
        )
        assertMessage(
            confirmSetupIntent(sdk, client: processClient, params: cardParams),
            code: "Failed",
            message: busy
        )
        assertMessage(
            handleNextAction(sdk, client: processClient),
            code: "Failed",
            message: busy
        )
        assertMessage(
            handleNextActionForSetup(sdk, client: processClient),
            code: "Failed",
            message: busy
        )
        XCTAssertNil(sdk.confirmPaymentResolver)
        sdk.releasePaymentHandler()

        for _ in 0..<2 {
            assertClientMismatch(confirmPayment(sdk, client: callArgs, params: cardParams), surface: "confirmPayment")
            assertClientMismatch(confirmSetupIntent(sdk, client: callArgs, params: cardParams), surface: "confirmSetupIntent")
            assertClientMismatch(handleNextAction(sdk, client: callArgs), surface: "handleNextAction")
            assertClientMismatch(handleNextActionForSetup(sdk, client: callArgs), surface: "handleNextActionForSetup")
        }
        XCTAssertNil(sdk.confirmPaymentResolver)

        for _ in 0..<2 {
            assertMessage(
                confirmPayment(sdk, client: processClient, params: [:] as NSDictionary),
                code: "Failed",
                message: "You must provide paymentMethodType"
            )
        }
        for _ in 0..<2 {
            assertMessage(
                confirmSetupIntent(sdk, client: processClient, params: [:] as NSDictionary),
                code: "Failed",
                message: "You must provide paymentMethodType."
            )
        }
        XCTAssertNil(sdk.confirmPaymentResolver)

        XCTAssertTrue(sdk.claimPaymentHandler { _ in })
        var failedConfirm: NSDictionary?
        sdk.confirmPaymentResolver = { failedConfirm = $0 as? NSDictionary }
        sdk.onCompleteConfirmPayment(
            status: .failed,
            paymentIntent: nil,
            error: NSError(domain: "handler", code: 1, userInfo: [NSLocalizedDescriptionKey: "confirmation failed"])
        )
        XCTAssertNil(sdk.confirmPaymentResolver)
        XCTAssertEqual((failedConfirm?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        assertClientMismatch(handleNextAction(sdk, client: callArgs), surface: "handleNextAction")

        XCTAssertTrue(sdk.claimPaymentHandler { _ in })
        var dismissed: NSDictionary?
        sdk.confirmPaymentResolver = { dismissed = $0 as? NSDictionary }
        let presentation = UIPresentationController(presentedViewController: UIViewController(), presenting: nil)
        sdk.presentationControllerDidDismiss(presentation)
        XCTAssertNil(sdk.confirmPaymentResolver)
        XCTAssertEqual((dismissed?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
        assertClientMismatch(handleNextAction(sdk, client: callArgs), surface: "handleNextAction")

        var nextActionResolved = false
        let requests = RecordingAPI.requests { done in
            sdk.handleNextAction(
                paymentIntentClientSecret: "pi_handler_secret_abc",
                returnURL: "bridgecontracts://safepay",
                client: processClient,
                resolver: { _ in
                    nextActionResolved = true
                    done()
                },
                rejecter: { _, _, _ in }
            )
        }
        XCTAssertTrue(nextActionResolved)
        XCTAssertFalse(requests.isEmpty)
        XCTAssertNil(sdk.confirmPaymentResolver)
        assertClientMismatch(handleNextActionForSetup(sdk, client: callArgs), surface: "handleNextActionForSetup")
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

    private func confirmPayment(
        _ sdk: StripeSdkImpl,
        client: NSDictionary,
        params: NSDictionary?
    ) -> NSDictionary? {
        var resolved: NSDictionary?
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_handler_secret_abc",
            params: params,
            options: [:],
            client: client,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        return resolved
    }

    private func confirmSetupIntent(
        _ sdk: StripeSdkImpl,
        client: NSDictionary,
        params: NSDictionary
    ) -> NSDictionary? {
        var resolved: NSDictionary?
        sdk.confirmSetupIntent(
            setupIntentClientSecret: "seti_handler_secret_abc",
            params: params,
            options: [:],
            client: client,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        return resolved
    }

    private func handleNextAction(_ sdk: StripeSdkImpl, client: NSDictionary) -> NSDictionary? {
        var resolved: NSDictionary?
        sdk.handleNextAction(
            paymentIntentClientSecret: "pi_handler_secret_abc",
            returnURL: "bridgecontracts://safepay",
            client: client,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        return resolved
    }

    private func handleNextActionForSetup(_ sdk: StripeSdkImpl, client: NSDictionary) -> NSDictionary? {
        var resolved: NSDictionary?
        sdk.handleNextActionForSetup(
            setupIntentClientSecret: "seti_handler_secret_abc",
            returnURL: "bridgecontracts://safepay",
            client: client,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        return resolved
    }

    private func assertMessage(
        _ resolved: NSDictionary?,
        code: String,
        message: String,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, code, file: file, line: line)
        XCTAssertEqual(error?["message"] as? String, message, file: file, line: line)
    }

    private func assertClientMismatch(
        _ resolved: NSDictionary?,
        surface: String,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed", file: file, line: line)
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch", file: file, line: line)
        XCTAssertTrue((error?["message"] as? String)?.contains(surface) == true, file: file, line: line)
        XCTAssertNotEqual(error?["message"] as? String, "A confirmation is already in progress", file: file, line: line)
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
