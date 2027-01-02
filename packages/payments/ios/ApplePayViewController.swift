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
        guard let applePaymentAuthorizationController = applePaymentAuthorizationController else {
            return false
        }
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

    func applePayContext(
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

    func applePayContext(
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

    func applePayContext(
        _ context: STPApplePayContext,
        didCreatePaymentMethod paymentMethod: STPPaymentMethod,
        paymentInformation: PKPayment,
        completion: @escaping STPIntentClientSecretCompletionBlock
    ) {
        self.confirmApplePayPaymentMethod = paymentMethod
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
        switch status {
        case .success:
            if let resolve = self.confirmApplePayResolver {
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
        confirmApplePayResolver = nil
        confirmApplePayPaymentClientSecret = nil
        confirmApplePaySetupClientSecret = nil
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
