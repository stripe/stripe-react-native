import PassKit
@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripeCore
import StripePayments
import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

class MappersTests: XCTestCase {

    func test_mapToAddress_nilInput_returnsEmptyAddress() {
        let result = Mappers.mapToAddress(address: nil)

        XCTAssertNotNil(result)
        XCTAssertNil(result.city)
        XCTAssertNil(result.country)
        XCTAssertNil(result.line1)
        XCTAssertNil(result.line2)
        XCTAssertNil(result.postalCode)
        XCTAssertNil(result.state)
    }

    func test_mapToAddress_emptyMap_returnsEmptyAddress() {
        let addressMap: NSDictionary = [:]
        let result = Mappers.mapToAddress(address: addressMap)

        XCTAssertNotNil(result)
        XCTAssertNil(result.city)
        XCTAssertNil(result.country)
        XCTAssertNil(result.line1)
        XCTAssertNil(result.line2)
        XCTAssertNil(result.postalCode)
        XCTAssertNil(result.state)
    }

    func test_mapToAddress_fullAddress_returnsCompleteAddress() {
        let addressMap: NSDictionary = [
            "city": "San Francisco",
            "country": "US",
            "line1": "123 Main St",
            "line2": "Apt 4",
            "postalCode": "94111",
            "state": "CA",
        ]

        let result = Mappers.mapToAddress(address: addressMap)

        XCTAssertEqual(result.city, "San Francisco")
        XCTAssertEqual(result.country, "US")
        XCTAssertEqual(result.line1, "123 Main St")
        XCTAssertEqual(result.line2, "Apt 4")
        XCTAssertEqual(result.postalCode, "94111")
        XCTAssertEqual(result.state, "CA")
    }

    func test_mapToAddress_partialAddress_returnsPartialWithNils() {
        let addressMap: NSDictionary = [
            "city": "New York",
            "postalCode": "10001",
        ]

        let result = Mappers.mapToAddress(address: addressMap)

        XCTAssertEqual(result.city, "New York")
        XCTAssertEqual(result.postalCode, "10001")
        XCTAssertNil(result.country)
        XCTAssertNil(result.line1)
        XCTAssertNil(result.line2)
        XCTAssertNil(result.state)
    }

    func test_mapToBillingDetails_nilInput_returnsNil() {
        let result = Mappers.mapToBillingDetails(billingDetails: nil)
        XCTAssertNil(result)
    }

    func test_mapToBillingDetails_emptyMap_returnsBillingDetailsWithNils() {
        let billingMap: NSDictionary = [:]
        let result = Mappers.mapToBillingDetails(billingDetails: billingMap)

        XCTAssertNotNil(result)
        XCTAssertNil(result?.name)
        XCTAssertNil(result?.email)
        XCTAssertNil(result?.phone)
        XCTAssertNotNil(result?.address)
        XCTAssertNil(result?.address?.city)
        XCTAssertNil(result?.address?.country)
        XCTAssertNil(result?.address?.line1)
        XCTAssertNil(result?.address?.line2)
        XCTAssertNil(result?.address?.postalCode)
        XCTAssertNil(result?.address?.state)
    }

    func test_mapToBillingDetails_fullDetails_returnsComplete() {
        let billingMap: NSDictionary = [
            "name": "John Doe",
            "email": "john@example.com",
            "phone": "+1234567890",
            "address": [
                "city": "San Francisco",
                "country": "US",
                "line1": "123 Main St",
                "line2": "Apt 4",
                "postalCode": "94111",
                "state": "CA",
            ],
        ]

        let result = Mappers.mapToBillingDetails(billingDetails: billingMap)

        XCTAssertNotNil(result)
        XCTAssertEqual(result?.name, "John Doe")
        XCTAssertEqual(result?.email, "john@example.com")
        XCTAssertEqual(result?.phone, "+1234567890")
        XCTAssertEqual(result?.address?.city, "San Francisco")
        XCTAssertEqual(result?.address?.country, "US")
        XCTAssertEqual(result?.address?.line1, "123 Main St")
        XCTAssertEqual(result?.address?.line2, "Apt 4")
        XCTAssertEqual(result?.address?.postalCode, "94111")
        XCTAssertEqual(result?.address?.state, "CA")
    }

