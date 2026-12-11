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
import StripeCore
import StripePayments

extension StripeSdkImpl: PKPaymentAuthorizationViewControllerDelegate, ApplePayContextDelegate {
    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didAuthorizePayment payment: PKPayment,
        handler completion: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        platformPayCreateDidAuthorize = true
        if platformPayUsesDeprecatedTokenFlow {
            platformPayAPIClient.createToken(with: payment) { token, error in
                self.finishCreatingPlatformPayPaymentMethod(error: error, completion: completion) {
                    var promiseResult = [
                        "token": token != nil ? Mappers.mapFromToken(token: token!.splitApplePayAddressByNewline()) : [:],
                    ]
                    if let shippingContact = payment.shippingContact {
                        promiseResult["shippingContact"] = Mappers.mapFromShippingContact(shippingContact: shippingContact)
                    }
                    return promiseResult
                }
            }
        } else {
            platformPayAPIClient.createPaymentMethod(with: payment) { paymentMethod, error in
                self.finishCreatingPlatformPayPaymentMethod(error: error, completion: completion) {
                    var promiseResult = [
                        "paymentMethod": Mappers.mapFromPaymentMethod(paymentMethod?.splitApplePayAddressByNewline()) ?? [:]
                    ]
                    if let shippingContact = payment.shippingContact {
                        promiseResult["shippingContact"] = Mappers.mapFromShippingContact(shippingContact: shippingContact)
                    }
                    return promiseResult
                }
            }
        }
    }

    /// Apple Pay leaves the sheet up after `.failure`, so the shopper can retry or cancel.
    /// A create error must not settle the JS promise. `.success` is only reported when that
    /// promise is still waiting for the payment method.
    private func finishCreatingPlatformPayPaymentMethod(
        error: Error?,
        completion: @escaping (PKPaymentAuthorizationResult) -> Void,
        promiseResult: () -> Any
    ) {
        if let error = error {
            completion(PKPaymentAuthorizationResult(status: .failure, errors: [error]))
            return
        }
        guard let resolver = createPlatformPayPaymentMethodResolver else {
            completion(PKPaymentAuthorizationResult(status: .failure, errors: nil))
            return
        }
        createPlatformPayPaymentMethodResolver = nil
        applePaymentMethodFlowCanBeCanceled = false
        resolver(promiseResult())
        completion(PKPaymentAuthorizationResult(status: .success, errors: nil))
    }

    /// Shopper cancel finishes the sheet that is still current. A finish from a
    /// controller `maybeDismissApplePay` already dropped is a different flow:
    /// that dismiss cleared the reference so a new create can own the promise
    /// and the sheet. Completing `.failure` does not come through here.
    public func paymentAuthorizationViewControllerDidFinish(
        _ controller: PKPaymentAuthorizationViewController
    ) {
        guard applePaymentAuthorizationController === controller else { return }
        _ = maybeDismissApplePay()
    }

    /// Shopper cancel and JS dismiss both end the flow. DidFinish often does not run
    /// after a programmatic dismiss, so settle here before dropping the controller.
    /// A create failure does not call this: `.failure` leaves the promise open for a retry.
    func maybeDismissApplePay() -> Bool {
        cancelOutstandingCreatePlatformPayPaymentMethod()
        guard let applePaymentAuthorizationController = applePaymentAuthorizationController else {
            return false
        }
        self.applePaymentAuthorizationController = nil
        DispatchQueue.main.async {
            applePaymentAuthorizationController.dismiss(animated: true)
        }
        return true
    }

    private func cancelOutstandingCreatePlatformPayPaymentMethod() {
        guard applePaymentMethodFlowCanBeCanceled else { return }
        applePaymentMethodFlowCanBeCanceled = false
        let resolver = createPlatformPayPaymentMethodResolver
        createPlatformPayPaymentMethodResolver = nil
        resolver?(Errors.createError(ErrorType.Canceled, "The payment has been canceled"))
    }

    /// `present` can fail without a delegate callback. Settle so the in-progress
    /// resolver does not reject every later create. Once the shopper has authorized,
    /// a nil presenter is not this failure: the promise stays open for a retry.
    func settleCreatePlatformPayPaymentMethodIfPresentationFailed(
        _ controller: PKPaymentAuthorizationViewController
    ) {
        guard applePaymentAuthorizationController === controller else { return }
        guard !platformPayCreateDidAuthorize else { return }
        guard controller.presentingViewController == nil, !controller.isBeingPresented else { return }
        applePaymentAuthorizationController = nil
        applePaymentMethodFlowCanBeCanceled = false
        let resolver = createPlatformPayPaymentMethodResolver
        createPlatformPayPaymentMethodResolver = nil
        resolver?(Errors.createError(ErrorType.Failed, "Unable to present Apple Pay."))
    }

    @available(iOS 15.0, *)
    public func paymentAuthorizationViewController(
        _ controller: PKPaymentAuthorizationViewController,
        didChangeCouponCode couponCode: String,
        handler completion: @escaping (PKPaymentRequestCouponCodeUpdate) -> Void
    ) {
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

    public func applePayContext(
        _ context: STPApplePayContext,
        didSelect shippingMethod: PKShippingMethod,
        handler: @escaping (PKPaymentRequestShippingMethodUpdate) -> Void
    ) {
        if let callback = self.shippingMethodUpdateJSCallback {
            self.shippingMethodUpdateCompletion = handler
            callback(["shippingMethod": Mappers.mapFromShippingMethod(shippingMethod: shippingMethod)])
        } else {
            handler(
                PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: applePaySummaryItems)
            )
        }
    }

    public func applePayContext(
        _ context: STPApplePayContext,
        didSelectShippingContact contact: PKContact,
        handler: @escaping (PKPaymentRequestShippingContactUpdate) -> Void
    ) {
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

    public func applePayContext(
        _ context: STPApplePayContext,
        didCreatePaymentMethod paymentMethod: StripeAPI.PaymentMethod,
        paymentInformation: PKPayment
    ) async throws -> String {
        let stpPaymentMethod = STPPaymentMethod.decodedObject(fromAPIResponse: paymentMethod.allResponseFields)
        self.confirmApplePayPaymentMethod = stpPaymentMethod
        self.confirmApplePayRetrieveApiClient = context.apiClient
        if self.confirmApplePayUsesDeferredIntent {
            return try await withCheckedThrowingContinuation { continuation in
                self.platformPayIntentCreationCallback = { result in
                    switch result {
                    case .success(let clientSecret):
                        if self.confirmApplePayIsPaymentIntent {
                            self.confirmApplePayPaymentClientSecret = clientSecret
                        } else {
                            self.confirmApplePaySetupClientSecret = clientSecret
                        }
                        continuation.resume(returning: clientSecret)
                    case .failure(let error):
                        continuation.resume(throwing: error)
                    }
                }
                self.emitter?.emitOnPlatformPayConfirmHandlerCallback([
                    "paymentMethod": Mappers.mapFromPaymentMethod(stpPaymentMethod) ?? NSNull(),
                ])
            }
        } else if let clientSecret = self.confirmApplePayPaymentClientSecret {
            return clientSecret
        } else if let clientSecret = self.confirmApplePaySetupClientSecret {
            return clientSecret
        }
        throw NSError(
            domain: "StripeSdk",
            code: 0,
            userInfo: [NSLocalizedDescriptionKey: "Tried to complete Apple Pay payment, but no client secret was found."]
        )
    }

    public func applePayContext(
        _ context: STPApplePayContext,
        willCompleteWithResult authorizationResult: PKPaymentAuthorizationResult,
        handler: @escaping (PKPaymentAuthorizationResult) -> Void
    ) {
        if let callback = self.platformPayOrderTrackingJSCallback {
            self.orderTrackingHandler = (authorizationResult, handler)
            callback(nil)
        } else {
            handler(authorizationResult)
        }
    }

    public func applePayContext(
        _ context: STPApplePayContext,
        didCompleteWith status: STPApplePayContext.PaymentStatus,
        error: Error?
    ) {
        switch status {
        case .success:
            if let resolve = self.confirmApplePayResolver {
                let retrieveClient = self.confirmApplePayRetrieveApiClient ?? STPAPIClient.shared
                if let clientSecret = self.confirmApplePayPaymentClientSecret {
                    retrieveClient.retrievePaymentIntent(withClientSecret: clientSecret) { (paymentIntent, error) in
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
                    retrieveClient.retrieveSetupIntent(withClientSecret: clientSecret) { (setupIntent, error) in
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
        }
        resetConfirmApplePayState()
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
