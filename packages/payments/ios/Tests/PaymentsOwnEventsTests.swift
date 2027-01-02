import Foundation
@_spi(ReactNativeSDK) import StripeCore
import StripePayments
@testable @_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class PaymentsOwnEventsTests: XCTestCase {
    func test_typedCustomerSheetQuestionsReachOnlyThePaymentsEmitter() async throws {
        try await assertCustomerSheetFetch(usesTypedEvents: true)
    }

    func test_oldCustomerSheetQuestionsReachOnlyTheOldEmitter() async throws {
        try await assertCustomerSheetFetch(usesTypedEvents: false)
    }

    func test_customerSheetRoutingFollowsTheLatestInitWhenPackagesAlternate() async throws {
        let sdk = StripeSdkImpl()
        let oldEmitter = RecordingOldEmitter()
        let typedEmitter = RecordingTypedEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter

        try initSheet(sdk, usesTypedEvents: true)
        try await askFetchPaymentMethods(sdk, typed: true, oldEmitter: oldEmitter, typedEmitter: typedEmitter)
        XCTAssertEqual(typedEmitter.events, ["onCustomerAdapterFetchPaymentMethodsCallback"])
        XCTAssertEqual(oldEmitter.events, [])

        try initSheet(sdk, usesTypedEvents: false)
        typedEmitter.events = []
        try await askFetchPaymentMethods(sdk, typed: false, oldEmitter: oldEmitter, typedEmitter: typedEmitter)
        XCTAssertEqual(oldEmitter.events, ["onCustomerAdapterFetchPaymentMethodsCallback"])
        XCTAssertEqual(typedEmitter.events, [])

        try initSheet(sdk, usesTypedEvents: true)
        oldEmitter.events = []
        typedEmitter.events = []
        try await askFetchPaymentMethods(sdk, typed: true, oldEmitter: oldEmitter, typedEmitter: typedEmitter)
        XCTAssertEqual(typedEmitter.events, ["onCustomerAdapterFetchPaymentMethodsCallback"])
        XCTAssertEqual(oldEmitter.events, [])
    }

    func test_eachCustomerSheetQuestionUsesTheChosenEmitter() async throws {
        for usesTypedEvents in [true, false] {
            let sdk = StripeSdkImpl()
            let oldEmitter = RecordingOldEmitter()
            let typedEmitter = RecordingTypedEmitter()
            sdk.emitter = oldEmitter
            sdk.paymentsTypedEmitter = typedEmitter
            try initSheet(
                sdk,
                usesTypedEvents: usesTypedEvents,
                adapterOverrides: [
                    "fetchPaymentMethods": true,
                    "attachPaymentMethod": true,
                    "detachPaymentMethod": true,
                    "setSelectedPaymentOption": true,
                    "fetchSelectedPaymentOption": true,
                    "setupIntentClientSecretForCustomerAttach": true,
                ]
            )
            let adapter = try XCTUnwrap(sdk.customerAdapter as? ReactNativeCustomerAdapter)
            try await assertQuestion(
                name: "onCustomerAdapterFetchPaymentMethodsCallback",
                usesTypedEvents: usesTypedEvents,
                sdk: sdk,
                oldEmitter: oldEmitter,
                typedEmitter: typedEmitter
            ) { _ = try await adapter.fetchPaymentMethods() }
            try await assertQuestion(
                name: "onCustomerAdapterAttachPaymentMethodCallback",
                usesTypedEvents: usesTypedEvents,
                sdk: sdk,
                oldEmitter: oldEmitter,
                typedEmitter: typedEmitter
            ) { _ = try await adapter.attachPaymentMethod("pm_1") }
            try await assertQuestion(
                name: "onCustomerAdapterDetachPaymentMethodCallback",
                usesTypedEvents: usesTypedEvents,
                sdk: sdk,
                oldEmitter: oldEmitter,
                typedEmitter: typedEmitter
            ) { try await adapter.detachPaymentMethod(paymentMethodId: "pm_1") }
            try await assertQuestion(
                name: "onCustomerAdapterSetSelectedPaymentOptionCallback",
                usesTypedEvents: usesTypedEvents,
                sdk: sdk,
                oldEmitter: oldEmitter,
                typedEmitter: typedEmitter
            ) { try await adapter.setSelectedPaymentOption(paymentOption: nil) }
            try await assertQuestion(
                name: "onCustomerAdapterFetchSelectedPaymentOptionCallback",
                usesTypedEvents: usesTypedEvents,
                sdk: sdk,
                oldEmitter: oldEmitter,
                typedEmitter: typedEmitter
            ) { _ = try await adapter.fetchSelectedPaymentOption() }
            try await assertQuestion(
                name: "onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback",
                usesTypedEvents: usesTypedEvents,
                sdk: sdk,
                oldEmitter: oldEmitter,
                typedEmitter: typedEmitter
            ) { _ = try await adapter.setupIntentClientSecretForCustomerAttach() }

            try initIntentSheet(sdk, usesTypedEvents: usesTypedEvents)
            try await assertIntentQuestion(
                name: "onCustomerSessionProviderSetupIntentClientSecret",
                usesTypedEvents: usesTypedEvents,
                sdk: sdk,
                oldEmitter: oldEmitter,
                typedEmitter: typedEmitter
            ) {
                let sheet = try XCTUnwrap(sdk.customerSheet)
                let configuration = try XCTUnwrap(sheet.customerSheetIntentConfiguration)
                _ = try await configuration.setupIntentClientSecretProvider()
            } resolve: { requestId in
                sdk.customerSheetRequests.resolve(requestId, [
                    "requestId": requestId,
                    "clientSecret": "seti_secret",
                ] as NSDictionary)
            }
            try await assertIntentQuestion(
                name: "onCustomerSessionProviderCustomerSessionClientSecret",
                usesTypedEvents: usesTypedEvents,
                sdk: sdk,
                oldEmitter: oldEmitter,
                typedEmitter: typedEmitter
            ) {
                let sheet = try XCTUnwrap(sdk.customerSheet)
                let provider = try XCTUnwrap(sheet.customerSessionClientSecretProvider)
                _ = try await provider()
            } resolve: { requestId in
                sdk.clientSecretProviderCustomerSessionClientSecretCallback(
                    customerSessionClientSecretDict: [
                        "requestId": requestId,
                        "customerId": "cus_test",
                        "clientSecret": "cuss_secret",
                    ],
                    resolver: { _ in },
                    rejecter: { _, _, _ in }
                )
            }
        }
    }

    func test_failedCustomerSheetInitKeepsThePreviousEmitter() async throws {
        let sdk = StripeSdkImpl()
        let oldEmitter = RecordingOldEmitter()
        let typedEmitter = RecordingTypedEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        try initSheet(sdk, usesTypedEvents: true)

        var failed = false
        sdk.initCustomerSheet(
            params: [
                "customerId": "cus_test",
                "customerEphemeralKeySecret": "ek_test",
                "intentConfiguration": [:],
            ],
            customerAdapterOverrides: [:],
            client: nil,
            usesTypedEvents: false,
            resolver: { value in
                failed = ((value as? NSDictionary)?["error"] as? NSDictionary) != nil
            },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(failed)
        XCTAssertEqual(sdk.customerSheetUsesTypedEvents, true)

        try await askFetchPaymentMethods(sdk, typed: true, oldEmitter: oldEmitter, typedEmitter: typedEmitter)
        XCTAssertEqual(typedEmitter.events, ["onCustomerAdapterFetchPaymentMethodsCallback"])
        XCTAssertEqual(oldEmitter.events, [])
    }

    func test_checkoutEventsUseTheChosenEmitter() async throws {
        let restore = installCheckoutFixtureAPIClient()
        defer { restore() }
        for usesTypedEvents in [true, false] {
            let sdk = StripeSdkImpl()
            let oldEmitter = RecordingOldEmitter()
            let typedEmitter = RecordingTypedEmitter()
            sdk.emitter = oldEmitter
            sdk.paymentsTypedEmitter = typedEmitter
            try await createCheckout(sdk, controllerId: "sheet-\(usesTypedEvents)", usesTypedEvents: usesTypedEvents)
            try await waitForEvent(
                usesTypedEvents ? typedEmitter : oldEmitter,
                name: "checkoutControllerDidUpdate"
            )
            XCTAssertTrue((usesTypedEvents ? typedEmitter.events : oldEmitter.events).contains("checkoutControllerDidUpdate"))
            XCTAssertFalse((usesTypedEvents ? oldEmitter.events : typedEmitter.events).contains("checkoutControllerDidUpdate"))

            oldEmitter.events = []
            typedEmitter.events = []
            let update = expectation(description: "server update")
            sdk.runCheckoutServerUpdate(
                controllerId: "sheet-\(usesTypedEvents)",
                operationId: "op-1",
                resolver: { _ in update.fulfill() },
                rejecter: { _, _, _ in update.fulfill() }
            )
            try await waitForEvent(
                usesTypedEvents ? typedEmitter : oldEmitter,
                name: "checkoutServerUpdateRequested"
            )
            // A later session snapshot can also emit checkoutControllerDidUpdate.
            // Nothing may reach the other side.
            XCTAssertTrue(
                (usesTypedEvents ? typedEmitter.events : oldEmitter.events)
                    .contains("checkoutServerUpdateRequested")
            )
            XCTAssertEqual(usesTypedEvents ? oldEmitter.events : typedEmitter.events, [])
            sdk.completeCheckoutServerUpdate(
                controllerId: "sheet-\(usesTypedEvents)",
                operationId: "op-1",
                error: nil,
                resolver: { _ in },
                rejecter: { _, _, _ in }
            )
            await fulfillment(of: [update], timeout: 5)

            oldEmitter.events = []
            typedEmitter.events = []
            let instance = try XCTUnwrap(sdk.checkoutControllers["sheet-\(usesTypedEvents)"])
            instance.handleExpressCheckoutResult(.canceled)
            XCTAssertTrue(
                (usesTypedEvents ? typedEmitter.events : oldEmitter.events)
                    .contains("checkoutExpressCheckoutDidComplete")
            )
            XCTAssertFalse(
                (usesTypedEvents ? oldEmitter.events : typedEmitter.events)
                    .contains("checkoutExpressCheckoutDidComplete")
            )
            sdk.destroyCheckout(
                controllerId: "sheet-\(usesTypedEvents)",
                resolver: { _ in },
                rejecter: { _, _, _ in }
            )
        }
    }

    func test_checkoutRoutingFollowsEachCreateWhenPackagesAlternate() async throws {
        let restore = installCheckoutFixtureAPIClient()
        defer { restore() }
        let sdk = StripeSdkImpl()
        let oldEmitter = RecordingOldEmitter()
        let typedEmitter = RecordingTypedEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter

        try await createCheckout(sdk, controllerId: "payments-1", usesTypedEvents: true)
        try await waitForEvent(typedEmitter, name: "checkoutControllerDidUpdate")
        XCTAssertTrue(typedEmitter.events.contains("checkoutControllerDidUpdate"))
        XCTAssertFalse(oldEmitter.events.contains("checkoutControllerDidUpdate"))

        oldEmitter.events = []
        typedEmitter.events = []
        try await createCheckout(sdk, controllerId: "old-1", usesTypedEvents: false)
        try await waitForEvent(oldEmitter, name: "checkoutControllerDidUpdate")
        XCTAssertTrue(oldEmitter.events.contains("checkoutControllerDidUpdate"))
        XCTAssertFalse(typedEmitter.events.contains("checkoutControllerDidUpdate"))
    }

    func test_rootCheckoutSendsSelectPaymentOptionOnTheOldEmitter() async throws {
        try await assertSelectPaymentOption(usesTypedEvents: false)
    }

    func test_paymentsCheckoutDoesNotSendSelectPaymentOption() async throws {
        try await assertSelectPaymentOption(usesTypedEvents: true)
    }

    private func assertCustomerSheetFetch(usesTypedEvents: Bool) async throws {
        let sdk = StripeSdkImpl()
        let oldEmitter = RecordingOldEmitter()
        let typedEmitter = RecordingTypedEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        try initSheet(sdk, usesTypedEvents: usesTypedEvents)
        try await askFetchPaymentMethods(
            sdk,
            typed: usesTypedEvents,
            oldEmitter: oldEmitter,
            typedEmitter: typedEmitter
        )
        XCTAssertEqual(
            usesTypedEvents ? typedEmitter.events : oldEmitter.events,
            ["onCustomerAdapterFetchPaymentMethodsCallback"]
        )
        XCTAssertEqual(usesTypedEvents ? oldEmitter.events : typedEmitter.events, [])
    }

    private func initSheet(
        _ sdk: StripeSdkImpl,
        usesTypedEvents: Bool,
        adapterOverrides: [String: Bool] = ["fetchPaymentMethods": true]
    ) throws {
        sdk.initCustomerSheet(
            params: [
                "customerId": "cus_test",
                "customerEphemeralKeySecret": "ek_test",
            ],
            customerAdapterOverrides: adapterOverrides as NSDictionary,
            client: nil,
            usesTypedEvents: usesTypedEvents,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.customerSheet)
        XCTAssertEqual(sdk.customerSheetUsesTypedEvents, usesTypedEvents)
    }

    private func initIntentSheet(_ sdk: StripeSdkImpl, usesTypedEvents: Bool) throws {
        sdk.initCustomerSheet(
            params: ["intentConfiguration": [:]],
            customerAdapterOverrides: [:],
            client: nil,
            usesTypedEvents: usesTypedEvents,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(sdk.customerSheetUsesTypedEvents, usesTypedEvents)
    }

    private func askFetchPaymentMethods(
        _ sdk: StripeSdkImpl,
        typed: Bool,
        oldEmitter: RecordingOldEmitter,
        typedEmitter: RecordingTypedEmitter
    ) async throws {
        let adapter = try XCTUnwrap(sdk.customerAdapter as? ReactNativeCustomerAdapter)
        let task = Task { try await adapter.fetchPaymentMethods() }
        let emitter: EventRecorder = typed ? typedEmitter : oldEmitter
        try await waitForEvent(
            emitter,
            name: "onCustomerAdapterFetchPaymentMethodsCallback"
        )
        let requestId = try XCTUnwrap(emitter.lastRequestId)
        sdk.customerSheetRequests.resolve(requestId, [
            "requestId": requestId,
            "paymentMethods": [],
        ] as NSDictionary)
        _ = try await task.value
    }

    private func assertQuestion(
        name: String,
        usesTypedEvents: Bool,
        sdk: StripeSdkImpl,
        oldEmitter: RecordingOldEmitter,
        typedEmitter: RecordingTypedEmitter,
        ask: @escaping () async throws -> Void
    ) async throws {
        oldEmitter.events = []
        typedEmitter.events = []
        let task = Task { try await ask() }
        let emitter: EventRecorder = usesTypedEvents ? typedEmitter : oldEmitter
        try await waitForEvent(emitter, name: name)
        XCTAssertEqual(usesTypedEvents ? typedEmitter.events : oldEmitter.events, [name])
        XCTAssertEqual(usesTypedEvents ? oldEmitter.events : typedEmitter.events, [])
        let requestId = try XCTUnwrap(emitter.lastRequestId)
        sdk.customerSheetRequests.resolve(requestId, successResponse(name, requestId: requestId) as NSDictionary)
        _ = try? await task.value
    }

    private func assertIntentQuestion(
        name: String,
        usesTypedEvents: Bool,
        sdk: StripeSdkImpl,
        oldEmitter: RecordingOldEmitter,
        typedEmitter: RecordingTypedEmitter,
        ask: @escaping () async throws -> Void,
        resolve: @escaping (String) -> Void
    ) async throws {
        oldEmitter.events = []
        typedEmitter.events = []
        let task = Task { try await ask() }
        let emitter: EventRecorder = usesTypedEvents ? typedEmitter : oldEmitter
        try await waitForEvent(emitter, name: name)
        XCTAssertEqual(usesTypedEvents ? typedEmitter.events : oldEmitter.events, [name])
        XCTAssertEqual(usesTypedEvents ? oldEmitter.events : typedEmitter.events, [])
        let requestId = try XCTUnwrap(emitter.lastRequestId)
        resolve(requestId)
        _ = try? await task.value
    }

    private func assertSelectPaymentOption(usesTypedEvents: Bool) async throws {
        let restore = installCheckoutFixtureAPIClient()
        defer { restore() }
        let sdk = StripeSdkImpl()
        let oldEmitter = RecordingOldEmitter()
        let typedEmitter = RecordingTypedEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        let controllerId = "select-\(usesTypedEvents)"
        try await createCheckout(
            sdk,
            controllerId: controllerId,
            usesTypedEvents: usesTypedEvents,
            paymentElement: ["rowSelectionBehavior": ["type": "immediateAction"]]
        )
        oldEmitter.events = []
        typedEmitter.events = []
        let instance = try XCTUnwrap(sdk.checkoutControllers[controllerId])
        let paymentElement = try XCTUnwrap(instance.paymentElement)
        if case .immediateAction(let callback) = paymentElement.embeddedPaymentElement.configuration.rowSelectionBehavior {
            callback()
        } else {
            XCTFail("Expected immediateAction")
        }
        if usesTypedEvents {
            XCTAssertFalse(oldEmitter.events.contains("checkoutControllerDidSelectPaymentOption"))
            XCTAssertTrue(typedEmitter.events.contains("checkoutControllerDidSelectPaymentOption"))
        } else {
            XCTAssertTrue(oldEmitter.events.contains("checkoutControllerDidSelectPaymentOption"))
            XCTAssertFalse(typedEmitter.events.contains("checkoutControllerDidSelectPaymentOption"))
        }
        sdk.destroyCheckout(
            controllerId: controllerId,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
    }

    private func successResponse(_ name: String, requestId: String) -> [String: Any] {
        switch name {
        case "onCustomerAdapterFetchPaymentMethodsCallback":
            return ["requestId": requestId, "paymentMethods": []]
        case "onCustomerAdapterAttachPaymentMethodCallback",
             "onCustomerAdapterDetachPaymentMethodCallback":
            return [
                "requestId": requestId,
                "paymentMethod": [
                    "id": "pm_1",
                    "object": "payment_method",
                    "type": "card",
                    "created": 1,
                    "livemode": false,
                    "card": ["brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030],
                ],
            ]
        case "onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback":
            return ["requestId": requestId, "clientSecret": "seti_secret"]
        default:
            return ["requestId": requestId]
        }
    }

    private func createCheckout(
        _ sdk: StripeSdkImpl,
        controllerId: String,
        usesTypedEvents: Bool,
        paymentElement: [String: Any] = [:]
    ) async throws {
        let created = expectation(description: "create \(controllerId)")
        sdk.createCheckout(
            params: [
                "clientSecret": "cs_test_secret_123",
                "returnURL": "https://example.com/checkout",
                "paymentElement": paymentElement,
                "expressCheckoutElement": [:],
            ],
            controllerId: controllerId,
            client: nil,
            usesTypedEvents: usesTypedEvents,
            resolver: { _ in created.fulfill() },
            rejecter: { _, message, _ in
                XCTFail("createCheckout rejected: \(message ?? "")")
                created.fulfill()
            }
        )
        await fulfillment(of: [created], timeout: 10)
        XCTAssertNotNil(sdk.checkoutControllers[controllerId])
    }

    private func waitForEvent(_ emitter: EventRecorder, name: String) async throws {
        let deadline = Date().addingTimeInterval(2)
        while !emitter.events.contains(name) && Date() < deadline {
            try await Task.sleep(nanoseconds: 20_000_000)
        }
        XCTAssertTrue(emitter.events.contains(name), "missing \(name) in \(emitter.events)")
    }

    private func installCheckoutFixtureAPIClient() -> () -> Void {
        let apiClient = STPAPIClient.shared
        let previousKey = apiClient.publishableKey
        let previousURL = apiClient.apiURL
        let previousSession = apiClient.urlSession
        let sessionConfiguration = URLSessionConfiguration.ephemeral
        sessionConfiguration.protocolClasses = [PaymentsOwnEventsCheckoutURLProtocol.self]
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

private protocol EventRecorder: AnyObject {
    var events: [String] { get set }
    var lastRequestId: String? { get }
}

private final class RecordingOldEmitter: NSObject, StripeSdkEmitter, EventRecorder {
    var events: [String] = []
    var lastRequestId: String?
    private func record(_ name: String, _ value: [String: Any]) {
        events.append(name)
        lastRequestId = value["requestId"] as? String ?? lastRequestId
    }
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) { record("checkoutServerUpdateRequested", value) }
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback() {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) { record("onCustomerAdapterFetchPaymentMethodsCallback", value) }
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) { record("onCustomerAdapterAttachPaymentMethodCallback", value) }
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) { record("onCustomerAdapterDetachPaymentMethodCallback", value) }
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) { record("onCustomerAdapterSetSelectedPaymentOptionCallback", value) }
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) { record("onCustomerAdapterFetchSelectedPaymentOptionCallback", value) }
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) { record("onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback", value) }
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) { record("onCustomerSessionProviderSetupIntentClientSecret", value) }
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) { record("onCustomerSessionProviderCustomerSessionClientSecret", value) }
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementWillPresent(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) { record("checkoutControllerDidUpdate", value) }
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) { record("checkoutControllerDidSelectPaymentOption", value) }
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) { record("checkoutExpressCheckoutDidComplete", value) }
}

