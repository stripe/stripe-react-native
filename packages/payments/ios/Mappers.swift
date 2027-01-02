import Contacts
import PassKit
import StripePayments
import StripePaymentSheet
import StripeReactNativeCore

public class Mappers: IntentResultMappers {
    public class func mapToPKContactField(field: String) -> PKContactField {
        switch field {
        case "emailAddress": return PKContactField.emailAddress
        case "name": return PKContactField.name
        case "phoneNumber": return PKContactField.phoneNumber
        case "phoneticName": return PKContactField.phoneticName
        case "postalAddress": return PKContactField.postalAddress
        default: return PKContactField.name
        }
    }

    public class func mapToBankAccountHolderType(_ type: String?) -> STPBankAccountHolderType {
        switch type {
        case "Company": return STPBankAccountHolderType.company
        case "Individual": return STPBankAccountHolderType.individual
        default: return STPBankAccountHolderType.individual
        }
    }

    public class func mapToAddress(address: NSDictionary?) -> STPAddress {
        let result = STPAddress()
        result.city = address?["city"] as? String
        result.country = address?["country"] as? String
        result.line1 = address?["line1"] as? String
        result.line2 = address?["line2"] as? String
        result.postalCode = address?["postalCode"] as? String
        result.state = address?["state"] as? String

        return result
    }

    public class func mapToShippingMethods(shippingMethods: NSArray?) -> [PKShippingMethod] {
        var shippingMethodsList: [PKShippingMethod] = []

        if let methods = shippingMethods as? [[String: Any]] {
            for method in methods {
                let label = method["label"] as? String ?? ""
                let amount = NSDecimalNumber(string: method["amount"] as? String ?? "")
                let identifier = method["identifier"] as! String
                let detail = method["detail"] as? String ?? ""
                let pm = PKShippingMethod.init(
                    label: label,
                    amount: amount,
                    type: method["isPending"] as? Bool ?? false
                        ? PKPaymentSummaryItemType.pending : PKPaymentSummaryItemType.final
                )
                pm.identifier = identifier
                pm.detail = detail
                shippingMethodsList.append(pm)
            }
        }

        return shippingMethodsList
    }

    public class func mapFromShippingMethod(shippingMethod: PKShippingMethod) -> NSDictionary {
        let method: NSMutableDictionary = [
            "detail": shippingMethod.detail ?? "",
            "identifier": shippingMethod.identifier ?? "",
            "amount": shippingMethod.amount.stringValue,
            "isPending": shippingMethod.type == .pending,
            "label": shippingMethod.label,
        ]

        if #available(iOS 15.0, *) {
            if let dateComponentsRange = shippingMethod.dateComponentsRange {
                method.setObject(
                    convertDateToUnixTimestampSeconds(date: dateComponentsRange.startDateComponents.date) ?? NSNull(),
                    forKey: "startDate" as NSCopying)
                method.setObject(
                    convertDateToUnixTimestampSeconds(date: dateComponentsRange.endDateComponents.date) ?? NSNull(),
                    forKey: "endDate" as NSCopying)
            }
        }

