@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import UIKit
import XCTest

@MainActor
final class EmbeddedAttachWaitTests: XCTestCase {
    override func setUp() {
        super.setUp()
        ElementsSessionsStub.reset()
    }

    override func tearDown() {
        LiveSheet.shared.reset()
        StripeSdkImpl.shared.embeddedInstance = nil
        ElementsSessionsStub.reset()
        super.tearDown()
    }

    func test_waitingCreateDoesNotReplaceANewerElementAttachedDuringTheWait() async throws {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 100, height: 100))
        let holder = UIView()
        window.addSubview(holder)
        window.makeKeyAndVisible()
        XCTAssertTrue(LiveSheet.shared.tryTakeEmbedded(view: holder))

        let older = try await makeEmbeddedElement()
        let newer = try await makeEmbeddedElement()
        XCTAssertFalse(ElementsSessionsStub.answeredPaths.isEmpty)
        XCTAssertTrue(ElementsSessionsStub.unknownURLs.isEmpty)
        XCTAssertEqual(Set(ElementsSessionsStub.answeredPaths), ["/v1/elements/sessions"])

        let sdk = StripeSdkImpl()

        var olderResolved = false
        var olderRejected = false
        sdk.attachEmbeddedIfAllowed(
            older,
            confirmSurfaceId: "older",
            resolve: { _ in olderResolved = true },
            reject: { _, _, _ in olderRejected = true }
        )
        XCTAssertFalse(olderResolved)
        XCTAssertFalse(olderRejected)
        XCTAssertNil(sdk.embeddedInstance)

        holder.removeFromSuperview()

        var newerResolved = false
        sdk.attachEmbeddedIfAllowed(
            newer,
            confirmSurfaceId: "newer",
            resolve: { _ in newerResolved = true },
            reject: { _, _, _ in
                XCTFail("the newer create should attach after the first element leaves")
            }
        )
        XCTAssertTrue(newerResolved)
        XCTAssertTrue(sdk.embeddedInstance === newer)

        let waited = expectation(description: "embedded leave wait")
        DispatchQueue.main.asyncAfter(deadline: .now() + LiveSheet.embeddedLeaveWait + 0.2) {
            waited.fulfill()
        }
        await fulfillment(of: [waited], timeout: 2)

        XCTAssertTrue(olderRejected)
        XCTAssertFalse(olderResolved)
        XCTAssertTrue(sdk.embeddedInstance === newer)
        XCTAssertEqual(sdk.embeddedConfirmSurfaceId, "newer")
        XCTAssertTrue(ElementsSessionsStub.unknownURLs.isEmpty)
    }

    private func makeEmbeddedElement() async throws -> EmbeddedPaymentElement {
        let apiClient = STPAPIClient(publishableKey: "pk_test_embedded")
        let configurationURLSession = URLSessionConfiguration.ephemeral
        configurationURLSession.protocolClasses = [ElementsSessionsStub.self]
        apiClient.urlSession = URLSession(configuration: configurationURLSession)

        var configuration = EmbeddedPaymentElement.Configuration()
        configuration.merchantDisplayName = "Test Merchant"
        configuration.apiClient = apiClient
        let intentConfiguration = PaymentSheet.IntentConfiguration(
            mode: .payment(amount: 1000, currency: "usd", captureMethod: .automatic)
        ) { _, _ in
            throw NSError(domain: "EmbeddedAttachWaitTests", code: 0)
        }
        return try await EmbeddedPaymentElement.create(
            intentConfiguration: intentConfiguration,
            configuration: configuration
        )
    }
}

/// Answers `v1/elements/sessions` from a canned body. Any other URL fails the test.
private final class ElementsSessionsStub: URLProtocol {
    private static let lock = NSLock()
    private static var answered: [String] = []
    private static var unknown: [String] = []

    static var answeredPaths: [String] {
        lock.withLock { answered }
    }

    static var unknownURLs: [String] {
        lock.withLock { unknown }
    }

    static func reset() {
        lock.withLock {
            answered = []
            unknown = []
        }
    }

    override static func canInit(with request: URLRequest) -> Bool { true }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let url = request.url
        let path = url?.path ?? ""
        if path == "/v1/elements/sessions" {
            Self.lock.withLock { Self.answered.append(path) }
            let body: [String: Any] = [
                "session_id": "elements_session_embedded_wait",
                "payment_method_preference": [
                    "ordered_payment_method_types": ["card"],
                ],
            ]
            let response = HTTPURLResponse(
                url: url!,
                statusCode: 200,
                httpVersion: nil,
                headerFields: ["Content-Type": "application/json"]
            )!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: body))
            client?.urlProtocolDidFinishLoading(self)
            return
        }

        Self.lock.withLock { Self.unknown.append(url?.absoluteString ?? "") }
        client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
    }

    override func stopLoading() {}
}