private final class RecordingTypedEmitter: NSObject, StripePaymentsTypedEmitter, EventRecorder {
    var events: [String] = []
    var lastRequestId: String?
    private func record(_ name: String, _ value: [String: Any]) {
        events.append(name)
        lastRequestId = value["requestId"] as? String ?? lastRequestId
    }
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementConfirmComplete(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) { record("checkoutControllerDidUpdate", value) }
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) { record("checkoutServerUpdateRequested", value) }
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) { record("checkoutExpressCheckoutDidComplete", value) }
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) { record("checkoutControllerDidSelectPaymentOption", value) }
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) { record("onCustomerAdapterFetchPaymentMethodsCallback", value) }
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) { record("onCustomerAdapterAttachPaymentMethodCallback", value) }
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) { record("onCustomerAdapterDetachPaymentMethodCallback", value) }
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) { record("onCustomerAdapterSetSelectedPaymentOptionCallback", value) }
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) { record("onCustomerAdapterFetchSelectedPaymentOptionCallback", value) }
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) { record("onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback", value) }
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) { record("onCustomerSessionProviderSetupIntentClientSecret", value) }
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) { record("onCustomerSessionProviderCustomerSessionClientSecret", value) }
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingContactSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingMethodSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayCouponCodeEntered(_ value: [String: Any]) {}
    func emitOnPlatformPayOrderTracking(_ value: [String: Any]) {}
}

private final class PaymentsOwnEventsCheckoutURLProtocol: URLProtocol {
    override static func canInit(with request: URLRequest) -> Bool {
        request.url?.host == "checkout.test"
    }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let payload = CheckoutTestFixtures.response()
        let data = try! JSONSerialization.data(withJSONObject: payload)
        let response = HTTPURLResponse(
            url: request.url!,
            statusCode: 200,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}
