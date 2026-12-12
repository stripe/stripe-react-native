import Foundation
@_spi(ReactNativeSDK) import StripeCore
import StripePayments

/// Bridge error dictionary used by packages that do not link the payments pod.
/// Matches `Errors.createError` from the payments package: the underlying error
/// keeps `stripeErrorCode`, `declineCode`, and `type`.
public enum StripeBridgeError {
    public static let missingInitMessage =
        "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."

    public static func create(_ code: String, _ message: String?) -> NSDictionary {
        let value: NSDictionary = [
            "code": code,
            "message": message ?? NSNull(),
            "localizedMessage": message ?? NSNull(),
            "declineCode": NSNull(),
            "stripeErrorCode": NSNull(),
            "type": NSNull(),
        ]
        return ["error": value]
    }

    public static func create(_ code: String, _ error: NSError?) -> NSDictionary {
        let rootError = root(error)
        let value: NSDictionary = [
            "code": code,
            "message": rootError?.userInfo[STPError.errorMessageKey] ?? rootError?.localizedDescription ?? NSNull(),
            "localizedMessage": rootError?.localizedDescription ?? NSNull(),
            "declineCode": rootError?.userInfo[STPError.stripeDeclineCodeKey] ?? NSNull(),
            "stripeErrorCode": rootError?.userInfo[STPError.stripeErrorCodeKey] ?? NSNull(),
            "type": rootError?.userInfo[STPError.stripeErrorTypeKey] ?? NSNull(),
        ]
        return ["error": value]
    }

    public static func create(_ code: String, _ error: Error) -> NSDictionary {
        if let stripeError = error as? StripeError {
            return create(code, NSError.stp_error(from: stripeError))
        }
        return create(code, error as NSError?)
    }

    private static func root(_ error: NSError?) -> NSError? {
        if let underlyingError = error?.userInfo[NSUnderlyingErrorKey] as? NSError {
            return root(underlyingError)
        }
        return error
    }
}
