@testable import StripeReactNativePayments
import UIKit
import XCTest

final class StripeContainerViewTests: XCTestCase {
    func test_keyboardShouldPersistTapsInstallsAndRemovesTheTapListener() {
        let view = StripeContainerView(frame: CGRect(x: 0, y: 0, width: 120, height: 40))
        XCTAssertNil(view.tapRecognizer)

        view.keyboardShouldPersistTaps = false
        let recognizer = view.tapRecognizer
        XCTAssertNotNil(recognizer)
        XCTAssertEqual(recognizer?.cancelsTouchesInView, false)
        XCTAssertTrue(view.gestureRecognizers?.contains { $0 === recognizer } == true)

        view.keyboardShouldPersistTaps = true
        XCTAssertNil(view.tapRecognizer)
        XCTAssertFalse(view.gestureRecognizers?.contains { $0 === recognizer } == true)
    }
}
