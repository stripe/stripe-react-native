import Foundation
import PassKit
import React
import StripeApplePay
import StripeCore
import UIKit

extension StripeSdkImpl {
    @objc(updatePlatformPaySheet:shippingMethods:errors:resolver:rejecter:)
    public func updatePlatformPaySheet(summaryItems: NSArray,
                                       shippingMethods: NSArray,
                                       errors: [NSDictionary],
                                       resolver resolve: @escaping RCTPromiseResolveBlock,
                                       rejecter reject: @escaping RCTPromiseRejectBlock)
    {
        runPlatformPayOnMain { [weak self] in
            guard let self else { return }
            let couponUpdateHandlerIsNil: Bool = {
                if #available(iOS 15.0, *), self.couponCodeUpdateCompletion == nil {
                    return true
                }
                return false
            }()

            if self.shippingMethodUpdateCompletion == nil && self.shippingContactUpdateCompletion == nil && couponUpdateHandlerIsNil {
                resolve(Errors.createError(ErrorType.Failed, "You can use this method only after either onShippingContactSelected, onShippingMethodSelected, or onCouponCodeEntered callbacks are triggered"))
                return
            }

            do {
                self.applePaySummaryItems = try ApplePayUtils.buildPaymentSummaryItems(items: summaryItems as? [[String: Any]])
            } catch {
                resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
                return
            }

            self.applePayShippingMethods = ApplePayUtils.buildShippingMethods(items: shippingMethods as? [[String: Any]])

            do {
                (self.applePayShippingAddressErrors, self.applePayCouponCodeErrors) = try ApplePayUtils.buildApplePayErrors(errorItems: errors)
            } catch {
                resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
                return
            }

            self.shippingMethodUpdateCompletion?(PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: self.applePaySummaryItems))
            self.shippingContactUpdateCompletion?(PKPaymentRequestShippingContactUpdate.init(errors: self.applePayShippingAddressErrors, paymentSummaryItems: self.applePaySummaryItems, shippingMethods: self.applePayShippingMethods))
            if #available(iOS 15.0, *) {
                self.couponCodeUpdateCompletion?(PKPaymentRequestCouponCodeUpdate.init(errors: self.applePayCouponCodeErrors, paymentSummaryItems: self.applePaySummaryItems, shippingMethods: self.applePayShippingMethods))
                self.couponCodeUpdateCompletion = nil
            }
            self.shippingMethodUpdateCompletion = nil
            self.shippingContactUpdateCompletion = nil
            resolve([])
        }
    }

    @objc(isPlatformPaySupported:resolver:rejecter:)
    public func isPlatformPaySupported(params: NSDictionary,
                                       resolver resolve: @escaping RCTPromiseResolveBlock,
                                       rejecter reject: @escaping RCTPromiseRejectBlock) {
        resolve(StripeAPI.deviceSupportsApplePay())
    }

    private func runPlatformPayOnMain(_ work: @escaping () -> Void) {
        if Thread.isMainThread {
            work()
        } else {
            DispatchQueue.main.async(execute: work)
        }
    }

    func merchantIdentifierForPlatformPayCreate(_ client: NSDictionary?) -> String? {
        if let client {
            return (client["merchantIdentifier"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        }
        return merchantIdentifier
    }

    private func applePayIsInProgress() -> Bool {
        createPlatformPayPaymentMethodResolver != nil
            || applePaymentAuthorizationController != nil
            || confirmApplePayResolver != nil
    }

    @objc(createPlatformPayPaymentMethod:usesDeprecatedTokenFlow:client:resolver:rejecter:)
    public func createPlatformPayPaymentMethod(params: NSDictionary,
                                               usesDeprecatedTokenFlow: Bool,
                                               client: NSDictionary?,
                                               resolver resolve: @escaping RCTPromiseResolveBlock,
                                               rejecter reject: @escaping RCTPromiseRejectBlock) {
        runPlatformPayOnMain { [weak self] in
            guard let self else { return }
            guard let applePayPatams = params["applePay"] as? NSDictionary else {
                resolve(Errors.createError(ErrorType.Failed, "You must provide the `applePay` parameter."))
                return
            }
            if self.applePayIsInProgress() {
                resolve(Errors.createError(ErrorType.Failed, "Apple Pay is already in progress"))
                return
            }
            let apiClient: STPAPIClient
            if client != nil {
                guard let callClient = self.apiClientForCall(client, resolve: resolve) else {
                    return
                }
                apiClient = callClient
            } else {
                apiClient = .shared
            }
            let merchantIdentifier = merchantIdentifierForPlatformPayCreate(client)
            let (error, paymentRequest) = ApplePayUtils.createPaymentRequest(merchantIdentifier: merchantIdentifier, params: applePayPatams)
            guard let paymentRequest = paymentRequest else {
                resolve(error)
                return
            }

            self.applePaySummaryItems = paymentRequest.paymentSummaryItems
            self.applePayShippingMethods = paymentRequest.shippingMethods ?? []
            self.applePayShippingAddressErrors = nil
            self.applePayCouponCodeErrors = nil
            self.platformPayUsesDeprecatedTokenFlow = usesDeprecatedTokenFlow
            self.applePaymentMethodFlowCanBeCanceled = true
            self.createPlatformPayPaymentMethodResolver = resolve
            self.createPlatformPayPaymentMethodApiClient = apiClient
            self.applePaymentAuthorizationController = PKPaymentAuthorizationViewController(paymentRequest: paymentRequest)
            if let applePaymentAuthorizationController = self.applePaymentAuthorizationController {
                applePaymentAuthorizationController.delegate = self.applePayContextHandler
                DispatchQueue.main.async { [weak self] in
                    self?.presentCreatePlatformPaySheet(applePaymentAuthorizationController)
                }
            } else {
                self.createPlatformPayPaymentMethodResolver = nil
                self.createPlatformPayPaymentMethodApiClient = nil
                self.applePaymentMethodFlowCanBeCanceled = false
                resolve(Errors.createError(ErrorType.Failed, "Invalid in-app payment request. Search the iOS logs for `NSUnderlyingError` to get more information."))
            }
        }
    }

    private func presentCreatePlatformPaySheet(_ controller: PKPaymentAuthorizationViewController) {
        guard applePaymentAuthorizationController === controller else { return }
        let vc = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
        // On a screen that is still opening or closing, UIKit opens the sheet later or never,
        // and a dismiss before then does nothing. Wait for that screen first.
        if vc.isBeingPresented || vc.isBeingDismissed, let transition = vc.transitionCoordinator {
            transition.animate(alongsideTransition: nil) { [weak self] _ in
                DispatchQueue.main.async {
                    self?.presentCreatePlatformPaySheet(controller)
                }
            }
            return
        }
        vc.present(
            controller,
            animated: true,
            completion: { [weak self] in
                self?.settleCreatePlatformPayPaymentMethodIfPresentationFailed(controller)
            }
        )
        DispatchQueue.main.async { [weak self] in
            self?.settleCreatePlatformPayPaymentMethodIfPresentationFailed(controller)
        }
    }

    @objc(dismissPlatformPay:rejecter:)
    public func dismissPlatformPay(resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        runPlatformPayOnMain { [weak self] in
            guard let self else { return }
            let didDismiss = self.maybeDismissApplePay()
            resolve(didDismiss)
        }
    }

    @objc public func invalidateCreatePlatformPayPaymentMethod() {
        let invalidate = { [weak self] in
            guard let self else { return }
            // Same as dismiss: an unauthorized create settles as canceled and the
            // sheet closes. An authorized create keeps its resolver until Stripe
            // answers, so a newer call is refused until then.
            _ = self.maybeDismissApplePay()
        }
        if Thread.isMainThread {
            invalidate()
        } else {
            DispatchQueue.main.async(execute: invalidate)
        }
    }

    @objc(confirmPlatformPay:params:isPaymentIntent:resolver:rejecter:)
    public func confirmPlatformPay(
        clientSecret: String?,
        params: NSDictionary,
        isPaymentIntent: Bool,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        runPlatformPayOnMain { [weak self] in
            guard let self else { return }
            guard let applePayPatams = params["applePay"] as? NSDictionary else {
                resolve(Errors.createError(ErrorType.Failed, "You must provide the `applePay` parameter."))
                return
            }
            let (error, paymentRequest) = ApplePayUtils.createPaymentRequest(merchantIdentifier: self.merchantIdentifier, params: applePayPatams)
            guard let paymentRequest = paymentRequest else {
                resolve(error)
                return
            }

            // Prevent multiple simultaneous Apple Pay presentations
            if self.applePayIsInProgress() {
                resolve(Errors.createError(ErrorType.Failed, "Apple Pay is already in progress"))
                return
            }

            self.applePaySummaryItems = paymentRequest.paymentSummaryItems
            self.applePayShippingMethods = paymentRequest.shippingMethods ?? []
            self.applePayShippingAddressErrors = nil
            self.applePayCouponCodeErrors = nil
            self.orderTrackingHandler = nil
            self.confirmApplePayResolver = resolve
            if isPaymentIntent {
                self.confirmApplePayPaymentClientSecret = clientSecret
            } else {
                self.confirmApplePaySetupClientSecret = clientSecret
            }
            if let applePayContext = STPApplePayContext(paymentRequest: paymentRequest, delegate: self.applePayContextHandler) {
                DispatchQueue.main.async {
                    applePayContext.presentApplePay(completion: nil)
                }
            } else {
                self.confirmApplePayResolver = nil
                self.confirmApplePayPaymentClientSecret = nil
                self.confirmApplePaySetupClientSecret = nil
                resolve(Errors.createError(ErrorType.Failed, "Payment not completed"))
            }
        }
    }
}
