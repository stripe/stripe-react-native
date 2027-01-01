import Foundation

@objc public protocol StripeSdkEmitter {
    func emitCheckoutServerUpdateRequested(_ value: [String: Any])
    func emitOnConfirmHandlerCallback(_ value: [String: Any])
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any])
    func emitOnFinancialConnectionsEvent(_ value: [String: Any])
    func emitOnOrderTrackingCallback()
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any])
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any])
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any])
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any])
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any])
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any])
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any])
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any])
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any])
    func emitEmbeddedPaymentElementWillPresent(_ value: [String: Any])
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any])
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any])
    func emitEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any])
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any])
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any])
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any])
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any])
    func emitCheckoutControllerDidUpdate(_ value: [String: Any])
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any])
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any])
}

@objc public protocol StripePaymentsTypedEmitter {
    func emitOnConfirmHandlerCallback(_ value: [String: Any])
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any])
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any])
    func emitOnOrderTrackingCallback(_ value: [String: Any])
}