    func test_mapToBillingDetails_onlyName_returnsPartialDetails() {
        let billingMap: NSDictionary = [
            "name": "Jane Smith"
        ]

        let result = Mappers.mapToBillingDetails(billingDetails: billingMap)

        XCTAssertNotNil(result)
        XCTAssertEqual(result?.name, "Jane Smith")
        XCTAssertNil(result?.email)
        XCTAssertNil(result?.phone)
    }

    func test_mapToBillingDetails_onlyEmail_returnsPartialDetails() {
        let billingMap: NSDictionary = [
            "email": "test@example.com"
        ]

        let result = Mappers.mapToBillingDetails(billingDetails: billingMap)

        XCTAssertNotNil(result)
        XCTAssertNil(result?.name)
        XCTAssertEqual(result?.email, "test@example.com")
        XCTAssertNil(result?.phone)
    }

    func test_mapToBillingDetails_onlyPhone_returnsPartialDetails() {
        let billingMap: NSDictionary = [
            "phone": "+9876543210"
        ]

        let result = Mappers.mapToBillingDetails(billingDetails: billingMap)

        XCTAssertNotNil(result)
        XCTAssertNil(result?.name)
        XCTAssertNil(result?.email)
        XCTAssertEqual(result?.phone, "+9876543210")
    }

    func test_mapToBillingDetails_partialAddress_returnsPartialDetails() {
        let billingMap: NSDictionary = [
            "email": "test@example.com",
            "address": [
                "line1": "123 Main St",
                "postalCode": "94111",
            ],
        ]

        let result = Mappers.mapToBillingDetails(billingDetails: billingMap)

        XCTAssertNotNil(result)
        XCTAssertEqual(result?.email, "test@example.com")
        XCTAssertNotNil(result?.address)
        XCTAssertNil(result?.address?.city)
        XCTAssertNil(result?.address?.country)
        XCTAssertEqual(result?.address?.line1, "123 Main St")
        XCTAssertNil(result?.address?.line2)
        XCTAssertEqual(result?.address?.postalCode, "94111")
        XCTAssertNil(result?.address?.state)
    }

    func test_intToCardBrand_allValidValues_returnsMappedBrands() {
        XCTAssertEqual(Mappers.intToCardBrand(int: 0), STPCardBrand.JCB)
        XCTAssertEqual(Mappers.intToCardBrand(int: 1), STPCardBrand.amex)
        XCTAssertEqual(Mappers.intToCardBrand(int: 2), STPCardBrand.cartesBancaires)
        XCTAssertEqual(Mappers.intToCardBrand(int: 3), STPCardBrand.dinersClub)
        XCTAssertEqual(Mappers.intToCardBrand(int: 4), STPCardBrand.discover)
        XCTAssertEqual(Mappers.intToCardBrand(int: 5), STPCardBrand.mastercard)
        XCTAssertEqual(Mappers.intToCardBrand(int: 6), STPCardBrand.unionPay)
        XCTAssertEqual(Mappers.intToCardBrand(int: 7), STPCardBrand.visa)
        XCTAssertEqual(Mappers.intToCardBrand(int: 8), STPCardBrand.unknown)
    }

    func test_intToCardBrand_invalidIndex_returnsNil() {
        XCTAssertNil(Mappers.intToCardBrand(int: 99))
        XCTAssertNil(Mappers.intToCardBrand(int: -1))
        XCTAssertNil(Mappers.intToCardBrand(int: 100))
    }

