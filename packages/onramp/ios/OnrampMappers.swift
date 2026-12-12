import Foundation
import PassKit
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(CryptoOnrampAlpha) import StripePaymentSheet
import UIKit

public enum OnrampMappers {
    static func mapFromFulfillKYCRequirementsResult(_ result: FulfillKYCRequirementsResult) -> NSDictionary {
        switch result {
        case .submitted:
            return ["status": "Submitted"]
        case .pendingVerification:
            return ["status": "PendingVerification"]
        case .notRequired:
            return ["status": "NotRequired"]
        case .canceled:
            return OnrampErrors.messageError("Canceled", "KYC collection was canceled")
        }
    }

    static func mapFromPartnerTermsResult(_ result: PartnerTermsResult) -> NSDictionary {
        switch result {
        case .accepted:
            return ["status": "Accepted"]
        case .notRequired:
            return ["status": "NotRequired"]
        case .canceled:
            return OnrampErrors.messageError("Canceled", "Partner terms were canceled")
        }
    }

    struct OnrampConfiguration {
        let appearance: LinkAppearance
        let cryptoCustomerId: String?
        let countryHint: String?
        let linkCardBrandAcceptance: PaymentSheet.CardBrandAcceptance
    }

    static func mapToOnrampConfiguration(_ params: NSDictionary) -> OnrampConfiguration {
        let appearance: LinkAppearance = if let appearanceParams = params["appearance"] as? [String: Any?] {
            mapToLinkAppearance(appearanceParams)
        } else {
            LinkAppearance()
        }

        return OnrampConfiguration(
            appearance: appearance,
            cryptoCustomerId: params["cryptoCustomerId"] as? String,
            countryHint: params["countryHint"] as? String,
            linkCardBrandAcceptance: cardBrandAcceptance(params)
        )
    }

