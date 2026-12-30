import Stripe
@testable import stripe_react_native
import StripeReactNativeCore
import XCTest

class ThreeDSecureConfigurationTests: XCTestCase {
    private var previousTimeout: Int = 10

    override func setUp() {
        super.setUp()
        previousTimeout = STPPaymentHandler.shared().threeDSCustomizationSettings.authenticationTimeout
    }

    override func tearDown() {
        STPPaymentHandler.shared().threeDSCustomizationSettings.authenticationTimeout = previousTimeout
        super.tearDown()
    }

    func test_configure3dSecure_setsAuthenticationTimeout() {
        let finished = expectation(description: "configure timeout")
        StripeSdkModule.shared.configure(
            params: ["threeDSecureParams": ["timeout": 5]],
            resolver: { _ in finished.fulfill() },
            rejecter: { _, _, _ in
                XCTFail("configure rejected")
                finished.fulfill()
            }
        )
        wait(for: [finished], timeout: 2)

        XCTAssertEqual(
            STPPaymentHandler.shared().threeDSCustomizationSettings.authenticationTimeout,
            5
        )
    }

    func test_configure3dSecure_mapsLabelNavigationTextFieldFooterAndButtons() {
        let finished = expectation(description: "configure 3ds")
        StripeSdkModule.shared.configure(
            params: [
                "threeDSecureParams": [
                    "timeout": 7,
                    "label": [
                        "headingTextColor": "#111111",
                        "textColor": "#222222",
                        "headingFontSize": 18,
                        "textFontSize": 14,
                    ],
                    "navigationBar": [
                        "barTintColor": "#333333",
                        "barStyle": 1,
                        "headerText": "Verify",
                        "buttonText": "Close",
                        "textFontSize": 13,
                        "textColor": "#444444",
                        "translucent": true,
                    ],
                    "textField": [
                        "borderColor": "#555555",
                        "borderWidth": 2,
                        "borderRadius": 4,
                        "textColor": "#666666",
                        "textFontSize": 12,
                    ],
                    "footer": [
                        "backgroundColor": "#777777",
                        "chevronColor": "#888888",
                        "headingTextColor": "#999999",
                        "textColor": "#AAAAAA",
                    ],
                    "submitButton": [
                        "backgroundColor": "#BBBBBB",
                        "borderRadius": 3,
                        "textFontSize": 11,
                        "textColor": "#CCCCCC",
                    ],
                    "cancelButton": [
                        "backgroundColor": "#DDDDDD",
                        "borderRadius": 3,
                        "textFontSize": 11,
                        "textColor": "#EEEEEE",
                    ],
                    "continueButton": [
                        "backgroundColor": "#101010",
                        "borderRadius": 3,
                        "textFontSize": 11,
                        "textColor": "#202020",
                    ],
                    "nextButton": [
                        "backgroundColor": "#303030",
                        "borderRadius": 3,
                        "textFontSize": 11,
                        "textColor": "#404040",
                    ],
                    "resendButton": [
                        "backgroundColor": "#505050",
                        "borderRadius": 3,
                        "textFontSize": 11,
                        "textColor": "#606060",
                    ],
                    "backgroundColor": "#707070",
                ] as NSDictionary,
            ],
            resolver: { _ in finished.fulfill() },
            rejecter: { _, _, _ in
                XCTFail("configure rejected")
                finished.fulfill()
            }
        )
        wait(for: [finished], timeout: 2)

        let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
        XCTAssertEqual(settings.authenticationTimeout, 7)
        XCTAssertNotNil(settings.uiCustomization)
    }
}
