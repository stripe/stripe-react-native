import Foundation
import StripeFinancialConnections
import StripeReactNativePayments
#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(CryptoOnrampAlpha) import StripePaymentSheet
#endif

extension StripeReactNativePayments.Mappers {
    class func mapToFinancialConnectionsReturnURL(urlScheme: String) -> String {
        return urlScheme + "://financial_connections_redirect"
    }

    class func financialConnectionsEventToMap(_ event: FinancialConnectionsEvent) -> [String: Any] {
        var metadata: [String: Any] = [:]

        if let manualEntry = event.metadata.manualEntry {
            metadata["manualEntry"] = manualEntry
        }

        if let institutionName = event.metadata.institutionName {
            metadata["institutionName"] = institutionName
        }

        if let errorCode = event.metadata.errorCode {
            metadata["errorCode"] = errorCode.rawValue
        }

        let mappedEvent: [String: Any] = [
            "name": event.name.rawValue,
            "financialConnectionsSessionId": event.financialConnectionsSessionId,
            "metadata": metadata,
        ]

        return mappedEvent
    }

#if canImport(StripeCryptoOnramp)
    class func mapFromFulfillKYCRequirementsResult(_ result: FulfillKYCRequirementsResult) -> NSDictionary {
        switch result {
        case .submitted:
            return ["status": "Submitted"]
        case .pendingVerification:
            return ["status": "PendingVerification"]
        case .notRequired:
            return ["status": "NotRequired"]
        case .canceled:
            return Errors.createError(ErrorType.Canceled, "KYC collection was canceled")
        }
    }

    class func mapFromPartnerTermsResult(_ result: PartnerTermsResult) -> NSDictionary {
        switch result {
        case .accepted:
            return ["status": "Accepted"]
        case .notRequired:
            return ["status": "NotRequired"]
        case .canceled:
            return Errors.createError(ErrorType.Canceled, "Partner terms were canceled")
        }
    }

    struct OnrampConfiguration {
        let appearance: LinkAppearance
        let cryptoCustomerId: String?
        let countryHint: String?
        let linkCardBrandAcceptance: PaymentSheet.CardBrandAcceptance
    }

    class func mapToOnrampConfiguration(_ params: NSDictionary) -> OnrampConfiguration {
        let appearance: LinkAppearance = if let appearanceParams = params["appearance"] as? [String: Any?] {
            mapToLinkAppearance(appearanceParams)
        } else {
            LinkAppearance()
        }

        return OnrampConfiguration(
            appearance: appearance,
            cryptoCustomerId: params["cryptoCustomerId"] as? String,
            countryHint: params["countryHint"] as? String,
            linkCardBrandAcceptance: StripeSdkImpl.computeCardBrandAcceptance(params: params, key: "linkCardBrandAcceptance")
        )
    }

    class func mapToLinkAppearance(_ params: [String: Any?]) -> LinkAppearance {
        let darkColors = params["darkColors"] as? [String: Any?]
        let lightColors = params["lightColors"] as? [String: Any?]

        let darkPrimaryHex = darkColors?["primary"] as? String
        let lightPrimaryHex = lightColors?["primary"] as? String
        let darkSelectedBorderHex = darkColors?["borderSelected"] as? String
        let lightSelectedBorderHex = lightColors?["borderSelected"] as? String
        let darkContentOnPrimaryHex = darkColors?["contentOnPrimary"] as? String
        let lightContentOnPrimaryHex = lightColors?["contentOnPrimary"] as? String

        let darkPrimary = darkPrimaryHex.flatMap { UIColor(hexString: $0) }
        let lightPrimary = lightPrimaryHex.flatMap { UIColor(hexString: $0) }

        let darkSelectedBorder = darkSelectedBorderHex.flatMap { UIColor(hexString: $0) }
        let lightSelectedBorder = lightSelectedBorderHex.flatMap { UIColor(hexString: $0) }

        let darkContentOnPrimary = darkContentOnPrimaryHex.flatMap { UIColor(hexString: $0) }
        let lightContentOnPrimary = lightContentOnPrimaryHex.flatMap { UIColor(hexString: $0) }

        let primary: UIColor? = if let darkPrimary, let lightPrimary {
            UIColor { trait in
                trait.userInterfaceStyle == .dark ? darkPrimary : lightPrimary
            }
        } else {
            darkPrimary ?? lightPrimary
        }

        let selectedBorder: UIColor? = if let darkSelectedBorder, let lightSelectedBorder {
            UIColor { trait in
                trait.userInterfaceStyle == .dark ? darkSelectedBorder : lightSelectedBorder
            }
        } else {
            darkSelectedBorder ?? lightSelectedBorder
        }

        let contentOnPrimary: UIColor? = if let darkContentOnPrimary, let lightContentOnPrimary {
            UIColor { trait in
                trait.userInterfaceStyle == .dark ? darkContentOnPrimary : lightContentOnPrimary
            }
        } else {
            darkContentOnPrimary ?? lightContentOnPrimary
        }

