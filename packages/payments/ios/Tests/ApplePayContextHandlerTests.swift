import Foundation
import PassKit
import StripeApplePay
@testable @_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) import StripeCore
@testable import StripeReactNativePayments
import XCTest

@MainActor
class ApplePayContextHandlerTests: XCTestCase {
    func test_createPlatformPayPaymentMethod_withoutApplePay_resolvesMissingParameter() throws {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: [:],
            usesDeprecatedTokenFlow: false,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["message"] as? String, "You must provide the `applePay` parameter.")
    }

    func test_confirmPlatformPay_withoutApplePay_resolvesMissingParameter() throws {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.confirmPlatformPay(
            clientSecret: "pi_test_secret",
            params: [:],
            isPaymentIntent: true,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["message"] as? String, "You must provide the `applePay` parameter.")
    }

    func test_didCompleteWithApiError_fillsStripeErrorFieldsOnConfirmPromise() throws {
        let sdk = StripeSdkImpl()
        let handler = ApplePayContextHandler(sdk: sdk)
        let context = try makeApplePayContext(delegate: handler)
        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        sdk.confirmApplePayPaymentClientSecret = "pi_test_secret"

        let apiError = try StripeJSONDecoder().decode(
            StripeAPIError.self,
            from: JSONSerialization.data(withJSONObject: [
                "type": "card_error",
                "code": "card_declined",
                "decline_code": "insufficient_funds",
                "message": "Your card was declined.",
            ])
        )
        handler.applePayContext(
            context,
            didCompleteWith: .error,
            error: StripeError.apiError(apiError)
        )

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Failed")
        XCTAssertEqual(error["stripeErrorCode"] as? String, "card_declined")
        XCTAssertEqual(error["declineCode"] as? String, "insufficient_funds")
        XCTAssertEqual(error["type"] as? String, "card_error")
    }

    func test_didCompleteWithUserCancellation_resolvesCanceled() throws {
        let sdk = StripeSdkImpl()
        let handler = ApplePayContextHandler(sdk: sdk)
        let context = try makeApplePayContext(delegate: handler)
        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        sdk.confirmApplePayPaymentClientSecret = "pi_test_secret"

        handler.applePayContext(context, didCompleteWith: .userCancellation, error: nil)

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
    }

    func test_didCreatePaymentMethod_returnsClientSecret() async throws {
        let sdk = StripeSdkImpl()
        let handler = ApplePayContextHandler(sdk: sdk)
        let context = try makeApplePayContext(delegate: handler)
        sdk.confirmApplePayPaymentClientSecret = "pi_test_secret"
        let paymentMethod = try StripeJSONDecoder().decode(
            StripeAPI.PaymentMethod.self,
            from: JSONSerialization.data(withJSONObject: [
                "id": "pm_test",
                "created": 0,
                "livemode": false,
                "type": "card",
            ])
        )

        let clientSecret = try await handler.applePayContext(
            context,
            didCreatePaymentMethod: paymentMethod,
            paymentInformation: PKPayment()
        )

        XCTAssertEqual(clientSecret, "pi_test_secret")
    }

    private func makeApplePayContext(delegate: ApplePayContextDelegate) throws -> STPApplePayContext {
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.com.stripe.test"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = [.capability3DS]
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Total", amount: 10)]
        return try XCTUnwrap(STPApplePayContext(paymentRequest: request, delegate: delegate))
    }
}
