import StripeCore
@_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import UIKit
import XCTest

@MainActor
final class CustomerSheetPresentTests: XCTestCase {
    private var savedSharedKey: String?

    override func setUp() {
        super.setUp()
        savedSharedKey = STPAPIClient.shared.publishableKey
        STPAPIClient.shared.publishableKey = "pk_test_customer_sheet_present"
        LiveSheet.shared.reset()
    }

    override func tearDown() {
        LiveSheet.shared.reset()
        STPAPIClient.shared.publishableKey = savedSharedKey
        super.tearDown()
    }

    private func waitUntilPresented(_ viewController: UIViewController) {
        let shown = expectation(description: "presented")
        func poll() {
            if viewController.presentingViewController != nil {
                shown.fulfill()
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05, execute: poll)
            }
        }
        poll()
        wait(for: [shown], timeout: 2)
    }

    func test_timerAfterAResultDoesNotSettleAgain() {
        let sdk = initializedSdk()
        var scheduled: [() -> Void] = []
        sdk.scheduleOnMain = { _, work in scheduled.append(work) }
        var presentCompletion: ((CustomerSheet.CustomerSheetResult) -> Void)?
        let started = expectation(description: "present started")
        sdk.presentCustomerSheetView = { _, _, completion in
            presentCompletion = completion
            started.fulfill()
        }

        var results: [Any?] = []
        sdk.presentCustomerSheet(
            params: ["timeout": 50],
            resolver: { results.append($0) },
            rejecter: { _, _, _ in }
        )
        wait(for: [started], timeout: 1)
        presentCompletion?(.canceled(nil))
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(((results.first as? NSDictionary)?["error"] as? NSDictionary)?["code"] as? String, "Canceled")

        scheduled.forEach { $0() }
        XCTAssertEqual(results.count, 1)
    }

    func test_lateCompletionAfterTimeoutIsIgnored() {
        let sdk = initializedSdk()
        let root = UIViewController()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = root
        window.makeKeyAndVisible()
        var scheduled: [() -> Void] = []
        sdk.scheduleOnMain = { _, work in scheduled.append(work) }
        var presentCompletion: ((CustomerSheet.CustomerSheetResult) -> Void)?
        let presentedSheet = UIViewController()
        let started = expectation(description: "present started")
        sdk.presentCustomerSheetView = { _, controller, completion in
            presentCompletion = completion
            controller.present(presentedSheet, animated: false)
            started.fulfill()
        }

        var results: [Any?] = []
        sdk.presentCustomerSheet(
            params: ["timeout": 50],
            resolver: { results.append($0) },
            rejecter: { _, _, _ in }
        )
        wait(for: [started], timeout: 1)
        waitUntilPresented(presentedSheet)
        scheduled.forEach { $0() }
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(((results.first as? NSDictionary)?["error"] as? NSDictionary)?["code"] as? String, "Timeout")

        presentCompletion?(.canceled(nil))
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(((results.first as? NSDictionary)?["error"] as? NSDictionary)?["code"] as? String, "Timeout")
        let dismissed = expectation(description: "timeout dismissed")
        func waitUntilDismissed() {
            if presentedSheet.presentingViewController == nil {
                dismissed.fulfill()
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05, execute: waitUntilDismissed)
            }
        }
        waitUntilDismissed()
        wait(for: [dismissed], timeout: 2)
        window.isHidden = true
        window.rootViewController = nil
    }

    func test_timeoutDoesNotDismissAfterTheCallAlreadyAnswered() {
        let sdk = initializedSdk()
        let root = UIViewController()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = root
        window.makeKeyAndVisible()
        var scheduled: [() -> Void] = []
        sdk.scheduleOnMain = { _, work in scheduled.append(work) }
        let presentedSheet = UIViewController()
        let started = expectation(description: "present started")
        var presentCompletion: ((CustomerSheet.CustomerSheetResult) -> Void)?
        sdk.presentCustomerSheetView = { _, controller, completion in
            presentCompletion = completion
            controller.present(presentedSheet, animated: false)
            started.fulfill()
        }

        var results: [Any?] = []
        sdk.presentCustomerSheet(
            params: ["timeout": 50],
            resolver: { results.append($0) },
            rejecter: { _, _, _ in }
        )
        wait(for: [started], timeout: 1)
        waitUntilPresented(presentedSheet)
        presentCompletion?(.canceled(nil))
        XCTAssertEqual(results.count, 1)
        XCTAssertTrue(presentedSheet.presentingViewController != nil)

        scheduled.forEach { $0() }
        XCTAssertEqual(results.count, 1)
        XCTAssertTrue(presentedSheet.presentingViewController != nil)
        XCTAssertFalse(presentedSheet.isBeingDismissed)
        presentedSheet.dismiss(animated: false)
        window.isHidden = true
        window.rootViewController = nil
    }

    func test_secondPresentIsRefusedWhileTheFirstIsOpen() {
        let sdk = initializedSdk()
        let root = UIViewController()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = root
        window.makeKeyAndVisible()
        let presentedSheet = UIViewController()
        var firstCompletion: ((CustomerSheet.CustomerSheetResult) -> Void)?
        let firstStarted = expectation(description: "first present started")
        sdk.presentCustomerSheetView = { _, controller, completion in
            firstCompletion = completion
            controller.present(presentedSheet, animated: false)
            firstStarted.fulfill()
        }

        var firstResults: [Any?] = []
        sdk.presentCustomerSheet(
            params: [:],
            resolver: { firstResults.append($0) },
            rejecter: { _, _, _ in }
        )
        wait(for: [firstStarted], timeout: 1)
        waitUntilPresented(presentedSheet)

        var secondResults: [Any?] = []
        let secondSettled = expectation(description: "second present settled")
        sdk.presentCustomerSheet(
            params: [:],
            resolver: {
                secondResults.append($0)
                secondSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [secondSettled], timeout: 2)
        XCTAssertEqual(secondResults.count, 1)
        XCTAssertEqual(((secondResults.first as? NSDictionary)?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual(
            ((secondResults.first as? NSDictionary)?["error"] as? NSDictionary)?["message"] as? String,
            LiveSheet.message
        )
        XCTAssertEqual(firstResults.count, 0)

        firstCompletion?(.canceled(nil))
        XCTAssertEqual(firstResults.count, 1)
        XCTAssertEqual(((firstResults.first as? NSDictionary)?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
        XCTAssertTrue(LiveSheet.shared.tryTakeSheet(owner: NSObject(), presenter: root))
        presentedSheet.dismiss(animated: false)
        window.isHidden = true
        window.rootViewController = nil
    }

    func test_failedInitKeepsThePreviousSheet() {
        let sdk = initializedSdk()
        let sheet = sdk.customerSheet
        XCTAssertNotNil(sheet)

        var initError: NSDictionary?
        sdk.initCustomerSheet(
            params: [:],
            customerAdapterOverrides: [:],
            client: nil,
            resolver: { initError = ($0 as? NSDictionary)?["error"] as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(initError?["code"] as? String, "Failed")
        XCTAssertTrue(sdk.customerSheet === sheet)

        let started = expectation(description: "present started")
        sdk.presentCustomerSheetView = { presented, _, _ in
            XCTAssertTrue(presented === sheet)
            started.fulfill()
        }
        sdk.presentCustomerSheet(
            params: [:],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        wait(for: [started], timeout: 1)
    }

    private func initializedSdk() -> StripeSdkImpl {
        let sdk = StripeSdkImpl()
        var initError: NSDictionary?
        sdk.initCustomerSheet(
            params: [
                "customerId": "cus_test",
                "customerEphemeralKeySecret": "ek_test",
            ],
            customerAdapterOverrides: [:],
            client: nil,
            resolver: { initError = ($0 as? NSDictionary)?["error"] as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(initError)
        XCTAssertNotNil(sdk.customerSheet)
        return sdk
    }
}
