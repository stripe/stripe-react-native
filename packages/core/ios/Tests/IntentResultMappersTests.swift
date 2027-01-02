@_spi(ReactNativeSDK) import StripeCore
import StripePayments
@testable import StripeReactNativeCore
import XCTest

class IntentResultMappersTests: XCTestCase {

    func test_mapFromAddress_nilInput_returnsMapWithNSNulls() {
        let result = IntentResultMappers.mapFromAddress(address: nil)

        XCTAssertNotNil(result)
        XCTAssertTrue(result["city"] is NSNull)
        XCTAssertTrue(result["postalCode"] is NSNull)
        XCTAssertTrue(result["country"] is NSNull)
        XCTAssertTrue(result["line1"] is NSNull)
        XCTAssertTrue(result["line2"] is NSNull)
        XCTAssertTrue(result["state"] is NSNull)
    }

    func test_mapFromAddress_fullAddress_returnsCompleteMap() {
        let address = STPAddress()
        address.city = "San Francisco"
        address.country = "US"
        address.line1 = "123 Main St"
        address.line2 = "Apt 4"
        address.postalCode = "94111"
        address.state = "CA"

        let result = IntentResultMappers.mapFromAddress(address: address)

        XCTAssertEqual(result["city"] as? String, "San Francisco")
        XCTAssertEqual(result["country"] as? String, "US")
        XCTAssertEqual(result["line1"] as? String, "123 Main St")
        XCTAssertEqual(result["line2"] as? String, "Apt 4")
        XCTAssertEqual(result["postalCode"] as? String, "94111")
        XCTAssertEqual(result["state"] as? String, "CA")
    }

    func test_mapFromAddress_partialAddress_returnsPartialMapWithNSNulls() {
        let address = STPAddress()
        address.city = "New York"
        address.postalCode = "10001"

        let result = IntentResultMappers.mapFromAddress(address: address)

        XCTAssertEqual(result["city"] as? String, "New York")
        XCTAssertEqual(result["postalCode"] as? String, "10001")
        XCTAssertTrue(result["country"] is NSNull)
        XCTAssertTrue(result["line1"] is NSNull)
        XCTAssertTrue(result["line2"] is NSNull)
        XCTAssertTrue(result["state"] is NSNull)
    }

    func test_mapFromBillingDetails_nilInput_returnsMapWithNSNulls() {
        let result = IntentResultMappers.mapFromBillingDetails(billingDetails: nil)

        XCTAssertNotNil(result)
        XCTAssertTrue(result["email"] is NSNull)
        XCTAssertTrue(result["phone"] is NSNull)
        XCTAssertTrue(result["name"] is NSNull)

        let address = result["address"] as? NSDictionary
        XCTAssertNotNil(address)
        XCTAssertTrue(address?["city"] is NSNull)
        XCTAssertTrue(address?["postalCode"] is NSNull)
        XCTAssertTrue(address?["country"] is NSNull)
        XCTAssertTrue(address?["line1"] is NSNull)
        XCTAssertTrue(address?["line2"] is NSNull)
        XCTAssertTrue(address?["state"] is NSNull)
    }

    func test_mapFromBillingDetails_fullDetails_returnsCompleteMap() {
        let billingDetails = STPPaymentMethodBillingDetails()
        billingDetails.name = "John Doe"
        billingDetails.email = "john@example.com"
        billingDetails.phone = "+1234567890"

        let address = STPPaymentMethodAddress()
        address.city = "San Francisco"
        address.country = "US"
        address.line1 = "123 Main St"
        address.line2 = "Apt 4"
        address.postalCode = "94111"
        address.state = "CA"
        billingDetails.address = address

        let result = IntentResultMappers.mapFromBillingDetails(billingDetails: billingDetails)

        XCTAssertEqual(result["name"] as? String, "John Doe")
        XCTAssertEqual(result["email"] as? String, "john@example.com")
        XCTAssertEqual(result["phone"] as? String, "+1234567890")

        let addressResult = result["address"] as? NSDictionary
        XCTAssertNotNil(addressResult)
        XCTAssertEqual(addressResult?["city"] as? String, "San Francisco")
        XCTAssertEqual(addressResult?["country"] as? String, "US")
        XCTAssertEqual(addressResult?["line1"] as? String, "123 Main St")
        XCTAssertEqual(addressResult?["line2"] as? String, "Apt 4")
        XCTAssertEqual(addressResult?["postalCode"] as? String, "94111")
        XCTAssertEqual(addressResult?["state"] as? String, "CA")
    }

