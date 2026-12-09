import Foundation
@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripeCore
@testable @_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class NativeCheckoutControllerInstanceTests: XCTestCase {
    override func tearDown() async throws {
        try await super.tearDown()
        CheckoutFixtureURLProtocol.includeAdaptivePricing = false
        StripeSdkImpl.shared.invalidateCheckoutControllers()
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
        let sdk = StripeSdkImpl.shared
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
        let sdk = StripeSdkImpl.shared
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

    func test_destroyCheckoutReleasesTheControllerAndRejectsAMissingOne() async throws {
        let sdk = StripeSdkImpl()
        let controllerId = "release-checkout"
        let instance = NativeCheckoutControllerInstance(
            checkout: try await makeCheckout(),
            emitEvent: { _ in }
        )
        sdk.checkoutControllers[controllerId] = instance

        let released = expectation(description: "destroyCheckout releases the controller")
        sdk.destroyCheckout(
            controllerId: controllerId,
            resolver: { _ in released.fulfill() },
            rejecter: { _, message, _ in
                XCTFail("Existing controller should be released, got \(message ?? "")")
                released.fulfill()
            }
        )
        await fulfillment(of: [released], timeout: 2)
        XCTAssertNil(sdk.checkoutControllers[controllerId])

        let missing = expectation(description: "destroyCheckout rejects a missing controller")
        sdk.destroyCheckout(
            controllerId: controllerId,
            resolver: { _ in
                XCTFail("Missing controller should reject")
                missing.fulfill()
            },
            rejecter: { code, message, _ in
                XCTAssertEqual(code, "Failed")
                XCTAssertEqual(message, "Checkout controller `\(controllerId)` does not exist.")
                missing.fulfill()
            }
        )
        await fulfillment(of: [missing], timeout: 2)
    }

    func test_inlineViewReleasesReplacedAndDestroyedControllers() async throws {
        let sdk = StripeSdkImpl.shared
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
        view.controllerId = nil
        sdk.checkoutControllers.removeValue(forKey: secondId)?.destroy()
        XCTAssertTrue(view.subviews.isEmpty)
        XCTAssertNil(secondElement.uiView.delegate)
        view.removeFromSuperview()
    }

    func test_sheetRejectsMissingPresenterAndDestroyedController() async throws {
        let sdk = StripeSdkImpl()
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
        XCTAssertNil(checkoutDebugDescription(for: CheckoutError.apiError(message: "This promotion code is invalid.")))
        XCTAssertNil(checkoutDebugDescription(for: nativeError))

        struct GenericMessageWithoutDebugDescription: LocalizedError {
            var errorDescription: String? { checkoutUnexpectedErrorMessage() }
        }
        XCTAssertNil(checkoutDebugDescription(for: GenericMessageWithoutDebugDescription()))
    }

    func test_checkoutRejectSitesPreferDebugDescription_createCheckout() throws {
        XCTAssertEqual(
            checkoutRejectMessage(for: CheckoutError.timedOut),
            "Timed out waiting for a Checkout operation to complete."
        )
        XCTAssertEqual(
            checkoutRejectMessage(for: CheckoutError.apiError(message: "This promotion code is invalid.")),
            "This promotion code is invalid."
        )

        try BridgeRunners.withFailingStripeAPI {
            let sdk = StripeSdkImpl()
            let generic = BridgeRunners.Resolution()
            sdk.createCheckout(
                params: ["clientSecret": "", "returnURL": "https://example.com/checkout"],
                controllerId: "reject-create-generic",
                client: nil,
                resolver: generic.resolve,
                rejecter: generic.reject
            )
            let genericRejected = try XCTUnwrap(generic.wait().result as? [String: Any])
            let genericPayload = try XCTUnwrap(genericRejected["rejected"] as? [String: Any])
            XCTAssertEqual(genericPayload["code"] as? String, "Failed")
            XCTAssertEqual(
                genericPayload["message"] as? String,
                checkoutRejectMessage(for: CheckoutError.invalidClientSecret)
            )

            let api = BridgeRunners.Resolution()
            sdk.createCheckout(
                params: ["clientSecret": "cs_test_secret", "returnURL": "https://example.com/checkout"],
                controllerId: "reject-create-api",
                client: nil,
                resolver: api.resolve,
                rejecter: api.reject
            )
            let apiRejected = try XCTUnwrap(api.wait().result as? [String: Any])
            let apiPayload = try XCTUnwrap(apiRejected["rejected"] as? [String: Any])
            XCTAssertEqual(apiPayload["code"] as? String, "Failed")
            XCTAssertEqual(apiPayload["message"] as? String, "Bridge contract stub")
        }

    }

    func test_checkoutRejectSitesPreferDebugDescription_confirmAndMutation() async throws {
        let sdk = StripeSdkImpl()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = UIViewController()
        window.makeKeyAndVisible()
        defer { window.isHidden = true }
        sdk.checkoutPresentingViewControllerProvider = { window.rootViewController }

        let confirmId = "reject-confirm"
        // confirm() retains the controller until native confirm returns. The next
        // CheckoutElementsController must be created only after that retain is gone
        // and this checkout has deinited, or the shared session transitions to
        // failed(deinit) while its phase is still idle.
        do {
            let confirmInstance = NativeCheckoutControllerInstance(
                checkout: try await makeCheckout(),
                emitEvent: { _ in }
            )
            sdk.checkoutControllers[confirmId] = confirmInstance
            defer { sdk.checkoutControllers.removeValue(forKey: confirmId)?.destroy() }
            let confirmFinished = expectation(description: "Initial confirm finished before the next checkout")
            try confirmInstance.confirm(from: window.rootViewController!) { _ in
                confirmFinished.fulfill()
            }

            let confirmRejected = expectation(description: "confirmCheckout rejects concurrent attempt")
            sdk.confirmCheckout(
                controllerId: confirmId,
                resolver: { _ in
                    XCTFail("Concurrent confirmCheckout should reject")
                    confirmRejected.fulfill()
                },
                rejecter: { code, message, _ in
                    XCTAssertEqual(code, "Failed")
                    XCTAssertEqual(
                        message,
                        checkoutRejectMessage(for: CheckoutBridgeError.confirmationInProgress)
                    )
                    confirmRejected.fulfill()
                }
            )
            await fulfillment(of: [confirmRejected, confirmFinished], timeout: 5)
            // fulfillment can resume inside the confirm task's completion. Yield so
            // that task can return and drop its retain before we wait on it.
            await Task.yield()
            sdk.checkoutControllers.removeValue(forKey: confirmId)?.destroy()
            await confirmInstance.waitUntilNativeConfirmationFinished()
        }
        await Task.yield()

        let apiErrorMessage = "This promotion code is invalid."
        CheckoutFixtureURLProtocol.stub = .promotionAPIError(message: apiErrorMessage)
        defer { CheckoutFixtureURLProtocol.stub = .success }
        let apiMutationId = "reject-mutation-api"
        do {
            let apiInstance = NativeCheckoutControllerInstance(
                checkout: try await makeCheckout(),
                emitEvent: { _ in }
            )
            sdk.checkoutControllers[apiMutationId] = apiInstance
            defer { sdk.checkoutControllers.removeValue(forKey: apiMutationId)?.destroy() }

            let apiRejected = expectation(description: "applyCheckoutPromotionCode rejects API error")
            sdk.applyCheckoutPromotionCode(
                controllerId: apiMutationId,
                promotionCode: "bad_promo",
                resolver: { _ in
                    XCTFail("Invalid promotion code should reject")
                    apiRejected.fulfill()
                },
                rejecter: { code, message, _ in
                    let expected = CheckoutError.apiError(message: apiErrorMessage)
                    XCTAssertEqual(code, checkoutErrorCode(for: expected))
                    XCTAssertEqual(message, checkoutRejectMessage(for: expected))
                    apiRejected.fulfill()
                }
            )
            await fulfillment(of: [apiRejected], timeout: 10)
            sdk.checkoutControllers.removeValue(forKey: apiMutationId)?.destroy()
            await apiInstance.waitUntilNativeConfirmationFinished()
        }
        await Task.yield()

        CheckoutFixtureURLProtocol.stub = .success
        CheckoutFixtureURLProtocol.allowedShippingCountries = ["US"]
        defer { CheckoutFixtureURLProtocol.allowedShippingCountries = nil }
        let genericMutationId = "reject-mutation-generic"
        sdk.checkoutControllers[genericMutationId] = NativeCheckoutControllerInstance(
            checkout: try await makeCheckout(),
            emitEvent: { _ in }
        )
        defer { sdk.checkoutControllers.removeValue(forKey: genericMutationId)?.destroy() }

        let genericRejected = expectation(description: "updateCheckoutShippingAddress rejects generic CheckoutError")
        sdk.updateCheckoutShippingAddress(
            controllerId: genericMutationId,
            params: ["address": ["country": "DE"]],
            resolver: { _ in
                XCTFail("Disallowed shipping country should reject")
                genericRejected.fulfill()
            },
            rejecter: { code, message, _ in
                let expected = CheckoutError.invalidShippingCountry(countryCode: "DE")
                XCTAssertEqual(code, checkoutErrorCode(for: expected))
                XCTAssertEqual(message, checkoutRejectMessage(for: expected))
                XCTAssertNotEqual(
                    message,
                    expected.localizedDescription,
                    "Reject message must use debug description, not only localizedDescription"
                )
                genericRejected.fulfill()
            }
        )
        await fulfillment(of: [genericRejected], timeout: 10)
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
        let sdk = StripeSdkImpl.shared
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
        let instance = NativeCheckoutControllerInstance(checkout: checkout, emitEvent: { _ in })
        instance.start(controllerId: "mounted-destroy")
        let element = checkout.getPaymentElement().uiView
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
                // Runs when the continuation resumes, so detach must already have happened.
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

    func test_currencySelectorViewAttachesLaysOutAndDetaches() async throws {
        CheckoutFixtureURLProtocol.includeAdaptivePricing = true
        defer { CheckoutFixtureURLProtocol.includeAdaptivePricing = false }
        let previousProtocols = URLSessionConfiguration.default.protocolClasses
        URLSessionConfiguration.default.protocolClasses = [FlagImageURLProtocol.self] + (previousProtocols ?? [])
        defer { URLSessionConfiguration.default.protocolClasses = previousProtocols }

        let checkout = try await makeCheckout(currencySelector: true)
        let element = try XCTUnwrap(checkout.getCurrencySelectorElement())
        let instance = NativeCheckoutControllerInstance(
            checkout: checkout,
            currencySelectorElement: element,
            emitEvent: { _ in }
        )
        let sdk = StripeSdkImpl.shared
        let controllerId = "currency-selector-view"
        sdk.checkoutControllers[controllerId] = instance
        defer { sdk.checkoutControllers.removeValue(forKey: controllerId)?.destroy() }

        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 320, height: 640))
        let view = CheckoutCurrencySelectorElementContainerView(frame: CGRect(x: 0, y: 0, width: 320, height: 80))
        var heights: [CGFloat] = []
        view.onHeightChanged = { event in
            heights.append(event?["height"] as? CGFloat ?? -1)
        }
        view.controllerId = controllerId
        window.addSubview(view)
        view.layoutIfNeeded()

        XCTAssertTrue(element.uiView.superview === view)
        let collapsed = try XCTUnwrap(heights.last)
        XCTAssertGreaterThan(collapsed, 0)
        XCTAssertEqual(collapsed, fittedCurrencyHeight(element.uiView, width: view.bounds.width))

        let selector = try XCTUnwrap(twoOptionSelector(in: element.uiView))
        UIView.performWithoutAnimation {
            selector.expandableDetailView.toggleExpansion()
        }
        view.layoutIfNeeded()
        let expanded = try XCTUnwrap(heights.last)
        XCTAssertGreaterThan(expanded, collapsed)
        XCTAssertEqual(expanded, fittedCurrencyHeight(element.uiView, width: view.bounds.width))

        view.removeFromSuperview()
        XCTAssertNil(element.uiView.superview)
        XCTAssertTrue(view.subviews.isEmpty)

        window.addSubview(view)
        view.layoutIfNeeded()
        XCTAssertTrue(element.uiView.superview === view)
        view.detach()
        XCTAssertNil(element.uiView.superview)
        view.removeFromSuperview()
        window.isHidden = true
    }

    private func fittedCurrencyHeight(_ view: UIView, width: CGFloat) -> CGFloat {
        ceil(view.systemLayoutSizeFitting(
            CGSize(width: width, height: UIView.layoutFittingCompressedSize.height),
            withHorizontalFittingPriority: .required,
            verticalFittingPriority: .fittingSizeLevel
        ).height)
    }

    private func twoOptionSelector(in view: UIView) -> TwoOptionSelectorView? {
        if let selector = view as? TwoOptionSelectorView {
            return selector
        }
        for subview in view.subviews {
            if let found = twoOptionSelector(in: subview) {
                return found
            }
        }
        return nil
    }

    private func makeCheckout(expressCheckout: Bool = false, currencySelector: Bool = false) async throws -> CheckoutElementsController {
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
        configuration.paymentElement = .init()
        if expressCheckout { configuration.expressCheckoutElement = .init(completion: { _ in }) }
        if currencySelector { configuration.currencySelectorElement = .init() }
        return try await CheckoutElementsController(configuration: configuration)
    }
}

