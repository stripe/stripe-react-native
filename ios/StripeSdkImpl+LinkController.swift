import Foundation
import React
import StripeReactNativePayments

// Root Link Controller methods forward to the payments StripeSdkImpl.
extension StripeSdkImpl {
    @objc(initLinkController:resolver:rejecter:)
    public func initLinkController(
        _ params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.initLinkController(
            params,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(presentLinkController:rejecter:)
    public func presentLinkController(
        _ resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.presentLinkController(
            resolve,
            rejecter: reject
        )
    }

    @objc(confirmLinkControllerSetupIntent:resolver:rejecter:)
    public func confirmLinkControllerSetupIntent(
        _ params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.confirmLinkControllerSetupIntent(
            params,
            resolver: resolve,
            rejecter: reject
        )
    }
}