    func test_mapFromBillingDetails_partialDetails_returnsPartialMapWithNSNulls() {
        let billingDetails = STPPaymentMethodBillingDetails()
        billingDetails.name = "Jane Smith"

        let result = IntentResultMappers.mapFromBillingDetails(billingDetails: billingDetails)

        XCTAssertEqual(result["name"] as? String, "Jane Smith")
        XCTAssertTrue(result["email"] is NSNull)
        XCTAssertTrue(result["phone"] is NSNull)
    }

    func test_mapFromCardBrand_allBrands_returnsCorrectStrings() {
        XCTAssertEqual(IntentResultMappers.mapFromCardBrand(STPCardBrand.visa), "Visa")
        XCTAssertEqual(IntentResultMappers.mapFromCardBrand(STPCardBrand.amex), "AmericanExpress")
        XCTAssertEqual(IntentResultMappers.mapFromCardBrand(STPCardBrand.mastercard), "MasterCard")
        XCTAssertEqual(IntentResultMappers.mapFromCardBrand(STPCardBrand.discover), "Discover")
        XCTAssertEqual(IntentResultMappers.mapFromCardBrand(STPCardBrand.JCB), "JCB")
        XCTAssertEqual(IntentResultMappers.mapFromCardBrand(STPCardBrand.dinersClub), "DinersClub")
        XCTAssertEqual(IntentResultMappers.mapFromCardBrand(STPCardBrand.unionPay), "UnionPay")
        XCTAssertEqual(IntentResultMappers.mapFromCardBrand(STPCardBrand.unknown), "Unknown")
    }

