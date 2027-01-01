@testable import StripeReactNativePayments
import UIKit
import XCTest

final class LiveSheetTests: XCTestCase {
    override func tearDown() {
        LiveSheet.shared.reset()
        super.tearDown()
    }

    func test_secondSheetFailsWhileAViewControllerIsPresented() {
        let presenter = UIViewController()
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 100, height: 100))
        window.rootViewController = presenter
        window.makeKeyAndVisible()
        let presented = expectation(description: "presented")
        presenter.present(UIViewController(), animated: false) {
            presented.fulfill()
        }
        wait(for: [presented], timeout: 1)
        XCTAssertTrue(LiveSheet.shared.tryTakeSheet(owner: presenter, presenter: presenter))
        XCTAssertFalse(LiveSheet.shared.tryTakeSheet(owner: UIViewController(), presenter: presenter))
    }

    func test_laterSheetStartsAfterThePresentedControllerIsGone() {
        let presenter = UIViewController()
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 100, height: 100))
        window.rootViewController = presenter
        window.makeKeyAndVisible()
        let presented = expectation(description: "presented")
        presenter.present(UIViewController(), animated: false) {
            presented.fulfill()
        }
        wait(for: [presented], timeout: 1)
        XCTAssertTrue(LiveSheet.shared.tryTakeSheet(owner: presenter, presenter: presenter))
        XCTAssertFalse(LiveSheet.shared.tryTakeSheet(owner: UIViewController(), presenter: presenter))
        let dismissed = expectation(description: "dismissed")
        presenter.dismiss(animated: false) {
            dismissed.fulfill()
        }
        wait(for: [dismissed], timeout: 1)
        XCTAssertTrue(LiveSheet.shared.tryTakeSheet(owner: UIViewController(), presenter: presenter))
    }

    func test_secondEmbeddedViewFailsWhileTheFirstIsInAWindow() {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 100, height: 100))
        let first = UIView()
        let second = UIView()
        window.addSubview(first)
        window.addSubview(second)
        window.makeKeyAndVisible()
        XCTAssertTrue(LiveSheet.shared.tryTakeEmbedded(view: first))
        XCTAssertFalse(LiveSheet.shared.tryTakeEmbedded(view: second))
        XCTAssertTrue(LiveSheet.shared.tryTakeEmbedded(view: first))
    }

    func test_laterEmbeddedViewStartsAfterTheFirstLeavesTheWindow() {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 100, height: 100))
        let first = UIView()
        let second = UIView()
        window.addSubview(first)
        window.makeKeyAndVisible()
        XCTAssertTrue(LiveSheet.shared.tryTakeEmbedded(view: first))
        first.removeFromSuperview()
        window.addSubview(second)
        XCTAssertTrue(LiveSheet.shared.tryTakeEmbedded(view: second))
    }
}
