import React
import StripeCore
import StripePayments
@_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class AddressSheetViewTests: XCTestCase {
    private var savedProcess: StripeClientHolder.Process?
    private var savedSharedKey: String?
    private var savedSharedAccount: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedSharedKey = STPAPIClient.shared.publishableKey
        savedSharedAccount = STPAPIClient.shared.stripeAccount
    }

    override func tearDown() {
        if let savedProcess {
            _ = StripeClientHolder.installProcess(
                savedProcess,
                urlScheme: nil,
                merchantIdentifier: nil
            )
        } else {
            StripeClientHolder.clear()
        }
        STPAPIClient.shared.publishableKey = savedSharedKey
        STPAPIClient.shared.stripeAccount = savedSharedAccount
        super.tearDown()
    }

    func test_missingProcessClientAfterClear_reportsNotInitialized() {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_addresssheet_process", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_test_addresssheet_process")
        StripeClientHolder.clear()
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_test_addresssheet_process")

        let view = AddressSheetView(frame: .zero)
        var message: String?
        view.onErrorAction = { event in
            message = ((event?["error"] as? NSDictionary)?["message"] as? String)
        }
        view.visible = true
        view.didSetProps()

        XCTAssertEqual(
            message,
            "No publishable key set. Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }

    func test_passedClientWithoutProcess_doesNotReportMissingInit() {
        StripeClientHolder.clear()
        XCTAssertNil(StripeClientHolder.process)

        let view = AddressSheetView(frame: .zero)
        var message: String?
        view.onErrorAction = { event in
            message = ((event?["error"] as? NSDictionary)?["message"] as? String)
        }
        view.client = ["publishableKey": "pk_test_addresssheet_call"]
        waitUntilTheScreenIsStill()
        view.visible = true
        view.didSetProps()

        XCTAssertNotEqual(
            message,
            "No publishable key set. Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
        XCTAssertEqual(
            view.addressViewController?.configuration.apiClient.publishableKey,
            "pk_test_addresssheet_call"
        )
        XCTAssertFalse(
            view.addressViewController?.configuration.apiClient === STPAPIClient.shared
        )
        closeSheet(of: view)
    }

    func test_noClient_usesSharedAPIClient() {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_addresssheet_process", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
        let view = AddressSheetView(frame: .zero)
        view.onErrorAction = { _ in }
        view.onSubmitAction = { _ in }
        waitUntilTheScreenIsStill()
        view.visible = true
        view.didSetProps()

        XCTAssertTrue(view.addressViewController?.configuration.apiClient === STPAPIClient.shared)
        closeSheet(of: view)
    }

    func test_passedClientWithoutPublishableKey_reportsFailed() {
        let view = AddressSheetView(frame: .zero)
        var message: String?
        view.onErrorAction = { event in
            message = ((event?["error"] as? NSDictionary)?["message"] as? String)
        }
        view.client = ["publishableKey": ""]
        view.visible = true
        view.didSetProps()

        XCTAssertEqual(message, "You must provide publishableKey")
    }

    /// UIKit refuses to open a sheet on a screen that is still opening or closing. Without Metro,
    /// the test app opens React Native's error screen at about the time these tests start.
    private func waitUntilTheScreenIsStill() {
        let deadline = Date().addingTimeInterval(5)
        while Date() < deadline {
            let top = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
            if !top.isBeingPresented, !top.isBeingDismissed, top.transitionCoordinator == nil { return }
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
        XCTFail("The app's screen was still opening or closing after 5 seconds.")
    }

    /// Waits until the sheet is open, then closes it. Stripe stops the process when a sheet finishes
    /// opening and its client has no key, and `tearDown` removes the key.
    private func closeSheet(of view: AddressSheetView) {
        guard let sheet = view.addressViewController?.navigationController,
              let presenter = sheet.presentingViewController else {
            return XCTFail("The Address Sheet was not presented.")
        }
        if let transition = sheet.transitionCoordinator {
            let opened = expectation(description: "opened")
            transition.animate(alongsideTransition: nil) { _ in opened.fulfill() }
            wait(for: [opened], timeout: 10)
        }
        let closed = expectation(description: "closed")
        presenter.dismiss(animated: false) { closed.fulfill() }
        wait(for: [closed], timeout: 10)
    }
}
