import Foundation
import React
import StripePaymentsUI
import UIKit

@objc(AuBECSDebitFormView)
public class AuBECSDebitFormView: UIView {

    var auBecsFormView: STPAUBECSDebitFormView?
    private let formDelegate = AuBECSDebitFormViewDelegate()
    @objc public var onCompleteAction: RCTDirectEventBlock?
    @objc public var companyName: NSString?

    private var configuredCompanyName: String?

    @objc public func didSetProps() {
        let name = (companyName ?? "") as String
        let needsRebuild = auBecsFormView == nil || configuredCompanyName != name

        if needsRebuild {
            if let auBecsFormView = self.auBecsFormView {
                auBecsFormView.removeFromSuperview()
            }

            configuredCompanyName = name
            self.auBecsFormView = STPAUBECSDebitFormView(companyName: name)
            formDelegate.owner = self
            self.auBecsFormView?.becsDebitFormDelegate = formDelegate

            if let auBecsFormView = self.auBecsFormView {
                self.addSubview(auBecsFormView)
            }
        }

        setStyles()
    }

    @objc public var formStyle: NSDictionary = NSDictionary() {
        didSet {
            setStyles()
        }
    }

    private func setStyles() {
        auBecsFormView?.formFont = UIFont.systemFont(ofSize: CGFloat(30))

        if let textColor = formStyle["textColor"] as? String {
            auBecsFormView?.formTextColor = StripeHexColor.make(textColor)
        }
        if let fontSize = formStyle["fontSize"] as? Int {
            auBecsFormView?.formFont = UIFont.systemFont(ofSize: CGFloat(fontSize))
        }
        if let backgroundColor = formStyle["backgroundColor"] as? String {
            auBecsFormView?.formBackgroundColor = StripeHexColor.make(backgroundColor)
        }
        if let placeholderColor = formStyle["placeholderColor"] as? String {
            auBecsFormView?.formPlaceholderColor = StripeHexColor.make(placeholderColor)
        }
        if let textErrorColor = formStyle["textErrorColor"] as? String {
            auBecsFormView?.formTextErrorColor = StripeHexColor.make(textErrorColor)
        }
        if let borderColor = formStyle["borderColor"] as? String {
            auBecsFormView?.layer.borderColor = StripeHexColor.make(borderColor).cgColor
        }
        if let borderRadius = formStyle["borderRadius"] as? CGFloat {
            auBecsFormView?.layer.cornerRadius = borderRadius
        }
        if let borderWidth = formStyle["borderWidth"] as? CGFloat {
            auBecsFormView?.layer.borderWidth = borderWidth
        }
    }

    func auBECSDebitForm(_ form: STPAUBECSDebitFormView, didChangeToStateComplete complete: Bool) {
        onCompleteAction!([
            "accountNumber": form.paymentMethodParams?.auBECSDebit?.accountNumber ?? "",
            "bsbNumber": form.paymentMethodParams?.auBECSDebit?.bsbNumber ?? "",
            "name": form.paymentMethodParams?.billingDetails?.name ?? "",
            "email": form.paymentMethodParams?.billingDetails?.email ?? "",
        ])
    }

    override public init(frame: CGRect) {
        super.init(frame: frame)
        formDelegate.owner = self
    }

    override public func layoutSubviews() {
        if let auBecsFormView = self.auBecsFormView {
            auBecsFormView.frame = self.bounds
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }
}

private final class AuBECSDebitFormViewDelegate: NSObject, STPAUBECSDebitFormViewDelegate {
    weak var owner: AuBECSDebitFormView?

    func auBECSDebitForm(_ form: STPAUBECSDebitFormView, didChangeToStateComplete complete: Bool) {
        owner?.auBECSDebitForm(form, didChangeToStateComplete: complete)
    }
}
