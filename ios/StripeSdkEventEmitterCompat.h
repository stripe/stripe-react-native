// This is a compat layer for new architecture event emitters on React Native < 0.80.
// It avoids crashes when setting the generated event emitter callback by using RCTEventEmitter.

#import <React/RCTEventEmitter.h>

@interface StripeSdkEventEmitterCompat : RCTEventEmitter

- (void)emitOnConfirmHandlerCallback:(NSDictionary *)value;
- (void)emitOnConfirmationTokenHandlerCallback:(NSDictionary *)value;
- (void)emitOnFinancialConnectionsEvent:(NSDictionary *)value;
- (void)emitOnOrderTrackingCallback;
- (void)emitOnCustomerAdapterFetchPaymentMethodsCallback:(NSDictionary *)value;
- (void)emitOnCustomerAdapterAttachPaymentMethodCallback:(NSDictionary *)value;
- (void)emitOnCustomerAdapterDetachPaymentMethodCallback:(NSDictionary *)value;
- (void)emitOnCustomerAdapterSetSelectedPaymentOptionCallback:(NSDictionary *)value;
- (void)emitOnCustomerAdapterFetchSelectedPaymentOptionCallback:(NSDictionary *)value;
- (void)emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback:(NSDictionary *)value;
- (void)emitOnCustomerSessionProviderSetupIntentClientSecret:(NSDictionary *)value;
- (void)emitOnCustomerSessionProviderCustomerSessionClientSecret:(NSDictionary *)value;
- (void)emitEmbeddedPaymentElementDidUpdateHeight:(NSDictionary *)value;
- (void)emitEmbeddedPaymentElementWillPresent:(NSDictionary *)value;
- (void)emitEmbeddedPaymentElementDidUpdatePaymentOption:(NSDictionary *)value;
- (void)emitEmbeddedPaymentElementFormSheetConfirmComplete:(NSDictionary *)value;
- (void)emitEmbeddedPaymentElementRowSelectionImmediateAction:(NSDictionary *)value;
- (void)emitEmbeddedPaymentElementLoadingFailed:(NSDictionary *)value;
- (void)emitOnCustomPaymentMethodConfirmHandlerCallback:(NSDictionary *)value;
- (void)emitOnCheckoutClientSecretRequested:(NSDictionary *)value;
- (void)emitPaymentMethodMessagingElementDidUpdateHeight:(NSDictionary *)value;
- (void)emitPaymentMethodMessagingElementConfigureResult:(NSDictionary *)value;
- (void)emitCheckoutControllerDidUpdate:(NSDictionary *)value;
- (void)emitCheckoutControllerDidSelectPaymentOption:(NSDictionary *)value;
- (void)emitCheckoutExpressCheckoutDidComplete:(NSDictionary *)value;
- (void)emitCheckoutServerUpdateRequested:(NSDictionary *)value;
@end
