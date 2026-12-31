import Foundation
import React
import StripePaymentsUI
import UIKit

@objc(CardFormView)
public class CardFormView: UIView {

    public var cardForm: STPCardFormView?
    private let formDelegate = CardFormViewDelegate()

    public var cardParams: STPPaymentMethodCardParams?

    @objc public var dangerouslyGetFullCardDetails: Bool = false
    @objc public var onFormComplete: RCTDirectEventBlock?
    @objc public var onFocusChange: RCTDirectEventBlock?
    @objc public var autofocus: Bool = false
    @objc public var disabled: Bool = false
    @objc public var preferredNetworks: [Int]? {
        didSet {
            setPreferredNetworks()
        }
    }

    private var configuredCardStyleType: String?
    private var textFieldFocusObservers: [NSObjectProtocol] = []
    private var skipAutofocusOnRebuild = false

    @objc public func didSetProps() {
        let styleType = (cardStyle["type"] as? String) ?? "standard"
        let needsRebuild = cardForm == nil || configuredCardStyleType != styleType

        if needsRebuild {
            removeFocusObservers()
            if let cardForm = self.cardForm {
                cardForm.removeFromSuperview()
            }

            configuredCardStyleType = styleType
            let style = styleType == "borderless" ? STPCardFormViewStyle.borderless : STPCardFormViewStyle.standard
            let _cardForm = STPCardFormView(style: style)
            formDelegate.owner = self
            _cardForm.delegate = formDelegate
            self.cardForm = _cardForm
            self.addSubview(_cardForm)

            if autofocus == true && !skipAutofocusOnRebuild {
                _ = _cardForm.becomeFirstResponder()
            }

            installFocusObservers()
        }

        cardForm?.isUserInteractionEnabled = !disabled
        setStyles()
        setPreferredNetworks()
    }

    @objc public var cardStyle: NSDictionary = NSDictionary() {
        didSet {
            setStyles()
        }
    }

    func cardFormView(_ form: STPCardFormView, didChangeToStateComplete complete: Bool) {
        if onFormComplete != nil {
            let brand = STPCardValidator.brand(forNumber: cardForm?.cardParams?.card?.number ?? "")
            var cardData: [String: Any?] = [
                "expiryMonth": cardForm?.cardParams?.card?.expMonth ?? NSNull(),
                "expiryYear": cardForm?.cardParams?.card?.expYear ?? NSNull(),
                "complete": complete,
                "brand": Mappers.mapFromCardBrand(brand) ?? NSNull(),
                "last4": cardForm?.cardParams?.card?.last4 ?? "",
                "postalCode": cardForm?.cardParams?.billingDetails?.address?.postalCode ?? "",
                "country": cardForm?.cardParams?.billingDetails?.address?.country,
            ]

            if dangerouslyGetFullCardDetails {
                cardData["number"] = cardForm?.cardParams?.card?.number ?? ""
                cardData["cvc"] = cardForm?.cardParams?.card?.cvc ?? ""
            }
            if complete {
                self.cardParams = cardForm?.cardParams?.card
            } else {
                self.cardParams = nil
            }
            onFormComplete!(["card": cardData as [AnyHashable: Any]])
        }
    }

    @objc public func focus() {
        _ = cardForm?.becomeFirstResponder()
    }

    @objc public func blur() {
        _ = cardForm?.resignFirstResponder()
    }

    /// STPCardFormView has no public clear. Rebuild the form so the fields drop their text.
    @objc public func clear() {
        let wasComplete = cardParams != nil
        cardParams = nil
        guard let form = cardForm else {
            return
        }
        let hadFocus = form.isFirstResponder
        removeFocusObservers()
        form.removeFromSuperview()
        cardForm = nil
        configuredCardStyleType = nil
        skipAutofocusOnRebuild = true
        didSetProps()
        skipAutofocusOnRebuild = false
        if wasComplete {
            cardFormView(form, didChangeToStateComplete: false)
        }
        // Removing the old form closed the keyboard. Android keeps it open.
        if hadFocus {
            focus()
        }
    }

