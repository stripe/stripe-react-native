@_spi(InternalOnlyAPI) import StripeCore
import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class PaymentMethodMessagingElementViewTests: XCTestCase {
    @MainActor
    func test_initialInvalidConfigurationEmitsDirectConfigureFailure() {
        let view = PaymentMethodMessagingElementContainerView(frame: .zero)
        var event: NSDictionary?

        view.onConfigureResult = { payload in
            event = payload as NSDictionary?
        }

        view.configuration = [
            "amount": 1000,
        ]

        let result = event?["result"] as? NSDictionary
        XCTAssertEqual(result?["status"] as? String, "failed")
        XCTAssertEqual(result?["message"] as? String, "currency is required")
        XCTAssertEqual(result?["code"] as? String, "InvalidConfiguration")
    }

    @MainActor
    func test_passedClientWithoutPublishableKey_emitsFailed() {
        let view = PaymentMethodMessagingElementContainerView(frame: .zero)
        var event: NSDictionary?

        view.onConfigureResult = { payload in
            event = payload as NSDictionary?
        }

        view.configuration = [
            "amount": 1000,
            "currency": "usd",
            "client": ["publishableKey": ""],
        ]

        let result = event?["result"] as? NSDictionary
        XCTAssertEqual(result?["status"] as? String, "failed")
        XCTAssertEqual(result?["message"] as? String, "You must provide publishableKey")
    }

    @MainActor
    func test_passedClient_usesThatClientsKeyOnTheConfigRequest() async {
        let callClient = CallAPIClients.client(
            publishableKey: "pk_test_messaging_call",
            stripeAccountId: "acct_messaging_call"
        )
        let previousSession = callClient.urlSession
        let sessionConfiguration = URLSessionConfiguration.ephemeral
        sessionConfiguration.protocolClasses = [MessagingFixtureURLProtocol.self]
        callClient.urlSession = URLSession(configuration: sessionConfiguration)
        MessagingFixtureURLProtocol.lastRequest = nil
        defer {
            callClient.urlSession = previousSession
            MessagingFixtureURLProtocol.lastRequest = nil
        }

        let view = PaymentMethodMessagingElementContainerView(frame: .zero)
        let finished = expectation(description: "messaging configure finished")
        view.onConfigureResult = { payload in
            let status = ((payload as NSDictionary?)?["result"] as? NSDictionary)?["status"] as? String
            if status != "loading" {
                finished.fulfill()
            }
        }
        view.configuration = [
            "amount": 1000,
            "currency": "usd",
            "client": [
                "publishableKey": "pk_test_messaging_call",
                "stripeAccountId": "acct_messaging_call",
            ],
        ]
        await fulfillment(of: [finished], timeout: 5)

        let request = MessagingFixtureURLProtocol.lastRequest
        XCTAssertEqual(request?.url?.host, "ppm.stripe.com")
        let query = request?.url?.query ?? ""
        XCTAssertTrue(query.contains("pk_test_messaging_call"), query)
        XCTAssertTrue(query.contains("acct_messaging_call"), query)
        XCTAssertFalse(callClient === STPAPIClient.shared)
    }

    @MainActor
    func test_noClient_usesSharedAPIClientOnTheConfigRequest() async {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_messaging_process", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
        let previousKey = STPAPIClient.shared.publishableKey
        let previousSession = STPAPIClient.shared.urlSession
        STPAPIClient.shared.publishableKey = "pk_test_messaging_process"
        let sessionConfiguration = URLSessionConfiguration.ephemeral
        sessionConfiguration.protocolClasses = [MessagingFixtureURLProtocol.self]
        STPAPIClient.shared.urlSession = URLSession(configuration: sessionConfiguration)
        MessagingFixtureURLProtocol.lastRequest = nil
        defer {
            STPAPIClient.shared.publishableKey = previousKey
            STPAPIClient.shared.urlSession = previousSession
            MessagingFixtureURLProtocol.lastRequest = nil
            StripeClientHolder.clear()
        }

        let view = PaymentMethodMessagingElementContainerView(frame: .zero)
        let finished = expectation(description: "messaging configure finished")
        view.onConfigureResult = { payload in
            let status = ((payload as NSDictionary?)?["result"] as? NSDictionary)?["status"] as? String
            if status != "loading" {
                finished.fulfill()
            }
        }
        view.configuration = [
            "amount": 1000,
            "currency": "usd",
        ]
        await fulfillment(of: [finished], timeout: 5)

        let query = MessagingFixtureURLProtocol.lastRequest?.url?.query ?? ""
        XCTAssertTrue(query.contains("pk_test_messaging_process"), query)
        XCTAssertFalse(query.contains("pk_test_messaging_call"), query)
    }

    @MainActor
    func test_contentEqualConfigurationReassignmentDoesNotReEmit() {
        let view = PaymentMethodMessagingElementContainerView(frame: .zero)
        var statuses: [String] = []

        view.onConfigureResult = { payload in
            let result = (payload as NSDictionary?)?["result"] as? NSDictionary
            if let status = result?["status"] as? String {
                statuses.append(status)
            }
        }

        view.configuration = [
            "amount": 1000,
        ]
        XCTAssertEqual(statuses, ["failed"])

        // Same contents, new dictionary — mirrors Fabric rebuilding props from
        // unchanged configuration while applying a height-only style update.
        view.configuration = [
            "amount": 1000,
        ]
        XCTAssertEqual(statuses, ["failed"])
    }

    @MainActor
    func test_contentEqualAppearanceReassignmentDoesNotReCreate() {
        let view = PaymentMethodMessagingElementContainerView(frame: .zero)
        var statuses: [String] = []

        view.onConfigureResult = { payload in
            let result = (payload as NSDictionary?)?["result"] as? NSDictionary
            if let status = result?["status"] as? String {
                statuses.append(status)
            }
        }

        // Seed lastConfig via an invalid configuration so create stays synchronous.
        view.configuration = [
            "amount": 1000,
        ]
        XCTAssertEqual(statuses, ["failed"])

        view.appearance = [
            "style": "alwaysDark",
        ]
        // Appearance didSet re-inits when lastConfig exists; invalid config fails again.
        XCTAssertEqual(statuses, ["failed", "failed"])

        view.appearance = [
            "style": "alwaysDark",
        ]
        XCTAssertEqual(statuses, ["failed", "failed"])
    }

    @MainActor
    func test_prepareForRecycleClearsCallbacksSoLateEmitsAreNoOps() {
        let view = PaymentMethodMessagingElementContainerView(frame: .zero)
        var configureCount = 0
        var heightCount = 0

        view.onConfigureResult = { _ in configureCount += 1 }
        view.onHeightChanged = { _ in heightCount += 1 }

        view.configuration = [
            "amount": 1000,
        ]
        XCTAssertEqual(configureCount, 1)

        view.prepareForRecycle()

        XCTAssertNil(view.onConfigureResult)
        XCTAssertNil(view.onHeightChanged)

        view.configuration = [
            "amount": 1000,
        ]
        XCTAssertEqual(configureCount, 1)
        XCTAssertEqual(heightCount, 0)
    }

}

private final class MessagingFixtureURLProtocol: URLProtocol {
    static var lastRequest: URLRequest?

    override static func canInit(with request: URLRequest) -> Bool {
        request.url?.host == "ppm.stripe.com"
    }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.lastRequest = request
        let response = HTTPURLResponse(
            url: request.url!,
            statusCode: 500,
            httpVersion: nil,
            headerFields: nil
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data())
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}