        let colors: LinkAppearance.Colors? = if primary != nil || selectedBorder != nil || contentOnPrimary != nil {
            .init(primary: primary, contentOnPrimary: contentOnPrimary, selectedBorder: selectedBorder)
        } else {
            nil
        }

        let primaryButtonConfiguration: LinkAppearance.PrimaryButtonConfiguration? = if let primaryButton = params["primaryButton"] as? [String: CGFloat] {
            .init(
                cornerRadius: primaryButton["cornerRadius"],
                height: primaryButton["height"]
            )
        } else {
            nil
        }

        let style: PaymentSheet.UserInterfaceStyle = switch params["style"] as? String ?? "" {
        case "ALWAYS_LIGHT": .alwaysLight
        case "ALWAYS_DARK": .alwaysDark
        default: .automatic
        }

        return LinkAppearance(
            colors: colors,
            primaryButton: primaryButtonConfiguration,
            style: style,
            reduceLinkBranding: true
        )
    }

    class func mapToKycAddress(_ params: [String: Any]) -> Address {
        return Address(
            city: normalizedString(params["city"]),
            country: normalizedString(params["country"]),
            line1: normalizedString(params["line1"]),
            line2: normalizedString(params["line2"]),
            postalCode: normalizedString(params["postalCode"]),
            state: normalizedString(params["state"])
        )
    }

    class func mapToKycInfo(_ params: [String: Any]) throws -> KycInfo {
        let address = try mapOptionalKycAddress(params["address"])
        let dateOfBirth = try mapOptionalDateOfBirth(params["dateOfBirth"])
        let nationalities = try mapOptionalNormalizedStringArray(
            params["nationalities"],
            field: "nationalities"
        )

        return KycInfo(
            firstName: normalizedString(params["firstName"]),
            lastName: normalizedString(params["lastName"]),
            idNumber: normalizedString(params["idNumber"]),
            idType: IdType(rawValue: params["idType"] as? String ?? "") ?? .socialSecurityNumber,
            address: address,
            dateOfBirth: dateOfBirth,
            birthCountry: normalizedString(params["birthCountry"]),
            birthCity: normalizedString(params["birthCity"]),
            nationalities: nationalities
        )
    }

    class func mapFromKycInfo(_ kycInfo: KycInfo) -> [String: Any] {
        var result: [String: Any] = [:]

        if let email = kycInfo.email {
            result["email"] = email
        }
        if let phone = kycInfo.phone {
            result["phone"] = phone
        }
        if let rawPhone = kycInfo.rawPhone {
            result["rawPhone"] = rawPhone
        }

        if let firstName = kycInfo.firstName {
            result["firstName"] = firstName
        }

        if let lastName = kycInfo.lastName {
            result["lastName"] = lastName
        }

        if let idNumber = kycInfo.idNumber {
            result["idNumber"] = idNumber
        }

        result["idType"] = kycInfo.idType.rawValue

        if let address = kycInfo.address {
            result["address"] = mapFromKycAddress(address)
        }

        if let dateOfBirth = kycInfo.dateOfBirth {
            result["dateOfBirth"] = mapFromDateOfBirth(dateOfBirth)
        }

        if let birthCountry = kycInfo.birthCountry {
            result["birthCountry"] = birthCountry
        }

        if let birthCity = kycInfo.birthCity {
            result["birthCity"] = birthCity
        }

        if let nationalities = kycInfo.nationalities {
            result["nationalities"] = nationalities
        }

        return result
    }

    class func mapFromKycAddress(_ address: Address) -> [String: Any] {
        var result: [String: Any] = [:]

        if let city = address.city {
            result["city"] = city
        }

        if let country = address.country {
            result["country"] = country
        }

        if let line1 = address.line1 {
            result["line1"] = line1
        }

        if let line2 = address.line2 {
            result["line2"] = line2
        }

        if let postalCode = address.postalCode {
            result["postalCode"] = postalCode
        }

        if let state = address.state {
            result["state"] = state
        }

        return result
    }

    class func mapFromDateOfBirth(_ dateOfBirth: KycInfo.DateOfBirth) -> [String: Int] {
        [
            "day": dateOfBirth.day,
            "month": dateOfBirth.month,
            "year": dateOfBirth.year,
        ]
    }

    class func mapToComplianceIdentifier(_ params: [String: Any]) throws -> ComplianceIdentifier {
        guard let type = normalizedString(params["type"]) else {
            throw ComplianceIdentifierError.invalidField("type")
        }

        guard let value = normalizedString(params["value"]) else {
            throw ComplianceIdentifierError.invalidField("value")
        }

        return ComplianceIdentifier(type: ComplianceIdentifierType(rawValue: type), value: value)
    }

