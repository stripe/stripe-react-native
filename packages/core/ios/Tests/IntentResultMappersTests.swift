import StripePayments
import StripeReactNativeCore
import XCTest

/// Financial connections maps PaymentIntent and SetupIntent results through
/// core. These assertions lock the dictionary shape those results use.
final class IntentResultMappersTests: XCTestCase {
    func test_mapCaptureAndConfirmationMethods() {
        XCTAssertEqual(IntentResultMappers.mapCaptureMethod(.automatic), "Automatic")
        XCTAssertEqual(IntentResultMappers.mapCaptureMethod(.manual), "Manual")
        XCTAssertEqual(IntentResultMappers.mapCaptureMethod(.automaticAsync), "Unknown")
        XCTAssertEqual(IntentResultMappers.mapCaptureMethod(nil), "Unknown")

        XCTAssertEqual(IntentResultMappers.mapConfirmationMethod(.automatic), "Automatic")
        XCTAssertEqual(IntentResultMappers.mapConfirmationMethod(.manual), "Manual")
        XCTAssertEqual(IntentResultMappers.mapConfirmationMethod(nil), "Unknown")
    }

    func test_mapFromPaymentIntent_mapsUSBankAccountAndMicrodeposits() throws {
        let paymentIntent = try XCTUnwrap(
            STPPaymentIntent.decodedObject(fromAPIResponse: [
                "id": "pi_123",
                "client_secret": "pi_secret",
                "amount": 5000,
                "currency": "usd",
                "status": "requires_action",
                "livemode": false,
                "created": 1_700_000_000.0,
                "capture_method": "automatic",
                "confirmation_method": "automatic",
                "payment_method": [
                    "id": "pm_123",
                    "created": NSNumber(value: 1_700_000_000),
                    "livemode": false,
                    "type": "us_bank_account",
                    "us_bank_account": [
                        "account_holder_type": "individual",
                        "account_type": "checking",
                        "bank_name": "Bank of Testing",
                        "fingerprint": "fp_123",
                        "last4": "6789",
                        "routing_number": "110000000",
                    ],
                ],
                "next_action": [
                    "type": "verify_with_microdeposits",
                    "verify_with_microdeposits": [
                        "arrival_date": NSNumber(value: 1_700_000_200),
                        "hosted_verification_url": "https://stripe.test/verify",
                        "microdeposit_type": "descriptor_code",
                    ],
                ],
            ])
        )

        let mapped = IntentResultMappers.mapFromPaymentIntent(paymentIntent: paymentIntent)

        XCTAssertEqual(mapped["id"] as? String, "pi_123")
        XCTAssertEqual(mapped["clientSecret"] as? String, "pi_secret")
        XCTAssertEqual(mapped["currency"] as? String, "usd")
        XCTAssertEqual(mapped["status"] as? String, "RequiresAction")
        XCTAssertEqual((mapped["amount"] as? NSNumber)?.intValue, 5000)
        XCTAssertEqual(mapped["created"] as? String, "1700000000000")
        XCTAssertEqual(mapped["captureMethod"] as? String, "Automatic")
        XCTAssertEqual(mapped["confirmationMethod"] as? String, "Automatic")
        XCTAssertEqual(mapped["paymentMethodId"] as? String, "pm_123")
        XCTAssertTrue(mapped["lastPaymentError"] is NSNull)

        let method = try XCTUnwrap(mapped["paymentMethod"] as? NSDictionary)
        XCTAssertEqual(method["paymentMethodType"] as? String, "USBankAccount")
        let bank = try XCTUnwrap(method["USBankAccount"] as? NSDictionary)
        XCTAssertEqual(bank["last4"] as? String, "6789")
        XCTAssertEqual(bank["bankName"] as? String, "Bank of Testing")
        XCTAssertEqual(bank["routingNumber"] as? String, "110000000")
        XCTAssertEqual(bank["accountHolderType"] as? String, "Individual")
        XCTAssertEqual(bank["accountType"] as? String, "Checking")

        let next = try XCTUnwrap(mapped["nextAction"] as? NSDictionary)
        XCTAssertEqual(next["type"] as? String, "verifyWithMicrodeposits")
        XCTAssertEqual(next["redirectUrl"] as? String, "https://stripe.test/verify")
        XCTAssertEqual(next["microdepositType"] as? String, "descriptorCode")
        let arrival = Date(timeIntervalSince1970: 1_700_000_200)
        XCTAssertEqual(next["arrivalDate"] as? String, arrival.timeIntervalSince1970.description)
    }

    func test_mapFromSetupIntent_mapsUSBankAccountUsage() throws {
        let setupIntent = try XCTUnwrap(
            STPSetupIntent.decodedObject(fromAPIResponse: [
                "id": "seti_123",
                "client_secret": "seti_secret",
                "status": "processing",
                "created": NSNumber(value: 1_700_000_000),
                "livemode": true,
                "payment_method_types": ["us_bank_account"],
                "usage": "off_session",
                "description": "Save",
                "payment_method": "pm_456",
            ])
        )

        let mapped = IntentResultMappers.mapFromSetupIntent(setupIntent: setupIntent)

        XCTAssertEqual(mapped["id"] as? String, "seti_123")
        XCTAssertEqual(mapped["clientSecret"] as? String, "seti_secret")
        XCTAssertEqual(mapped["status"] as? String, "Processing")
        XCTAssertEqual(mapped["description"] as? String, "Save")
        XCTAssertEqual(mapped["livemode"] as? Bool, true)
        XCTAssertEqual(mapped["usage"] as? String, "OffSession")
        XCTAssertEqual(mapped["paymentMethodId"] as? String, "pm_456")
        XCTAssertEqual(mapped["created"] as? String, "1700000000000")
        XCTAssertEqual(mapped["paymentMethodTypes"] as? [String], ["USBankAccount"])
        XCTAssertTrue(mapped["lastSetupError"] is NSNull)
        XCTAssertTrue(mapped["paymentMethod"] is NSNull)
    }
}
