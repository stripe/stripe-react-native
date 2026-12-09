@testable import StripeReactNativePayments
import UIKit
import XCTest

final class EmbeddedPaymentElementContainerViewTests: XCTestCase {
    func test_movingToAndFromAWindowAttachesAndRemoves() {
        let sdk = StripeSdkImpl.shared
        let previous = sdk.embeddedInstance
        sdk.embeddedInstance = nil
        defer { sdk.embeddedInstance = previous }

        let view = EmbeddedPaymentElementContainerView(frame: CGRect(x: 0, y: 0, width: 200, height: 80))
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 200, height: 80))
        window.addSubview(view)
        XCTAssertTrue(view.window === window)
        XCTAssertTrue(view.subviews.isEmpty)

        view.removeFromSuperview()
        XCTAssertNil(view.window)
        XCTAssertTrue(view.subviews.isEmpty)
        window.isHidden = true
    }
}
