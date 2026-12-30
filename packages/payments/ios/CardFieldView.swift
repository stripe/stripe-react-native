import Foundation
import React
import StripePaymentsUI
import UIKit

@objc(CardFieldView)
public class CardFieldView: UIView {
    @objc public var onCardChange: RCTDirectEventBlock?
    @objc public var onFocusChange: RCTDirectEventBlock?
    @objc public var dangerouslyGetFullCardDetails: Bool = false

    private var cardField = STPPaymentCardTextField()
    private let textFieldDelegate = CardFieldTextFieldDelegate()

    public var cardParams: STPPaymentMethodParams?
    public var cardPostalCode: String?

    @objc public var disabled: Bool = false {
        didSet {
            cardField.isUserInteractionEnabled = !disabled
        }
    }

    @objc public var postalCodeEnabled: Bool = true {
        didSet {
            cardField.postalCodeEntryEnabled = postalCodeEnabled
        }
    }

    @objc public var countryCode: String? {
        didSet {
            cardField.countryCode = countryCode
        }
    }

    @objc public var onBehalfOf: String? {
        didSet {
            cardField.onBehalfOf = onBehalfOf
        }
    }

    @objc public var preferredNetworks: [Int]? {
        didSet {
            if let preferredNetworks = preferredNetworks {
                cardField.preferredNetworks = preferredNetworks.map(Mappers.intToCardBrand).compactMap { $0 }
            }
        }
    }

    @objc public var placeholders: NSDictionary = NSDictionary() {
        didSet {
            if let numberPlaceholder = placeholders["number"] as? String {
                cardField.numberPlaceholder = numberPlaceholder
            } else {
                cardField.numberPlaceholder = "1234123412341234"
            }
            if let expirationPlaceholder = placeholders["expiration"] as? String {
                cardField.expirationPlaceholder = expirationPlaceholder
            }
            if let cvcPlaceholder = placeholders["cvc"] as? String {
                cardField.cvcPlaceholder = cvcPlaceholder
            }
            if let postalCodePlaceholder = placeholders["postalCode"] as? String {
                cardField.postalCodePlaceholder = postalCodePlaceholder
            }
        }
    }

    @objc public var autofocus: Bool = false {
        didSet {
            if autofocus == true {
                cardField.reactFocus()
            }
        }
    }

    @objc public var cardStyle: NSDictionary = NSDictionary() {
        didSet {
            if let borderWidth = cardStyle["borderWidth"] as? Int {
                cardField.borderWidth = CGFloat(borderWidth)
            } else {
                cardField.borderWidth = CGFloat(0)
            }
            if let backgroundColor = cardStyle["backgroundColor"] as? String {
                cardField.backgroundColor = StripeHexColor.make(backgroundColor)
            }
            if let borderColor = cardStyle["borderColor"] as? String {
                cardField.borderColor = StripeHexColor.make(borderColor)
            }
            if let borderRadius = cardStyle["borderRadius"] as? Int {
                cardField.cornerRadius = CGFloat(borderRadius)
            }
            if let cursorColor = cardStyle["cursorColor"] as? String {
                cardField.cursorColor = StripeHexColor.make(cursorColor)
            }
            if let textColor = cardStyle["textColor"] as? String {
                cardField.textColor = StripeHexColor.make(textColor)
            }
            if let textErrorColor = cardStyle["textErrorColor"] as? String {
                cardField.textErrorColor = StripeHexColor.make(textErrorColor)
            }
            let fontSize = cardStyle["fontSize"] as? Int ?? 14

            if let fontFamily = cardStyle["fontFamily"] as? String {
                cardField.font = UIFont(name: fontFamily, size: CGFloat(fontSize)) ?? UIFont.systemFont(ofSize: CGFloat(fontSize))
            } else {
                if let fontSize = cardStyle["fontSize"] as? Int {
                    cardField.font = UIFont.systemFont(ofSize: CGFloat(fontSize))
                }
            }
            if let placeholderColor = cardStyle["placeholderColor"] as? String {
                cardField.placeholderColor = StripeHexColor.make(placeholderColor)
            }
        }
    }

    override public init(frame: CGRect) {
        super.init(frame: frame)
        textFieldDelegate.owner = self
        cardField.delegate = textFieldDelegate

        self.addSubview(cardField)

        StripeSdkImpl.shared.cardFieldView = self
    }

