import Foundation
import React
@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripePaymentSheet

enum CheckoutBridgeError: LocalizedError {
    case confirmationInProgress
    case destroyed

    var errorDescription: String? {
        switch self {
        case .confirmationInProgress:
            return "A Checkout confirmation is already in progress."
        case .destroyed:
            return "This Checkout controller was destroyed."
        }
    }
}

func checkoutErrorCode(for error: Error) -> String {
    error is CancellationError ? "Canceled" : "Failed"
}

/// Adds the customer-facing message that JavaScript reads from a rejection's `userInfo` and
/// exposes as the error's `localizedMessage`.
func checkoutRejectionError(_ error: Error) -> NSError {
    let nsError = error as NSError
    var userInfo = nsError.userInfo
    userInfo["localizedMessage"] = checkoutLocalizedMessage(for: error)
    return NSError(domain: nsError.domain, code: nsError.code, userInfo: userInfo)
}

/// The rejection error for a bridge precondition failure, such as a missing controller, which has
/// no underlying error. Customers see a generic message.
func checkoutRejectionError() -> NSError {
    // Keep the domain React Native reports for rejections without an error.
    NSError(domain: RCTErrorDomain, code: 0, userInfo: ["localizedMessage": checkoutUnexpectedErrorMessage()])
}

/// The generic message customers see when a failure has no customer-facing message of its own.
func checkoutUnexpectedErrorMessage() -> String {
    NSError.stp_unexpectedErrorMessage()
}

/// Returns the message to display to the customer for a Checkout failure.
func checkoutLocalizedMessage(for error: Error) -> String {
    switch error {
    case is CancellationError, is CheckoutBridgeError, is CheckoutConfigurationMapperError:
        // Bridge errors describe integration problems, so customers see the same generic message
        // native Checkout falls back to.
        return checkoutUnexpectedErrorMessage()
    default:
        // Native Checkout vends its customer-facing message as the localized description. It uses the
        // server's message for Stripe API errors and a generic message otherwise.
        return error.localizedDescription
    }
}

/// Returns the debug description of a native Checkout error whose localized description is the generic
/// customer-facing message, so JavaScript can expose what went wrong as the error's diagnostic
/// `message`. Returns `nil` for other errors, whose localized description already describes the
/// failure, and for `NSError`s, whose debug description only restates their domain, code, and user info.
func checkoutDebugDescription(for error: Error) -> String? {
    // Check the error type's own conformance. The compiler treats a conditional cast as always
    // succeeding, because every Swift error bridges to `NSError`, which conforms.
    let errorType = type(of: error)
    guard error.localizedDescription == checkoutUnexpectedErrorMessage(),
          !(errorType is NSError.Type),
          errorType is CustomDebugStringConvertible.Type else {
        return nil
    }
    return String(reflecting: error)
}

/// Promise reject `message` for a Checkout bridge failure: prefer the diagnostic debug description
/// when the customer-facing localized description is the generic fallback.
func checkoutRejectMessage(for error: Error) -> String {
    checkoutDebugDescription(for: error) ?? error.localizedDescription
}
