import Foundation
import React
import StripeReactNativePayments

// Root Customer Sheet methods forward to the payments StripeSdkImpl.
extension StripeSdkImpl {
    @objc(initCustomerSheet:customerAdapterOverrides:resolver:rejecter:)
    public func initCustomerSheet(
        params: NSDictionary,
        customerAdapterOverrides: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.initCustomerSheet(
            params: params,
            customerAdapterOverrides: customerAdapterOverrides,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(presentCustomerSheet:resolver:rejecter:)
    public func presentCustomerSheet(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.presentCustomerSheet(
            params: params,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(retrieveCustomerSheetPaymentOptionSelection:rejecter:)
    public func retrieveCustomerSheetPaymentOptionSelection(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.retrieveCustomerSheetPaymentOptionSelection(
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(customerAdapterFetchPaymentMethodsCallback:resolver:rejecter:)
    public func customerAdapterFetchPaymentMethodsCallback(
        paymentMethods: [NSDictionary],
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.customerAdapterFetchPaymentMethodsCallback(
            paymentMethods: paymentMethods,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(customerAdapterAttachPaymentMethodCallback:resolver:rejecter:)
    public func customerAdapterAttachPaymentMethodCallback(
        unusedPaymentMethod: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.customerAdapterAttachPaymentMethodCallback(
            unusedPaymentMethod: unusedPaymentMethod,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(customerAdapterDetachPaymentMethodCallback:resolver:rejecter:)
    public func customerAdapterDetachPaymentMethodCallback(
        unusedPaymentMethod: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.customerAdapterDetachPaymentMethodCallback(
            unusedPaymentMethod: unusedPaymentMethod,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(customerAdapterSetSelectedPaymentOptionCallback:rejecter:)
    public func customerAdapterSetSelectedPaymentOptionCallback(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.customerAdapterSetSelectedPaymentOptionCallback(
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(customerAdapterFetchSelectedPaymentOptionCallback:resolver:rejecter:)
    public func customerAdapterFetchSelectedPaymentOptionCallback(
        paymentOption: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.customerAdapterFetchSelectedPaymentOptionCallback(
            paymentOption: paymentOption,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(customerAdapterSetupIntentClientSecretForCustomerAttachCallback:resolver:rejecter:)
    public func customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
        clientSecret: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
            clientSecret: clientSecret,
            resolver: resolve,
            rejecter: reject
        )
    }

    @objc(clientSecretProviderSetupIntentClientSecretCallback:resolver:rejecter:)
    public func clientSecretProviderSetupIntentClientSecretCallback(
        setupIntentClientSecret: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.clientSecretProviderSetupIntentClientSecretCallback(
            setupIntentClientSecret: setupIntentClientSecret,
            resolver: resolve,
            rejecter: reject
        )
    }

    @MainActor
    @objc(clientSecretProviderCustomerSessionClientSecretCallback:resolver:rejecter:)
    public func clientSecretProviderCustomerSessionClientSecretCallback(
        customerSessionClientSecretDict: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        StripeReactNativePayments.StripeSdkImpl.shared.clientSecretProviderCustomerSessionClientSecretCallback(
            customerSessionClientSecretDict: customerSessionClientSecretDict,
            resolver: resolve,
            rejecter: reject
        )
    }
}