    func setStyles() {
        if let backgroundColor = cardStyle["backgroundColor"] as? String {
            cardForm?.backgroundColor = StripeHexColor.make(backgroundColor)
        }
        /**
         The following reveals a bug in STPCardFormView where there's a extra space in the layer,
         and thus must remain commented out for now.

         if let borderWidth = cardStyle["borderWidth"] as? Int {
         cardForm?.layer.borderWidth = CGFloat(borderWidth)
         } else {
         cardForm?.layer.borderWidth = CGFloat(0)
         }

         */
        if let borderColor = cardStyle["borderColor"] as? String {
            cardForm?.layer.borderColor = StripeHexColor.make(borderColor).cgColor
        }
        if let borderRadius = cardStyle["borderRadius"] as? Int {
            cardForm?.layer.cornerRadius = CGFloat(borderRadius)
        }
        if let cursorColor = cardStyle["cursorColor"] as? String {
            cardForm?.tintColor = StripeHexColor.make(cursorColor)
        }
        // if let disabledBackgroundColor = cardStyle["disabledBackgroundColor"] as? String {
        //     cardForm?.disabledBackgroundColor = StripeHexColor.make(disabledBackgroundColor)
        // }
    }

    func setPreferredNetworks() {
        if let preferredNetworks = preferredNetworks {
            cardForm?.preferredNetworks = preferredNetworks.map(Mappers.intToCardBrand).compactMap { $0 }
        }
    }

    private func installFocusObservers() {
        let center = NotificationCenter.default
        let beginObserver = center.addObserver(
            forName: UITextField.textDidBeginEditingNotification,
            object: nil,
            queue: nil
        ) { [weak self] notification in
            self?.handleTextFieldFocusChange(notification, beganEditing: true)
        }
        let endObserver = center.addObserver(
            forName: UITextField.textDidEndEditingNotification,
            object: nil,
            queue: nil
        ) { [weak self] notification in
            self?.handleTextFieldFocusChange(notification, beganEditing: false)
        }
        textFieldFocusObservers = [beginObserver, endObserver]
    }

    private func removeFocusObservers() {
        let center = NotificationCenter.default
        textFieldFocusObservers.forEach { center.removeObserver($0) }
        textFieldFocusObservers = []
    }

    private func handleTextFieldFocusChange(_ notification: Notification, beganEditing: Bool) {
        guard let textField = notification.object as? UITextField,
              let cardForm = cardForm,
              textField.isDescendant(of: cardForm) else {
            return
        }

        if beganEditing {
            let focusedField = focusedFieldName(for: textField, in: cardForm) ?? ""
            onFocusChange?(["focusedField": focusedField])
        } else {
            onFocusChange?(["focusedField": ""])
        }
    }

    private func focusedFieldName(for textField: UITextField, in cardForm: STPCardFormView) -> String? {
        guard textField.isDescendant(of: cardForm) else {
            return nil
        }
        let className = NSStringFromClass(type(of: textField))
        if className.contains("CardNumberInput") {
            return "CardNumber"
        }
        if className.contains("CardCVCInput") || className.contains("CVCInput") {
            return "Cvc"
        }
        if className.contains("CardExpiryInput") || className.contains("ExpiryInput") {
            return "ExpiryDate"
        }
        if className.contains("PostalCodeInput") {
            return "PostalCode"
        }
        return nil
    }

    override public init(frame: CGRect) {
        super.init(frame: frame)
        formDelegate.owner = self

        StripeSdkImpl.shared.cardFormView = self
    }

    deinit {
        removeFocusObservers()
    }

    override public func layoutSubviews() {
        cardForm?.frame = self.bounds
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }
}

private final class CardFormViewDelegate: NSObject, STPCardFormViewDelegate {
    weak var owner: CardFormView?

    func cardFormView(_ form: STPCardFormView, didChangeToStateComplete complete: Bool) {
        owner?.cardFormView(form, didChangeToStateComplete: complete)
    }
}