    class func mapFromComplianceIdentifierRequirements(_ requirements: ComplianceIdentifierRequirements) -> [String: Any] {
        [
            "identifiers": requirements.identifiers.map(mapFromComplianceIdentifierRequirement),
            "alternatives": requirements.alternatives.map(mapFromComplianceIdentifierAlternativeGroup),
            "carfTinRequired": requirements.carfTinRequired,
        ]
    }

    class func mapFromSubmitIdentifiersResult(_ result: SubmitIdentifiersResult) -> [String: Any] {
        [
            "completed": result.completed,
            "identifiers": result.identifiers.map(mapFromComplianceIdentifierRequirement),
            "alternatives": result.alternatives.map(mapFromComplianceIdentifierAlternativeGroup),
            "carfTinRequired": result.carfTinRequired,
            "invalidIdentifiers": result.invalidIdentifiers.map(\.rawValue),
        ]
    }

    class func mapFromWalletOwnershipChallenge(_ challenge: WalletOwnershipChallenge) -> [String: Any] {
        [
            "challengeId": challenge.challengeId,
            "walletAddress": challenge.walletAddress,
            "network": challenge.network.rawValue,
            "message": challenge.message,
            "expiresAt": challenge.expiresAt,
        ]
    }

    class func mapFromCryptoConsumerWallet(_ wallet: CryptoConsumerWallet) -> [String: Any] {
        [
            "id": wallet.id,
            "walletAddress": wallet.walletAddress,
            "network": wallet.network.rawValue,
            "verifiedOwnership": wallet.verifiedOwnership,
        ]
    }

    private class func mapFromComplianceIdentifierRequirement(_ requirement: ComplianceIdentifierRequirement) -> [String: String] {
        [
            "type": requirement.type.rawValue,
            "regulation": requirement.regulation.rawValue,
        ]
    }

    private class func mapFromComplianceIdentifierAlternativeGroup(_ group: ComplianceIdentifierAlternativeGroup) -> [String: [String]] {
        [
            "originalMissingIdentifiers": group.originalMissingIdentifiers.map(\.rawValue),
            "alternativeMissingIdentifiers": group.alternativeMissingIdentifiers.map(\.rawValue),
        ]
    }

    private class func mapOptionalKycAddress(_ value: Any?) throws -> Address? {
        guard let value else {
            return nil
        }

        guard let addressParams = value as? [String: Any] else {
            throw KycInfoError.invalidField("address")
        }

        return mapToKycAddress(addressParams)
    }

    private class func mapOptionalDateOfBirth(_ value: Any?) throws -> KycInfo.DateOfBirth? {
        guard let value else {
            return nil
        }

        guard let dateOfBirthParams = value as? [String: Any] else {
            throw KycInfoError.invalidField("dateOfBirth")
        }

        guard
            let day = intValue(dateOfBirthParams["day"]),
            let month = intValue(dateOfBirthParams["month"]),
            let year = intValue(dateOfBirthParams["year"])
        else {
            throw KycInfoError.invalidField("dateOfBirth")
        }

        return KycInfo.DateOfBirth(day: day, month: month, year: year)
    }

    private class func intValue(_ value: Any?) -> Int? {
        if let intValue = value as? Int {
            return intValue
        }

        if let number = value as? NSNumber {
            return number.intValue
        }

        return nil
    }

    private class func mapOptionalNormalizedStringArray(
        _ value: Any?,
        field: String
    ) throws -> [String]? {
        guard let value else {
            return nil
        }

        guard let values = value as? [Any] else {
            throw KycInfoError.invalidField(field)
        }

        let normalizedValues = try values.map { value in
            guard let normalizedValue = normalizedString(value) else {
                throw KycInfoError.invalidField(field)
            }

            return normalizedValue
        }

        return normalizedValues.isEmpty ? nil : normalizedValues
    }

    private class func normalizedString(_ value: Any?) -> String? {
        guard let stringValue = value as? String else {
            return nil
        }

        let trimmed = stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    class func paymentMethodDisplayDataToMap(_ paymentMethodDisplayData: PaymentMethodDisplayData) -> [String: String] {
        let type = switch paymentMethodDisplayData.paymentMethodType {
        case .card:
            "Card"
        case .bankAccount:
            "BankAccount"
        case .applePay:
            "ApplePay"
        }

        var result = [
            "icon": "data:image/png;base64," + (paymentMethodDisplayData.icon.pngData()?.base64EncodedString(options: []) ?? ""),
            "label": paymentMethodDisplayData.label,
            "type": type,
        ]

        if let sublabel = paymentMethodDisplayData.sublabel {
            result["sublabel"] = sublabel
        }

        return result
    }

    enum KycInfoError: Swift.Error {
        case invalidField(String)
    }

    enum ComplianceIdentifierError: Swift.Error {
        case invalidField(String)
    }
#endif
}
