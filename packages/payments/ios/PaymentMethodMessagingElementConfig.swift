//
//  PaymentMethodMessagingElementConfig.swift
//  stripe-react-native
//
//  Created by Tyler Clawson on 2/18/26.
//

@_spi(PaymentMethodMessagingElementPreview) @_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativeCore

internal class PaymentMethodMessagingElementConfig {
    class func buildAppearanceFromParams(params: NSDictionary?) -> PaymentMethodMessagingElement.Appearance {
        var appearance = PaymentMethodMessagingElement.Appearance()
        appearance.style = .automatic

        guard let params = params else { return appearance }

        // Parse theme/style
        if let styleString = params["style"] as? String {
            switch styleString {
            case "dark":
                appearance.style = .alwaysDark
            case "flat":
                appearance.style = .flat
            case "light":
                appearance.style = .alwaysLight
            default:
                appearance.style = .automatic
            }
        }

        // Parse font
        if let fontParams = params["font"] as? NSDictionary {
            let size = fontParams["size"] as? CGFloat
            let family = fontParams["family"] as? String

            if let family = family, let customFont = UIFont(name: family, size: size ?? UIFont.systemFontSize) {
                appearance.font = customFont
            } else if let size = size {
                appearance.font = UIFont.systemFont(ofSize: size)
            }
        }

        // Parse colors
        if let textColorHex = parseThemedColor(params: params, key: "textColor") {
            appearance.textColor = textColorHex
        }

        if let linkTextColorHex = parseThemedColor(params: params, key: "linkTextColor") {
            appearance.linkTextColor = linkTextColorHex
        }

        return appearance
    }

    private class func parseThemedColor(params: NSDictionary, key: String) -> UIColor? {
        // Check if it's a dictionary with light/dark keys
        if let colorDict = params[key] as? [String: String] {
            let lightHex = colorDict["light"]
            let darkHex = colorDict["dark"]

            if let light = lightHex, let dark = darkHex {
                return UIColor { traitCollection in
                    return traitCollection.userInterfaceStyle == .dark
                        ? StripeHexColor.make( dark)
                        : StripeHexColor.make( light)
                }
            }
        }

        // Check if it's a plain string
        if let colorString = params[key] as? String {
            return StripeHexColor.make( colorString)
        }

        return nil
    }

    class func buildPaymentMethodMessagingElementConfiguration(
        params: NSDictionary,
        client: NSDictionary? = nil
    ) -> (error: NSDictionary?, configuration: PaymentMethodMessagingElement.Configuration?) {

        // Parse required parameters
        guard let amountNumber = params["amount"] as? NSNumber else {
            let error: NSDictionary = [
                "code": "InvalidConfiguration",
                "message": "amount is required",
            ]
            return (error, nil)
        }
        let amountDouble = amountNumber.doubleValue
        if amountDouble.rounded() != amountDouble
            || amountDouble < Double(Int.min)
            || amountDouble > Double(Int.max) {
            let error: NSDictionary = [
                "code": "InvalidConfiguration",
                "message": "amount must be an integer",
            ]
            return (error, nil)
        }
        let amount = Int(amountDouble)

        guard let currency = params["currency"] as? String else {
            let error: NSDictionary = [
                "code": "InvalidConfiguration",
                "message": "currency is required",
            ]
            return (error, nil)
        }

        // Parse optional parameters
        let locale = params["locale"] as? String
        let country = params["country"] as? String

        var paymentMethodTypes: [STPPaymentMethodType]?
        if let paymentMethodTypesArray = params["paymentMethodTypes"] as? [String] {
            paymentMethodTypes = paymentMethodTypesArray.compactMap { identifier in
                let type = STPPaymentMethodType.fromIdentifier(identifier)
                if type == .unknown {
                    #if DEBUG
                    NSLog("%@", "Dropping unknown paymentMethodTypes entry \"\(identifier)\".")
                    #endif
                    return nil
                }
                return type
            }
        }

        var configuration = PaymentMethodMessagingElement.Configuration(
            amount: amount,
            currency: currency,
            locale: locale,
            countryCode: country,
            paymentMethodTypes: paymentMethodTypes
        )
        guard StripeClientHolder.process?.publishableKey.isEmpty == false else {
            let error: NSDictionary = [
                "code": "InvalidConfiguration",
                "message": "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
            ]
            return (error, nil)
        }
        configuration.apiClient = CallAPIClients.client(for: client)

        return (nil, configuration)
    }
}