    static func mapToLinkAppearance(_ params: [String: Any?]) -> LinkAppearance {
        let darkColors = params["darkColors"] as? [String: Any?]
        let lightColors = params["lightColors"] as? [String: Any?]

        let darkPrimaryHex = darkColors?["primary"] as? String
        let lightPrimaryHex = lightColors?["primary"] as? String
        let darkSelectedBorderHex = darkColors?["borderSelected"] as? String
        let lightSelectedBorderHex = lightColors?["borderSelected"] as? String
        let darkContentOnPrimaryHex = darkColors?["contentOnPrimary"] as? String
        let lightContentOnPrimaryHex = lightColors?["contentOnPrimary"] as? String

        let darkPrimary = darkPrimaryHex.map { UIColor(hexString: $0) }
        let lightPrimary = lightPrimaryHex.map { UIColor(hexString: $0) }

        let darkSelectedBorder = darkSelectedBorderHex.map { UIColor(hexString: $0) }
        let lightSelectedBorder = lightSelectedBorderHex.map { UIColor(hexString: $0) }

        let darkContentOnPrimary = darkContentOnPrimaryHex.map { UIColor(hexString: $0) }
        let lightContentOnPrimary = lightContentOnPrimaryHex.map { UIColor(hexString: $0) }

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

    static func mapToKycAddress(_ params: [String: Any]) -> Address {
        return Address(
            city: normalizedString(params["city"]),
            country: normalizedString(params["country"]),
            line1: normalizedString(params["line1"]),
            line2: normalizedString(params["line2"]),
            postalCode: normalizedString(params["postalCode"]),
            state: normalizedString(params["state"])
        )
    }

    static func mapToKycInfo(_ params: [String: Any]) throws -> KycInfo {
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

    static func mapFromKycInfo(_ kycInfo: KycInfo) -> [String: Any] {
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

    static func mapFromKycAddress(_ address: Address) -> [String: Any] {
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

    static func mapFromDateOfBirth(_ dateOfBirth: KycInfo.DateOfBirth) -> [String: Int] {
        [
            "day": dateOfBirth.day,
            "month": dateOfBirth.month,
            "year": dateOfBirth.year,
        ]
    }

    static func mapToComplianceIdentifier(_ params: [String: Any]) throws -> ComplianceIdentifier {
        guard let type = normalizedString(params["type"]) else {
            throw ComplianceIdentifierError.invalidField("type")
        }

        guard let value = normalizedString(params["value"]) else {
            throw ComplianceIdentifierError.invalidField("value")
        }

        return ComplianceIdentifier(type: ComplianceIdentifierType(rawValue: type), value: value)
    }

    static func mapFromComplianceIdentifierRequirements(_ requirements: ComplianceIdentifierRequirements) -> [String: Any] {
        [
            "identifiers": requirements.identifiers.map(mapFromComplianceIdentifierRequirement),
            "alternatives": requirements.alternatives.map(mapFromComplianceIdentifierAlternativeGroup),
            "carfTinRequired": requirements.carfTinRequired,
        ]
    }

    static func mapFromSubmitIdentifiersResult(_ result: SubmitIdentifiersResult) -> [String: Any] {
        [
            "completed": result.completed,
            "identifiers": result.identifiers.map(mapFromComplianceIdentifierRequirement),
            "alternatives": result.alternatives.map(mapFromComplianceIdentifierAlternativeGroup),
            "carfTinRequired": result.carfTinRequired,
            "invalidIdentifiers": result.invalidIdentifiers.map(\.rawValue),
        ]
    }

    static func mapFromWalletOwnershipChallenge(_ challenge: WalletOwnershipChallenge) -> [String: Any] {
        [
            "challengeId": challenge.challengeId,
            "walletAddress": challenge.walletAddress,
            "network": challenge.network.rawValue,
            "message": challenge.message,
            "expiresAt": challenge.expiresAt,
        ]
    }

    static func mapFromCryptoConsumerWallet(_ wallet: CryptoConsumerWallet) -> [String: Any] {
        [
            "id": wallet.id,
            "walletAddress": wallet.walletAddress,
            "network": wallet.network.rawValue,
            "verifiedOwnership": wallet.verifiedOwnership,
        ]
    }

    private static func mapFromComplianceIdentifierRequirement(_ requirement: ComplianceIdentifierRequirement) -> [String: String] {
        [
            "type": requirement.type.rawValue,
            "regulation": requirement.regulation.rawValue,
        ]
    }

    private static func mapFromComplianceIdentifierAlternativeGroup(_ group: ComplianceIdentifierAlternativeGroup) -> [String: [String]] {
        [
            "originalMissingIdentifiers": group.originalMissingIdentifiers.map(\.rawValue),
            "alternativeMissingIdentifiers": group.alternativeMissingIdentifiers.map(\.rawValue),
        ]
    }

    private static func mapOptionalKycAddress(_ value: Any?) throws -> Address? {
        guard let value else {
            return nil
        }

        guard let addressParams = value as? [String: Any] else {
            throw KycInfoError.invalidField("address")
        }

        return mapToKycAddress(addressParams)
    }

    private static func mapOptionalDateOfBirth(_ value: Any?) throws -> KycInfo.DateOfBirth? {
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

    private static func intValue(_ value: Any?) -> Int? {
        if let intValue = value as? Int {
            return intValue
        }

        if let number = value as? NSNumber {
            return number.intValue
        }

        return nil
    }

    private static func mapOptionalNormalizedStringArray(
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

    private static func normalizedString(_ value: Any?) -> String? {
        guard let stringValue = value as? String else {
            return nil
        }

        let trimmed = stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    static func paymentMethodDisplayDataToMap(_ paymentMethodDisplayData: PaymentMethodDisplayData) -> [String: String] {
        let type = switch paymentMethodDisplayData.paymentMethodType {
        case .card:
            "Card"
        case .bankAccount:
            "BankAccount"
        case .applePay:
            "ApplePay"
        }

        let base64 = paymentMethodDisplayData.icon.pngData()?.base64EncodedString(options: []) ?? ""
        var result = [
            "icon": base64.isEmpty ? "" : "data:image/png;base64," + base64,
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

    static func cardBrandAcceptance(_ params: NSDictionary) -> PaymentSheet.CardBrandAcceptance {
        if let cardBrandAcceptanceParams = params["linkCardBrandAcceptance"] as? NSDictionary {
            if let filter = cardBrandAcceptanceParams["filter"] as? String {
                switch filter {
                case "all":
                    return .all
                case "allowed":
                    if let brands = cardBrandAcceptanceParams["brands"] as? [String] {
                        return .allowed(brands: brands.compactMap(cardBrandCategory))
                    }
                case "disallowed":
                    if let brands = cardBrandAcceptanceParams["brands"] as? [String] {
                        return .disallowed(brands: brands.compactMap(cardBrandCategory))
                    }
                default:
                    break
                }
            }
        }
        return .all
    }

    private static func cardBrandCategory(_ brand: String) -> PaymentSheet.CardBrandAcceptance.BrandCategory? {
        switch brand {
        case "visa": return .visa
        case "mastercard": return .mastercard
        case "amex": return .amex
        case "discover": return .discover
        default: return nil
        }
    }

    public static func mapToPKContactField(field: String) -> PKContactField {
        switch field {
        case "emailAddress": return .emailAddress
        case "name": return .name
        case "phoneNumber": return .phoneNumber
        case "phoneticName": return .phoneticName
        case "postalAddress": return .postalAddress
        default: return .name
        }
    }

}

extension UIColor {
    convenience init(hexString: String) {
        let hex = hexString.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int = UInt64()
        Scanner(string: hex).scanHexInt64(&int)
        let a, r, g, b: UInt64
        switch hex.count {
        case 3:
            (a, r, g, b) = (255, (int >> 8) * 17, (int >> 4 & 0xF) * 17, (int & 0xF) * 17)
        case 6:
            (a, r, g, b) = (255, int >> 16, int >> 8 & 0xFF, int & 0xFF)
        case 8:
            (a, r, g, b) = (int >> 24, int >> 16 & 0xFF, int >> 8 & 0xFF, int & 0xFF)
        default:
            (a, r, g, b) = (255, 0, 0, 0)
        }
        self.init(red: CGFloat(r) / 255, green: CGFloat(g) / 255, blue: CGFloat(b) / 255, alpha: CGFloat(a) / 255)
    }
}
