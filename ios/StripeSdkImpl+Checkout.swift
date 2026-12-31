import Foundation
import React
import StripeReactNativePayments

// Root Checkout methods forward to the payments StripeSdkImpl.
extension StripeSdkImpl {
    @objc(clearCheckoutLocalCustomerData:rejecter:)
    public func clearCheckoutLocalCustomerData(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.clearCheckoutLocalCustomerData(
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(createCheckout:controllerId:resolver:rejecter:)
    public func createCheckout(
        params: NSDictionary,
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.createCheckout(
            params: params,
            controllerId: controllerId,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(destroyCheckout:resolver:rejecter:)
    public func destroyCheckout(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.destroyCheckout(
            controllerId: controllerId,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(updateCheckoutEmail:email:resolver:rejecter:)
    public func updateCheckoutEmail(
        controllerId: String,
        email: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.updateCheckoutEmail(
            controllerId: controllerId,
            email: email,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(updateCheckoutShippingAddress:params:resolver:rejecter:)
    public func updateCheckoutShippingAddress(
        controllerId: String,
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.updateCheckoutShippingAddress(
            controllerId: controllerId,
            params: params,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(applyCheckoutPromotionCode:promotionCode:resolver:rejecter:)
    public func applyCheckoutPromotionCode(
        controllerId: String,
        promotionCode: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.applyCheckoutPromotionCode(
            controllerId: controllerId,
            promotionCode: promotionCode,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(removeCheckoutPromotionCode:resolver:rejecter:)
    public func removeCheckoutPromotionCode(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.removeCheckoutPromotionCode(
            controllerId: controllerId,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(clearCheckoutPaymentOption:resolver:rejecter:)
    public func clearCheckoutPaymentOption(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.clearCheckoutPaymentOption(
            controllerId: controllerId,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(confirmCheckout:resolver:rejecter:)
    public func confirmCheckout(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.confirmCheckout(
            controllerId: controllerId,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(presentCheckoutPaymentElement:resolver:rejecter:)
    public func presentCheckoutPaymentElement(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.presentCheckoutPaymentElement(
            controllerId: controllerId,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(presentCheckoutShippingAddressElement:resolver:rejecter:)
    public func presentCheckoutShippingAddressElement(
        controllerId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.presentCheckoutShippingAddressElement(
            controllerId: controllerId,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(runCheckoutServerUpdate:operationId:resolver:rejecter:)
    public func runCheckoutServerUpdate(
        controllerId: String,
        operationId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.runCheckoutServerUpdate(
            controllerId: controllerId,
            operationId: operationId,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(completeCheckoutServerUpdate:operationId:error:resolver:rejecter:)
    public func completeCheckoutServerUpdate(
        controllerId: String,
        operationId: String,
        error: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.completeCheckoutServerUpdate(
            controllerId: controllerId,
            operationId: operationId,
            error: error,
            resolver: resolve,
            rejecter: reject
        )
    }
}
