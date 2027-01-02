import React
import StripeCore
@testable import StripeReactNativePayments
import UIKit
import XCTest

@MainActor
final class LiveSheetMissingInitTests: XCTestCase {
    private var window: UIWindow?
    private var savedSharedKey: String?

    override func setUp() {
        super.setUp()
        LiveSheet.shared.reset()
        savedSharedKey = STPAPIClient.shared.publishableKey
        STPAPIClient.shared.publishableKey = "pk_test_live_sheet_missing_init"
        let root = UIViewController()
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = root
        window.makeKeyAndVisible()
        self.window = window
    }

    override func tearDown() {
        window?.rootViewController?.dismiss(animated: false)
        window?.isHidden = true
        window = nil
        LiveSheet.shared.reset()
        STPAPIClient.shared.publishableKey = savedSharedKey
        super.tearDown()
    }

    func test_presentPaymentSheetWithoutASheetLeavesTheSlotFree() {
        assertMissingInitLeavesSlotFree(
            missingInitMessage:
                "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`."
        ) { sdk, resolve, reject in
            sdk.presentPaymentSheet(options: [:], resolver: resolve, rejecter: reject)
        }
    }

    func test_confirmPaymentSheetPaymentWithoutASheetLeavesTheSlotFree() {
        assertMissingInitLeavesSlotFree(
            missingInitMessage: "No payment sheet has been initialized yet"
        ) { sdk, resolve, reject in
            sdk.confirmPaymentSheetPayment(sheetId: nil, resolver: resolve, rejecter: reject)
        }
    }

    func test_presentPaymentSheetWithoutASheetKeepsTheMissingInitMessageForTheRootId() {
        assertMissingInitLeavesSlotFree(
            missingInitMessage:
                "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`."
        ) { sdk, resolve, reject in
            sdk.presentPaymentSheet(
                options: ["sheetId": "legacy-root-payment-sheet"],
                resolver: resolve,
                rejecter: reject
            )
        }
    }

    func test_confirmPaymentSheetPaymentWithoutASheetKeepsTheMissingInitMessageForTheRootId() {
        assertMissingInitLeavesSlotFree(
            missingInitMessage: "No payment sheet has been initialized yet"
        ) { sdk, resolve, reject in
            sdk.confirmPaymentSheetPayment(
                sheetId: "legacy-root-payment-sheet",
                resolver: resolve,
                rejecter: reject
            )
        }
    }

    func test_presentCustomerSheetWithoutASheetLeavesTheSlotFree() {
        assertMissingInitLeavesSlotFree(
            missingInitMessage: "CustomerSheet has not been properly initialized."
        ) { sdk, resolve, reject in
            sdk.presentCustomerSheet(params: [:], resolver: resolve, rejecter: reject)
        }
    }

    private func assertMissingInitLeavesSlotFree(
        missingInitMessage: String,
        present: (StripeSdkImpl, @escaping (Any?) -> Void, @escaping (String?, String?, Error?) -> Void) -> Void
    ) {
        let first = StripeSdkImpl()
        let firstResult = presentAndWait(first, present)
        XCTAssertEqual(errorMessage(firstResult), missingInitMessage)

        let presenter = findViewControllerPresenter(
            from: RCTKeyWindow()?.rootViewController ?? UIViewController()
        )
        XCTAssertNotNil(presenter.view.window)
        let modal = UIViewController()
        let shown = expectation(description: "app modal")
        presenter.present(modal, animated: false) {
            shown.fulfill()
        }
        wait(for: [shown], timeout: 2)

        let second = StripeSdkImpl()
        let secondResult = presentAndWait(second, present)
        XCTAssertEqual(errorMessage(secondResult), missingInitMessage)
        XCTAssertNotEqual(errorMessage(secondResult), LiveSheet.message)

        XCTAssertTrue(
            LiveSheet.shared.tryTakeSheet(owner: UIViewController(), presenter: modal)
        )
    }

    private func presentAndWait(
        _ sdk: StripeSdkImpl,
        _ present: (StripeSdkImpl, @escaping (Any?) -> Void, @escaping (String?, String?, Error?) -> Void) -> Void
    ) -> NSDictionary? {
        let settled = expectation(description: "present settled")
        var result: NSDictionary?
        present(
            sdk,
            { value in
                result = value as? NSDictionary
                settled.fulfill()
            },
            { _, _, _ in
                XCTFail("present should resolve Failed")
                settled.fulfill()
            }
        )
        wait(for: [settled], timeout: 2)
        return result
    }

    private func errorMessage(_ result: NSDictionary?) -> String? {
        (result?["error"] as? NSDictionary)?["message"] as? String
    }
}
