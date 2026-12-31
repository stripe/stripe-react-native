import React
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
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: processKey, stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
        RecordingAPI.stub(STPAPIClient.shared, host: "shared.test")
    }

    override func tearDown() {
        saved.restore()
        STPAPIClient.shared.stripeAccount = StripeClientHolder.process?.stripeAccountId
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

    func test_mismatchDoesNotClaimThePaymentHandler() {
        let sdk = StripeSdkImpl()
        assertClientMismatch(confirmPayment(sdk, client: callArgs), surface: "confirmPayment")
        XCTAssertFalse(sdk.paymentHandlerInFlight)
        XCTAssertNil(sdk.confirmPaymentResolver)

        assertSharedHandler(
            sdk: sdk,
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

    func test_driftedSharedAccount_resolvesClientMismatch() {
        STPAPIClient.shared.stripeAccount = "acct_handler_torn"
        let sdk = StripeSdkImpl()
        assertClientMismatch(
            confirmPayment(sdk, client: ["publishableKey": processKey]),
            surface: "confirmPayment"
        )
        XCTAssertFalse(sdk.paymentHandlerInFlight)
        XCTAssertNil(sdk.confirmPaymentResolver)
    }

    func test_rootStyleCallWithNilClient_proceedsWhenSharedAccountDiffers() {
        STPAPIClient.shared.stripeAccount = "acct_handler_torn"
        assertSharedHandler(
            call: { sdk, resolve in
                sdk.confirmPayment(
                    paymentIntentClientSecret: "pi_handler_secret_abc",
                    params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
                    options: [:],
                    client: nil,
                    resolver: resolve,
                    rejecter: { _, _, _ in }
                )
            }
        )
    }

    func test_missingProcessClient_resolvesNotInitialized() {
        StripeClientHolder.clear()
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_handler_secret_abc",
            params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
            options: [:],
            client: ["publishableKey": processKey],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
        XCTAssertFalse(sdk.paymentHandlerInFlight)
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
        XCTAssertTrue((error?["message"] as? String)?.contains("iOS") == true)
        XCTAssertFalse(sdk.paymentHandlerInFlight)
    }

    private func confirmPayment(
        _ sdk: StripeSdkImpl,
        client: NSDictionary
    ) -> NSDictionary? {
        var resolved: NSDictionary?
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_handler_secret_abc",
            params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
            options: [:],
            client: client,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        return resolved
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
        XCTAssertNotEqual(error?["message"] as? String, "A payment confirmation is already in progress.", file: file, line: line)
    }

    private func assertSharedHandler(
        sdk: StripeSdkImpl = StripeSdkImpl(),
        call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock) -> Void
    ) {
        let requests = RecordingAPI.requests { done in
            call(sdk) { _ in done() }
        }
        XCTAssertFalse(requests.isEmpty)
        XCTAssertEqual(Set(requests.map(\.host)), ["shared.test"])
        XCTAssertTrue(STPPaymentHandler.shared().apiClient === STPAPIClient.shared)
    }
}
