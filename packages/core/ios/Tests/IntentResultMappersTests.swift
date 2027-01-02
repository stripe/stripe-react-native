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

    func test_mapFromBankAccount_nilAndFilled() {
        XCTAssertNil(IntentResultMappers.mapFromBankAccount(nil))
        let account = STPBankAccount.decodedObject(fromAPIResponse: [
            "id": "ba_123",
            "object": "bank_account",
            "account_holder_name": "Jane Holder",
            "account_holder_type": "individual",
            "bank_name": "Stripe Bank",
            "country": "US",
            "currency": "usd",
            "fingerprint": "fp_bank",
            "last4": "6789",
            "routing_number": "110000000",
            "status": "verified",
        ])
        let mapped = IntentResultMappers.mapFromBankAccount(account)
        XCTAssertEqual(mapped?["id"] as? String, "ba_123")
        XCTAssertEqual(mapped?["bankName"] as? String, "Stripe Bank")
        XCTAssertEqual(mapped?["accountHolderType"] as? String, "Individual")
        XCTAssertEqual(mapped?["status"] as? String, "Verified")
        XCTAssertEqual(mapped?["last4"] as? String, "6789")
    }

    func test_mapFromCard_nilAndFilled() {
        XCTAssertNil(IntentResultMappers.mapFromCard(nil))
        let card = STPCard.decodedObject(fromAPIResponse: [
            "id": "card_123",
            "last4": "4242",
            "brand": "Visa",
            "exp_month": 12,
            "exp_year": 2030,
            "funding": "credit",
            "country": "US",
            "name": "Jane Doe",
            "address_city": "Austin",
        ])
        let mapped = IntentResultMappers.mapFromCard(card)
        XCTAssertEqual(mapped?["brand"] as? String, "Visa")
        XCTAssertEqual(mapped?["last4"] as? String, "4242")
        XCTAssertEqual(mapped?["funding"] as? String, "Credit")
        XCTAssertEqual((mapped?["address"] as? NSDictionary)?["city"] as? String, "Austin")
    }

    func test_mapFromToken_cardAndBankAccount() throws {
        let cardToken = try XCTUnwrap(
            STPToken.decodedObject(fromAPIResponse: [
                "id": "tok_card",
                "object": "token",
                "created": 1_700_000_000,
                "livemode": false,
                "type": "card",
                "used": false,
                "card": [
                    "id": "card_123",
                    "last4": "4242",
                    "brand": "Visa",
                    "exp_month": 12,
                    "exp_year": 2030,
                ],
            ])
        )
        let mappedCard = IntentResultMappers.mapFromToken(token: cardToken)
        XCTAssertEqual(mappedCard["id"] as? String, "tok_card")
        XCTAssertEqual(mappedCard["type"] as? String, "Card")
        XCTAssertEqual((mappedCard["card"] as? NSDictionary)?["last4"] as? String, "4242")
        XCTAssertTrue(mappedCard["bankAccount"] is NSNull)

        let bankToken = try XCTUnwrap(
            STPToken.decodedObject(fromAPIResponse: [
                "id": "tok_bank",
                "object": "token",
                "created": 1_700_000_000,
                "livemode": true,
                "type": "bank_account",
                "used": true,
                "bank_account": [
                    "id": "ba_tok",
                    "last4": "1111",
                    "bank_name": "Bank",
                    "country": "US",
                    "currency": "usd",
                    "status": "new",
                ],
            ])
        )
        let mappedBank = IntentResultMappers.mapFromToken(token: bankToken)
        XCTAssertEqual(mappedBank["type"] as? String, "BankAccount")
        XCTAssertEqual((mappedBank["bankAccount"] as? NSDictionary)?["id"] as? String, "ba_tok")
        XCTAssertEqual(mappedBank["livemode"] as? Bool, true)
    }

    func test_mapIntentShipping_withAndWithoutAddress() throws {
        let withAddress = try XCTUnwrap(
            STPPaymentIntentShippingDetails.decodedObject(fromAPIResponse: [
                "name": "Jane",
                "phone": "555",
                "carrier": "UPS",
                "tracking_number": "1Z",
                "address": [
                    "city": "Austin",
                    "state": "TX",
                    "country": "US",
                    "line1": "1 Main",
                    "postal_code": "78701",
                ],
            ])
        )
        let mapped = IntentResultMappers.mapIntentShipping(withAddress)
        XCTAssertEqual(mapped["name"] as? String, "Jane")
        XCTAssertEqual((mapped["address"] as? NSDictionary)?["city"] as? String, "Austin")

        let withoutAddress = try XCTUnwrap(
            STPPaymentIntentShippingDetails.decodedObject(fromAPIResponse: [
                "name": "Jane",
            ])
        )
        let mappedEmpty = IntentResultMappers.mapIntentShipping(withoutAddress)
        XCTAssertEqual((mappedEmpty["address"] as? NSDictionary)?.count, 0)
        XCTAssertTrue(mappedEmpty["carrier"] is NSNull)
    }

    func test_mapFromPaymentIntent_filledAndEmpty() throws {
        let filled = try XCTUnwrap(
            STPPaymentIntent.decodedObject(fromAPIResponse: [
                "id": "pi_filled",
                "object": "payment_intent",
                "client_secret": "pi_filled_secret_abc",
                "amount": 2500,
                "currency": "usd",
                "status": "requires_action",
                "livemode": false,
                "created": 1_700_000_000,
                "payment_method_types": ["card"],
                "capture_method": "manual",
                "confirmation_method": "manual",
                "description": "order 9",
                "receipt_email": "jane@example.com",
                "canceled_at": 1_700_000_100,
                "shipping": [
                    "name": "Jane",
                    "address": ["city": "Austin"],
                ],
                "last_payment_error": [
                    "type": "card_error",
                    "code": "card_declined",
                    "message": "declined",
                    "decline_code": "generic_decline",
                ],
                "next_action": [
                    "type": "redirect_to_url",
                    "redirect_to_url": ["url": "https://stripe.com/next"],
                ],
            ])
        )
        let mapped = IntentResultMappers.mapFromPaymentIntent(paymentIntent: filled)
        XCTAssertEqual(mapped["id"] as? String, "pi_filled")
        XCTAssertEqual(mapped["status"] as? String, "RequiresAction")
        XCTAssertEqual(mapped["captureMethod"] as? String, "Manual")
        XCTAssertEqual(mapped["amount"] as? Int, 2500)
        XCTAssertEqual(
            ((mapped["shipping"] as? NSDictionary)?["address"] as? NSDictionary)?["city"] as? String,
            "Austin"
        )
        XCTAssertEqual((mapped["lastPaymentError"] as? NSDictionary)?["type"] as? String, "card_error")
        XCTAssertEqual((mapped["nextAction"] as? NSDictionary)?["type"] as? String, "urlRedirect")

        let empty = try XCTUnwrap(
            STPPaymentIntent.decodedObject(fromAPIResponse: [
                "id": "pi_empty",
                "object": "payment_intent",
                "client_secret": "pi_empty_secret_abc",
                "amount": 100,
                "currency": "usd",
                "status": "requires_payment_method",
                "livemode": false,
                "created": 10,
                "payment_method_types": ["card"],
            ])
        )
        let mappedEmpty = IntentResultMappers.mapFromPaymentIntent(paymentIntent: empty)
        XCTAssertTrue(mappedEmpty["lastPaymentError"] is NSNull)
        XCTAssertTrue(mappedEmpty["shipping"] is NSNull)
        XCTAssertTrue(mappedEmpty["canceledAt"] is NSNull)
        XCTAssertTrue(mappedEmpty["paymentMethod"] is NSNull)
    }

    func test_mapNextAction_tables() throws {
        XCTAssertNil(IntentResultMappers.mapNextAction(nextAction: nil))

        let cases: [([AnyHashable: Any], String, String, String)] = [
            (
                [
                    "type": "redirect_to_url",
                    "redirect_to_url": ["url": "https://stripe.com/redirect"],
                ],
                "urlRedirect",
                "redirectUrl",
                "https://stripe.com/redirect"
            ),
            (
                [
                    "type": "verify_with_microdeposits",
                    "verify_with_microdeposits": [
                        "arrival_date": 1_700_000_000,
                        "hosted_verification_url": "https://stripe.com/verify",
                        "microdeposit_type": "amounts",
                    ],
                ],
                "verifyWithMicrodeposits",
                "redirectUrl",
                "https://stripe.com/verify"
            ),
            (
                [
                    "type": "wechat_pay_redirect_to_ios_app",
                    "wechat_pay_redirect_to_ios_app": [
                        "native_url": "weixin://pay",
                    ],
                ],
                "weChatRedirect",
                "redirectUrl",
                "weixin://pay"
            ),
            (
                [
                    "type": "alipay_handle_redirect",
                    "alipay_handle_redirect": [
                        "url": "https://stripe.com/alipay",
                        "native_url": "alipay://pay",
                        "return_url": "app://return",
                    ],
                ],
                "alipayRedirect",
                "redirectUrl",
                "https://stripe.com/alipay"
            ),
            (
                [
                    "type": "oxxo_display_details",
                    "oxxo_display_details": [
                        "expires_after": 1_700_000_000,
                        "hosted_voucher_url": "https://stripe.com/oxxo",
                        "number": "123",
                    ],
                ],
                "oxxoVoucher",
                "voucherURL",
                "https://stripe.com/oxxo"
            ),
            (
                [
                    "type": "boleto_display_details",
                    "boleto_display_details": [
                        "number": "123",
                        "expires_at": 1_700_000_000,
                        "hosted_voucher_url": "https://stripe.com/boleto",
                    ],
                ],
                "boletoVoucher",
                "voucherURL",
                "https://stripe.com/boleto"
            ),
            (
                [
                    "type": "konbini_display_details",
                    "konbini_display_details": [
                        "expires_at": 1_700_000_000,
                        "hosted_voucher_url": "https://stripe.com/konbini",
                    ],
                ],
                "konbiniVoucher",
                "voucherURL",
                "https://stripe.com/konbini"
            ),
        ]
        for (json, expectedType, field, expectedValue) in cases {
            let action = try XCTUnwrap(STPIntentAction.decodedObject(fromAPIResponse: json))
            let mapped = IntentResultMappers.mapNextAction(nextAction: action)
            XCTAssertEqual(mapped?["type"] as? String, expectedType)
            XCTAssertEqual(mapped?[field] as? String, expectedValue)
        }

        let unknown = try XCTUnwrap(
            STPIntentAction.decodedObject(fromAPIResponse: ["type": "use_stripe_sdk"])
        )
        XCTAssertNil(IntentResultMappers.mapNextAction(nextAction: unknown))
    }

    func test_mapFromSetupIntent_filledAndEmpty() throws {
        let filled = try XCTUnwrap(
            STPSetupIntent.decodedObject(fromAPIResponse: [
                "id": "seti_1",
                "object": "setup_intent",
                "client_secret": "seti_1_secret_abc",
                "created": 1_700_000_000,
                "livemode": false,
                "payment_method_types": ["card"],
                "status": "succeeded",
                "usage": "off_session",
                "description": "save card",
                "last_setup_error": [
                    "type": "card_error",
                    "code": "card_declined",
                    "message": "declined",
                ],
            ])
        )
        let mapped = IntentResultMappers.mapFromSetupIntent(setupIntent: filled)
        XCTAssertEqual(mapped["id"] as? String, "seti_1")
        XCTAssertEqual(mapped["status"] as? String, "Succeeded")
        XCTAssertEqual(mapped["usage"] as? String, "OffSession")
        XCTAssertEqual(mapped["paymentMethodTypes"] as? [String], ["Card"])
        XCTAssertEqual((mapped["lastSetupError"] as? NSDictionary)?["type"] as? String, "card_error")

        let empty = try XCTUnwrap(
            STPSetupIntent.decodedObject(fromAPIResponse: [
                "id": "seti_empty",
                "object": "setup_intent",
                "client_secret": "seti_empty_secret_abc",
                "created": 10,
                "livemode": true,
                "payment_method_types": ["card"],
                "status": "requires_payment_method",
            ])
        )
        let mappedEmpty = IntentResultMappers.mapFromSetupIntent(setupIntent: empty)
        XCTAssertTrue(mappedEmpty["lastSetupError"] is NSNull)
        XCTAssertTrue(mappedEmpty["paymentMethod"] is NSNull)
        XCTAssertEqual(mappedEmpty["usage"] as? String, "None")
    }

    func test_mapPaymentMethodType_unknownAndRemainingNames() {
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .unknown), "Unknown")
        XCTAssertEqual(IntentResultMappers.mapPaymentMethodType(type: .link), "Link")
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "WeChatPay"), .weChatPay)
        XCTAssertEqual(IntentResultMappers.mapToPaymentMethodType(type: "Link"), .link)
    }

    func test_mapFromPaymentMethod_nilCardSepaBacsAndBecs() throws {
        XCTAssertNil(IntentResultMappers.mapFromPaymentMethod(nil))

        let card = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: [
                "id": "pm_card",
                "object": "payment_method",
                "type": "card",
                "created": 1_700_000_000,
                "livemode": false,
                "card": [
                    "brand": "visa",
                    "last4": "4242",
                    "exp_month": 12,
                    "exp_year": 2030,
                    "country": "US",
                    "funding": "credit",
                    "fingerprint": "fp_card",
                ],
            ])
        )
        let mappedCard = try XCTUnwrap(IntentResultMappers.mapFromPaymentMethod(card))
        XCTAssertEqual(mappedCard["id"] as? String, "pm_card")
        XCTAssertEqual(mappedCard["paymentMethodType"] as? String, "Card")
        XCTAssertEqual((mappedCard["Card"] as? NSDictionary)?["brand"] as? String, "Visa")
        XCTAssertEqual((mappedCard["Card"] as? NSDictionary)?["last4"] as? String, "4242")
        XCTAssertEqual((mappedCard["Card"] as? NSDictionary)?["country"] as? String, "US")
        XCTAssertEqual((mappedCard["Card"] as? NSDictionary)?["expMonth"] as? Int, 12)
        XCTAssertEqual((mappedCard["Card"] as? NSDictionary)?["expYear"] as? Int, 2030)
        XCTAssertEqual((mappedCard["Card"] as? NSDictionary)?["funding"] as? String, "credit")
        XCTAssertEqual((mappedCard["Card"] as? NSDictionary)?["fingerprint"] as? String, "fp_card")

        let sepa = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: [
                "id": "pm_sepa",
                "object": "payment_method",
                "type": "sepa_debit",
                "created": 1_700_000_000,
                "livemode": false,
                "sepa_debit": [
                    "bank_code": "37040044",
                    "branch_code": "123",
                    "country": "DE",
                    "fingerprint": "fp_sepa",
                    "last4": "3000",
                ],
            ])
        )
        let mappedSepa = try XCTUnwrap(IntentResultMappers.mapFromPaymentMethod(sepa))
        XCTAssertEqual(mappedSepa["paymentMethodType"] as? String, "SepaDebit")
        XCTAssertEqual((mappedSepa["SepaDebit"] as? NSDictionary)?["bankCode"] as? String, "37040044")
        XCTAssertEqual((mappedSepa["SepaDebit"] as? NSDictionary)?["last4"] as? String, "3000")
        XCTAssertEqual((mappedSepa["SepaDebit"] as? NSDictionary)?["country"] as? String, "DE")
        XCTAssertEqual((mappedSepa["SepaDebit"] as? NSDictionary)?["fingerprint"] as? String, "fp_sepa")

        let bacs = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: [
                "id": "pm_bacs",
                "object": "payment_method",
                "type": "bacs_debit",
                "created": 1_700_000_000,
                "livemode": false,
                "bacs_debit": [
                    "fingerprint": "fp_bacs",
                    "last4": "4321",
                    "sort_code": "108800",
                ],
            ])
        )
        let mappedBacs = try XCTUnwrap(IntentResultMappers.mapFromPaymentMethod(bacs))
        XCTAssertEqual(mappedBacs["paymentMethodType"] as? String, "BacsDebit")
        XCTAssertEqual((mappedBacs["BacsDebit"] as? NSDictionary)?["sortCode"] as? String, "108800")
        XCTAssertEqual((mappedBacs["BacsDebit"] as? NSDictionary)?["last4"] as? String, "4321")
        XCTAssertEqual((mappedBacs["BacsDebit"] as? NSDictionary)?["fingerprint"] as? String, "fp_bacs")
        XCTAssertTrue((mappedBacs["AuBecsDebit"] as? NSDictionary)?["bsbNumber"] is NSNull)

        let becs = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: [
                "id": "pm_becs",
                "object": "payment_method",
                "type": "au_becs_debit",
                "created": 1_700_000_000,
                "livemode": false,
                "au_becs_debit": [
                    "bsb_number": "000000",
                    "fingerprint": "fp_becs",
                    "last4": "3335",
                ],
            ])
        )
        let mappedBecs = try XCTUnwrap(IntentResultMappers.mapFromPaymentMethod(becs))
        XCTAssertEqual(mappedBecs["paymentMethodType"] as? String, "AuBecsDebit")
        XCTAssertEqual((mappedBecs["AuBecsDebit"] as? NSDictionary)?["bsbNumber"] as? String, "000000")
        XCTAssertEqual((mappedBecs["AuBecsDebit"] as? NSDictionary)?["last4"] as? String, "3335")
        XCTAssertEqual((mappedBecs["AuBecsDebit"] as? NSDictionary)?["fingerprint"] as? String, "fp_becs")
    }
}
