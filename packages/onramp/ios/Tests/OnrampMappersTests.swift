@_spi(CryptoOnrampAlpha) import StripePaymentSheet
@testable import StripeReactNativeOnramp
import UIKit
import XCTest

#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
class OnrampMappersTests: XCTestCase {

    func test_mapToOnrampConfiguration_mapsCustomerIdAndCountryHint() {
        let configuration = Mappers.mapToOnrampConfiguration([
            "cryptoCustomerId": "ccus_123",
            "countryHint": "DE",
        ])

        XCTAssertEqual(configuration.cryptoCustomerId, "ccus_123")
        XCTAssertEqual(configuration.countryHint, "DE")
    }

    func test_mapToOnrampConfiguration_omittedPropertiesAreNil() {
        let configuration = Mappers.mapToOnrampConfiguration([:])

        XCTAssertNil(configuration.cryptoCustomerId)
        XCTAssertNil(configuration.countryHint)
        XCTAssertEqual(configuration.linkCardBrandAcceptance, .all)
    }

    func test_mapToOnrampConfiguration_nullPropertiesAreNil() {
        let configuration = Mappers.mapToOnrampConfiguration([
            "cryptoCustomerId": NSNull(),
            "countryHint": NSNull(),
            "linkCardBrandAcceptance": NSNull(),
        ])

        XCTAssertNil(configuration.cryptoCustomerId)
        XCTAssertNil(configuration.countryHint)
        XCTAssertEqual(configuration.linkCardBrandAcceptance, .all)
    }

    func test_mapToOnrampConfiguration_acceptsAllLinkCardBrands() {
        let configuration = Mappers.mapToOnrampConfiguration([
            "linkCardBrandAcceptance": ["filter": "all"],
        ])

        XCTAssertEqual(configuration.linkCardBrandAcceptance, .all)
    }

    func test_mapToOnrampConfiguration_allowsLinkCardBrands() {
        let configuration = Mappers.mapToOnrampConfiguration([
            "linkCardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["visa", "mastercard", "amex", "discover"],
            ],
        ])

