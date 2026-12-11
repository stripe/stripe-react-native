import Foundation

@objc public protocol StripeSdkEmitter {
    func emitCheckoutServerUpdateRequested(_ value: [String: Any])
    func emitOnConfirmHandlerCallback(_ value: [String: Any])
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any])
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any])
    func emitOnFinancialConnectionsEvent(_ value: [String: Any])
    func emitOnOrderTrackingCallback()
    @objc(emitOnOrderTrackingCallbackPayload:)
    optional func emitOnOrderTrackingCallbackPayload(_ payload: [String: Any])
    func emitOnCustomerAdapterFetchPaymentMethodsCallback()
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any])
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any])
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any])
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback()
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback()
    func emitOnCustomerSessionProviderSetupIntentClientSecret()
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any])
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any])
    func emitEmbeddedPaymentElementWillPresent()
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any])
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any])
    func emitEmbeddedPaymentElementRowSelectionImmediateAction()
    /// Row selection has no payload on the original emitter. The surface id has to
    /// travel with the event or another embedded view will treat it as its own.
    @objc(emitEmbeddedPaymentElementRowSelectionImmediateActionPayload:)
    optional func emitEmbeddedPaymentElementRowSelectionImmediateActionPayload(_ payload: [String: Any])
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any])
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any])
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any])
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any])
    func emitCheckoutControllerDidUpdate(_ value: [String: Any])
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any])
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any])
}

@objc public protocol StripeOnrampSdkEmitter {
    func emitOnCheckoutClientSecretRequested(_ value: [String: Any])
}
