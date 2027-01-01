import Foundation
@testable import stripe_react_native
@testable import StripeReactNativePayments

/// Records the events a runner needs to assert; the rest are ignored.
final class BridgeRecordingEmitter: NSObject, StripeSdkEmitter {
    private(set) var events: [String: Any] = [:]

    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) { events["loadingFailed"] = value }

    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any]) {
        events["onPlatformPayConfirmHandlerCallback"] = value
    }
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback() {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) {}
    // The adapter emits these off the main thread, and the runner reads them on it.
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {
        DispatchQueue.main.async { self.events["attach"] = value }
    }
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {
        DispatchQueue.main.async { self.events["detach"] = value }
    }
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementWillPresent(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}