        XCTAssertEqual(configuration.linkCardBrandAcceptance, .allowed(brands: [.visa, .mastercard, .amex, .discover]))
    }

    func test_mapToOnrampConfiguration_disallowsLinkCardBrands() {
        let configuration = Mappers.mapToOnrampConfiguration([
            "linkCardBrandAcceptance": [
                "filter": "disallowed",
                "brands": ["amex", "discover"],
            ],
            "googlePayCardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["visa"],
            ],
            "cardBrandAcceptance": ["filter": "all"],
        ])

        XCTAssertEqual(configuration.linkCardBrandAcceptance, .disallowed(brands: [.amex, .discover]))
    }

    func test_mapToOnrampConfiguration_otherFiltersDoNotAffectLink() {
        let configuration = Mappers.mapToOnrampConfiguration([
            "googlePayCardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["visa"],
            ],
            "cardBrandAcceptance": [
                "filter": "disallowed",
                "brands": ["amex"],
            ],
        ])

        XCTAssertEqual(configuration.linkCardBrandAcceptance, .all)
    }

    func test_mapToLinkAppearance_fullConfigurationMapsDynamicColorsAndPrimaryButton() {
        let params: [String: Any?] = [
            "style": "ALWAYS_DARK",
            "lightColors": [
                "primary": "#FF0000",
                "contentOnPrimary": "#FFFFFF",
                "borderSelected": "#00FF00",
            ],
            "darkColors": [
                "primary": "#0000FF",
                "contentOnPrimary": "#000000",
                "borderSelected": "#FF00FF",
            ],
            "primaryButton": [
                "cornerRadius": CGFloat(12),
                "height": CGFloat(48),
            ],
        ]

        let appearance = Mappers.mapToLinkAppearance(params)

        XCTAssertEqual(appearance.style, .alwaysDark)
        XCTAssertTrue(appearance.reduceLinkBranding)
        XCTAssertEqual(appearance.primaryButton.cornerRadius, CGFloat(12))
        XCTAssertEqual(appearance.primaryButton.height, CGFloat(48))

        assertColor(
            appearance.colors?.primary,
            matches: "#FF0000",
            traitCollection: UITraitCollection(userInterfaceStyle: .light)
        )
        assertColor(
            appearance.colors?.primary,
            matches: "#0000FF",
            traitCollection: UITraitCollection(userInterfaceStyle: .dark)
        )
        assertColor(
            appearance.colors?.contentOnPrimary,
            matches: "#FFFFFF",
            traitCollection: UITraitCollection(userInterfaceStyle: .light)
        )
        assertColor(
            appearance.colors?.contentOnPrimary,
            matches: "#000000",
            traitCollection: UITraitCollection(userInterfaceStyle: .dark)
        )
        assertColor(
            appearance.colors?.selectedBorder,
            matches: "#00FF00",
            traitCollection: UITraitCollection(userInterfaceStyle: .light)
        )
        assertColor(
            appearance.colors?.selectedBorder,
            matches: "#FF00FF",
            traitCollection: UITraitCollection(userInterfaceStyle: .dark)
        )
    }

    func test_mapToLinkAppearance_partialPrimaryButtonMapsProvidedFields() {
        let params: [String: Any?] = [
            "primaryButton": [
                "cornerRadius": CGFloat(12),
            ],
        ]

        let appearance = Mappers.mapToLinkAppearance(params)

        XCTAssertNil(appearance.colors)
        XCTAssertEqual(appearance.primaryButton.cornerRadius, CGFloat(12))
        XCTAssertNil(appearance.primaryButton.height)
        XCTAssertEqual(appearance.style, .automatic)
        XCTAssertTrue(appearance.reduceLinkBranding)
    }

    func test_mapToLinkAppearance_primaryButtonHeightOnly() {
        let params: [String: Any?] = [
            "primaryButton": [
                "height": CGFloat(48),
            ],
        ]

        let appearance = Mappers.mapToLinkAppearance(params)

        XCTAssertNil(appearance.colors)
        XCTAssertNil(appearance.primaryButton.cornerRadius)
        XCTAssertEqual(appearance.primaryButton.height, CGFloat(48))
        XCTAssertEqual(appearance.style, .automatic)
        XCTAssertTrue(appearance.reduceLinkBranding)
    }

    func test_mapToLinkAppearance_primaryButtonEmptyMap() {
        let params: [String: Any?] = [
            "primaryButton": [:],
        ]

        let appearance = Mappers.mapToLinkAppearance(params)

        XCTAssertNil(appearance.colors)
        XCTAssertNil(appearance.primaryButton.cornerRadius)
        XCTAssertNil(appearance.primaryButton.height)
        XCTAssertEqual(appearance.style, .automatic)
        XCTAssertTrue(appearance.reduceLinkBranding)
    }

    func test_mapToLinkAppearance_styleAlwaysLight() {
        let appearance = Mappers.mapToLinkAppearance(["style": "ALWAYS_LIGHT"])

        XCTAssertEqual(appearance.style, .alwaysLight)
        XCTAssertNil(appearance.colors)
        XCTAssertNil(appearance.primaryButton.cornerRadius)
        XCTAssertNil(appearance.primaryButton.height)
        XCTAssertTrue(appearance.reduceLinkBranding)
    }

    func test_mapToLinkAppearance_unknownStyleDefaultsToAutomatic() {
        let appearance = Mappers.mapToLinkAppearance(["style": "SOMETHING_UNKNOWN"])

        XCTAssertEqual(appearance.style, .automatic)
    }

    func test_mapToLinkAppearance_emptyParamsReturnsDefaults() {
        let appearance = Mappers.mapToLinkAppearance([:])

        XCTAssertNil(appearance.colors)
        XCTAssertNil(appearance.primaryButton.cornerRadius)
        XCTAssertNil(appearance.primaryButton.height)
        XCTAssertEqual(appearance.style, .automatic)
        XCTAssertTrue(appearance.reduceLinkBranding)
    }

    func test_mapToLinkAppearance_onlyLightColorsUsesStaticColor() {
        let params: [String: Any?] = [
            "lightColors": [
                "primary": "#FF0000",
                "contentOnPrimary": "#FFFFFF",
                "borderSelected": "#00FF00",
            ],
        ]

        let appearance = Mappers.mapToLinkAppearance(params)

        XCTAssertNotNil(appearance.colors)
        // The static light color should resolve the same in both trait collections.
        assertColor(
            appearance.colors?.primary,
            matches: "#FF0000",
            traitCollection: UITraitCollection(userInterfaceStyle: .light)
        )
        assertColor(
            appearance.colors?.primary,
            matches: "#FF0000",
            traitCollection: UITraitCollection(userInterfaceStyle: .dark)
        )
        assertColor(
            appearance.colors?.contentOnPrimary,
            matches: "#FFFFFF",
            traitCollection: UITraitCollection(userInterfaceStyle: .dark)
        )
        assertColor(
            appearance.colors?.selectedBorder,
            matches: "#00FF00",
            traitCollection: UITraitCollection(userInterfaceStyle: .dark)
        )
    }

    func test_mapToLinkAppearance_onlyDarkColorsUsesStaticColor() {
        let params: [String: Any?] = [
            "darkColors": [
                "primary": "#0000FF",
                "contentOnPrimary": "#000000",
                "borderSelected": "#FF00FF",
            ],
        ]

        let appearance = Mappers.mapToLinkAppearance(params)

        XCTAssertNotNil(appearance.colors)
        assertColor(
            appearance.colors?.primary,
            matches: "#0000FF",
            traitCollection: UITraitCollection(userInterfaceStyle: .light)
        )
        assertColor(
            appearance.colors?.primary,
            matches: "#0000FF",
            traitCollection: UITraitCollection(userInterfaceStyle: .dark)
        )
        assertColor(
            appearance.colors?.contentOnPrimary,
            matches: "#000000",
            traitCollection: UITraitCollection(userInterfaceStyle: .light)
        )
        assertColor(
            appearance.colors?.selectedBorder,
            matches: "#FF00FF",
            traitCollection: UITraitCollection(userInterfaceStyle: .light)
        )
    }

    func test_mapToKycAddress_trimsWhitespaceAndDropsEmptyValues() {
        let address = Mappers.mapToKycAddress([
            "city": " New York ",
            "country": " US ",
            "line1": " 123 Main St ",
            "line2": "   ",
            "postalCode": " 10001 ",
            "state": " NY ",
        ])

        XCTAssertEqual(address.city, "New York")
        XCTAssertEqual(address.country, "US")
        XCTAssertEqual(address.line1, "123 Main St")
        XCTAssertNil(address.line2)
        XCTAssertEqual(address.postalCode, "10001")
        XCTAssertEqual(address.state, "NY")
    }

    func test_mapToKycAddress_treatsNullFieldsAsNil() {
        let address = Mappers.mapToKycAddress([
            "city": NSNull(),
            "country": "US",
            "line1": NSNull(),
            "line2": NSNull(),
            "postalCode": "10001",
            "state": NSNull(),
        ])

        XCTAssertNil(address.city)
        XCTAssertEqual(address.country, "US")
        XCTAssertNil(address.line1)
        XCTAssertNil(address.line2)
        XCTAssertEqual(address.postalCode, "10001")
        XCTAssertNil(address.state)
    }

    func test_mapToKycInfo_fullMapNormalizesNestedFields() throws {
        let result = try Mappers.mapToKycInfo([
            "firstName": " Jane ",
            "lastName": " Doe ",
            "idNumber": " 123456789 ",
            "birthCountry": " FR ",
            "birthCity": " Paris ",
            "nationalities": [" FR ", " DE "],
            "address": [
                "city": " San Francisco ",
                "country": " US ",
                "line1": " 123 Main St ",
                "line2": "   ",
                "postalCode": " 94105 ",
                "state": " CA ",
            ],
            "dateOfBirth": [
                "day": NSNumber(value: 15),
                "month": 6,
                "year": 1990,
            ],
        ])

        XCTAssertEqual(result.firstName, "Jane")
        XCTAssertEqual(result.lastName, "Doe")
        XCTAssertEqual(result.idNumber, "123456789")
        XCTAssertEqual(
            result.address,
            Address(
                city: "San Francisco",
                country: "US",
                line1: "123 Main St",
                line2: nil,
                postalCode: "94105",
                state: "CA"
            )
        )
        XCTAssertEqual(
            result.dateOfBirth,
            KycInfo.DateOfBirth(day: 15, month: 6, year: 1990)
        )
        XCTAssertEqual(result.birthCountry, "FR")
        XCTAssertEqual(result.birthCity, "Paris")
        XCTAssertEqual(result.nationalities, ["FR", "DE"])
    }

    func test_mapToKycInfo_invalidAddressThrowsInvalidField() {
        XCTAssertThrowsError(
            try Mappers.mapToKycInfo([
                "address": "not-a-map",
            ])
        ) { error in
            guard case let Mappers.KycInfoError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "address")
        }
    }

    func test_mapToKycInfo_invalidDateOfBirthThrowsInvalidField() {
        XCTAssertThrowsError(
            try Mappers.mapToKycInfo([
                "dateOfBirth": [
                    "day": "15",
                    "month": 6,
                    "year": 1990,
                ],
            ])
        ) { error in
            guard case let Mappers.KycInfoError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "dateOfBirth")
        }
    }

    func test_mapToKycInfo_missingDateOfBirthSubfieldsThrows() {
        XCTAssertThrowsError(
            try Mappers.mapToKycInfo([
                "dateOfBirth": [
                    "month": 6,
                    "year": 1990,
                ],
            ])
        ) { error in
            guard case let Mappers.KycInfoError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "dateOfBirth")
        }
    }

    func test_mapToKycInfo_invalidNationalitiesThrowsInvalidField() {
        XCTAssertThrowsError(
            try Mappers.mapToKycInfo([
                "nationalities": ["FR", 123],
            ])
        ) { error in
            guard case let Mappers.KycInfoError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "nationalities")
        }
    }

    func test_mapToKycInfo_nullScalarFieldsAreNil() throws {
        let result = try Mappers.mapToKycInfo([
            "firstName": NSNull(),
            "lastName": NSNull(),
            "idNumber": NSNull(),
            "birthCountry": NSNull(),
            "birthCity": NSNull(),
        ])

        XCTAssertNil(result.firstName)
        XCTAssertNil(result.lastName)
        XCTAssertNil(result.idNumber)
        XCTAssertNil(result.birthCountry)
        XCTAssertNil(result.birthCity)
    }

    func test_mapToKycInfo_nullAddressThrowsInvalidField() {
        XCTAssertThrowsError(
            try Mappers.mapToKycInfo([
                "address": NSNull(),
            ])
        ) { error in
            guard case let Mappers.KycInfoError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "address")
        }
    }

    func test_mapToKycInfo_nullDateOfBirthThrowsInvalidField() {
        XCTAssertThrowsError(
            try Mappers.mapToKycInfo([
                "dateOfBirth": NSNull(),
            ])
        ) { error in
            guard case let Mappers.KycInfoError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "dateOfBirth")
        }
    }

    func test_mapToKycInfo_nullNationalitiesThrowsInvalidField() {
        XCTAssertThrowsError(
            try Mappers.mapToKycInfo([
                "nationalities": NSNull(),
            ])
        ) { error in
            guard case let Mappers.KycInfoError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "nationalities")
        }
    }

    func test_mapToKycInfo_emptyParamsUsesDefaults() throws {
        let result = try Mappers.mapToKycInfo([:])

        XCTAssertNil(result.firstName)
        XCTAssertNil(result.lastName)
        XCTAssertNil(result.idNumber)
        XCTAssertEqual(result.idType, .socialSecurityNumber)
        XCTAssertNil(result.address)
        XCTAssertNil(result.dateOfBirth)
        XCTAssertNil(result.birthCountry)
        XCTAssertNil(result.birthCity)
        XCTAssertNil(result.nationalities)
    }

    func test_kycInfo_preservesIdTypes() throws {
        let cases: [(String, IdType)] = [
            ("social_security_number", .socialSecurityNumber),
            ("ca_sin", .canadianSocialInsuranceNumber),
            ("co_nit", .colombianTaxIdentificationNumber),
            ("ph_tin", .philippinesTaxpayerIdentificationNumber),
        ]

        for (value, expectedType) in cases {
            let kycInfo = try Mappers.mapToKycInfo([
                "idNumber": "123456789",
                "idType": value,
            ])

            XCTAssertEqual(kycInfo.idType, expectedType)
            let result = Mappers.mapFromKycInfo(kycInfo)
            XCTAssertEqual(result["idNumber"] as? String, "123456789")
            XCTAssertEqual(result["idType"] as? String, value)
        }
    }

    func test_mapToKycInfo_nullOrUnknownIdTypeUsesDefault() throws {
        for value: Any in [NSNull(), "unknown"] {
            let result = try Mappers.mapToKycInfo(["idType": value])

            XCTAssertEqual(result.idType, .socialSecurityNumber)
        }
    }

    func test_mapFromKycInfo_fullInfoMapsNestedValues() {
        let result = Mappers.mapFromKycInfo(
            KycInfo(
                firstName: "Jane",
                lastName: "Doe",
                idNumber: "123456789",
                address: Address(
                    city: "San Francisco",
                    country: "US",
                    line1: "123 Main St",
                    line2: "Apt 4",
                    postalCode: "94105",
                    state: "CA"
                ),
                dateOfBirth: KycInfo.DateOfBirth(day: 15, month: 6, year: 1990),
                birthCountry: "FR",
                birthCity: "Paris",
                nationalities: ["FR", "DE"],
                email: "jane@example.com",
                phone: "+14155552671",
                rawPhone: "(415) 555-2671"
            )
        )

        XCTAssertEqual(result["email"] as? String, "jane@example.com")
        XCTAssertEqual(result["phone"] as? String, "+14155552671")
        XCTAssertEqual(result["rawPhone"] as? String, "(415) 555-2671")
        XCTAssertEqual(result["firstName"] as? String, "Jane")
        XCTAssertEqual(result["lastName"] as? String, "Doe")
        XCTAssertEqual(result["idNumber"] as? String, "123456789")
        XCTAssertEqual(result["idType"] as? String, "social_security_number")

        let address = result["address"] as? [String: String]
        XCTAssertEqual(address?["city"], "San Francisco")
        XCTAssertEqual(address?["country"], "US")
        XCTAssertEqual(address?["line1"], "123 Main St")
        XCTAssertEqual(address?["line2"], "Apt 4")
        XCTAssertEqual(address?["postalCode"], "94105")
        XCTAssertEqual(address?["state"], "CA")

        let dateOfBirth = result["dateOfBirth"] as? [String: Int]
        XCTAssertEqual(dateOfBirth?["day"], 15)
        XCTAssertEqual(dateOfBirth?["month"], 6)
        XCTAssertEqual(dateOfBirth?["year"], 1990)
        XCTAssertEqual(result["birthCountry"] as? String, "FR")
        XCTAssertEqual(result["birthCity"] as? String, "Paris")
        XCTAssertEqual(result["nationalities"] as? [String], ["FR", "DE"])
    }

    func test_mapFromKycInfo_omitsNilFields() {
        let result = Mappers.mapFromKycInfo(
            KycInfo(
                firstName: "Jane",
                lastName: nil,
                idNumber: nil,
                address: nil,
                dateOfBirth: nil,
                birthCountry: nil,
                birthCity: nil,
                nationalities: nil
            )
        )

        XCTAssertEqual(result["firstName"] as? String, "Jane")
        XCTAssertNil(result["lastName"])
        XCTAssertNil(result["idNumber"])
        XCTAssertEqual(result["idType"] as? String, "social_security_number")
        XCTAssertNil(result["address"])
        XCTAssertNil(result["dateOfBirth"])
        XCTAssertNil(result["birthCountry"])
        XCTAssertNil(result["birthCity"])
        XCTAssertNil(result["nationalities"])
        XCTAssertNil(result["email"])
        XCTAssertNil(result["phone"])
        XCTAssertNil(result["rawPhone"])
    }

    func test_mapFromKycInfo_preservesRawPhoneWithoutNormalizedPhone() {
        let result = Mappers.mapFromKycInfo(KycInfo(
            firstName: nil,
            lastName: nil,
            idNumber: nil,
            address: nil,
            dateOfBirth: nil,
            email: "jane@example.com",
            rawPhone: "555-2671"
        ))

        XCTAssertEqual(result["email"] as? String, "jane@example.com")
        XCTAssertEqual(result["rawPhone"] as? String, "555-2671")
        XCTAssertNil(result["phone"])
    }

    func test_mapFromKycInfo_partialAddressOmitsNilFields() {
        let result = Mappers.mapFromKycInfo(
            KycInfo(
                firstName: nil,
                lastName: nil,
                idNumber: nil,
                address: Address(
                    city: "New York",
                    country: "US",
                    line1: nil,
                    line2: nil,
                    postalCode: nil,
                    state: nil
                ),
                dateOfBirth: nil,
                birthCountry: nil,
                birthCity: nil,
                nationalities: nil
            )
        )

        let address = result["address"] as? [String: String]
        XCTAssertNotNil(address)
        XCTAssertEqual(address?["city"], "New York")
        XCTAssertEqual(address?["country"], "US")
        XCTAssertNil(address?["line1"])
        XCTAssertNil(address?["line2"])
        XCTAssertNil(address?["postalCode"])
        XCTAssertNil(address?["state"])
    }

    func test_mapFromKycAddress_partialAddressOmitsNilFields() {
        let result = Mappers.mapFromKycAddress(
            Address(
                city: "New York",
                country: nil,
                line1: nil,
                line2: nil,
                postalCode: "10001",
                state: nil
            )
        )

        XCTAssertEqual(result["city"] as? String, "New York")
        XCTAssertEqual(result["postalCode"] as? String, "10001")
        XCTAssertNil(result["country"])
        XCTAssertNil(result["line1"])
        XCTAssertNil(result["line2"])
        XCTAssertNil(result["state"])
    }

    func test_mapFromDateOfBirth_returnsAllThreeFields() {
        let result = Mappers.mapFromDateOfBirth(
            KycInfo.DateOfBirth(day: 15, month: 6, year: 1990)
        )

        XCTAssertEqual(result, ["day": 15, "month": 6, "year": 1990])
    }

    func test_mapToComplianceIdentifier_trimsWhitespace() throws {
        let result = try Mappers.mapToComplianceIdentifier([
            "type": " ee_ik ",
            "value": " ABC123 ",
        ])

        XCTAssertEqual(result.type, .eeIK)
        XCTAssertEqual(result.value, "ABC123")
    }

    func test_mapToComplianceIdentifier_missingTypeThrowsInvalidField() {
        XCTAssertThrowsError(
            try Mappers.mapToComplianceIdentifier([
                "value": "ABC123",
            ])
        ) { error in
            guard case let Mappers.ComplianceIdentifierError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "type")
        }
    }

    func test_mapToComplianceIdentifier_emptyValueThrowsInvalidField() {
        XCTAssertThrowsError(
            try Mappers.mapToComplianceIdentifier([
                "type": "ee_ik",
                "value": "   ",
            ])
        ) { error in
            guard case let Mappers.ComplianceIdentifierError.invalidField(field) = error else {
                return XCTFail("Expected invalidField error, got \(error)")
            }

            XCTAssertEqual(field, "value")
        }
    }

    func test_mapFromComplianceIdentifierRequirements_mapsIdentifiersAndAlternatives() {
        let result = Mappers.mapFromComplianceIdentifierRequirements(
            ComplianceIdentifierRequirements(
                identifiers: [
                    ComplianceIdentifierRequirement(type: .eeIK, regulation: .euMiCA),
                    ComplianceIdentifierRequirement(type: .grAFM, regulation: .euCARF),
                ],
                alternatives: [
                    ComplianceIdentifierAlternativeGroup(
                        originalMissingIdentifiers: [.mtNIC],
                        alternativeMissingIdentifiers: [.mtPP]
                    ),
                ],
                carfTinRequired: true
            )
        )

        let identifiers = result["identifiers"] as? [[String: String]]
        XCTAssertEqual(identifiers?.count, 2)
        XCTAssertEqual(identifiers?[0]["type"], "ee_ik")
        XCTAssertEqual(identifiers?[0]["regulation"], "eu_mica")
        XCTAssertEqual(identifiers?[1]["type"], "gr_afm")
        XCTAssertEqual(identifiers?[1]["regulation"], "eu_carf")

        let alternatives = result["alternatives"] as? [[String: [String]]]
        XCTAssertEqual(alternatives?.count, 1)
        XCTAssertEqual(alternatives?[0]["originalMissingIdentifiers"], ["mt_nic"])
        XCTAssertEqual(alternatives?[0]["alternativeMissingIdentifiers"], ["mt_pp"])
        XCTAssertEqual(result["carfTinRequired"] as? Bool, true)
    }

    func test_mapFromSubmitIdentifiersResult_mapsValidationResult() throws {
        // We don't have a memberwise initializer exposed for `SubmitIdentifiersResult` since it's only
        // generated via Decodable network response parsing, so we decode from JSON here to create
        // the test parameter.
        let data = Data(
            """
            {
              "completed": false,
              "identifiers": [
                {
                  "type": "ee_ik",
                  "regulation": "eu_mica"
                }
              ],
              "alternatives": [
                {
                  "original_missing_identifiers": ["mt_nic"],
                  "alternative_missing_identifiers": ["mt_pp"]
                }
              ],
              "carf_tin_required": true,
              "invalid_identifiers": ["gr_afm"]
            }
            """.utf8
        )
        let submitResult = try JSONDecoder().decode(SubmitIdentifiersResult.self, from: data)

        let result = Mappers.mapFromSubmitIdentifiersResult(submitResult)

        XCTAssertEqual(result["completed"] as? Bool, false)
        XCTAssertEqual(result["carfTinRequired"] as? Bool, true)
        XCTAssertEqual(result["invalidIdentifiers"] as? [String], ["gr_afm"])

        let identifiers = result["identifiers"] as? [[String: String]]
        XCTAssertEqual(identifiers?.count, 1)
        XCTAssertEqual(identifiers?[0]["type"], "ee_ik")
        XCTAssertEqual(identifiers?[0]["regulation"], "eu_mica")

        let alternatives = result["alternatives"] as? [[String: [String]]]
        XCTAssertEqual(alternatives?.count, 1)
        XCTAssertEqual(alternatives?[0]["originalMissingIdentifiers"], ["mt_nic"])
        XCTAssertEqual(alternatives?[0]["alternativeMissingIdentifiers"], ["mt_pp"])
    }

    func test_mapFromWalletOwnershipChallenge_mapsAllFields() throws {
        let data = Data(
            """
            {
              "challenge_id": "cwoc_123",
              "wallet_address": "0x1234",
              "network": "solana",
              "message": "Sign this exact message",
              "expires_at": "2026-07-15T16:00:00Z"
            }
            """.utf8
        )
        let challenge = try JSONDecoder().decode(WalletOwnershipChallenge.self, from: data)

        let result = Mappers.mapFromWalletOwnershipChallenge(challenge)

        XCTAssertEqual(result["challengeId"] as? String, "cwoc_123")
        XCTAssertEqual(result["walletAddress"] as? String, "0x1234")
        XCTAssertEqual(result["network"] as? String, "solana")
        XCTAssertEqual(result["message"] as? String, "Sign this exact message")
        XCTAssertEqual(result["expiresAt"] as? String, "2026-07-15T16:00:00Z")
    }

    func test_mapFromCryptoConsumerWallet_mapsAllFields() throws {
        let data = Data(
            """
            {
              "id": "ccw_123",
              "wallet_address": "0xabcd",
              "network": "ethereum",
              "verified_ownership": true
            }
            """.utf8
        )
        let wallet = try JSONDecoder().decode(CryptoConsumerWallet.self, from: data)

        let result = Mappers.mapFromCryptoConsumerWallet(wallet)

        XCTAssertEqual(result["id"] as? String, "ccw_123")
        XCTAssertEqual(result["walletAddress"] as? String, "0xabcd")
        XCTAssertEqual(result["network"] as? String, "ethereum")
        XCTAssertEqual(result["verifiedOwnership"] as? Bool, true)
    }

    func test_paymentMethodDisplayDataToMap_mapsAllSupportedTypes() {
        assertPaymentMethodDisplayDataMap(
            type: .card,
            label: "Link",
            sublabel: "Visa •••• 4242",
            expectedType: "Card"
        )
        assertPaymentMethodDisplayDataMap(
            type: .bankAccount,
            label: "Link",
            sublabel: "Bank of America •••• 6789",
            expectedType: "BankAccount"
        )
        assertPaymentMethodDisplayDataMap(
            type: .applePay,
            label: "Apple Pay",
            sublabel: nil,
            expectedType: "ApplePay"
        )
    }

    func test_mapFromFulfillKYCRequirementsResult_preservesOutcomes() throws {
        let submitted = Mappers.mapFromFulfillKYCRequirementsResult(.submitted)
        XCTAssertEqual(submitted["status"] as? String, "Submitted")
        XCTAssertNil(submitted["error"])

        let pendingVerification = Mappers.mapFromFulfillKYCRequirementsResult(.pendingVerification)
        XCTAssertEqual(pendingVerification["status"] as? String, "PendingVerification")
        XCTAssertNil(pendingVerification["error"])

        let notRequired = Mappers.mapFromFulfillKYCRequirementsResult(.notRequired)
        XCTAssertEqual(notRequired["status"] as? String, "NotRequired")
        XCTAssertNil(notRequired["error"])

        let canceled = Mappers.mapFromFulfillKYCRequirementsResult(.canceled)
        let error = try XCTUnwrap(canceled["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        XCTAssertNil(canceled["status"])
    }

    func test_mapFromPartnerTermsResult_preservesOutcomes() throws {
        let accepted = Mappers.mapFromPartnerTermsResult(.accepted)
        XCTAssertEqual(accepted["status"] as? String, "Accepted")
        XCTAssertNil(accepted["error"])

        let notRequired = Mappers.mapFromPartnerTermsResult(.notRequired)
        XCTAssertEqual(notRequired["status"] as? String, "NotRequired")
        XCTAssertNil(notRequired["error"])

        let canceled = Mappers.mapFromPartnerTermsResult(.canceled)
        let error = try XCTUnwrap(canceled["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        XCTAssertNil(canceled["status"])
    }

    private func assertPaymentMethodDisplayDataMap(
        type: PaymentMethodDisplayData.PaymentMethodType,
        label: String,
        sublabel: String?,
        expectedType: String,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        let result = Mappers.paymentMethodDisplayDataToMap(
            PaymentMethodDisplayData(
                paymentMethodType: type,
                icon: makeTestIcon(),
                label: label,
                sublabel: sublabel
            )
        )

        XCTAssertEqual(result["type"], expectedType, file: file, line: line)
        XCTAssertEqual(result["label"], label, file: file, line: line)
        XCTAssertTrue(
            result["icon"]?.hasPrefix("data:image/png;base64,") == true,
            file: file,
            line: line
        )

        if let sublabel {
            XCTAssertEqual(result["sublabel"], sublabel, file: file, line: line)
        } else {
            XCTAssertNil(result["sublabel"], file: file, line: line)
        }
    }

    private func makeTestIcon() -> UIImage {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 1, height: 1))
        return renderer.image { context in
            UIColor.red.setFill()
            context.cgContext.fill(CGRect(x: 0, y: 0, width: 1, height: 1))
        }
    }

    private func assertColor(
        _ color: UIColor?,
        matches expectedHex: String,
        traitCollection: UITraitCollection,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        guard let color else {
            return XCTFail("Expected color to be present", file: file, line: line)
        }

        let expectedColor = UIColor(hexString: expectedHex)
        let resolvedColor = color.resolvedColor(with: traitCollection)
        let resolvedExpectedColor = expectedColor.resolvedColor(with: traitCollection)

        var red: CGFloat = 0
        var green: CGFloat = 0
        var blue: CGFloat = 0
        var alpha: CGFloat = 0

        var expectedRed: CGFloat = 0
        var expectedGreen: CGFloat = 0
        var expectedBlue: CGFloat = 0
        var expectedAlpha: CGFloat = 0

        XCTAssertTrue(
            resolvedColor.getRed(&red, green: &green, blue: &blue, alpha: &alpha),
            file: file,
            line: line
        )
        XCTAssertTrue(
            resolvedExpectedColor.getRed(
                &expectedRed,
                green: &expectedGreen,
                blue: &expectedBlue,
                alpha: &expectedAlpha
            ),
            file: file,
            line: line
        )

        XCTAssertEqual(red, expectedRed, accuracy: 0.001, file: file, line: line)
        XCTAssertEqual(green, expectedGreen, accuracy: 0.001, file: file, line: line)
        XCTAssertEqual(blue, expectedBlue, accuracy: 0.001, file: file, line: line)
        XCTAssertEqual(alpha, expectedAlpha, accuracy: 0.001, file: file, line: line)
    }
}
#endif