    func test_mapToCardBrand_allValidStrings_returnsCorrectBrands() {
        XCTAssertEqual(Mappers.mapToCardBrand("Visa"), STPCardBrand.visa)
        XCTAssertEqual(Mappers.mapToCardBrand("AmericanExpress"), STPCardBrand.amex)
        XCTAssertEqual(Mappers.mapToCardBrand("MasterCard"), STPCardBrand.mastercard)
        XCTAssertEqual(Mappers.mapToCardBrand("Discover"), STPCardBrand.discover)
        XCTAssertEqual(Mappers.mapToCardBrand("JCB"), STPCardBrand.JCB)
        XCTAssertEqual(Mappers.mapToCardBrand("DinersClub"), STPCardBrand.dinersClub)
        XCTAssertEqual(Mappers.mapToCardBrand("UnionPay"), STPCardBrand.unionPay)
        XCTAssertEqual(Mappers.mapToCardBrand("Unknown"), STPCardBrand.unknown)
    }

    func test_mapToCardBrand_invalidString_returnsUnknown() {
        XCTAssertEqual(Mappers.mapToCardBrand("InvalidBrand"), STPCardBrand.unknown)
        XCTAssertEqual(Mappers.mapToCardBrand(""), STPCardBrand.unknown)
    }

    func test_mapToCardBrand_nilInput_returnsUnknown() {
        XCTAssertEqual(Mappers.mapToCardBrand(nil), STPCardBrand.unknown)
    }

    func test_mapToUSBankAccountHolderType_allValidStrings_returnsCorrectTypes() {
        XCTAssertEqual(Mappers.mapToUSBankAccountHolderType(type: "Company"), .company)
        XCTAssertEqual(Mappers.mapToUSBankAccountHolderType(type: "Individual"), .individual)
    }

    func test_mapToUSBankAccountHolderType_invalidString_returnsIndividual() {
        XCTAssertEqual(Mappers.mapToUSBankAccountHolderType(type: "Invalid"), .individual)
        XCTAssertEqual(Mappers.mapToUSBankAccountHolderType(type: nil), .individual)
    }

    func test_mapToUSBankAccountType_allValidStrings_returnsCorrectTypes() {
        XCTAssertEqual(Mappers.mapToUSBankAccountType(type: "Savings"), .savings)
        XCTAssertEqual(Mappers.mapToUSBankAccountType(type: "Checking"), .checking)
    }

    func test_mapToUSBankAccountType_invalidString_returnsChecking() {
        XCTAssertEqual(Mappers.mapToUSBankAccountType(type: "Invalid"), .checking)
        XCTAssertEqual(Mappers.mapToUSBankAccountType(type: nil), .checking)
    }

    func test_mapToPaymentIntentFutureUsage_allUsages() {
        XCTAssertEqual(Mappers.mapToPaymentIntentFutureUsage(usage: "None"), .none)
        XCTAssertEqual(Mappers.mapToPaymentIntentFutureUsage(usage: "OffSession"), .offSession)
        XCTAssertEqual(Mappers.mapToPaymentIntentFutureUsage(usage: "OnSession"), .onSession)
        XCTAssertEqual(Mappers.mapToPaymentIntentFutureUsage(usage: "Unknown"), .unknown)
    }

    func test_mapToPaymentIntentFutureUsage_invalidInput_returnsUnknown() {
        XCTAssertEqual(Mappers.mapToPaymentIntentFutureUsage(usage: "Invalid"), .unknown)
        XCTAssertEqual(Mappers.mapToPaymentIntentFutureUsage(usage: nil), .unknown)
        XCTAssertEqual(Mappers.mapToPaymentIntentFutureUsage(usage: ""), .unknown)
    }

    @available(iOS 13.0, *)
    func test_mapToUserInterfaceStyle_allStyles() {
        XCTAssertEqual(Mappers.mapToUserInterfaceStyle("alwaysDark"), .alwaysDark)
        XCTAssertEqual(Mappers.mapToUserInterfaceStyle("alwaysLight"), .alwaysLight)
        XCTAssertEqual(Mappers.mapToUserInterfaceStyle("automatic"), .automatic)
    }

