import React
@_spi(STP) import StripeCore
import StripeReactNativeCore
@_spi(CryptoOnrampAlpha) @testable import StripeReactNativeOnramp
import XCTest

#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp

/// A checkout waiting for its client secret is released when no JS can answer it, and an answer
/// that arrives right after the request is not lost.
final class OnrampCheckoutClientSecretTests: XCTestCase {
    private let processClient: NSDictionary = ["publishableKey": "pk_test_onramp_checkout_secret"]
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_onramp_checkout_secret", stripeAccountId: nil))
    }

    override func tearDown() {
        OnrampSdkImpl.shared.failPendingCheckoutClientSecret()
        saved.restore()
        super.tearDown()
    }

    func test_moduleInvalidate_failsAPendingWait() async throws {
        let waiting = pendingWait(on: OnrampSdkImpl.shared)
        try await waitUntilPending(OnrampSdkImpl.shared)

        let moduleClass = try XCTUnwrap(NSClassFromString("StripeOnrampSdk") as? NSObject.Type)
        let module = moduleClass.init()
        module.perform(NSSelectorFromString("invalidate"))

        await assertFailed(waiting)
        XCTAssertNil(OnrampSdkImpl.shared.cryptoOnrampCheckoutClientSecretContinuation)
    }

    func test_configureThatStoresACoordinator_failsAPendingWait() async throws {
        let sdk = OnrampSdkImpl()
        sdk.createOnrampCoordinator = { _, _, _ in TrackingOnrampCoordinator() }
        let waiting = pendingWait(on: sdk)
        try await waitUntilPending(sdk)

        let configured = expectation(description: "configureOnramp")
        var resolved: NSDictionary?
        sdk.configureOnramp(
            config: ["merchantDisplayName": "Onramp checkout secret"],
            client: processClient,
            resolver: { value in
                resolved = value as? NSDictionary
                configured.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        await fulfillment(of: [configured], timeout: 1)

        XCTAssertNil(resolved?["error"])
        await assertFailed(waiting)
    }

    func test_aNewWait_failsTheOneItReplaces() async throws {
        let sdk = OnrampSdkImpl()
        let first = pendingWait(on: sdk)
        try await waitUntilPending(sdk)
        let second = pendingWait(on: sdk)

        await assertFailed(first)
        sdk.provideCheckoutClientSecret(clientSecret: "secret_second")
        let secret = try await second.value
        XCTAssertEqual(secret, "secret_second")
    }

    @MainActor
    func test_performCheckout_keepsAnAnswerThatArrivesDuringTheRequest() async {
        let sdk = OnrampSdkImpl()
        let emitter = AnsweringEmitter(sdk: sdk)
        sdk.emitter = emitter
        let coordinator = TrackingOnrampCoordinator()
        var received: String?
        coordinator.performCheckoutHandler = { provider in
            received = try await provider("cos_1")
            return .completed
        }
        sdk.cryptoOnrampCoordinator = coordinator

        let finished = expectation(description: "performCheckout")
        var resolved: NSDictionary?
        sdk.performCheckout(
            onrampSessionId: "cos_1",
            resolver: { value in
                resolved = value as? NSDictionary
                finished.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        await fulfillment(of: [finished], timeout: 1)

        XCTAssertNil(resolved?["error"])
        XCTAssertEqual(received, "secret_for_cos_1")
        XCTAssertEqual(emitter.requests, ["cos_1"])
        withExtendedLifetime(emitter) {}
    }

    private func pendingWait(on sdk: OnrampSdkImpl) -> Task<String, Error> {
        Task {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String, Error>) in
                sdk.storeCheckoutClientSecretContinuation(continuation)
            }
        }
    }

    private func waitUntilPending(_ sdk: OnrampSdkImpl) async throws {
        for _ in 0..<200 where sdk.cryptoOnrampCheckoutClientSecretContinuation == nil {
            try await Task.sleep(nanoseconds: 5_000_000)
        }
        XCTAssertNotNil(sdk.cryptoOnrampCheckoutClientSecretContinuation)
    }

    private func assertFailed(_ waiting: Task<String, Error>, file: StaticString = #filePath, line: UInt = #line) async {
        do {
            _ = try await waiting.value
            XCTFail("The checkout client secret wait did not fail", file: file, line: line)
        } catch {
            XCTAssertEqual(error.localizedDescription, "Failed to provide checkout client secret", file: file, line: line)
        }
    }
}

/// Answers each checkout client secret request synchronously, from inside the emit.
private final class AnsweringEmitter: NSObject, OnrampSdkEmitter {
    private weak var sdk: OnrampSdkImpl?
    private(set) var requests: [String] = []

    init(sdk: OnrampSdkImpl) {
        self.sdk = sdk
    }

    func emitOnCheckoutClientSecretRequested(_ value: [String: Any]) {
        let onrampSessionId = value["onrampSessionId"] as? String ?? ""
        requests.append(onrampSessionId)
        sdk?.provideCheckoutClientSecret(clientSecret: "secret_for_\(onrampSessionId)")
    }
}
#endif
