import StripePayments
import StripePaymentsUI
@testable import StripeReactNativePayments
import UIKit
import XCTest

final class PaymentsCardFormViewTests: XCTestCase {
    func test_clear_beforeTheFormExists_dropsCardParams() {
        let view = CardFormView(frame: CGRect(x: 0, y: 0, width: 320, height: 200))
        view.cardParams = STPPaymentMethodCardParams()
        view.clear()
        XCTAssertNil(view.cardParams)
        XCTAssertNil(view.cardForm)
    }

    func test_clear_replacesTheFormAndEmptiesTheNumberField() {
        let view = CardFormView(frame: CGRect(x: 0, y: 0, width: 320, height: 200))
        view.cardStyle = ["type": "standard"]
        view.didSetProps()

        guard let firstInstance = view.cardForm else {
            XCTFail("Expected STPCardFormView after didSetProps")
            return
        }
        firstTextField(in: firstInstance, classNameContaining: "CardNumberInput")?.text =
            "4242424242424242"
        view.cardParams = STPPaymentMethodCardParams()

        var completeValues: [Bool] = []
        view.onFormComplete = { payload in
            guard let card = payload?["card"] as? [String: Any],
                  let complete = card["complete"] as? Bool else {
                return
            }
            completeValues.append(complete)
        }

        view.clear()

        XCTAssertFalse(view.cardForm === firstInstance)
        XCTAssertNil(view.cardParams)
        let numberField = firstTextField(
            in: view.cardForm,
            classNameContaining: "CardNumberInput"
        )
        XCTAssertTrue((numberField?.text ?? "").isEmpty)
        XCTAssertEqual(completeValues, [false])
    }

    func test_clear_keepsTheFocusWhenTheFormHadIt() {
        let view = CardFormView(frame: CGRect(x: 0, y: 0, width: 320, height: 200))
        view.cardStyle = ["type": "standard"]
        view.didSetProps()

        let window = UIWindow(frame: UIScreen.main.bounds)
        window.addSubview(view)
        window.makeKeyAndVisible()
        view.focus()
        XCTAssertEqual(view.cardForm?.isFirstResponder, true)

        var focusedFields: [String] = []
        view.onFocusChange = { payload in
            focusedFields.append(payload?["focusedField"] as? String ?? "missing")
        }

        view.clear()

        let numberField = firstTextField(
            in: view.cardForm,
            classNameContaining: "CardNumberInput"
        )
        XCTAssertEqual(numberField?.isFirstResponder, true)
        XCTAssertEqual(focusedFields, ["CardNumber"])
    }

    func test_clear_doesNotTakeTheFocusWhenTheFormLostIt() {
        let view = CardFormView(frame: CGRect(x: 0, y: 0, width: 320, height: 200))
        view.autofocus = true
        view.cardStyle = ["type": "standard"]
        view.didSetProps()

        let window = UIWindow(frame: UIScreen.main.bounds)
        window.addSubview(view)
        window.makeKeyAndVisible()
        view.blur()
        XCTAssertEqual(view.cardForm?.isFirstResponder, false)

        view.clear()

        let numberField = firstTextField(
            in: view.cardForm,
            classNameContaining: "CardNumberInput"
        )
        XCTAssertFalse(numberField?.isFirstResponder ?? true)
    }

    private func firstTextField(in view: UIView?, classNameContaining needle: String) -> UITextField? {
        guard let view = view else {
            return nil
        }
        if let field = view as? UITextField,
           NSStringFromClass(type(of: field)).contains(needle) {
            return field
        }
        for subview in view.subviews {
            if let field = firstTextField(in: subview, classNameContaining: needle) {
                return field
            }
        }
        return nil
    }
}
