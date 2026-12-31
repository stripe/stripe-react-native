import Foundation
@_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet
@_spi(CardFundingFilteringPrivatePreview) import StripeReactNativePayments

// Root Embedded, Customer Sheet, Checkout, and Link still call these helpers.
// The implementations moved with Payment Sheet.
extension StripeSdkImpl {
    static func computeCardBrandAcceptance(params: NSDictionary, key: String = "cardBrandAcceptance") -> PaymentSheet.CardBrandAcceptance {
        StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params, key: key)
    }

    internal static func computeAllowedCardFundingTypes(params: NSDictionary) -> PaymentSheet.CardFundingType? {
        StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
    }

    static func mapToCollectionMode(str: String?) -> PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode {
        StripeReactNativePayments.StripeSdkImpl.mapToCollectionMode(str: str)
    }

    static func mapToAddressCollectionMode(str: String?) -> PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode {
        StripeReactNativePayments.StripeSdkImpl.mapToAddressCollectionMode(str: str)
    }

    static func mapToLinkDisplay(value: String?) -> PaymentSheet.LinkConfiguration.Display {
        StripeReactNativePayments.StripeSdkImpl.mapToLinkDisplay(value: value)
    }

    func buildIntentConfiguration(
        intentConfigurationParams: NSDictionary
    ) -> Result<PaymentSheet.IntentConfiguration, StripeReactNativePayments.StripeSdkImpl.IntentConfigurationParamsError> {
        StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(
            intentConfigurationParams: intentConfigurationParams
        )
    }

    func buildCustomerHandlersForPaymentSheet(applePayParams: NSDictionary) -> PaymentSheet.ApplePayConfiguration.Handlers? {
        StripeReactNativePayments.StripeSdkImpl.shared.buildCustomerHandlersForPaymentSheet(applePayParams: applePayParams)
    }

    static func parseCustomPaymentMethods(from config: NSDictionary) -> [StripeReactNativePayments.StripeSdkImpl.ParsedCustomPaymentMethod] {
        StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: config)
    }

    static func createCustomPaymentMethodConfirmHandler() -> PaymentSheet.CustomPaymentMethodConfiguration.CustomPaymentMethodConfirmHandler {
        StripeReactNativePayments.StripeSdkImpl.createCustomPaymentMethodConfirmHandler(
            sdkImpl: StripeReactNativePayments.StripeSdkImpl.shared
        )
    }
}
