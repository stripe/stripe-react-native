//
//  ApplePayViewController.swift
//  stripe-react-native
//
//  Created by Charles Cruzan on 9/15/22.
//

import Foundation
import PassKit
import React
import StripeApplePay
@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripePayments

extension StripeSdkImpl {
    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didAuthorizePayment payment: PKPayment,
        handler completion: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        if let current = applePaymentAuthorizationController, current !== controller {
            completion(PKPaymentAuthorizationResult(status: .failure, errors: nil))
            return
        }
        applePaymentMethodFlowCanBeCanceled = false

        let apiClient = createPlatformPayPaymentMethodApiClient ?? .shared

        if platformPayUsesDeprecatedTokenFlow {
            apiClient.createToken(with: payment) { token, error in
                if let error = error {
                    self.settleCreatePlatformPayPaymentMethod(Errors.createError(ErrorType.Failed, error))
                } else {
                    var promiseResult = [
                        "token": token != nil ? Mappers.mapFromToken(token: token!.splitApplePayAddressByNewline()) : [:],
                    ]
                    if let shippingContact = payment.shippingContact {
                        promiseResult["shippingContact"] = Mappers.mapFromShippingContact(shippingContact: shippingContact)
                    }

                    self.settleCreatePlatformPayPaymentMethod(promiseResult)
                }
                completion(PKPaymentAuthorizationResult.init(status: .success, errors: nil))
            }
        } else {
            apiClient.createPaymentMethod(with: payment) { paymentMethod, error in
                if let error = error {
                    self.settleCreatePlatformPayPaymentMethod(Errors.createError(ErrorType.Failed, error))
                } else {
                    var promiseResult = [
                        "paymentMethod": Mappers.mapFromPaymentMethod(paymentMethod?.splitApplePayAddressByNewline()) ?? [:]
                    ]
                    if let shippingContact = payment.shippingContact {
                        promiseResult["shippingContact"] = Mappers.mapFromShippingContact(shippingContact: shippingContact)
                    }

                    self.settleCreatePlatformPayPaymentMethod(promiseResult)
                }
                completion(PKPaymentAuthorizationResult.init(status: .success, errors: nil))
            }
        }
    }

    public func paymentAuthorizationViewControllerDidFinish(
        _ controller: PKPaymentAuthorizationViewController
    ) {
        guard applePaymentAuthorizationController === controller else { return }
        _ = maybeDismissApplePay()
    }

    func maybeDismissApplePay() -> Bool {
        cancelOutstandingCreatePlatformPayPaymentMethod()
        if let context = platformPaySheet?.context {
            // Stripe can't cancel a confirm that already has a client secret.
            // Leave that sheet alone so didCompleteWith still settles present.
            if confirmApplePayPaymentClientSecret != nil
                || confirmApplePaySetupClientSecret != nil {
                return false
            }
            platformPaySheet = nil
            failOutstandingPlatformPayRequests()
            context.dismiss(completion: nil)
            if let resolve = confirmApplePayResolver {
                confirmApplePayResolver = nil
                resolve(Errors.createError(ErrorType.Canceled, "The payment has been canceled"))
                resetPresentPlatformPayState()
            }
            return true
        }
        guard let applePaymentAuthorizationController = applePaymentAuthorizationController else {
            return false
        }
        failOutstandingPlatformPayRequests()
        self.applePaymentAuthorizationController = nil
        DispatchQueue.main.async {
            applePaymentAuthorizationController.dismiss(animated: true)
        }
        return true
    }

    func settleCreatePlatformPayPaymentMethod(_ result: Any) {
        let resolver = createPlatformPayPaymentMethodResolver
        createPlatformPayPaymentMethodResolver = nil
        createPlatformPayPaymentMethodApiClient = nil
        applePaymentMethodFlowCanBeCanceled = false
        platformPaySheet = nil
        resolver?(result)
    }

    private func cancelOutstandingCreatePlatformPayPaymentMethod() {
        guard applePaymentMethodFlowCanBeCanceled else { return }
        settleCreatePlatformPayPaymentMethod(
            Errors.createError(ErrorType.Canceled, "The payment has been canceled")
        )
    }

    func settleCreatePlatformPayPaymentMethodIfPresentationFailed(
        _ controller: PKPaymentAuthorizationViewController
    ) {
        guard applePaymentAuthorizationController === controller else { return }
        guard applePaymentMethodFlowCanBeCanceled else { return }
        guard controller.presentingViewController == nil, !controller.isBeingPresented else { return }
        applePaymentAuthorizationController = nil
        settleCreatePlatformPayPaymentMethod(
            Errors.createError(ErrorType.Failed, "Unable to present Apple Pay.")
        )
    }

    @available(iOS 15.0, *)
    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didChangeCouponCode couponCode: String,
        handler completion: @escaping (PKPaymentRequestCouponCodeUpdate) -> Void
    ) {
        if let current = applePaymentAuthorizationController, current !== controller {
            completion(
                PKPaymentRequestCouponCodeUpdate.init(
                    errors: self.applePayCouponCodeErrors,
                    paymentSummaryItems: self.applePaySummaryItems,
                    shippingMethods: self.applePayShippingMethods
                )
            )
            return
        }
        if platformPaySheet?.typedHandlers == true {
            if platformPaySheet?.hasCouponCodeCallback == true {
                askPlatformPaySheetUpdate(
                    event: "coupon",
                    payload: ["couponCode": couponCode]
                ) { [weak self] update in
                    completion(self?.couponUpdate(from: update) ?? PKPaymentRequestCouponCodeUpdate(
                        errors: self?.applePayCouponCodeErrors,
                        paymentSummaryItems: self?.applePaySummaryItems ?? [],
                        shippingMethods: self?.applePayShippingMethods ?? []
                    ))
                }
            } else {
                completion(
                    PKPaymentRequestCouponCodeUpdate.init(
                        errors: self.applePayCouponCodeErrors,
                        paymentSummaryItems: self.applePaySummaryItems,
                        shippingMethods: self.applePayShippingMethods
                    )
                )
            }
            return
        }
        if let callback = self.couponCodeEnteredJSCallback {
            self.couponCodeUpdateCompletion = completion
            callback(["couponCode": couponCode])
        } else {
            completion(
                PKPaymentRequestCouponCodeUpdate.init(
                    errors: self.applePayCouponCodeErrors,
                    paymentSummaryItems: self.applePaySummaryItems,
                    shippingMethods: self.applePayShippingMethods
                )
            )
        }
    }

    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didSelect shippingMethod: PKShippingMethod,
        handler completion: @escaping (PKPaymentRequestShippingMethodUpdate) -> Void
    ) {
        if let current = applePaymentAuthorizationController, current !== controller {
            completion(
                PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: applePaySummaryItems)
            )
            return
        }
        if platformPaySheet?.typedHandlers == true {
            if platformPaySheet?.hasShippingMethodCallback == true {
                askPlatformPaySheetUpdate(
                    event: "shippingMethod",
                    payload: ["shippingMethod": Mappers.mapFromShippingMethod(shippingMethod: shippingMethod)]
                ) { [weak self] update in
                    completion(self?.shippingMethodUpdate(from: update) ?? PKPaymentRequestShippingMethodUpdate(
                        paymentSummaryItems: self?.applePaySummaryItems ?? []
                    ))
                }
            } else {
                completion(
                    PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: applePaySummaryItems)
                )
            }
            return
        }
        if let callback = self.shippingMethodUpdateJSCallback {
            self.shippingMethodUpdateCompletion = completion
            callback(["shippingMethod": Mappers.mapFromShippingMethod(shippingMethod: shippingMethod)])
        } else {
            completion(
                PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: applePaySummaryItems)
            )
        }
    }

    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didSelectShippingContact contact: PKContact,
        handler completion: @escaping (PKPaymentRequestShippingContactUpdate) -> Void
    ) {
        if let current = applePaymentAuthorizationController, current !== controller {
            completion(
                PKPaymentRequestShippingContactUpdate.init(
                    errors: applePayShippingAddressErrors,
                    paymentSummaryItems: applePaySummaryItems,
                    shippingMethods: applePayShippingMethods
                )
            )
            return
        }
        if platformPaySheet?.typedHandlers == true {
            if platformPaySheet?.hasShippingContactCallback == true {
                askPlatformPaySheetUpdate(
                    event: "shippingContact",
                    payload: ["shippingContact": Mappers.mapFromShippingContact(shippingContact: contact)]
                ) { [weak self] update in
                    completion(self?.shippingContactUpdate(from: update) ?? PKPaymentRequestShippingContactUpdate(
                        errors: self?.applePayShippingAddressErrors,
                        paymentSummaryItems: self?.applePaySummaryItems ?? [],
                        shippingMethods: self?.applePayShippingMethods ?? []
                    ))
                }
            } else {
                completion(
                    PKPaymentRequestShippingContactUpdate.init(
                        errors: applePayShippingAddressErrors,
                        paymentSummaryItems: applePaySummaryItems,
                        shippingMethods: applePayShippingMethods
                    )
                )
            }
            return
        }
        if let callback = self.shippingContactUpdateJSCallback {
            self.shippingContactUpdateCompletion = completion
            callback(["shippingContact": Mappers.mapFromShippingContact(shippingContact: contact)])
        } else {
            completion(
                PKPaymentRequestShippingContactUpdate.init(
                    errors: applePayShippingAddressErrors,
                    paymentSummaryItems: applePaySummaryItems,
                    shippingMethods: applePayShippingMethods
                )
            )
        }
    }

    func askPlatformPaySheetUpdate(
        event: String,
        payload: [String: Any],
        completion: @escaping (NSDictionary) -> Void
    ) {
        let requestId = UUID().uuidString
        let waiter = platformPaySheetUpdateResults.begin(requestId)
        var body = payload
        body["requestId"] = requestId
        switch event {
        case "shippingContact":
            paymentsTypedEmitter?.emitOnPlatformPayShippingContactSelected(body)
        case "shippingMethod":
            paymentsTypedEmitter?.emitOnPlatformPayShippingMethodSelected(body)
        default:
            paymentsTypedEmitter?.emitOnPlatformPayCouponCodeEntered(body)
        }
        Task {
            do {
                let update = try await waiter.value()
                await MainActor.run { completion(update) }
            } catch {
                await MainActor.run {
                    completion(["failed": true, "errors": [["errorType": "UnserviceableShippingAddress", "message": error.localizedDescription]]])
                }
            }
        }
    }

    func failOutstandingPlatformPayRequests() {
        platformPayIntentCreationResults.failAll("The payment has been canceled")
        platformPaySheetUpdateResults.failAll("The payment has been canceled")
    }

    @discardableResult
    func applySheetUpdate(_ update: NSDictionary) -> Bool {
        let errors = update["errors"] as? [NSDictionary] ?? []
        if let built = try? ApplePayUtils.buildApplePayErrors(errorItems: errors) {
            applePayShippingAddressErrors = built.shippingAddressErrors
            applePayCouponCodeErrors = built.couponCodeErrors
        }
        if update["failed"] as? Bool == true {
            return false
        }
        if let items = update["cartItems"] as? NSArray {
            do {
                applePaySummaryItems = try ApplePayUtils.buildPaymentSummaryItems(items: items as? [[String: Any]])
            } catch {
                return false
            }
        }
        if let methods = update["shippingMethods"] as? NSArray {
            applePayShippingMethods = ApplePayUtils.buildShippingMethods(items: methods as? [[String: Any]])
        }
        return true
    }

    func shippingContactUpdate(from update: NSDictionary) -> PKPaymentRequestShippingContactUpdate {
        let applied = applySheetUpdate(update)
        let result = PKPaymentRequestShippingContactUpdate(
            errors: applePayShippingAddressErrors,
            paymentSummaryItems: applePaySummaryItems,
            shippingMethods: applePayShippingMethods
        )
        if !applied {
            result.status = .failure
        }
        return result
    }

    func shippingMethodUpdate(from update: NSDictionary) -> PKPaymentRequestShippingMethodUpdate {
        let applied = applySheetUpdate(update)
        let result = PKPaymentRequestShippingMethodUpdate(paymentSummaryItems: applePaySummaryItems)
        if update["shippingMethods"] != nil {
            result.shippingMethods = applePayShippingMethods
        }
        if !applied {
            result.status = .failure
        }
        return result
    }

    @available(iOS 15.0, *)
    func couponUpdate(from update: NSDictionary) -> PKPaymentRequestCouponCodeUpdate {
        if !applySheetUpdate(update), applePayCouponCodeErrors?.isEmpty != false {
            applePayCouponCodeErrors = [
                PKPaymentRequest.paymentCouponCodeInvalidError(
                    localizedDescription: "The coupon code is invalid."
                ),
            ]
        }
        return PKPaymentRequestCouponCodeUpdate(
            errors: applePayCouponCodeErrors,
            paymentSummaryItems: applePaySummaryItems,
            shippingMethods: applePayShippingMethods
        )
    }

    func applePayContext(
        _ context: STPApplePayContext,
        didSelect shippingMethod: PKShippingMethod,
        handler: @escaping (PKPaymentRequestShippingMethodUpdate) -> Void
    ) {
        guard platformPaySheet?.context === context else {
            handler(
                PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: applePaySummaryItems)
            )
            return
        }
        if platformPaySheet?.typedHandlers == true {
            if platformPaySheet?.hasShippingMethodCallback == true {
                askPlatformPaySheetUpdate(
                    event: "shippingMethod",
                    payload: ["shippingMethod": Mappers.mapFromShippingMethod(shippingMethod: shippingMethod)]
                ) { [weak self] update in
                    handler(self?.shippingMethodUpdate(from: update) ?? PKPaymentRequestShippingMethodUpdate(
                        paymentSummaryItems: self?.applePaySummaryItems ?? []
                    ))
                }
            } else {
                handler(
                    PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: applePaySummaryItems)
                )
            }
            return
        }
        if let callback = self.shippingMethodUpdateJSCallback {
            self.shippingMethodUpdateCompletion = handler
            callback(["shippingMethod": Mappers.mapFromShippingMethod(shippingMethod: shippingMethod)])
        } else {
            handler(
                PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: applePaySummaryItems)
            )
        }
    }

    func applePayContext(
        _ context: STPApplePayContext,
        didSelectShippingContact contact: PKContact,
        handler: @escaping (PKPaymentRequestShippingContactUpdate) -> Void
    ) {
        guard platformPaySheet?.context === context else {
            handler(
                PKPaymentRequestShippingContactUpdate.init(
                    errors: applePayShippingAddressErrors,
                    paymentSummaryItems: applePaySummaryItems,
                    shippingMethods: applePayShippingMethods
                )
            )
            return
        }
        if platformPaySheet?.typedHandlers == true {
            if platformPaySheet?.hasShippingContactCallback == true {
                askPlatformPaySheetUpdate(
                    event: "shippingContact",
                    payload: ["shippingContact": Mappers.mapFromShippingContact(shippingContact: contact)]
                ) { [weak self] update in
                    handler(self?.shippingContactUpdate(from: update) ?? PKPaymentRequestShippingContactUpdate(
                        errors: self?.applePayShippingAddressErrors,
                        paymentSummaryItems: self?.applePaySummaryItems ?? [],
                        shippingMethods: self?.applePayShippingMethods ?? []
                    ))
                }
            } else {
                handler(
                    PKPaymentRequestShippingContactUpdate.init(
                        errors: applePayShippingAddressErrors,
                        paymentSummaryItems: applePaySummaryItems,
                        shippingMethods: applePayShippingMethods
                    )
                )
            }
            return
        }
        if let callback = self.shippingContactUpdateJSCallback {
            self.shippingContactUpdateCompletion = handler
            callback(["shippingContact": Mappers.mapFromShippingContact(shippingContact: contact)])
        } else {
            handler(
                PKPaymentRequestShippingContactUpdate.init(
                    errors: applePayShippingAddressErrors,
                    paymentSummaryItems: applePaySummaryItems,
                    shippingMethods: applePayShippingMethods
                )
            )
        }
    }

    func applePayContext(
        _ context: STPApplePayContext,
        didCreatePaymentMethod paymentMethod: STPPaymentMethod,
        paymentInformation: PKPayment,
        completion: @escaping STPIntentClientSecretCompletionBlock
    ) {
        guard platformPaySheet?.context === context else {
            completion(nil, NSError(
                domain: "stripe-react-native",
                code: 0,
                userInfo: [NSLocalizedDescriptionKey: "The payment has been canceled"]
            ))
            return
        }
        self.confirmApplePayPaymentMethod = paymentMethod
        if platformPaySheet?.deferredIntent == true {
            let requestId = UUID().uuidString
            let waiter = platformPayIntentCreationResults.begin(requestId)
            paymentsTypedEmitter?.emitOnPlatformPayConfirmHandlerCallback([
                "requestId": requestId,
                "paymentMethod": Mappers.mapFromPaymentMethod(paymentMethod) ?? [:],
            ])
            Task {
                do {
                    let clientSecret = try await waiter.value()
                    await MainActor.run {
                        guard self.platformPaySheet?.context === context else {
                            completion(nil, NSError(
                                domain: "stripe-react-native",
                                code: 0,
                                userInfo: [NSLocalizedDescriptionKey: "The payment has been canceled"]
                            ))
                            return
                        }
                        if self.platformPaySheet?.isPaymentIntent != false {
                            self.confirmApplePayPaymentClientSecret = clientSecret
                        } else {
                            self.confirmApplePaySetupClientSecret = clientSecret
                        }
                        completion(clientSecret, nil)
                    }
                } catch {
                    await MainActor.run {
                        completion(nil, error)
                    }
                }
            }
            return
        }
        if let clientSecret = self.confirmApplePayPaymentClientSecret {
            completion(clientSecret, nil)
        } else if let clientSecret = self.confirmApplePaySetupClientSecret {
            completion(clientSecret, nil)
        } else {
            RCTMakeAndLogError("Tried to complete Apple Pay payment, but no client secret was found.", nil, nil)
            completion(nil, nil)
        }
    }

    func applePayContext(
        _ context: STPApplePayContext,
        willCompleteWithResult authorizationResult: PKPaymentAuthorizationResult,
        handler: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        guard platformPaySheet?.context === context else {
            handler(authorizationResult)
            return
        }
        if platformPaySheet?.typedHandlers == true {
            if platformPaySheet?.hasOrderTrackingCallback == true {
                self.orderTrackingHandler = (authorizationResult, handler)
                paymentsTypedEmitter?.emitOnPlatformPayOrderTracking([:])
            } else {
                handler(authorizationResult)
            }
            return
        }
        if let callback = self.platformPayOrderTrackingJSCallback {
            self.orderTrackingHandler = (authorizationResult, handler)
            callback(nil)
        } else {
            handler(authorizationResult)
        }
    }

    func applePayContext(
        _ context: STPApplePayContext,
        didCompleteWith status: STPPaymentStatus,
        error: Error?
    ) {
        guard platformPaySheet?.context === context else {
            return
        }
        switch status {
        case .success:
            if platformPaySheet?.deferredIntent == true {
                if let resolve = self.confirmApplePayResolver {
                    resolve([:])
                }
            } else if let resolve = self.confirmApplePayResolver {
                if let clientSecret = self.confirmApplePayPaymentClientSecret {
                    STPAPIClient.shared.retrievePaymentIntent(withClientSecret: clientSecret) { (paymentIntent, error) in
                        guard error == nil else {
                            if let lastPaymentError = paymentIntent?.lastPaymentError {
                                resolve(Errors.createError(ErrorType.Unknown, lastPaymentError))
                            } else {
                                resolve(Errors.createError(ErrorType.Unknown, error as NSError?))
                            }
                            return
                        }

                        if let paymentIntent = paymentIntent {
                            let result = Mappers.mapFromPaymentIntent(paymentIntent: paymentIntent)
                            if paymentIntent.paymentMethod == nil {
                                result.setValue(Mappers.mapFromPaymentMethod(self.confirmApplePayPaymentMethod), forKey: "paymentMethod")
                            }
                            resolve(Mappers.createResult("paymentIntent", result))
                        } else {
                            resolve(Mappers.createResult("paymentIntent", nil))
                        }
                        self.confirmApplePayPaymentMethod = nil
                    }
                } else if let clientSecret = self.confirmApplePaySetupClientSecret {
                    STPAPIClient.shared.retrieveSetupIntent(withClientSecret: clientSecret) { (setupIntent, error) in
                        guard error == nil else {
                            if let lastSetupError = setupIntent?.lastSetupError {
                                resolve(Errors.createError(ErrorType.Unknown, lastSetupError))
                            } else {
                                resolve(Errors.createError(ErrorType.Unknown, error?.localizedDescription))
                            }
                            return
                        }

                        if let setupIntent = setupIntent {
                            let result = Mappers.mapFromSetupIntent(setupIntent: setupIntent)
                            if setupIntent.paymentMethod == nil {
                                result.setValue(Mappers.mapFromPaymentMethod(self.confirmApplePayPaymentMethod), forKey: "paymentMethod")
                            }
                            resolve(Mappers.createResult("setupIntent", result))
                        } else {
                            resolve(Mappers.createResult("setupIntent", nil))
                        }
                        self.confirmApplePayPaymentMethod = nil
                    }
                }
            }
        case .error:
            if let resolve = self.confirmApplePayResolver {
                resolve(Errors.createError(ErrorType.Failed, error as NSError?))
            }
        case .userCancellation:
            let message = "The payment has been canceled"
            if let resolve = self.confirmApplePayResolver {
                resolve(Errors.createError(ErrorType.Canceled, message))
            }
        @unknown default:
            if let resolve = self.confirmApplePayResolver {
                resolve(Errors.createError(ErrorType.Unknown, error as NSError?))
            }
        }
        failOutstandingPlatformPayRequests()
        confirmApplePayResolver = nil
        confirmApplePayPaymentClientSecret = nil
        confirmApplePaySetupClientSecret = nil
        platformPaySheet = nil
    }

}

