import AuthenticationServices
import React
@testable import StripeReactNativeConnect
import XCTest

final class StripeConnectAuthSessionTests: XCTestCase {
    private let unexpectedReject: RCTPromiseRejectBlock = { code, message, _ in
        XCTFail("unexpected reject \(code ?? ""): \(message ?? "")")
    }

    func testTheReturnSchemeIsStripeConnect() {
        XCTAssertEqual(StripeConnectAuthSession.returnURLScheme, "stripe-connect")
    }

    func testOpenResolvesAFailedErrorForAnInvalidURL() {
        var resolved: Any?
        StripeConnectAuthSession.openAuthenticatedWebView(
            "auth-1",
            url: "",
            resolver: { resolved = $0 },
            rejecter: unexpectedReject
        )

        let error = (resolved as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "Invalid URL")
        XCTAssertEqual(error?["localizedMessage"] as? String, "Invalid URL")
    }

    func testACanceledSessionResolvesNil() {
        let canceled = NSError(
            domain: ASWebAuthenticationSessionErrorDomain,
            code: ASWebAuthenticationSessionError.canceledLogin.rawValue
        )

        XCTAssertNil(StripeConnectAuthSession.authenticationResult(callbackURL: nil, error: canceled))
    }

    func testAnEmptyCallbackResolvesNil() {
        XCTAssertNil(StripeConnectAuthSession.authenticationResult(callbackURL: nil, error: nil))
    }

    func testASessionErrorResolvesAFailedError() {
        let failure = NSError(
            domain: "StripeConnectAuthSessionTests",
            code: 42,
            userInfo: [NSLocalizedDescriptionKey: "The session failed"]
        )

        let result = StripeConnectAuthSession.authenticationResult(callbackURL: nil, error: failure)

        let error = (result as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "The session failed")
        XCTAssertEqual(error?["localizedMessage"] as? String, "The session failed")
    }

    func testACallbackResolvesItsURL() {
        let callbackURL = URL(string: "stripe-connect://auth?code=abc")!

        let result = StripeConnectAuthSession.authenticationResult(callbackURL: callbackURL, error: nil)

        XCTAssertEqual((result as? [String: Any])?["url"] as? String, "stripe-connect://auth?code=abc")
    }

    func testDownloadResolvesInvalidURLWithoutStartingARequest() {
        var resolved: Any?
        StripeConnectAuthSession.downloadAndShareFile(
            "",
            filename: "export.csv",
            resolver: { resolved = $0 },
            rejecter: unexpectedReject
        )

        let result = resolved as? [String: Any]
        XCTAssertEqual(result?["success"] as? Bool, false)
        XCTAssertEqual(result?["error"] as? String, "InvalidURL")
    }

    func testDownloadResolvesANetworkErrorWhenTheHostRefuses() {
        let done = expectation(description: "download resolves")
        var resolved: Any?
        StripeConnectAuthSession.downloadAndShareFile(
            "http://127.0.0.1:9/missing.csv",
            filename: "export.csv",
            resolver: {
                resolved = $0
                done.fulfill()
            },
            rejecter: unexpectedReject
        )
        wait(for: [done], timeout: 10)

        let result = resolved as? [String: Any]
        XCTAssertEqual(result?["success"] as? Bool, false)
        XCTAssertEqual(result?["error"] as? String, "NetworkError")
        XCTAssertNotNil(result?["message"] as? String)
    }

    func testThePresentationAnchorIsTheKeyWindow() throws {
        let window = try makeSceneWindow()
        defer { window.isHidden = true }

        let session = ASWebAuthenticationSession(
            url: URL(string: "https://connect.stripe.com/auth")!,
            callbackURLScheme: StripeConnectAuthSession.returnURLScheme
        ) { _, _ in }
        let anchor = ASWebAuthenticationPresentationContextProvider().presentationAnchor(for: session)

        XCTAssertTrue(anchor === window)
    }
}

private func makeSceneWindow() throws -> UIWindow {
    let scene = try XCTUnwrap(
        UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first,
        "The test host has no window scene"
    )
    let window = UIWindow(windowScene: scene)
    window.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
    window.rootViewController = UIViewController()
    window.makeKeyAndVisible()
    return window
}

final class ConnectPresenterTests: XCTestCase {
    private var window: UIWindow!

    override func setUpWithError() throws {
        try super.setUpWithError()
        window = try makeSceneWindow()
    }

    override func tearDown() {
        window.rootViewController?.dismiss(animated: false)
        window.isHidden = true
        window = nil
        super.tearDown()
    }

    func testADetachedControllerPresentsFromItself() {
        let detached = UIViewController()
        XCTAssertTrue(findViewControllerPresenter(from: detached) === detached)
    }

    func testAControllerInAWindowPresentsFromTheRoot() {
        let child = UIViewController()
        window.rootViewController?.view.addSubview(child.view)

        XCTAssertTrue(findViewControllerPresenter(from: child) === window.rootViewController)
    }

    func testThePresenterIsTheTopmostPresentedController() {
        let root = window.rootViewController!
        let first = UIViewController()
        let second = UIViewController()
        let presented = expectation(description: "both controllers presented")
        root.present(first, animated: false) {
            first.present(second, animated: false) {
                presented.fulfill()
            }
        }
        wait(for: [presented], timeout: 5)

        let child = UIViewController()
        root.view.addSubview(child.view)

        XCTAssertTrue(findViewControllerPresenter(from: child) === second)
    }
}
