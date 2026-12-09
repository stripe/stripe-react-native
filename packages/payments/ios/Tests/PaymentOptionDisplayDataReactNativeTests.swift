@testable @_spi(InternalOnlyAPI) @_spi(AppearanceAPIAdditionsPreview) import StripePaymentSheet
@testable import StripeReactNativePayments
import UIKit
import XCTest

final class PaymentOptionDisplayDataReactNativeTests: XCTestCase {
    func test_toDictionaryIncludesImageLabelAndMandate() {
        let display = EmbeddedPaymentElement.PaymentOptionDisplayData(
            paymentOption: .applePay,
            mandateText: NSAttributedString(string: "Authorize this payment"),
            currency: "usd",
            iconStyle: PaymentSheet.Appearance().iconStyle
        )

        let dictionary = display.toDictionary()

        let image = dictionary["image"] as? String
        XCTAssertFalse(image?.isEmpty ?? true)
        XCTAssertEqual(dictionary["label"] as? String, display.label)
        XCTAssertEqual(dictionary["paymentMethodType"] as? String, "apple_pay")
        let billing = dictionary["billingDetails"] as? [String: Any]
        XCTAssertEqual(billing?.isEmpty, true)
        let mandate = dictionary["mandateHTML"] as? String
        XCTAssertTrue(mandate?.contains("Authorize this payment") == true)
    }
}