/// Forwards PassKit and Apple Pay context callbacks to `StripeSdkImpl` without
/// putting StripeApplePay types on the public payments module interface.
final class ApplePayContextHandler: NSObject, PKPaymentAuthorizationViewControllerDelegate, ApplePayContextDelegate {
    unowned let sdk: StripeSdkImpl

    init(sdk: StripeSdkImpl) {
        self.sdk = sdk
    }

    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didAuthorizePayment payment: PKPayment,
        handler completion: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        sdk.paymentAuthorizationViewController(controller, didAuthorizePayment: payment, handler: completion)
    }

    public func paymentAuthorizationViewControllerDidFinish(
        _ controller: PKPaymentAuthorizationViewController
    ) {
        sdk.paymentAuthorizationViewControllerDidFinish(controller)
    }

    @available(iOS 15.0, *)
    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didChangeCouponCode couponCode: String,
        handler completion: @escaping (PKPaymentRequestCouponCodeUpdate) -> Void
    ) {
        sdk.paymentAuthorizationViewController(controller, didChangeCouponCode: couponCode, handler: completion)
    }

    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didSelect shippingMethod: PKShippingMethod,
        handler completion: @escaping (PKPaymentRequestShippingMethodUpdate) -> Void
    ) {
        sdk.paymentAuthorizationViewController(controller, didSelect: shippingMethod, handler: completion)
    }

    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didSelectShippingContact contact: PKContact,
        handler completion: @escaping (PKPaymentRequestShippingContactUpdate) -> Void
    ) {
        sdk.paymentAuthorizationViewController(controller, didSelectShippingContact: contact, handler: completion)
    }

    public func applePayContext(
        _ context: STPApplePayContext,
        didSelect shippingMethod: PKShippingMethod,
        handler: @escaping (PKPaymentRequestShippingMethodUpdate) -> Void
    ) {
        sdk.applePayContext(context, didSelect: shippingMethod, handler: handler)
    }

    public func applePayContext(
        _ context: STPApplePayContext,
        didSelectShippingContact contact: PKContact,
        handler: @escaping (PKPaymentRequestShippingContactUpdate) -> Void
    ) {
        sdk.applePayContext(context, didSelectShippingContact: contact, handler: handler)
    }

    @MainActor
    public func applePayContext(
        _ context: STPApplePayContext,
        didCreatePaymentMethod paymentMethod: StripeAPI.PaymentMethod,
        paymentInformation: PKPayment
    ) async throws -> String {
        guard
            let stpPaymentMethod = STPPaymentMethod.decodedObject(
                fromAPIResponse: paymentMethod.allResponseFields
            )
        else {
            throw NSError(
                domain: "stripe-react-native",
                code: 0,
                userInfo: [NSLocalizedDescriptionKey: "Failed to convert the Apple Pay payment method."]
            )
        }
        return try await withCheckedThrowingContinuation { continuation in
            sdk.applePayContext(
                context,
                didCreatePaymentMethod: stpPaymentMethod,
                paymentInformation: paymentInformation
            ) { clientSecret, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let clientSecret {
                    continuation.resume(returning: clientSecret)
                } else {
                    continuation.resume(
                        throwing: NSError(
                            domain: "stripe-react-native",
                            code: 0,
                            userInfo: [NSLocalizedDescriptionKey: "Apple Pay did not return a client secret."]
                        )
                    )
                }
            }
        }
    }

    public func applePayContext(
        _ context: STPApplePayContext,
        willCompleteWithResult authorizationResult: PKPaymentAuthorizationResult,
        handler: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        sdk.applePayContext(context, willCompleteWithResult: authorizationResult, handler: handler)
    }

    @MainActor
    public func applePayContext(
        _ context: STPApplePayContext,
        didCompleteWith status: STPApplePayContext.PaymentStatus,
        error: Error?
    ) {
        let stpStatus: STPPaymentStatus
        switch status {
        case .success:
            stpStatus = .success
        case .error:
            stpStatus = .error
        case .userCancellation:
            stpStatus = .userCancellation
        }
        // Convert StripeError to NSError so a failed confirmPlatformPay keeps declineCode, stripeErrorCode, and type.
        var forwardedError = error
        if let stripeError = error as? StripeError {
            forwardedError = NSError.stp_error(from: stripeError)
        }
        sdk.applePayContext(context, didCompleteWith: stpStatus, error: forwardedError)
    }
}

extension STPPaymentMethod {
    func splitApplePayAddressByNewline() -> STPPaymentMethod {
        let address = self.billingDetails?.address?.line1?.split(whereSeparator: \.isNewline)
        if address?.indices.contains(0) == true {
            self.billingDetails?.address?.line1 = String(address?[0] ?? "")
        }
        if address?.indices.contains(1) == true {
            self.billingDetails?.address?.line2 = String(address?[1] ?? "")
        }
        return self
    }
}

extension STPToken {
    func splitApplePayAddressByNewline() -> STPToken {
        let address = self.card?.address?.line1?.split(whereSeparator: \.isNewline)
        if address?.indices.contains(0) == true {
            self.card?.address?.line1 = String(address?[0] ?? "")
        }
        if address?.indices.contains(1) == true {
            self.card?.address?.line2 = String(address?[1] ?? "")
        }
        return self
    }
}