private final class PaymentElementHeightDelegate: PaymentElementViewDelegate {
    func paymentElementViewDidUpdateHeight(paymentElementView: PaymentElementUIView) {}
}

private final class CheckoutFixtureURLProtocol: URLProtocol {
    enum Stub {
        case success
        case promotionAPIError(message: String)
    }

    private static let lock = NSLock()
    private static var _stub: Stub = .success
    private static var _requestCount = 0
    private static var _allowedShippingCountries: [String]?
    private static var _includeAdaptivePricing = false

    static var stub: Stub {
        get { lock.withLock { _stub } }
        set { lock.withLock { (_stub, _requestCount) = (newValue, 0) } }
    }

    static var allowedShippingCountries: [String]? {
        get { lock.withLock { _allowedShippingCountries } }
        set { lock.withLock { _allowedShippingCountries = newValue } }
    }

    static var includeAdaptivePricing: Bool {
        get { lock.withLock { _includeAdaptivePricing } }
        set { lock.withLock { _includeAdaptivePricing = newValue } }
    }

    override static func canInit(with request: URLRequest) -> Bool {
        request.url?.host == "checkout.test"
    }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let snapshot = Self.lock.withLock { () -> (Stub, Int) in
            Self._requestCount += 1
            return (Self._stub, Self._requestCount)
        }
        let body: [String: Any]
        let status: Int
        if case .promotionAPIError(let message) = snapshot.0,
           snapshot.1 > 1,
           (request.httpMethod ?? "GET").uppercased() != "GET" {
            status = 400
            body = ["error": ["type": "invalid_request_error", "message": message]]
        } else {
            status = 200
            body = CheckoutTestFixtures.response(
                allowedShippingCountries: Self.allowedShippingCountries,
                includeAdaptivePricing: Self.includeAdaptivePricing
            )
        }
        let data = try! JSONSerialization.data(withJSONObject: body)
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

/// Currency selector creation prefetches flag images on the shared URL session.
/// Answer those hosts immediately so the unit run does not wait on the network.
private final class FlagImageURLProtocol: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool {
        let host = request.url?.host ?? ""
        return host == "img.stripecdn.com" || host == "b.stripecdn.com"
    }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let response = HTTPURLResponse(url: request.url!, statusCode: 404, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data())
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}
