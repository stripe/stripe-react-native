@_spi(ReactNativeSDK) import StripeCore
import StripePayments
@testable import StripeReactNativeCore
import XCTest

class ErrorsTests: XCTestCase {
    func test_clientSecretValidators_acceptKnownShapesAndRejectOthers() {
        let cases: [(String, Bool, Bool, Bool)] = [
            ("pi_123_secret_abc", true, false, false),
            ("seti_123_secret_abc", false, true, false),
            ("ek_live_123", false, false, true),
            ("uk_live_123", false, false, true),
            ("not-a-secret", false, false, false),
            ("", false, false, false),
        ]
        for (secret, pi, seti, ek) in cases {
            XCTAssertEqual(Errors.isPIClientSecretValid(clientSecret: secret), pi, secret)
            XCTAssertEqual(Errors.isSetiClientSecretValid(clientSecret: secret), seti, secret)
            XCTAssertEqual(Errors.isEKClientSecretValid(clientSecret: secret), ek, secret)
        }
    }

    func test_createError_messageNilAndPresent() {
        let missing = Errors.createError("Failed", nil as String?)
        let missingError = missing["error"] as? NSDictionary
        XCTAssertTrue(missingError?["message"] is NSNull)

        let present = Errors.createError("Canceled", "user canceled")
        let presentError = present["error"] as? NSDictionary
        XCTAssertEqual(presentError?["code"] as? String, "Canceled")
        XCTAssertEqual(presentError?["message"] as? String, "user canceled")
    }

    func test_createError_nsErrorUsesRootAndUnknownFields() {
        let root = NSError(
            domain: "stripe",
            code: 1,
            userInfo: [
                STPError.errorMessageKey: "root message",
                STPError.stripeDeclineCodeKey: "generic_decline",
                STPError.stripeErrorCodeKey: "card_declined",
                STPError.stripeErrorTypeKey: "card_error",
            ]
        )
        let wrapped = NSError(
            domain: "wrapper",
            code: 2,
            userInfo: [NSUnderlyingErrorKey: root, NSLocalizedDescriptionKey: "Try again"]
        )
        let mapped = Errors.createError("Failed", wrapped)["error"] as? NSDictionary
        XCTAssertEqual(mapped?["message"] as? String, "root message")
        XCTAssertEqual(mapped?["declineCode"] as? String, "generic_decline")
        XCTAssertEqual(mapped?["stripeErrorCode"] as? String, "card_declined")
        XCTAssertEqual(mapped?["type"] as? String, "card_error")

        let plain = Errors.createError("Failed", NSError(domain: "plain", code: 3, userInfo: [
            NSLocalizedDescriptionKey: "plain failure",
        ]))["error"] as? NSDictionary
        XCTAssertEqual(plain?["message"] as? String, "plain failure")
        XCTAssertTrue(plain?["declineCode"] is NSNull)
    }

    func test_createError_lastIntentErrorsAndNil() throws {
        let payment = try XCTUnwrap(
            STPPaymentIntentLastPaymentError.decodedObject(fromAPIResponse: [
                "type": "card_error",
                "code": "card_declined",
                "decline_code": "generic_decline",
                "message": "declined",
            ])
        )
        let mappedPayment = Errors.createError("Failed", payment)["error"] as? NSDictionary
        XCTAssertEqual(mappedPayment?["type"] as? String, "card_error")
        XCTAssertEqual(mappedPayment?["stripeErrorCode"] as? String, "card_declined")

        let missingPayment = Errors.createError("Failed", nil as STPPaymentIntentLastPaymentError?)
        XCTAssertTrue((missingPayment["error"] as? NSDictionary)?["message"] is NSNull)

        let setup = try XCTUnwrap(
            STPSetupIntentLastSetupError.decodedObject(fromAPIResponse: [
                "type": "authentication_error",
                "code": "setup_intent_authentication_failure",
                "message": "auth failed",
            ])
        )
        let mappedSetup = Errors.createError("Failed", setup)["error"] as? NSDictionary
        XCTAssertEqual(mappedSetup?["type"] as? String, "authentication_error")

        let missingSetup = Errors.createError("Failed", nil as STPSetupIntentLastSetupError?)
        XCTAssertTrue((missingSetup["error"] as? NSDictionary)?["type"] is NSNull)
    }

    func test_createError_swiftErrorAndMismatch() {
        let mapped = Errors.createError("Failed", NSError(domain: "swift", code: 9, userInfo: [
            NSLocalizedDescriptionKey: "swift failure",
        ]) as Error)["error"] as? NSDictionary
        XCTAssertEqual(mapped?["message"] as? String, "swift failure")

        let mismatch = ProcessClientGuard.ClientMismatch(message: "wrong client")
        let mappedMismatch = Errors.createClientMismatchError(mismatch)["error"] as? NSDictionary
        XCTAssertEqual(mappedMismatch?["code"] as? String, "Failed")
        XCTAssertEqual(mappedMismatch?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertEqual(mappedMismatch?["message"] as? String, "wrong client")
        XCTAssertTrue((Errors.MISSING_INIT_ERROR["error"] as? NSDictionary)?["message"] is String)
    }
}
