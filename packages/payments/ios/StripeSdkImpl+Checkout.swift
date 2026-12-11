import Foundation
import React
@_spi(ReactNativeSDK) import StripePaymentSheet

extension StripeSdkImpl {

    @objc(clearCheckoutLocalCustomerData:rejecter:)
    public func clearCheckoutLocalCustomerData(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        CheckoutElementsController.clearLocalCustomerData()
        resolve(nil)
    }

    @objc(createCheckout:controllerId:client:resolver:rejecter:)
    public func createCheckout(
        params: NSDictionary,
        controllerId: String,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        DispatchQueue.main.async { [weak self] in
            guard let self else {
                reject("Failed", "Stripe SDK is unavailable.", checkoutRejectionError())
                return
            }

            pendingCheckoutCreations[controllerId] = Task { @MainActor [weak self] in
                guard let self else {
                    reject("Failed", "Stripe SDK is unavailable.", checkoutRejectionError())
                    return
                }
                defer { pendingCheckoutCreations.removeValue(forKey: controllerId) }
                do {
                    try Task.checkCancellation()
                    var configuration = try CheckoutConfigurationMapper.map(
                        params: params,
                        merchantIdentifier: merchantIdentifier(for: client),
                        didSelectPaymentOption: { [weak self] in
                            guard let self,
                                  checkoutControllers[controllerId] != nil else {
                                return
                            }
                            emitter?.emitCheckoutControllerDidSelectPaymentOption([
                                "controllerId": controllerId,
                            ])
                        },
                        expressCheckoutCompletion: { [weak self] result in
                            self?.checkoutControllers[controllerId]?.handleExpressCheckoutResult(result)
                        }
                    )
                    guard installedProcessSnapshot() != nil else {
                        let message = "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
                        reject("Failed", message, checkoutRejectionError())
                        return
                    }
                    configuration.apiClient = CallAPIClients.client(for: client)
                    let checkout = try await CheckoutElementsController(configuration: configuration)
                    try Task.checkCancellation()
                    let currencySelectorElement = configuration.currencySelectorElement == nil
                        ? nil
                        : checkout.getCurrencySelectorElement()
                    let instance = NativeCheckoutControllerInstance(
                        checkout: checkout,
                        paymentElement: configuration.paymentElement == nil
                            ? nil
                            : checkout.getPaymentElement(),
                        expressCheckoutElement: configuration.expressCheckoutElement == nil
                            ? nil
                            : checkout.getExpressCheckoutElement(),
                        currencySelectorElement: currencySelectorElement,
                        shippingAddressElement: configuration.shippingAddressElement == nil
                            ? nil
                            : checkout.getShippingAddressElement(),
                        emitExpressCheckoutResult: { [weak self] event in
                            self?.emitter?.emitCheckoutExpressCheckoutDidComplete(event)
                        },
                        emitEvent: { [weak self] update in
                            self?.emitter?.emitCheckoutControllerDidUpdate(update)
                        }
                    )
                    checkoutControllers[controllerId] = instance
                    instance.start(controllerId: controllerId)
                    resolve([
                        "session": instance.session,
                        "isCurrencySelectorAvailable": currencySelectorElement != nil,
                    ])
                } catch {
                    reject(
                        "Failed",
                        checkoutRejectMessage(for: error),
                        checkoutRejectionError(error)
                    )
                }
            }
        }
    }

    @objc(destroyCheckout:resolver:rejecter:)
    public func destroyCheckout(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        Task { @MainActor [weak self] in
            guard let self else {
                reject("Failed", "Stripe SDK is unavailable.", checkoutRejectionError())
                return
            }
            guard await self.releaseCheckoutController(controllerId) else {
                reject("Failed", "Checkout controller `\(controllerId)` does not exist.", checkoutRejectionError())
                return
            }
            resolve(nil)
        }
    }

    /// Removes the controller and returns only after its checkout session is idle.
    /// The instance is released before this returns, so a following create does not
    /// overlap native confirmation or `deinit`.
    @MainActor
    private func releaseCheckoutController(_ controllerId: String) async -> Bool {
        guard let instance = checkoutControllers.removeValue(forKey: controllerId) else {
            return false
        }
        instance.destroy()
        await instance.waitUntilNativeConfirmationFinished()
        return true
    }

    @objc(updateCheckoutEmail:email:resolver:rejecter:)
    public func updateCheckoutEmail(
        controllerId: String,
        email: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        performCheckoutMutation(controllerId: controllerId, resolver: resolve, rejecter: reject) { instance in
            try await instance.checkout.updateEmail(email)
        }
    }

    @objc(updateCheckoutShippingAddress:params:resolver:rejecter:)
    public func updateCheckoutShippingAddress(
        controllerId: String,
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        performCheckoutMutation(controllerId: controllerId, resolver: resolve, rejecter: reject) { instance in
            let name = params["name"] as? String
            let address = CheckoutConfigurationMapper.mapAddress(params["address"] as? NSDictionary)
            try await instance.checkout.updateShippingAddress(name: name, address: address)
        }
    }

    @objc(applyCheckoutPromotionCode:promotionCode:resolver:rejecter:)
    public func applyCheckoutPromotionCode(
        controllerId: String,
        promotionCode: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        performCheckoutMutation(controllerId: controllerId, resolver: resolve, rejecter: reject) { instance in
            try await instance.checkout.applyPromotionCode(promotionCode)
        }
    }

