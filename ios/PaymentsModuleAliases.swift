import StripeReactNativePayments

// Root Swift keeps calling these names. The types live in the payments module.
// Avoids importing the payments module in every root file.
typealias Mappers = StripeReactNativePayments.Mappers
typealias PaymentSheetAppearance = StripeReactNativePayments.PaymentSheetAppearance
typealias Errors = StripeReactNativePayments.Errors
typealias ErrorType = StripeReactNativePayments.ErrorType
typealias ApplePayUtils = StripeReactNativePayments.ApplePayUtils