    @available(iOS 13.0, *)
    func test_mapToUserInterfaceStyle_invalidInput_returnsAutomatic() {
        XCTAssertEqual(Mappers.mapToUserInterfaceStyle("invalid"), .automatic)
        XCTAssertEqual(Mappers.mapToUserInterfaceStyle(nil), .automatic)
        XCTAssertEqual(Mappers.mapToUserInterfaceStyle(""), .automatic)
    }

    func test_mapToReturnURL_validScheme() {
        XCTAssertEqual(Mappers.mapToReturnURL(urlScheme: "myapp"), "myapp://safepay")
        XCTAssertEqual(Mappers.mapToReturnURL(urlScheme: "com.example.app"), "com.example.app://safepay")
    }

    func test_mapToReturnURL_emptyScheme() {
        XCTAssertEqual(Mappers.mapToReturnURL(urlScheme: ""), "://safepay")
    }

    func test_convertDateToUnixTimestampSeconds_validDate() {
        // Create a known date: January 1, 2020, 00:00:00 UTC
        let dateComponents = DateComponents(year: 2020, month: 1, day: 1, hour: 0, minute: 0, second: 0)
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!

        if let date = calendar.date(from: dateComponents) {
            let result = Mappers.convertDateToUnixTimestampSeconds(date: date)
            XCTAssertNotNil(result)
            // 2020-01-01 00:00:00 UTC = 1577836800 seconds
            XCTAssertEqual(result?.intValue, 1577836800)
        } else {
            XCTFail("Failed to create test date")
        }
    }

    func test_convertDateToUnixTimestampSeconds_nilDate_returnsNil() {
        XCTAssertNil(Mappers.convertDateToUnixTimestampSeconds(date: nil))
    }

    func test_mapFromCardValidationState_allStates() {
        XCTAssertEqual(Mappers.mapFromCardValidationState(state: .valid), "Valid")
        XCTAssertEqual(Mappers.mapFromCardValidationState(state: .invalid), "Invalid")
        XCTAssertEqual(Mappers.mapFromCardValidationState(state: .incomplete), "Incomplete")
    }

    func test_mapFromCardValidationState_nilInput_returnsUnknown() {
        let nilState: STPCardValidationState? = nil
        XCTAssertEqual(Mappers.mapFromCardValidationState(state: nilState), "Unknown")
    }

    func test_mapToPKAddPassButtonStyle_onDarkBackground() {
        XCTAssertEqual(Mappers.mapToPKAddPassButtonStyle(style: "onDarkBackground"), .blackOutline)
    }

    func test_mapToPKAddPassButtonStyle_defaultStyle() {
        XCTAssertEqual(Mappers.mapToPKAddPassButtonStyle(style: nil), .black)
        XCTAssertEqual(Mappers.mapToPKAddPassButtonStyle(style: ""), .black)
        XCTAssertEqual(Mappers.mapToPKAddPassButtonStyle(style: "invalid"), .black)
    }

    func test_mapToBankAccountHolderType_allTypes() {
        XCTAssertEqual(Mappers.mapToBankAccountHolderType("Company"), .company)
        XCTAssertEqual(Mappers.mapToBankAccountHolderType("Individual"), .individual)
    }

    func test_mapToBankAccountHolderType_invalidInput_returnsIndividual() {
        XCTAssertEqual(Mappers.mapToBankAccountHolderType("Invalid"), .individual)
        XCTAssertEqual(Mappers.mapToBankAccountHolderType(nil), .individual)
        XCTAssertEqual(Mappers.mapToBankAccountHolderType(""), .individual)
    }

    func test_mapFromAllowRedisplay_allValues() {
        XCTAssertEqual(Mappers.mapFromAllowRedisplay(allowRedisplay: .always), "always")
        XCTAssertEqual(Mappers.mapFromAllowRedisplay(allowRedisplay: .limited), "limited")
        XCTAssertEqual(Mappers.mapFromAllowRedisplay(allowRedisplay: .unspecified), "unspecified")
    }