    @objc(removeCheckoutPromotionCode:resolver:rejecter:)
    public func removeCheckoutPromotionCode(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        performCheckoutMutation(controllerId: controllerId, resolver: resolve, rejecter: reject) { instance in
            try await instance.checkout.removePromotionCode()
        }
    }

    @objc(clearCheckoutPaymentOption:resolver:rejecter:)
    public func clearCheckoutPaymentOption(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        performCheckoutMutation(controllerId: controllerId, resolver: resolve, rejecter: reject) { instance in
            try await instance.checkout.clearPaymentOption()
        }
    }

    @objc(confirmCheckout:resolver:rejecter:)
    public func confirmCheckout(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        Task { @MainActor [weak self] in
            guard let self, let instance = checkoutControllers[controllerId] else {
                reject("Failed", "Checkout controller `\(controllerId)` does not exist.", checkoutRejectionError())
                return
            }
            guard let presenter = checkoutPresentingViewControllerProvider(),
                  presenter.viewIfLoaded?.window != nil, !presenter.isBeingDismissed else {
                reject("Failed", "Checkout requires a visible presenting view controller.", checkoutRejectionError())
                return
            }
            do {
                try instance.confirm(from: presenter) { result in
                    resolve(CheckoutSessionSerializer.serialize(result))
                }
            } catch {
                reject(
                    checkoutErrorCode(for: error),
                    checkoutRejectMessage(for: error),
                    checkoutRejectionError(error)
                )
            }
        }
    }

    @objc(presentCheckoutPaymentElement:resolver:rejecter:)
    public func presentCheckoutPaymentElement(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        Task { @MainActor [weak self] in
            guard let self,
                  let instance = checkoutControllers[controllerId] else {
                reject("Failed", "Checkout controller `\(controllerId)` does not exist.", checkoutRejectionError())
                return
            }
            guard let presenter = checkoutPresentingViewControllerProvider() else {
                reject("Failed", "Checkout requires a presenting view controller.", checkoutRejectionError())
                return
            }
            guard presenter.viewIfLoaded?.window != nil, !presenter.isBeingDismissed else {
                reject("Failed", "Checkout requires a visible presenting view controller.", checkoutRejectionError())
                return
            }
            guard let paymentElement = instance.paymentElement else {
                reject("Failed", "Payment Element was not configured for this Checkout controller.", checkoutRejectionError())
                return
            }
            paymentElement.present(from: presenter, completion: nil)
            resolve(nil)
        }
    }

    @objc(presentCheckoutShippingAddressElement:resolver:rejecter:)
    public func presentCheckoutShippingAddressElement(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        Task { @MainActor [weak self] in
            guard let self, let instance = checkoutControllers[controllerId] else {
                reject("Failed", "Checkout controller `\(controllerId)` does not exist.", checkoutRejectionError())
                return
            }
            guard let element = instance.shippingAddressElement else {
                reject("Failed", "Shipping Address Element was not configured for this Checkout controller.", checkoutRejectionError())
                return
            }
            guard let presenter = checkoutPresentingViewControllerProvider(),
                  presenter.viewIfLoaded?.window != nil, !presenter.isBeingDismissed else {
                reject("Failed", "Checkout requires a visible presenting view controller.", checkoutRejectionError())
                return
            }
            // Resolve on presentation, matching Payment Element's sheet API.
            element.present(from: presenter, completion: nil)
            resolve(nil)
        }
    }

    @objc(runCheckoutServerUpdate:operationId:resolver:rejecter:)
    public func runCheckoutServerUpdate(
        controllerId: String,
        operationId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        performCheckoutMutation(controllerId: controllerId, resolver: resolve, rejecter: reject) { [weak self] instance in
            try await instance.runServerUpdate(operationId: operationId) { [weak self] in
                self?.emitter?.emitCheckoutServerUpdateRequested([
                    "controllerId": controllerId,
                    "operationId": operationId,
                ])
            }
        }
    }

    @objc(completeCheckoutServerUpdate:operationId:error:resolver:rejecter:)
    public func completeCheckoutServerUpdate(
        controllerId: String,
        operationId: String,
        error: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        Task { @MainActor [weak self] in
            let instance = self?.checkoutControllers[controllerId]
            instance?.completeServerUpdate(operationId: operationId, error: error)
            resolve(nil)
        }
    }

    private func performCheckoutMutation(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock,
        operation: @escaping @MainActor (NativeCheckoutControllerInstance) async throws -> Void
    ) {
        Task { @MainActor [weak self] in
            guard let self,
                  let instance = checkoutControllers[controllerId] else {
                reject("Failed", "Checkout controller `\(controllerId)` does not exist.", checkoutRejectionError())
                return
            }
            do {
                try await operation(instance)
                let registeredInstance = checkoutControllers[controllerId]
                guard registeredInstance === instance else {
                    reject(
                        "Canceled",
                        "The Checkout controller was destroyed before the operation completed.",
                        checkoutRejectionError()
                    )
                    return
                }
                resolve(nil)
            } catch {
                reject(
                    checkoutErrorCode(for: error),
                    checkoutRejectMessage(for: error),
                    checkoutRejectionError(error)
                )
            }
        }
    }
}
