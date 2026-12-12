import PassKit
import StripeCore
import StripeIssuing
@testable import StripeReactNativeIssuing
import UIKit
import XCTest

final class IssuingAddToWalletButtonViewTests: XCTestCase {
    private var window: UIWindow?
    private let entitlementMessage =
        "This app cannot add cards to Apple Pay. For information on requesting the necessary entitlement, see the Card Issuers section at developer.apple.com/apple-pay/."
    private let missingName =
        "Missing parameters. `cardDetails.name` must be supplied in the props to <AddToWalletButton />"
    private let emptyName = "`cardDetails.name` is required, but the passed string was empty"
    private let missingKey =
        "Missing parameters. `ephemeralKey` must be supplied in the props to <AddToWalletButton />"

    override func tearDown() {
        window?.rootViewController = nil
        window?.isHidden = true
        window = nil
        super.tearDown()
    }

    func testCardholderNameFailuresReportTheFailedPayload() {
        let view = StripeIssuingAddToWalletButtonView(frame: CGRect(x: 0, y: 0, width: 120, height: 44))
        view.testEnv = true
        var payload: [AnyHashable: Any]?
        view.onCompleteAction = { payload = $0 }

        view.beginPushProvisioning()
        assertFailed(payload, message: missingName)

        payload = nil
        view.cardDetails = ["name": ""]
        view.beginPushProvisioning()
        assertFailed(payload, message: emptyName)
    }

    func testADeviceThatCannotAddPassesFailsBeforePresentation() {
        let view = makeView()
        view.testEnv = false
        var payload: [AnyHashable: Any]?
        view.onCompleteAction = { payload = $0 }
        view.beginPushProvisioning()
        assertFailed(payload, message: entitlementMessage)
    }