    @objc public func focus() {
        cardField.becomeFirstResponder()
    }

    @objc public func blur() {
        cardField.resignFirstResponder()
    }

    @objc public func clear() {
        cardField.clear()
    }

    func paymentCardTextFieldDidEndEditing(_ textField: STPPaymentCardTextField) {
        onFocusChange?(["focusedField": ""])
    }

    func paymentCardTextFieldDidBeginEditingNumber(_ textField: STPPaymentCardTextField) {
        onFocusChange?(["focusedField": "CardNumber"])
    }

    func paymentCardTextFieldDidBeginEditingCVC(_ textField: STPPaymentCardTextField) {
        onFocusChange?(["focusedField": "Cvc"])
    }

    func paymentCardTextFieldDidBeginEditingExpiration(_ textField: STPPaymentCardTextField) {
        onFocusChange?(["focusedField": "ExpiryDate"])
    }

    func paymentCardTextFieldDidBeginEditingPostalCode(_ textField: STPPaymentCardTextField) {
        onFocusChange?(["focusedField": "PostalCode"])
    }

    func paymentCardTextFieldDidChange(_ textField: STPPaymentCardTextField) {
        if onCardChange != nil {
            let brand = STPCardValidator.brand(forNumber: textField.cardNumber ?? "")
            let validExpiryDate = STPCardValidator.validationState(
                forExpirationYear: textField.formattedExpirationYear ?? "",
                inMonth: textField.formattedExpirationMonth ?? ""
            )
            let validCVC = STPCardValidator.validationState(forCVC: textField.cvc ?? "", cardBrand: brand)
            let validNumber = STPCardValidator.validationState(forNumber: textField.cardNumber ?? "", validatingCardBrand: true)
            var cardData: [String: Any?] = [
                "expiryMonth": textField.expirationMonth,
                "expiryYear": textField.expirationYear,
                "complete": textField.isValid,
                "brand": Mappers.mapFromCardBrand(brand) ?? NSNull(),
                "last4": textField.paymentMethodParams.card!.last4 ?? "",
                "validExpiryDate": Mappers.mapFromCardValidationState(state: validExpiryDate),
                "validCVC": Mappers.mapFromCardValidationState(state: validCVC),
                "validNumber": Mappers.mapFromCardValidationState(state: validNumber),
            ]
            if cardField.postalCodeEntryEnabled {
                cardData["postalCode"] = textField.postalCode ?? ""
            }
            if dangerouslyGetFullCardDetails {
                cardData["number"] = textField.cardNumber ?? ""
                cardData["cvc"] = textField.cvc ?? ""
            }
            onCardChange!(["card": cardData as [AnyHashable: Any]])
        }
        if textField.isValid {
            self.cardParams = textField.paymentMethodParams
            self.cardPostalCode = textField.postalCode
        } else {
            self.cardParams = nil
            self.cardPostalCode = nil
        }
    }

    override public func layoutSubviews() {
        cardField.frame = self.bounds
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }
}

private final class CardFieldTextFieldDelegate: NSObject, STPPaymentCardTextFieldDelegate {
    weak var owner: CardFieldView?

    func paymentCardTextFieldDidEndEditing(_ textField: STPPaymentCardTextField) {
        owner?.paymentCardTextFieldDidEndEditing(textField)
    }

    func paymentCardTextFieldDidBeginEditingNumber(_ textField: STPPaymentCardTextField) {
        owner?.paymentCardTextFieldDidBeginEditingNumber(textField)
    }

    func paymentCardTextFieldDidBeginEditingCVC(_ textField: STPPaymentCardTextField) {
        owner?.paymentCardTextFieldDidBeginEditingCVC(textField)
    }

    func paymentCardTextFieldDidBeginEditingExpiration(_ textField: STPPaymentCardTextField) {
        owner?.paymentCardTextFieldDidBeginEditingExpiration(textField)
    }

    func paymentCardTextFieldDidBeginEditingPostalCode(_ textField: STPPaymentCardTextField) {
        owner?.paymentCardTextFieldDidBeginEditingPostalCode(textField)
    }

    func paymentCardTextFieldDidChange(_ textField: STPPaymentCardTextField) {
        owner?.paymentCardTextFieldDidChange(textField)
    }
}