    func test_mapFromAllowRedisplay_nilInput_returnsNil() {
        XCTAssertNil(Mappers.mapFromAllowRedisplay(allowRedisplay: nil))
    }

    func test_mapFromSetupFutureUsage_allValues() {
        XCTAssertEqual(Mappers.mapFromSetupFutureUsage(setupFutureUsage: .offSession), "OffSession")
        XCTAssertEqual(Mappers.mapFromSetupFutureUsage(setupFutureUsage: .onSession), "OnSession")
        XCTAssertEqual(Mappers.mapFromSetupFutureUsage(setupFutureUsage: STPPaymentIntentSetupFutureUsage.none), "None")
    }

    func test_mapFromSetupFutureUsage_nilInput_returnsNil() {
        XCTAssertNil(Mappers.mapFromSetupFutureUsage(setupFutureUsage: nil))
    }

    func test_mapToPKContactField_allFields() {
        XCTAssertEqual(Mappers.mapToPKContactField(field: "emailAddress"), .emailAddress)
        XCTAssertEqual(Mappers.mapToPKContactField(field: "name"), .name)
        XCTAssertEqual(Mappers.mapToPKContactField(field: "phoneNumber"), .phoneNumber)
        XCTAssertEqual(Mappers.mapToPKContactField(field: "phoneticName"), .phoneticName)
        XCTAssertEqual(Mappers.mapToPKContactField(field: "postalAddress"), .postalAddress)
    }

    func test_mapToPKContactField_invalidField_returnsName() {
        // Default is .name for unknown fields
        XCTAssertEqual(Mappers.mapToPKContactField(field: "invalid"), .name)
        XCTAssertEqual(Mappers.mapToPKContactField(field: ""), .name)
        XCTAssertEqual(Mappers.mapToPKContactField(field: "unknown"), .name)
    }

    func test_mapAddressFields_allValidFields() {
        let fields = ["street", "city", "subAdministrativeArea", "state", "postalCode", "country", "countryCode", "subLocality"]
        let result = Mappers.mapAddressFields(fields)

        XCTAssertEqual(result.count, 8)
        XCTAssertTrue(result.contains(CNPostalAddressStreetKey))
        XCTAssertTrue(result.contains(CNPostalAddressCityKey))
        XCTAssertTrue(result.contains(CNPostalAddressSubAdministrativeAreaKey))
        XCTAssertTrue(result.contains(CNPostalAddressStateKey))
        XCTAssertTrue(result.contains(CNPostalAddressPostalCodeKey))
        XCTAssertTrue(result.contains(CNPostalAddressCountryKey))
        XCTAssertTrue(result.contains(CNPostalAddressISOCountryCodeKey))
        XCTAssertTrue(result.contains(CNPostalAddressSubLocalityKey))
    }

    func test_mapAddressFields_emptyArray_returnsEmptyArray() {
        let result = Mappers.mapAddressFields([])
        XCTAssertTrue(result.isEmpty)
    }

    func test_mapAddressFields_invalidFields_returnsEmptyStrings() {
        let fields = ["invalid", "unknown"]
        let result = Mappers.mapAddressFields(fields)

        XCTAssertEqual(result.count, 2)
        XCTAssertEqual(result[0], "")
        XCTAssertEqual(result[1], "")
    }

    func test_mapAddressFields_mixedValidInvalid() {
        let fields = ["city", "invalid", "postalCode"]
        let result = Mappers.mapAddressFields(fields)

        XCTAssertEqual(result.count, 3)
        XCTAssertEqual(result[0], CNPostalAddressCityKey)
        XCTAssertEqual(result[1], "")
        XCTAssertEqual(result[2], CNPostalAddressPostalCodeKey)
    }
}