    func testPresentsFromTheTopmostPresentedController() {
        let view = makeView()
        view.testEnv = true
        view.ephemeralKey = ["secret": "ek_test"]
        let host = host(view)
        let covering = UIViewController()
        host.present(covering, animated: false)
        // UIKit publishes presentedViewController, and will accept another present(),
        // only after covering has appeared. Until then the walk still returns host
        // and present() on covering does not attach.
        let deadline = Date().addingTimeInterval(2)
        while Date() < deadline
            && (host.presentedViewController !== covering
                || covering.view.window == nil
                || covering.isBeingPresented) {
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
        XCTAssertTrue(host.presentedViewController === covering)
        XCTAssertNotNil(covering.view.window)
        XCTAssertFalse(covering.isBeingPresented)

        view.beginPushProvisioning()
        let presented = covering.presentedViewController
        XCTAssertTrue(String(describing: type(of: presented!)).contains("STPFakeAddPaymentPassViewController"))
    }

    func testMissingPresenterFailsBeforeTheFakeController() {
        let view = makeView()
        view.testEnv = true
        var payload: [AnyHashable: Any]?
        view.onCompleteAction = { payload = $0 }
        view.beginPushProvisioning()
        assertFailed(payload, message: "Unable to present Add to Wallet. You can safely retry.")
    }

    func testTestEnvPresentsTheFakeControllerAndReportsDelegatePayloads() {
        let view = makeView()
        view.testEnv = true
        view.iosTheme = "dark"
        view.androidDisplayMode = "primary"
        view.token = ["id": "tok_yellow"]
        view.isBounceProvisioned = true
        view.ephemeralKey = ["secret": "ek_test"]
        XCTAssertEqual(view.subviews.count, 1)
        let host = host(view)
        var payload: [AnyHashable: Any]?
        view.onCompleteAction = { payload = $0 }

        view.beginPushProvisioning()
        let presented = host.presentedViewController
        XCTAssertTrue(String(describing: type(of: presented!)).contains("STPFakeAddPaymentPassViewController"))

        let cancelled = NSError(
            domain: PKPassKitErrorDomain,
            code: PKAddPaymentPassError.userCancelled.rawValue
        )
        view.finishAdding(error: cancelled)
        XCTAssertEqual(payload?["status"] as? String, "canceled")
        let canceled = payload?["error"] as? [String: Any]
        XCTAssertEqual(canceled?["code"] as? String, "Canceled")
        XCTAssertEqual(canceled?["message"] as? String, cancelled.localizedDescription)

        payload = nil
        view.beginPushProvisioning()
        view.finishAdding(error: nil)
        XCTAssertEqual(payload?["status"] as? String, "completed")
        XCTAssertNil(payload?["error"])

        payload = nil
        view.beginPushProvisioning()
        let failure = NSError(
            domain: PKPassKitErrorDomain,
            code: PKAddPaymentPassError.unsupported.rawValue,
            userInfo: [NSLocalizedDescriptionKey: "Issuer rejected the card."]
        )
        view.finishAdding(error: failure)
        assertFailed(payload, message: "Issuer rejected the card.")

        payload = nil
        view.ephemeralKey = nil
        view.beginPushProvisioning()
        view.generatePassRequest(
            controller: fakePassController(delegate: view),
            certificates: [Data("cert".utf8)],
            nonce: Data("nonce".utf8),
            nonceSignature: Data("sig".utf8)
        ) { _ in }
        assertFailed(payload, message: missingKey)
    }

    func testAFlowEmitsOnceWhenPassKitReportsAfterTheButtonFinished() {
        let view = makeView()
        view.testEnv = true
        view.cardDetails = ["name": "Ada Lovelace", "lastFour": "4242", "brand": "Visa"]
        _ = host(view)
        var payloads: [[AnyHashable: Any]] = []
        view.onCompleteAction = { payloads.append($0 ?? [:]) }

        view.beginPushProvisioning()
        view.generatePassRequest(
            controller: fakePassController(delegate: view),
            certificates: [Data("cert".utf8)],
            nonce: Data("nonce".utf8),
            nonceSignature: Data("sig".utf8)
        ) { _ in }
        view.finishAdding(error: NSError(
            domain: PKPassKitErrorDomain,
            code: PKAddPaymentPassError.userCancelled.rawValue
        ))
        XCTAssertEqual(payloads.count, 1)
        assertFailed(payloads.first, message: missingKey)

        view.ephemeralKey = ["secret": "ek_test"]
        view.beginPushProvisioning()
        view.finishAdding(error: nil)
        view.finishAdding(error: nil)
        XCTAssertEqual(payloads.count, 2)
        XCTAssertEqual(payloads.last?["status"] as? String, "completed")
    }

    func testAControllerClientThatIsNotTheProcessClientBuildsTheContext() {
        let view = makeView()
        let client: NSDictionary = [
            "publishableKey": "pk_test_issuing_call",
            "stripeAccountId": "acct_issuing",
        ]
        view.client = client

        let context = view.buildPushProvisioningContext()

        XCTAssertTrue(context.apiClient === IssuingAPIClients.client(for: client))
        XCTAssertFalse(context.apiClient === STPAPIClient.shared)
        XCTAssertEqual(context.apiClient.publishableKey, "pk_test_issuing_call")
        XCTAssertEqual(context.apiClient.stripeAccount, "acct_issuing")
    }

    func testAnAbsentClientKeepsTheSharedAPIClient() {
        let view = makeView()
        view.client = nil
        XCTAssertTrue(view.buildPushProvisioningContext().apiClient === STPAPIClient.shared)
        view.client = ["publishableKey": ""]
        XCTAssertTrue(view.buildPushProvisioningContext().apiClient === STPAPIClient.shared)
    }

    func testEphemeralKeyProviderReturnsThePropOrFails() {
        let view = makeView()
        var payload: [AnyHashable: Any]?
        view.onCompleteAction = { payload = $0 }
        var json: [AnyHashable: Any]?
        var keyError: Error?
        view.createIssuingCardKey(withAPIVersion: "2024-06-20") { value, error in
            json = value
            keyError = error
        }
        XCTAssertNil(json)
        XCTAssertNil(keyError)
        assertFailed(payload, message: missingKey)

        payload = nil
        view.ephemeralKey = ["id": "eph_test", "secret": "ek_test"]
        view.createIssuingCardKey(withAPIVersion: "2024-06-20") { value, error in
            json = value
            keyError = error
        }
        XCTAssertEqual(json?["secret"] as? String, "ek_test")
        XCTAssertEqual(json?["id"] as? String, "eph_test")
        XCTAssertNil(keyError)
        XCTAssertNil(payload)
    }

    private func makeView() -> StripeIssuingAddToWalletButtonView {
        let view = StripeIssuingAddToWalletButtonView(frame: CGRect(x: 0, y: 0, width: 120, height: 44))
        view.cardDetails = [
            "name": "Ada Lovelace",
            "lastFour": "4242",
            "description": "Company card",
            "brand": "Visa",
            "primaryAccountIdentifier": "V-123",
        ]
        return view
    }

    private func fakePassController(
        delegate: PKAddPaymentPassViewControllerDelegate
    ) -> PKAddPaymentPassViewController {
        let configuration = PKAddPaymentPassRequestConfiguration(encryptionScheme: .ECC_V2)!
        configuration.cardholderName = "Ada Lovelace"
        let fake = STPFakeAddPaymentPassViewController(
            requestConfiguration: configuration,
            delegate: delegate
        )!
        return unsafeBitCast(fake, to: PKAddPaymentPassViewController.self)
    }

    private func host(_ view: UIView) -> UIViewController {
        let controller = UIViewController()
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 320, height: 480))
        window.rootViewController = controller
        window.makeKeyAndVisible()
        self.window = window
        controller.loadViewIfNeeded()
        controller.view.addSubview(view)
        view.frame = controller.view.bounds
        view.layoutSubviews()
        return controller
    }

    private func assertFailed(
        _ payload: [AnyHashable: Any]?,
        message: String,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        XCTAssertEqual(payload?["status"] as? String, "failed", file: file, line: line)
        let error = payload?["error"] as? [String: Any]
        XCTAssertEqual(error?["code"] as? String, "Failed", file: file, line: line)
        XCTAssertEqual(error?["message"] as? String, message, file: file, line: line)
    }
}