        return method
    }

    public class func mapFromShippingContact(shippingContact: PKContact) -> NSDictionary {
        let name: NSDictionary = [
            "familyName": shippingContact.name?.familyName ?? "",
            "namePrefix": shippingContact.name?.namePrefix ?? "",
            "nameSuffix": shippingContact.name?.nameSuffix ?? "",
            "givenName": shippingContact.name?.givenName ?? "",
            "middleName": shippingContact.name?.middleName ?? "",
            "nickname": shippingContact.name?.nickname ?? "",
        ]
        let contact: NSDictionary = [
            "emailAddress": shippingContact.emailAddress ?? "",
            "phoneNumber": shippingContact.phoneNumber?.stringValue ?? "",
            "name": name,
            "postalAddress": [
                "city": shippingContact.postalAddress?.city,
                "country": shippingContact.postalAddress?.country,
                "postalCode": shippingContact.postalAddress?.postalCode,
                "state": shippingContact.postalAddress?.state,
                "street": shippingContact.postalAddress?.street,
                "isoCountryCode": shippingContact.postalAddress?.isoCountryCode,
                "subAdministrativeArea": shippingContact.postalAddress?.subAdministrativeArea,
                "subLocality": shippingContact.postalAddress?.subLocality,
            ],
        ]

        return contact
    }

    public class func mapAddressFields(_ addressFields: [String]) -> [String] {
        return addressFields.map {
            if $0 == "street" {
                return CNPostalAddressStreetKey
            } else if $0 == "city" {
                return CNPostalAddressCityKey
            } else if $0 == "subAdministrativeArea" {
                return CNPostalAddressSubAdministrativeAreaKey
            } else if $0 == "state" {
                return CNPostalAddressStateKey
            } else if $0 == "postalCode" {
                return CNPostalAddressPostalCodeKey
            } else if $0 == "country" {
                return CNPostalAddressCountryKey
            } else if $0 == "countryCode" {
                return CNPostalAddressISOCountryCodeKey
            } else if $0 == "subLocality" {
                return CNPostalAddressSubLocalityKey
            }
            return ""
        }
    }

    public class func mapToBillingDetails(billingDetails: NSDictionary?) -> STPPaymentMethodBillingDetails? {
        guard let billingDetails = billingDetails else {
            return nil
        }
        let billing = STPPaymentMethodBillingDetails()
        billing.email = billingDetails["email"] as? String
        billing.phone = billingDetails["phone"] as? String
        billing.name = billingDetails["name"] as? String

        let address = STPPaymentMethodAddress()

        if let addressMap = billingDetails["address"] as? NSDictionary {
            address.city = addressMap["city"] as? String
            address.postalCode = addressMap["postalCode"] as? String
            address.country = addressMap["country"] as? String
            address.line1 = addressMap["line1"] as? String
            address.line2 = addressMap["line2"] as? String
            address.state = addressMap["state"] as? String
        }

        billing.address = address

        return billing
    }

    public class func mapToShippingDetails(shippingDetails: NSDictionary?) -> STPPaymentIntentShippingDetailsParams? {
        guard let shippingDetails = shippingDetails else {
            return nil
        }

        let shippingAddress = STPPaymentIntentShippingDetailsAddressParams(line1: "")

        if let addressMap = shippingDetails["address"] as? NSDictionary {
            shippingAddress.city = addressMap["city"] as? String
            shippingAddress.postalCode = addressMap["postalCode"] as? String
            shippingAddress.country = addressMap["country"] as? String
            shippingAddress.line1 = addressMap["line1"] as? String ?? ""
            shippingAddress.line2 = addressMap["line2"] as? String
            shippingAddress.state = addressMap["state"] as? String
        }

        let shipping = STPPaymentIntentShippingDetailsParams(address: shippingAddress, name: shippingDetails["name"] as? String ?? "")

        return shipping
    }

    public class func mapToCardBrand(_ brand: String?) -> STPCardBrand {
        if let brand = brand {
            switch brand {
            case "Visa": return STPCardBrand.visa
            case "AmericanExpress": return STPCardBrand.amex
            case "MasterCard": return STPCardBrand.mastercard
            case "Discover": return STPCardBrand.discover
            case "JCB": return STPCardBrand.JCB
            case "DinersClub": return STPCardBrand.dinersClub
            case "UnionPay": return STPCardBrand.unionPay
            case "Unknown": return STPCardBrand.unknown
            default: return STPCardBrand.unknown
            }
        }
        return STPCardBrand.unknown
    }

    public class func mapFromConfirmationToken(_ confirmationToken: STPConfirmationToken?) -> NSDictionary? {
        guard let confirmationToken = confirmationToken else {
            return nil
        }

        var paymentMethodPreview: NSDictionary?
        if let preview = confirmationToken.paymentMethodPreview {
            paymentMethodPreview = [
                "type": Mappers.mapPaymentMethodType(type: preview.type),
                "billingDetails": Mappers.mapFromBillingDetails(billingDetails: preview.billingDetails),
                "allowRedisplay": mapFromAllowRedisplay(allowRedisplay: preview.allowRedisplay) ?? NSNull(),
                "customerId": preview.customerId ?? NSNull(),
                "allResponseFields": preview.allResponseFields,
            ]
        }

        var shipping: NSDictionary?
        if let shippingDetails = confirmationToken.shipping {
            var addressDetails: NSDictionary = [:]
            if let address = shippingDetails.address {
                addressDetails = [
                    "city": address.city ?? NSNull(),
                    "state": address.state ?? NSNull(),
                    "country": address.country ?? NSNull(),
                    "line1": address.line1 ?? NSNull(),
                    "line2": address.line2 ?? NSNull(),
                    "postalCode": address.postalCode ?? NSNull(),
                ]
            }
            shipping = [
                "address": addressDetails,
                "name": shippingDetails.name ?? NSNull(),
                "phone": shippingDetails.phone ?? NSNull(),
            ]
        }

        let token: NSDictionary = [
            "id": confirmationToken.stripeId,
            "created": convertDateToUnixTimestampSeconds(date: confirmationToken.created) ?? NSNull(),
            "expiresAt": convertDateToUnixTimestampSeconds(date: confirmationToken.expiresAt) ?? NSNull(),
            "liveMode": confirmationToken.liveMode,
            "paymentIntentId": confirmationToken.paymentIntentId ?? NSNull(),
            "setupIntentId": confirmationToken.setupIntentId ?? NSNull(),
            "returnURL": confirmationToken.returnURL ?? NSNull(),
            "setupFutureUsage": mapFromSetupFutureUsage(setupFutureUsage: confirmationToken.setupFutureUsage) ?? NSNull(),
            "paymentMethodPreview": paymentMethodPreview ?? NSNull(),
            "shipping": shipping ?? NSNull(),
            "allResponseFields": confirmationToken.allResponseFields,
        ]
        return token
    }

    public class func mapFromAllowRedisplay(allowRedisplay: STPPaymentMethodAllowRedisplay?) -> String? {
        guard let allowRedisplay = allowRedisplay else {
            return nil
        }
        switch allowRedisplay {
        case .always: return "always"
        case .limited: return "limited"
        case .unspecified: return "unspecified"
        @unknown default: return "unspecified"
        }
    }

    public class func mapFromSetupFutureUsage(setupFutureUsage: STPPaymentIntentSetupFutureUsage?) -> String? {
        guard let setupFutureUsage = setupFutureUsage else {
            return nil
        }
        switch setupFutureUsage {
        case .offSession: return "OffSession"
        case .onSession: return "OnSession"
        case .none: return "None"
        default: return nil
        }
    }

    public class func convertDateToUnixTimestampSeconds(date: Date?) -> NSNumber? {
        guard let date = date else {
            return nil
        }
        return NSNumber(value: date.timeIntervalSince1970)
    }

    public class func mapToPaymentIntentFutureUsage(usage: String?) -> STPPaymentIntentSetupFutureUsage {
        if let usage = usage {
            switch usage {
            case "None": return STPPaymentIntentSetupFutureUsage.none
            case "OffSession": return STPPaymentIntentSetupFutureUsage.offSession
            case "OnSession": return STPPaymentIntentSetupFutureUsage.onSession
            case "Unknown": return STPPaymentIntentSetupFutureUsage.unknown
            default: return STPPaymentIntentSetupFutureUsage.unknown
            }
        }
        return STPPaymentIntentSetupFutureUsage.unknown
    }

    @available(iOS 13.0, *)
    public class func mapToUserInterfaceStyle(_ style: String?) -> PaymentSheet.UserInterfaceStyle {
        switch style {
        case "alwaysDark": return PaymentSheet.UserInterfaceStyle.alwaysDark
        case "alwaysLight": return PaymentSheet.UserInterfaceStyle.alwaysLight
        default: return PaymentSheet.UserInterfaceStyle.automatic
        }
    }

    public class func mapToReturnURL(urlScheme: String) -> String {
        return urlScheme + "://safepay"
    }

    public class func mapFromCardValidationState(state: STPCardValidationState?) -> String {
        if let state = state {
            switch state {
            case STPCardValidationState.valid: return "Valid"
            case STPCardValidationState.invalid: return "Invalid"
            case STPCardValidationState.incomplete: return "Incomplete"
            default: return "Unknown"
            }
        }
        return "Unknown"
    }

    public class func mapToPKAddPassButtonStyle(style: String?) -> PKAddPassButtonStyle {
        if let style = style {
            if style == "onDarkBackground" {
                return .blackOutline
            }
        }
        return .black
    }

    public class func mapToUSBankAccountHolderType(type: String?) -> STPPaymentMethodUSBankAccountHolderType {
        switch type {
        case "Company": return STPPaymentMethodUSBankAccountHolderType.company
        case "Individual": return STPPaymentMethodUSBankAccountHolderType.individual
        default: return STPPaymentMethodUSBankAccountHolderType.individual
        }
    }

    public class func mapToUSBankAccountType(type: String?) -> STPPaymentMethodUSBankAccountType {
        switch type {
        case "Savings": return STPPaymentMethodUSBankAccountType.savings
        case "Checking": return STPPaymentMethodUSBankAccountType.checking
        default: return STPPaymentMethodUSBankAccountType.checking
        }
    }

    public class func intToCardBrand(int: Int) -> STPCardBrand? {
        switch int {
        case 0:
            return STPCardBrand.JCB
        case 1:
            return STPCardBrand.amex
        case 2:
            return STPCardBrand.cartesBancaires
        case 3:
            return STPCardBrand.dinersClub
        case 4:
            return STPCardBrand.discover
        case 5:
            return STPCardBrand.mastercard
        case 6:
            return STPCardBrand.unionPay
        case 7:
            return STPCardBrand.visa
        case 8:
            return STPCardBrand.unknown
        default:
            return nil
        }
    }
}