    func test_mapPaymentMethodType_cardTypes_returnsCorrectStrings() {
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .card), "Card")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .alipay), "Alipay")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .iDEAL), "Ideal")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .multibanco), "Multibanco")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .SEPADebit), "SepaDebit")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .USBankAccount), "USBankAccount")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .payPal), "PayPal")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .affirm), "Affirm")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .cashApp), "CashApp")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .klarna), "Klarna")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .payByBank), "PayByBank")
    }

    func test_mapToPaymentMethodType_allValidStrings_returnsCorrectTypes() {
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "Card"), STPPaymentMethodType.card)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "Alipay"), STPPaymentMethodType.alipay)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "Ideal"), STPPaymentMethodType.iDEAL)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "Multibanco"), STPPaymentMethodType.multibanco)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "SepaDebit"), STPPaymentMethodType.SEPADebit)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "USBankAccount"), STPPaymentMethodType.USBankAccount)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "PayPal"), STPPaymentMethodType.payPal)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "Affirm"), STPPaymentMethodType.affirm)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "CashApp"), STPPaymentMethodType.cashApp)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "Klarna"), STPPaymentMethodType.klarna)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "PayByBank"), STPPaymentMethodType.payByBank)
    }

    func test_mapToPaymentMethodType_invalidString_returnsUnknown() {
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "InvalidType"), STPPaymentMethodType.unknown)
    }

    func test_mapToPaymentMethodType_nilInput_returnsNil() {
        XCTAssertNil(IntentResultMappers.mapToPaymentMethodType(type: nil))
    }

    func test_mapNextAction_multibancoDisplayDetails_returnsVoucherDetails() throws {
        let nextAction = try XCTUnwrap(
            STPIntentAction.decodedObject(fromAPIResponse: [
                "multibanco_display_details": [
                    "entity": "1234",
                    "reference": "123456789",
                    "expires_at": 1_714_405_124,
                    "hosted_voucher_url": "https://payments.stripe.com/multibanco/voucher",
                ],
                "type": "multibanco_display_details",
            ])
        )

        let result = try XCTUnwrap(IntentResultMappers.mapNextAction(nextAction: nextAction))

        XCTAssertEqual(result["type"] as? String, "multibanco")
        XCTAssertEqual(result["entity"] as? String, "1234")
        XCTAssertEqual(result["reference"] as? String, "123456789")
        XCTAssertEqual(result["expiresAt"] as? Double, 1_714_405_124)
        XCTAssertEqual(
            result["voucherURL"] as? String,
            "https://payments.stripe.com/multibanco/voucher"
        )
    }

    func test_mapFromUSBankAccountHolderType_allTypes_returnsCorrectStrings() {
        XCTAssertEqual(IntentResultMappers.mapFromUSBankAccountHolderType(type: .company), "Company")
        XCTAssertEqual(IntentResultMappers.mapFromUSBankAccountHolderType(type: .individual), "Individual")
        XCTAssertEqual(IntentResultMappers.mapFromUSBankAccountHolderType(type: .unknown), "Unknown")
    }

    func test_mapFromUSBankAccountType_allTypes_returnsCorrectStrings() {
        XCTAssertEqual(IntentResultMappers.mapFromUSBankAccountType(type: .savings), "Savings")
        XCTAssertEqual(IntentResultMappers.mapFromUSBankAccountType(type: .checking), "Checking")
        XCTAssertEqual(IntentResultMappers.mapFromUSBankAccountType(type: .unknown), "Unknown")
    }

    func test_mapIntentStatus_paymentIntent_allStatuses() {
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPPaymentIntentStatus.succeeded), "Succeeded")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPPaymentIntentStatus.requiresPaymentMethod), "RequiresPaymentMethod")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPPaymentIntentStatus.requiresConfirmation), "RequiresConfirmation")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPPaymentIntentStatus.canceled), "Canceled")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPPaymentIntentStatus.processing), "Processing")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPPaymentIntentStatus.requiresAction), "RequiresAction")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPPaymentIntentStatus.requiresCapture), "RequiresCapture")
    }

    func test_mapIntentStatus_setupIntent_allStatuses() {
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPSetupIntentStatus.succeeded), "Succeeded")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPSetupIntentStatus.requiresPaymentMethod), "RequiresPaymentMethod")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPSetupIntentStatus.requiresConfirmation), "RequiresConfirmation")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPSetupIntentStatus.canceled), "Canceled")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPSetupIntentStatus.processing), "Processing")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPSetupIntentStatus.requiresAction), "RequiresAction")
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: STPSetupIntentStatus.unknown), "Unknown")
    }

    func test_mapIntentStatus_nilInput_returnsUnknown() {
        let nilStatus: STPPaymentIntentStatus? = nil
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: nilStatus), "Unknown")

        let nilSetupStatus: STPSetupIntentStatus? = nil
        XCTAssertEqual(IntentResultMappers.mapIntentStatus(status: nilSetupStatus), "Unknown")
    }

    func test_mapCaptureMethod_allMethods() {
        XCTAssertEqual(IntentResultMappers.mapCaptureMethod(.automatic), "Automatic")
        XCTAssertEqual(IntentResultMappers.mapCaptureMethod(.manual), "Manual")
    }

    func test_mapCaptureMethod_nilInput_returnsUnknown() {
        let nilCaptureMethod: STPPaymentIntentCaptureMethod? = nil
        XCTAssertEqual(IntentResultMappers.mapCaptureMethod(nilCaptureMethod), "Unknown")
    }

    func test_mapConfirmationMethod_allMethods() {
        XCTAssertEqual(IntentResultMappers.mapConfirmationMethod(.automatic), "Automatic")
        XCTAssertEqual(IntentResultMappers.mapConfirmationMethod(.manual), "Manual")
    }

    func test_mapConfirmationMethod_nilInput_returnsUnknown() {
        let nilConfirmationMethod: STPPaymentIntentConfirmationMethod? = nil
        XCTAssertEqual(IntentResultMappers.mapConfirmationMethod(nilConfirmationMethod), "Unknown")
    }

    func test_mapFromSetupIntentUsage_allUsages() {
        XCTAssertEqual(IntentResultMappers.mapFromSetupIntentUsage(usage: STPSetupIntentUsage.none), "None")
        XCTAssertEqual(IntentResultMappers.mapFromSetupIntentUsage(usage: STPSetupIntentUsage.offSession), "OffSession")
        XCTAssertEqual(IntentResultMappers.mapFromSetupIntentUsage(usage: STPSetupIntentUsage.onSession), "OnSession")
        XCTAssertEqual(IntentResultMappers.mapFromSetupIntentUsage(usage: STPSetupIntentUsage.unknown), "Unknown")
    }

    func test_mapFromSetupIntentUsage_nilInput_returnsUnknown() {
        let nilUsage: STPSetupIntentUsage? = nil
        XCTAssertEqual(IntentResultMappers.mapFromSetupIntentUsage(usage: nilUsage), "Unknown")
    }

    func test_convertDateToUnixTimestampMilliseconds_validDate() {
        // Create a known date: January 1, 2020, 00:00:00 UTC
        let dateComponents = DateComponents(year: 2020, month: 1, day: 1, hour: 0, minute: 0, second: 0)
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!

        if let date = calendar.date(from: dateComponents) {
            let result = IntentResultMappers.convertDateToUnixTimestampMilliseconds(date: date)
            XCTAssertNotNil(result)
            // 2020-01-01 00:00:00 UTC = 1577836800000 milliseconds
            XCTAssertEqual(result, "1577836800000")
        } else {
            XCTFail("Failed to create test date")
        }
    }

    func test_convertDateToUnixTimestampMilliseconds_nilDate_returnsNil() {
        XCTAssertNil(IntentResultMappers.convertDateToUnixTimestampMilliseconds(date: nil))
    }

    func test_mapFromPaymentIntentLastPaymentErrorType_allTypes() {
        XCTAssertEqual(
            IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(.apiConnection),
            "api_connection_error"
        )
        XCTAssertEqual(IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(.api), "api_error")
        XCTAssertEqual(
            IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(.authentication),
            "authentication_error"
        )
        XCTAssertEqual(IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(.card), "card_error")
        XCTAssertEqual(
            IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(.idempotency),
            "idempotency_error"
        )
        XCTAssertEqual(
            IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(.invalidRequest),
            "invalid_request_error"
        )
        XCTAssertEqual(
            IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(.rateLimit),
            "rate_limit_error"
        )
        XCTAssertEqual(IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(.unknown), nil)
    }

    func test_mapFromPaymentIntentLastPaymentErrorType_nilInput_returnsNil() {
        let nilErrorType: STPPaymentIntentLastPaymentErrorType? = nil
        XCTAssertNil(IntentResultMappers.mapFromPaymentIntentLastPaymentErrorType(nilErrorType))
    }

    func test_mapFromSetupIntentLastPaymentErrorType_allTypes() {
        XCTAssertEqual(
            IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(.apiConnection),
            "api_connection_error"
        )
        XCTAssertEqual(IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(.API), "api_error")
        XCTAssertEqual(
            IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(.authentication),
            "authentication_error"
        )
        XCTAssertEqual(IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(.card), "card_error")
        XCTAssertEqual(
            IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(.idempotency),
            "idempotency_error"
        )
        XCTAssertEqual(
            IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(.invalidRequest),
            "invalid_request_error"
        )
        XCTAssertEqual(
            IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(.rateLimit),
            "rate_limit_error"
        )
        XCTAssertEqual(IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(.unknown), nil)
    }

    func test_mapFromSetupIntentLastPaymentErrorType_nilInput_returnsNil() {
        let nilErrorType: STPSetupIntentLastSetupErrorType? = nil
        XCTAssertNil(IntentResultMappers.mapFromSetupIntentLastPaymentErrorType(nilErrorType))
    }

    func test_mapFromFunding_allTypes() {
        XCTAssertEqual(IntentResultMappers.mapFromFunding(.credit), "Credit")
        XCTAssertEqual(IntentResultMappers.mapFromFunding(.debit), "Debit")
        XCTAssertEqual(IntentResultMappers.mapFromFunding(.prepaid), "Prepaid")
        XCTAssertEqual(IntentResultMappers.mapFromFunding(.other), "Unknown")
    }

    func test_mapFromFunding_nilInput_returnsNil() {
        let nilFunding: STPCardFundingType? = nil
        XCTAssertNil(IntentResultMappers.mapFromFunding(nilFunding))
    }

    func test_mapFromTokenType_allTypes() {
        XCTAssertEqual(IntentResultMappers.mapFromTokenType(.PII), "Pii")
        XCTAssertEqual(IntentResultMappers.mapFromTokenType(.account), "Account")
        XCTAssertEqual(IntentResultMappers.mapFromTokenType(.bankAccount), "BankAccount")
        XCTAssertEqual(IntentResultMappers.mapFromTokenType(.card), "Card")
        XCTAssertEqual(IntentResultMappers.mapFromTokenType(.cvcUpdate), "CvcUpdate")
    }

    func test_mapFromTokenType_nilInput_returnsNil() {
        let nilTokenType: STPTokenType? = nil
        XCTAssertNil(IntentResultMappers.mapFromTokenType(nilTokenType))
    }

    func test_mapFromBankAccountHolderType_allTypes() {
        XCTAssertEqual(IntentResultMappers.mapFromBankAccountHolderType(.company), "Company")
        XCTAssertEqual(IntentResultMappers.mapFromBankAccountHolderType(.individual), "Individual")
    }

    func test_mapFromBankAccountHolderType_nilInput_returnsNil() {
        let nilHolderType: STPBankAccountHolderType? = nil
        XCTAssertNil(IntentResultMappers.mapFromBankAccountHolderType(nilHolderType))
    }

    func test_mapFromBankAccountStatus_allStatuses() {
        XCTAssertEqual(IntentResultMappers.mapFromBankAccountStatus(.errored), "Errored")
        XCTAssertEqual(IntentResultMappers.mapFromBankAccountStatus(.new), "New")
        XCTAssertEqual(IntentResultMappers.mapFromBankAccountStatus(.validated), "Validated")
        XCTAssertEqual(IntentResultMappers.mapFromBankAccountStatus(.verified), "Verified")
        XCTAssertEqual(IntentResultMappers.mapFromBankAccountStatus(.verificationFailed), "VerificationFailed")
    }

    func test_mapFromBankAccountStatus_nilInput_returnsNil() {
        let nilStatus: STPBankAccountStatus? = nil
        XCTAssertNil(IntentResultMappers.mapFromBankAccountStatus(nilStatus))
    }

    func test_createResult_withValue() {
        let value: NSDictionary = ["test": "data"]
        let result = IntentResultMappers.createResult("myKey", value)

        XCTAssertNotNil(result["myKey"])
        let myKeyValue = result["myKey"] as? NSDictionary
        XCTAssertEqual(myKeyValue?["test"] as? String, "data")
    }

    func test_createResult_withNilValue() {
        let result = IntentResultMappers.createResult("myKey", nil)

        XCTAssertNotNil(result["myKey"])
        XCTAssertTrue(result["myKey"] is NSNull)
    }

    func test_createResult_withAdditionalFields() {
        let value: NSDictionary = ["test": "data"]
        let additionalFields = ["extra": "field", "another": 123] as [String: Any]
        let result = IntentResultMappers.createResult("myKey", value, additionalFields: additionalFields)

        XCTAssertNotNil(result["myKey"])
        XCTAssertEqual(result["extra"] as? String, "field")
        XCTAssertEqual(result["another"] as? Int, 123)
    }
}
