import Foundation
@_spi(ReactNativeSDK) import StripeCore
import StripePayments
@testable @_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class NativeCheckoutControllerInstanceTests: XCTestCase {
    override func tearDown() async throws {
        try await super.tearDown()
        StripeReactNativePayments.StripeSdkImpl.shared.invalidateCheckoutControllers()
    }

    func test_observesNativeSnapshotsAndStopsOnDestruction() async throws {
        let checkout = try await makeCheckout()
        var events: [[String: Any]] = []
        let instance = NativeCheckoutControllerInstance(checkout: checkout) {
            events.append($0)
        }
        let controllerId = "controller-1"
        instance.start(controllerId: controllerId)
        XCTAssertEqual(events.last?["status"] as? String, "ready")

        checkout.isUpdating = true
        XCTAssertEqual(events.last?["status"] as? String, "updating")
        checkout.dangerouslySetSessionDirectly(try CheckoutTestFixtures.session(status: "expired"))
        checkout.isUpdating = false
        let session = try XCTUnwrap(events.last?["session"] as? [String: Any])
        XCTAssertEqual(session["status"] as? NSDictionary, ["type": "expired"])
        XCTAssertEqual(events.last?["status"] as? String, "ready")

        let countBeforeDestroy = events.count
        instance.destroy()
        instance.destroy()
        checkout.isUpdating = true
        checkout.dangerouslySetSessionDirectly(try CheckoutTestFixtures.session())

        XCTAssertEqual(events.count, countBeforeDestroy)
    }

    func test_invalidationCancelsPendingCreationTasks() async {
        let sdk = StripeReactNativePayments.StripeSdkImpl.shared
        sdk.invalidateCheckoutControllers()
        let canceled = expectation(description: "Pending creation canceled")
        let task = Task { @MainActor in
            do {
                try await Task.sleep(nanoseconds: 60_000_000_000)
                XCTFail("Pending creation should be canceled")
            } catch {
                canceled.fulfill()
            }
        }
        sdk.pendingCheckoutCreations["pending"] = task
        sdk.invalidateCheckoutControllers()
        await fulfillment(of: [canceled], timeout: 2)

        XCTAssertTrue(task.isCancelled)
        XCTAssertTrue(sdk.pendingCheckoutCreations.isEmpty)
    }

    func test_invalidateCheckoutControllersDestroysControllersBeforeReturning() async throws {
        let sdk = StripeReactNativePayments.StripeSdkImpl.shared
        sdk.invalidateCheckoutControllers()
        let instance = NativeCheckoutControllerInstance(checkout: try await makeCheckout(), emitEvent: { _ in })
        let controllerId = "sync-invalidation"
        sdk.checkoutControllers[controllerId] = instance

        var destroyed = false
        let observation = instance.observeDestruction { destroyed = true }
        sdk.invalidateCheckoutControllers()

        XCTAssertNil(sdk.checkoutControllers[controllerId])
        XCTAssertTrue(sdk.checkoutControllers.isEmpty)
        XCTAssertTrue(destroyed)
        observation.cancel()
    }

    func test_inlineViewReleasesReplacedAndDestroyedControllers() async throws {
        let sdk = StripeReactNativePayments.StripeSdkImpl.shared
        sdk.invalidateCheckoutControllers()
        let firstCheckout = try await makeCheckout()
        let secondCheckout = try await makeCheckout()
        let firstElement = firstCheckout.getPaymentElement()
        let secondElement = secondCheckout.getPaymentElement()
        let first = NativeCheckoutControllerInstance(checkout: firstCheckout, paymentElement: firstElement, emitEvent: { _ in })
        let second = NativeCheckoutControllerInstance(checkout: secondCheckout, paymentElement: secondElement, emitEvent: { _ in })
        let firstId = "first"
        let secondId = "second"
        sdk.checkoutControllers[firstId] = first
        sdk.checkoutControllers[secondId] = second
        defer {
            sdk.checkoutControllers.removeValue(forKey: firstId)?.destroy()
            sdk.checkoutControllers.removeValue(forKey: secondId)?.destroy()
        }
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 320, height: 640))
        let view = CheckoutPaymentElementContainerView(frame: CGRect(x: 0, y: 0, width: 320, height: 1))
        view.controllerId = firstId
        var heights: [CGFloat] = []
        view.onHeightChanged = { event in heights.append(event?["height"] as? CGFloat ?? 0) }
        window.addSubview(view)
        view.layoutIfNeeded()
        XCTAssertTrue(view.subviews.first === firstElement.uiView)
        XCTAssertGreaterThan(heights.first ?? 0, 0)
        let measurements = heights.count
        view.setNeedsLayout()
        view.layoutIfNeeded()
        XCTAssertEqual(heights.count, measurements)

        view.controllerId = secondId
        XCTAssertNil(firstElement.uiView.superview)
        XCTAssertNil(firstElement.uiView.delegate)
        sdk.checkoutControllers.removeValue(forKey: firstId)?.destroy()
        XCTAssertTrue(view.subviews.first === secondElement.uiView)
        sdk.checkoutControllers.removeValue(forKey: secondId)?.destroy()
        XCTAssertTrue(view.subviews.isEmpty)
        XCTAssertNil(secondElement.uiView.delegate)
        view.removeFromSuperview()
    }

    func test_sheetRejectsMissingPresenterAndDestroyedController() async throws {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        sdk.checkoutPresentingViewControllerProvider = { nil }
        let instance = NativeCheckoutControllerInstance(checkout: try await makeCheckout(), emitEvent: { _ in })
        let controllerId = "controller-1"
        sdk.checkoutControllers[controllerId] = instance
        defer { sdk.checkoutControllers.removeValue(forKey: controllerId)?.destroy() }

        let confirmationRejected = expectation(description: "Confirmation without a presenter rejects")
        sdk.confirmCheckout(controllerId: controllerId, resolver: { _ in
            XCTFail("Invalid confirmation should reject")
            confirmationRejected.fulfill()
        }, rejecter: { code, message, error in
            XCTAssertEqual(code, "Failed")
            XCTAssertEqual(message, "Checkout requires a visible presenting view controller.")
            // Bridge precondition failures show customers a generic message.
            XCTAssertEqual(
                (error as NSError?)?.userInfo["localizedMessage"] as? String,
                checkoutUnexpectedErrorMessage()
            )
            confirmationRejected.fulfill()
        })
        await fulfillment(of: [confirmationRejected], timeout: 2)

        for destroyed in [false, true] {
            if destroyed { sdk.checkoutControllers.removeValue(forKey: controllerId)?.destroy() }
            let rejected = expectation(description: "Invalid presentation rejects")
            sdk.presentCheckoutPaymentElement(controllerId: controllerId, resolver: { _ in
                XCTFail("Invalid presentation should reject")
                rejected.fulfill()
            }, rejecter: { code, message, _ in
                XCTAssertEqual(code, "Failed")
                XCTAssertEqual(message, destroyed
                    ? "Checkout controller `\(controllerId)` does not exist."
                    : "Checkout requires a presenting view controller.")
                rejected.fulfill()
            })
            await fulfillment(of: [rejected], timeout: 2)
        }
    }

    func test_rejectionErrorAddsCustomerFacingMessage() {
        let nativeError = NSError(
            domain: "CheckoutTest",
            code: 7,
            userInfo: [NSLocalizedDescriptionKey: "This promotion code is invalid."]
        )
        let rejection = checkoutRejectionError(nativeError)
        XCTAssertEqual(rejection.domain, "CheckoutTest")
        XCTAssertEqual(rejection.code, 7)
        XCTAssertEqual(rejection.localizedDescription, "This promotion code is invalid.")
        XCTAssertEqual(rejection.userInfo["localizedMessage"] as? String, "This promotion code is invalid.")

        // Bridge errors describe integration problems, so customers see a generic message.
        XCTAssertEqual(
            checkoutRejectionError(CheckoutBridgeError.destroyed).userInfo["localizedMessage"] as? String,
            checkoutUnexpectedErrorMessage()
        )

        // Native Checkout errors show customers a generic message, and explain what went wrong in the
        // diagnostic message.
        let checkoutError = CheckoutError.timedOut
        XCTAssertEqual(
            checkoutRejectionError(checkoutError).userInfo["localizedMessage"] as? String,
            checkoutUnexpectedErrorMessage()
        )
        XCTAssertEqual(
            checkoutDebugDescription(for: checkoutError),
            "Timed out waiting for a Checkout operation to complete."
        )
        // ...while errors whose localized description describes the failure, such as API errors, use it
        // as the diagnostic message instead.
        XCTAssertNil(checkoutDebugDescription(for: CheckoutError.apiError(message: "This promotion code is invalid.")))
        XCTAssertNil(checkoutDebugDescription(for: nativeError))
    }

    func test_confirmationRejectsConcurrentAttemptsAndCancelsIfDestroyedBeforeStarting() async throws {
        let checkout = try await makeCheckout()
        var statuses: [String] = []
        let instance = NativeCheckoutControllerInstance(checkout: checkout) { event in
            statuses.append(event["status"] as! String)
        }
        instance.start(controllerId: "confirming")
        let presenter = UIViewController()
        let finished = expectation(description: "Confirmation finished")
        var result: CheckoutElementsController.ConfirmResult?

        try instance.confirm(from: presenter) {
            result = $0
            finished.fulfill()
        }
        XCTAssertEqual(statuses.last, "confirming")
        XCTAssertThrowsError(try instance.confirm(from: presenter) { _ in
            XCTFail("A second confirmation must not start.")
        })
        instance.destroy()
        await fulfillment(of: [finished], timeout: 2)

        guard case .canceled = result else {
            return XCTFail("Expected .canceled, got \(String(describing: result)).")
        }
        XCTAssertEqual(statuses, ["ready", "confirming"])
        XCTAssertThrowsError(try instance.confirm(from: presenter) { _ in
            XCTFail("A destroyed controller must not confirm.")
        })
    }

    func test_expressCheckoutResultPublishesCurrentSessionBeforeResultAndStopsAfterDestroy() async throws {
        let checkout = try await makeCheckout()
        var emitted: [(kind: String, event: [String: Any])] = []
        let instance = NativeCheckoutControllerInstance(
            checkout: checkout,
            emitExpressCheckoutResult: { emitted.append(("result", $0)) },
            emitEvent: { emitted.append(("update", $0)) }
        )
        instance.start(controllerId: "express-result")
        checkout.dangerouslySetSessionDirectly(try CheckoutTestFixtures.session(status: "expired"))
        emitted.removeAll()

        instance.handleExpressCheckoutResult(.canceled)

        XCTAssertEqual(emitted.map(\.kind), ["update", "result"])
        let update = try XCTUnwrap(emitted.first?.event)
        let session = try XCTUnwrap(update["session"] as? [String: Any])
        XCTAssertEqual(session["status"] as? NSDictionary, ["type": "expired"])
        XCTAssertEqual(update["status"] as? String, "ready")
        let result = try XCTUnwrap(emitted.last?.event)
        XCTAssertEqual(result["controllerId"] as? String, "express-result")
        XCTAssertEqual((result["result"] as? [String: Any])?["status"] as? String, "canceled")

        instance.destroy()
        emitted.removeAll()
        instance.handleExpressCheckoutResult(.canceled)
        XCTAssertTrue(emitted.isEmpty)
    }

    func test_expressCheckoutViewMeasuresAndDetaches() async throws {
        let checkout = try await makeCheckout(expressCheckout: true)
        let element = checkout.getExpressCheckoutElement()
        let instance = NativeCheckoutControllerInstance(checkout: checkout, expressCheckoutElement: element, emitEvent: { _ in })
        let sdk = StripeReactNativePayments.StripeSdkImpl.shared
        let controllerId = "express-view"
        sdk.checkoutControllers[controllerId] = instance
        defer { sdk.checkoutControllers.removeValue(forKey: controllerId)?.destroy() }
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 320, height: 640))
        let view = CheckoutExpressCheckoutElementContainerView(frame: CGRect(x: 0, y: 0, width: 320, height: 1))
        var heights: [CGFloat] = []
        var heightUpdate: XCTestExpectation?
        view.controllerId = controllerId
        view.onHeightChanged = { event in
            heights.append(event?["height"] as? CGFloat ?? -1)
            heightUpdate?.fulfill()
            heightUpdate = nil
        }
        window.addSubview(view)
        view.layoutIfNeeded()
        XCTAssertTrue(element.uiView.superview === view)
        XCTAssertEqual(heights.last, 0)

        var configuration = CheckoutElementsController.Configuration(clientSecret: "cs_test_secret", returnURL: "example://checkout")
        configuration.expressCheckoutElement = .init(completion: { _ in })
        let updated = expectation(description: "Session height updated")
        heightUpdate = updated
        checkout.dangerouslySetSessionDirectly(try CheckoutTestFixtures.session(
            configuration: configuration, paymentMethods: ["card", "link"]
        ))
        await fulfillment(of: [updated], timeout: 2)
        XCTAssertEqual(heights.last, 44)
        let count = heights.count
        view.setNeedsLayout()
        view.layoutIfNeeded()
        XCTAssertEqual(heights.count, count)
        view.frame.size.width = 200
        view.layoutIfNeeded()
        XCTAssertEqual(element.uiView.bounds.width, 200)
        XCTAssertEqual(heights.last, 44)

        let collapsed = expectation(description: "Unavailable wallets collapse the element")
        heightUpdate = collapsed
        checkout.dangerouslySetSessionDirectly(try CheckoutTestFixtures.session())
        await fulfillment(of: [collapsed], timeout: 2)
        XCTAssertEqual(heights.last, 0)

        view.removeFromSuperview()
        XCTAssertNil(element.uiView.superview)
        window.addSubview(view)
        view.layoutIfNeeded()
        XCTAssertTrue(element.uiView.superview === view)
        XCTAssertEqual(heights.last, 0)
        instance.destroy()
        XCTAssertNil(element.uiView.superview)
        XCTAssertTrue(view.subviews.isEmpty)
        view.controllerId = nil
    }

    func test_destroyDetachesMountedElementBeforeResumingServerUpdates() async throws {
        let checkout = try await makeCheckout()
        let paymentElement = checkout.getPaymentElement()
        let instance = NativeCheckoutControllerInstance(
            checkout: checkout,
            paymentElement: paymentElement,
            emitEvent: { _ in }
        )
        instance.start(controllerId: "mounted-destroy")
        let element = paymentElement.uiView
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 320, height: 200))
        let delegate = PaymentElementHeightDelegate()
        element.delegate = delegate
        window.addSubview(element)
        XCTAssertNotNil(element.superview)
        XCTAssertTrue(element.delegate === delegate)

        let pending = expectation(description: "Server update is waiting")
        let resumed = expectation(description: "Server update resumed after detach")
        let task = Task { @MainActor in
            do {
                try await instance.runServerUpdate(operationId: "mounted-destroy-update") {
                    pending.fulfill()
                }
                XCTFail("A destroyed controller should cancel the server update")
            } catch is CancellationError {
                XCTAssertNil(element.delegate)
                XCTAssertNil(element.superview)
                resumed.fulfill()
            } catch {
                XCTFail("Expected CancellationError, got \(error)")
                resumed.fulfill()
            }
        }

        await fulfillment(of: [pending], timeout: 2)
        instance.destroy()
        await fulfillment(of: [resumed], timeout: 2)
        _ = task
        window.isHidden = true
    }

    private func makeCheckout(expressCheckout: Bool = false, paymentElement: Bool = true) async throws -> CheckoutElementsController {
        let sessionConfiguration = URLSessionConfiguration.ephemeral
        sessionConfiguration.protocolClasses = [CheckoutFixtureURLProtocol.self]
        let apiClient = STPAPIClient(publishableKey: "pk_test_123")
        apiClient.apiURL = URL(string: "https://checkout.test")!
        apiClient.urlSession = URLSession(configuration: sessionConfiguration)
        var configuration = CheckoutElementsController.Configuration(
            clientSecret: "cs_test_secret_123",
            returnURL: "https://example.com/checkout"
        )
        configuration.apiClient = apiClient
        if paymentElement { configuration.paymentElement = .init() }
        if expressCheckout { configuration.expressCheckoutElement = .init(completion: { _ in }) }
        return try await CheckoutElementsController(configuration: configuration)
    }

    func test_destroyWithoutPaymentElementIsSafe() async throws {
        let checkout = try await makeCheckout(expressCheckout: true, paymentElement: false)
        let instance = NativeCheckoutControllerInstance(
            checkout: checkout,
            paymentElement: nil,
            emitEvent: { _ in }
        )
        var destructions = 0
        let observation = instance.observeDestruction { destructions += 1 }

        instance.destroy()
        instance.destroy()

        XCTAssertEqual(destructions, 1)
        observation.cancel()
    }

    func test_createCheckoutWithEmptyCallClientKeyResolvesFailed() async {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let finished = expectation(description: "createCheckout returned")
        var resolved: NSDictionary?
        sdk.createCheckout(
            params: [
                "clientSecret": "cs_test_secret_123",
                "returnURL": "https://example.com/checkout",
            ],
            controllerId: "empty-client-key",
            client: ["publishableKey": ""],
            resolver: { result in
                resolved = result as? NSDictionary
                finished.fulfill()
            },
            rejecter: { _, _, _ in
                finished.fulfill()
            }
        )
        await fulfillment(of: [finished], timeout: 5)
        XCTAssertEqual((resolved?["error"] as? NSDictionary)?["message"] as? String, "You must provide publishableKey")
        XCTAssertNil(sdk.checkoutControllers["empty-client-key"])
    }

    func test_createCheckoutWithCallClientUsesThatClientsKey() async throws {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let restoreShared = installCheckoutFixtureAPIClient()
        defer { restoreShared() }
        let callClient = CallAPIClients.client(
            publishableKey: "pk_test_checkout_call",
            stripeAccountId: "acct_checkout_call"
        )
        let previousURL = callClient.apiURL
        let previousSession = callClient.urlSession
        callClient.apiURL = URL(string: "https://checkout.test")!
        callClient.urlSession = STPAPIClient.shared.urlSession
        defer {
            callClient.apiURL = previousURL
            callClient.urlSession = previousSession
        }

        let created = expectation(description: "createCheckout returned")
        sdk.createCheckout(
            params: [
                "clientSecret": "cs_test_secret_123",
                "returnURL": "https://example.com/checkout",
                "paymentElement": [:],
            ],
            controllerId: "call-client",
            client: [
                "publishableKey": "pk_test_checkout_call",
                "stripeAccountId": "acct_checkout_call",
                "merchantIdentifier": "merchant.com.call",
            ],
            resolver: { _ in created.fulfill() },
            rejecter: { _, message, _ in
                XCTFail("createCheckout rejected: \(message ?? "")")
                created.fulfill()
            }
        )
        await fulfillment(of: [created], timeout: 10)
        XCTAssertNotNil(sdk.checkoutControllers["call-client"])
        let request = CheckoutFixtureURLProtocol.lastRequest
        let authorization = request?.value(forHTTPHeaderField: "Authorization") ?? ""
        XCTAssertTrue(authorization.contains("pk_test_checkout_call"), authorization)
        XCTAssertEqual(request?.value(forHTTPHeaderField: "Stripe-Account"), "acct_checkout_call")
        XCTAssertEqual(
            sdk.checkoutControllers["call-client"]?.checkout.configuration.applePayMerchantId,
            "merchant.com.call"
        )
        sdk.checkoutControllers.removeValue(forKey: "call-client")?.destroy()
    }

    func test_createCheckoutSucceedsWhileConfirmIsRunningAndAfterDestroyDuringConfirm() async throws {
        let sdk = StripeReactNativePayments.StripeSdkImpl.shared
        sdk.invalidateCheckoutControllers()
        let restoreAPIClient = installCheckoutFixtureAPIClient()
        defer { restoreAPIClient() }

        let firstCheckout = try await makeCheckout()
        var firstConfirmCount = 0
        var firstStatus = ""
        let first = NativeCheckoutControllerInstance(checkout: firstCheckout) { event in
            firstStatus = event["status"] as? String ?? ""
        }
        first.start(controllerId: "live-confirm")
        sdk.checkoutControllers["live-confirm"] = first
        let firstFinished = expectation(description: "First confirm finished")
        try first.confirm(from: UIViewController()) { _ in
            firstConfirmCount += 1
            firstFinished.fulfill()
        }
        XCTAssertEqual(firstStatus, "confirming")
        XCTAssertEqual(firstConfirmCount, 0)

        try await createCheckoutOnce(sdk: sdk, controllerId: "during-live-confirm")
        await fulfillment(of: [firstFinished], timeout: 10)
        XCTAssertEqual(firstConfirmCount, 1)
        sdk.checkoutControllers.removeValue(forKey: "live-confirm")?.destroy()
        sdk.checkoutControllers.removeValue(forKey: "during-live-confirm")?.destroy()

        let secondCheckout = try await makeCheckout()
        var secondConfirmCount = 0
        var secondStatus = ""
        let second = NativeCheckoutControllerInstance(checkout: secondCheckout) { event in
            secondStatus = event["status"] as? String ?? ""
        }
        second.start(controllerId: "destroyed-confirm")
        sdk.checkoutControllers["destroyed-confirm"] = second
        let secondFinished = expectation(description: "Destroyed confirm finished")
        try second.confirm(from: UIViewController()) { _ in
            secondConfirmCount += 1
            secondFinished.fulfill()
        }
        XCTAssertEqual(secondStatus, "confirming")
        XCTAssertEqual(secondConfirmCount, 0)

        let destroyed = expectation(description: "destroyCheckout resolved")
        sdk.destroyCheckout(
            controllerId: "destroyed-confirm",
            resolver: { _ in destroyed.fulfill() },
            rejecter: { _, message, _ in
                XCTFail("destroyCheckout rejected: \(message ?? "")")
                destroyed.fulfill()
            }
        )
        await fulfillment(of: [destroyed], timeout: 2)

        try await createCheckoutOnce(sdk: sdk, controllerId: "after-destroyed-confirm")
        await fulfillment(of: [secondFinished], timeout: 10)
        XCTAssertEqual(secondConfirmCount, 1)
        sdk.checkoutControllers.removeValue(forKey: "after-destroyed-confirm")?.destroy()
    }

    private func createCheckoutOnce(sdk: StripeReactNativePayments.StripeSdkImpl, controllerId: String) async throws {
        var outcomes = 0
        let created = expectation(description: "createCheckout \(controllerId) returned")
        sdk.createCheckout(
            params: [
                "clientSecret": "cs_test_secret_123",
                "returnURL": "https://example.com/checkout",
                "paymentElement": [:],
            ],
            controllerId: controllerId,
            client: nil,
            resolver: { _ in
                outcomes += 1
                created.fulfill()
            },
            rejecter: { _, message, _ in
                outcomes += 1
                XCTFail("createCheckout rejected: \(message ?? "")")
                created.fulfill()
            }
        )
        await fulfillment(of: [created], timeout: 10)
        XCTAssertEqual(outcomes, 1)
        XCTAssertNotNil(sdk.checkoutControllers[controllerId])
    }

    private func installCheckoutFixtureAPIClient() -> () -> Void {
        let apiClient = STPAPIClient.shared
        let previousKey = apiClient.publishableKey
        let previousURL = apiClient.apiURL
        let previousSession = apiClient.urlSession
        let sessionConfiguration = URLSessionConfiguration.ephemeral
        sessionConfiguration.protocolClasses = [CheckoutFixtureURLProtocol.self]
        apiClient.publishableKey = "pk_test_123"
        apiClient.apiURL = URL(string: "https://checkout.test")!
        apiClient.urlSession = URLSession(configuration: sessionConfiguration)
        return {
            apiClient.publishableKey = previousKey
            apiClient.apiURL = previousURL
            apiClient.urlSession = previousSession
        }
    }
}

private final class PaymentElementHeightDelegate: PaymentElementViewDelegate {
    func paymentElementViewDidUpdateHeight(paymentElementView: PaymentElementUIView) {}
}

private final class CheckoutFixtureURLProtocol: URLProtocol {
    static var lastRequest: URLRequest?

    override static func canInit(with request: URLRequest) -> Bool {
        request.url?.host == "checkout.test"
    }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.lastRequest = request
        do {
            let path = request.url?.path ?? ""
            let payload: [String: Any]
            if path.hasSuffix("/poll") {
                payload = [
                    "id": "cs_test",
                    "confirmation_status": "succeeded",
                    "status": "complete",
                    "payment_status": "paid",
                ]
            } else if path.hasSuffix("/confirm") {
                var confirmed = CheckoutTestFixtures.response(status: "complete", paymentStatus: "paid")
                confirmed["confirmation_status"] = "succeeded"
                payload = confirmed
            } else {
                payload = CheckoutTestFixtures.response()
            }
            let data = try JSONSerialization.data(withJSONObject: payload)
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}
