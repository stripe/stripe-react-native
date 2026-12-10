import Combine
import Foundation
@_spi(ReactNativeSDK) import StripePaymentSheet
import UIKit

/// Owns a native Checkout controller and its session observation for the bridge.
@MainActor
final class NativeCheckoutControllerInstance {

    private enum Status: String {
        case ready
        case updating
        case confirming
    }

    let checkout: CheckoutElementsController
    let paymentElement: PaymentElement?
    let expressCheckoutElement: ExpressCheckoutElement?
    let currencySelectorElement: CurrencySelectorElement?
    let shippingAddressElement: ShippingAddressElement?
    private(set) lazy var session = CheckoutSessionSerializer.serialize(checkout.session)

    private let emitEvent: ([String: Any]) -> Void
    private let emitExpressCheckoutResult: ([String: Any]) -> Void
    private var observation: AnyCancellable?
    private var controllerId: String?
    private var destructionObservers: [UUID: () -> Void] = [:]
    private var isDestroyed = false
    private var isConfirming = false
    private var confirmationTask: Task<Void, Never>?
    private var serverUpdateContinuations: [String: CheckedContinuation<Void, Error>] = [:]

    init(
        checkout: CheckoutElementsController,
        paymentElement: PaymentElement? = nil,
        expressCheckoutElement: ExpressCheckoutElement? = nil,
        currencySelectorElement: CurrencySelectorElement? = nil,
        shippingAddressElement: ShippingAddressElement? = nil,
        emitExpressCheckoutResult: @escaping ([String: Any]) -> Void = { _ in },
        emitEvent: @escaping ([String: Any]) -> Void
    ) {
        self.checkout = checkout
        self.paymentElement = paymentElement
        self.expressCheckoutElement = expressCheckoutElement
        self.currencySelectorElement = currencySelectorElement
        self.shippingAddressElement = shippingAddressElement
        self.emitExpressCheckoutResult = emitExpressCheckoutResult
        self.emitEvent = emitEvent
    }

    /// Starts native snapshot observation for this bridge identifier.
    func start(controllerId: String) {
        precondition(self.controllerId == nil && !isDestroyed)
        self.controllerId = controllerId

        observation = checkout.$session
            .map(CheckoutSessionSerializer.serialize)
            .combineLatest(checkout.$isUpdating)
            .sink { [weak self] session, isUpdating in
                guard let self, !isDestroyed else { return }
                self.session = session
                emit(status: isConfirming ? .confirming : (isUpdating ? .updating : .ready))
            }
    }

    /// Adapts native confirmation to the lifetime of this bridge controller.
    func confirm(
        from presenter: UIViewController,
        completion: @escaping (CheckoutElementsController.ConfirmResult) -> Void
    ) throws {
        guard !isDestroyed else { throw CheckoutBridgeError.destroyed }
        guard !isConfirming else { throw CheckoutBridgeError.confirmationInProgress }
        isConfirming = true
        emit(status: .confirming)
        // Retains self so destruction can't drop the result. Callers that create
        // another checkout must await `waitUntilNativeConfirmationFinished()` after
        // `destroy()` so this task is not still moving the shared checkout session.
        confirmationTask = Task { @MainActor [self] in
            guard !isDestroyed else {
                isConfirming = false
                completion(.canceled)
                return
            }
            let result = await checkout.confirm(from: presenter)
            isConfirming = false
            publishCurrentState()
            completion(result)
        }
    }

    /// Returns after an in-flight native confirmation has left the checkout session.
    ///
    /// `destroy()` only detaches the bridge. The confirmation task keeps this
    /// controller alive until `checkout.confirm` returns, and creating another
    /// checkout during that window races the shared session into
    /// `failed(deinit)` while its phase is still `idle`.
    func waitUntilNativeConfirmationFinished() async {
        await confirmationTask?.value
    }

    /// Publishes the current native snapshot so JS sees it before an operation or wallet result.
    func publishCurrentState() {
        guard !isDestroyed else { return }
        session = CheckoutSessionSerializer.serialize(checkout.session)
        emit(status: isConfirming ? .confirming : (checkout.isUpdating ? .updating : .ready))
    }

    /// Publishes the current snapshot, then emits an Express Checkout result, unless destroyed.
    func handleExpressCheckoutResult(_ result: CheckoutElementsController.ConfirmResult) {
        guard !isDestroyed, let controllerId else { return }
        publishCurrentState()
        emitExpressCheckoutResult([
            "controllerId": controllerId,
            "result": CheckoutSessionSerializer.serialize(result),
        ])
    }

    func runServerUpdate(
        operationId: String,
        request: @escaping () -> Void
    ) async throws {
        do {
            try await checkout.runServerUpdate {
                try await withTaskCancellationHandler {
                    try Task.checkCancellation()
                    guard !self.isDestroyed, self.serverUpdateContinuations[operationId] == nil else {
                        throw CancellationError()
                    }
                    try await withCheckedThrowingContinuation { continuation in
                        self.serverUpdateContinuations[operationId] = continuation
                        request()
                    }
                } onCancel: {
                    Task { @MainActor [weak self] in
                        self?.completeServerUpdate(operationId: operationId, error: CancellationError())
                    }
                }
            }
        } catch {
            if isDestroyed { throw CancellationError() }
            throw error
        }
    }

    func completeServerUpdate(operationId: String, error: String?) {
        let callbackError = error.map {
            NSError(domain: "CheckoutServerUpdate", code: 0, userInfo: [NSLocalizedDescriptionKey: $0])
        }
        completeServerUpdate(operationId: operationId, error: callbackError)
    }

    /// Releases views when their controller is destroyed before they unmount.
    func observeDestruction(_ observer: @escaping () -> Void) -> AnyCancellable {
        guard !isDestroyed else {
            observer()
            return AnyCancellable {}
        }
        let id = UUID()
        destructionObservers[id] = observer
        return AnyCancellable { [weak self] in self?.destructionObservers.removeValue(forKey: id) }
    }

    func destroy() {
        guard !isDestroyed else { return }
        isDestroyed = true
        observation?.cancel()
        observation = nil
        let paymentElementView = checkout.getPaymentElement().uiView
        if paymentElementView.superview != nil {
            paymentElementView.delegate = nil
            paymentElementView.removeFromSuperview()
        }
        let observers = Array(destructionObservers.values)
        destructionObservers.removeAll()
        observers.forEach { $0() }
        let updates = serverUpdateContinuations
        serverUpdateContinuations.removeAll()
        updates.values.forEach { $0.resume(throwing: CancellationError()) }
        // The pinned iOS SDK has no explicit destruction API. Dropping this
        // instance releases its Checkout and Payment Element, but an in-flight
        // confirmation retains it until `waitUntilNativeConfirmationFinished()`.
    }

    private func completeServerUpdate(operationId: String, error: Error?) {
        guard let continuation = serverUpdateContinuations.removeValue(forKey: operationId) else { return }
        if let error {
            continuation.resume(throwing: error)
        } else {
            continuation.resume()
        }
    }

    private func emit(status: Status) {
        guard let controllerId else {
            return
        }
        emitEvent([
            "controllerId": controllerId,
            "status": status.rawValue,
            "session": session,
        ])
    }
}
