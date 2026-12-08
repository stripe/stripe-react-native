@testable import stripe_react_native
import StripePaymentsUI
@testable import StripeReactNativePayments
import UIKit
import XCTest

final class CardFieldViewTests: XCTestCase {
    func test_blur_resignsTheCardField() {
        let view = CardFieldView(frame: CGRect(x: 0, y: 0, width: 320, height: 50))
        guard let cardField = view.subviews.first(where: { $0 is STPPaymentCardTextField }) else {
            XCTFail("Expected STPPaymentCardTextField")
            return
        }

        let window = UIWindow(frame: UIScreen.main.bounds)
        window.addSubview(view)
        window.makeKeyAndVisible()

        XCTAssertTrue(cardField.becomeFirstResponder())
        view.blur()
        XCTAssertFalse(cardField.isFirstResponder)
    }
}
