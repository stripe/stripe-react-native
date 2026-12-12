import Foundation
@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripeCore
import StripeFinancialConnections
@_spi(STP) import StripePayments
@_spi(LinkControllerPreview) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import UIKit

extension BridgeRunners {
    static let checkoutAndVerticalRunners: [String: Runner] = [
        "StripePayments.createCheckout": createCheckout,
        "StripePayments.updateCheckoutShippingAddress": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let resolution = Resolution()
            StripeSdkImpl().updateCheckoutShippingAddress(
                controllerId: try require(fixture.string("controllerId"), "controllerId"),
                params: params,
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            return BridgeObservation(roots: [
                "result": resolution.wait().result,
                "address": CheckoutConfigurationMapper.mapAddress(params["address"] as? NSDictionary),
            ])
        },
        "StripePayments.confirmCheckout": { fixture in
            let controllerId = try require(fixture.string("controllerId"), "controllerId")
            let resolution = Resolution()
            StripeSdkImpl().confirmCheckout(
                controllerId: controllerId,
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            return BridgeObservation(roots: [
                "result": resolution.wait().result,
                "completed": completedCheckout(controllerId: controllerId),
            ])
        },
        "StripeSdk.collectBankAccountToken": { fixture in
            try financialConnections(fixture) { sdk, clientSecret, params, resolution in
                sdk.collectBankAccountToken(
                    clientSecret: clientSecret,
                    params: params,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripeSdk.collectFinancialConnectionsAccounts": { fixture in
            try financialConnections(fixture) { sdk, clientSecret, params, resolution in
                sdk.collectFinancialConnectionsAccounts(
                    clientSecret: clientSecret,
                    params: params,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripeSdk.canAddCardToWallet": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let resolution = Resolution()
            StripeSdkImpl().canAddCardToWallet(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
            return BridgeObservation(roots: ["result": resolution.wait().result])
        },
        "StripeSdk.isCardInWallet": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            return moduleResult { sdk, resolution in
                sdk.isCardInWallet(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.initLinkController": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            // LinkController.create loads an elements session, so the module creates a recording
            // controller instead; the roots are what the module passes to create.
            let savedProcess = StripeClientHolder.process
            StripeClientHolder.installProcess(.init(publishableKey: "pk_test_bridge_contracts", stripeAccountId: nil))
            defer { StripeClientHolder.installProcess(savedProcess) }
            let sdk = StripeSdkImpl()
            let controller = RecordingLinkController()
            var created: (apiClient: STPAPIClient, appearance: LinkAppearance?, configuration: LinkConfiguration)?
            sdk.createLinkController = { apiClient, appearance, configuration, completion in
                created = (apiClient, appearance, configuration)
                completion(.success(controller))
            }
            let resolution = Resolution()
            sdk.initLinkController(params, client: fixture.dictionary("client"), resolver: resolution.resolve, rejecter: resolution.reject)
            return BridgeObservation(roots: [
                "apiClient": created?.apiClient as Any,
                "configuration": created?.configuration as Any,
                "appearance": created?.appearance as Any,
                "result": resolution.wait().result,
            ])
        },
        "StripePayments.presentLinkController": { _ in
            let observation = moduleResult { sdk, resolution in
                sdk.presentLinkController(resolution.resolve, rejecter: resolution.reject)
            }
            let sdk = StripeSdkImpl()
            sdk.linkController = RecordingLinkController()
            let savedProcess = StripeClientHolder.process
            StripeClientHolder.installProcess(.init(publishableKey: "pk_test_bridge_contracts", stripeAccountId: nil))
            defer { StripeClientHolder.installProcess(savedProcess) }
            let presented = Resolution()
            sdk.presentLinkController(presented.resolve, rejecter: presented.reject)
            return BridgeObservation(roots: observation.roots.merging([
                "completed": presented.wait().result,
            ]) { first, _ in first })
        },
        "StripePayments.confirmLinkControllerSetupIntent": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let observation = moduleResult { sdk, resolution in
                sdk.confirmLinkControllerSetupIntent(params, resolver: resolution.resolve, rejecter: resolution.reject)
            }
            // A configured controller needs the network, so a module holding a recording one
            // shows the client secret the module hands it.
            let controller = RecordingLinkController()
            let sdk = StripeSdkImpl()
            sdk.linkController = controller
            let confirmed = Resolution()
            sdk.confirmLinkControllerSetupIntent(params, resolver: confirmed.resolve, rejecter: confirmed.reject)
            let completed = confirmed.wait().result
            return BridgeObservation(roots: observation.roots.merging([
                "controller": ["clientSecret": controller.confirmedClientSecret as Any] as NSDictionary,
                "completed": completed,
            ]) { first, _ in first })
        },
    ]

    /// Creates the controller through createCheckout, with the checkout session endpoints
    /// answered by CheckoutTestFixtures; the configuration root is the mapper createCheckout calls.
    /// When the mapper rejects the input, createCheckout rejects before any request.
    private static func createCheckout(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let params = try require(fixture.dictionary("params"), "params")
        let controllerId = try require(fixture.string("controllerId"), "controllerId")
        func create() -> Any? {
            let resolution = Resolution()
            let sdk = StripeSdkImpl()
            sdk.createCheckout(
                params: params,
                controllerId: controllerId,
                client: fixture.dictionary("client"),
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            let result = resolution.wait().result
            sdk.destroyCheckout(controllerId: controllerId, resolver: { _ in }, rejecter: { _, _, _ in })
            return result
        }
        do {
            let configuration = try CheckoutConfigurationMapper.map(
                params: params,
                merchantIdentifier: nil,
                didSelectPaymentOption: {},
                expressCheckoutCompletion: { _ in }
            )
            let result = withFailingStripeAPI(answering: ["/checkout_client/": CheckoutTestFixtures.response()]) {
                create()
            }
            return BridgeObservation(
                roots: ["configuration": configuration, "result": result],
                aliases: ["clientSecret": "configuration.clientSecret"]
            )
        } catch {
            return BridgeObservation(roots: ["result": create()])
        }
    }

    /// Creates a controller under `controllerId` and confirms it from a presenter in a window. The
    /// session has no payment option, so the SDK confirms without presenting. Stripe iOS 27 leaves
    /// the session id empty unless the client secret contains `_secret_`, and init calls
    /// `checkout_client` paths other than `/init`. A confirm URL also contains `checkout_client`;
    /// `/confirm` is the later match and returns a completed, paid session. An open confirm polls
    /// `/poll` until that reports success. Init runs before the window becomes key; confirm needs
    /// that window only as its presenter.
    private static func completedCheckout(controllerId: String) -> Any? {
        withFailingStripeAPI(answering: [
            "/checkout_client/": CheckoutTestFixtures.response(),
            "/poll": [
                "id": "cs_test",
                "confirmation_status": "succeeded",
                "status": "complete",
                "payment_status": "paid",
            ],
            "/confirm": CheckoutTestFixtures.response(status: "complete", paymentStatus: "paid"),
        ]) {
            let sdk = StripeSdkImpl()
            let created = Resolution()
            sdk.createCheckout(
                params: [
                    "clientSecret": "cs_test_bridge_secret_paid",
                    "returnURL": "https://bridge-contracts.example/checkout",
                ],
                controllerId: controllerId,
                client: nil,
                resolver: created.resolve,
                rejecter: created.reject
            )
            _ = created.wait()
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 320, height: 640))
            let root = UIViewController()
            if let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first {
                window.windowScene = scene
            }
            window.rootViewController = root
            window.makeKeyAndVisible()
            root.loadViewIfNeeded()
            defer { window.isHidden = true }
            let presenter: UIViewController = root.view.window != nil ? root : (
                UIApplication.shared.connectedScenes
                    .compactMap { $0 as? UIWindowScene }
                    .flatMap(\.windows)
                    .first { $0.isKeyWindow }?
                    .rootViewController ?? root
            )
            sdk.checkoutPresentingViewControllerProvider = { presenter }
            let confirmed = Resolution()
            sdk.confirmCheckout(controllerId: controllerId, resolver: confirmed.resolve, rejecter: confirmed.reject)
            let result = confirmed.wait().result
            sdk.destroyCheckout(controllerId: controllerId, resolver: { _ in }, rejecter: { _, _, _ in })
            return result
        }
    }

    /// Maps the options, and calls the method only when the consent is invalid, which it reports before presenting.
    private static func financialConnections(
        _ fixture: BridgeFixture,
        call: (StripeSdkImpl, String, NSDictionary, Resolution) -> Void
    ) throws -> BridgeObservation {
        let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
        let params = try require(fixture.dictionary("params"), "params")
        do {
            return BridgeObservation(roots: [
                "preCollectedConsent": try FinancialConnections.mapToPreCollectedConsent(params),
                "configuration": FinancialConnectionsSheet.Configuration(from: params),
            ])
        } catch {
            return withPublishableKey {
                let resolution = Resolution()
                call(StripeSdkImpl(), clientSecret, params, resolution)
                return BridgeObservation(roots: ["result": resolution.result])
            }
        }
    }

    /// Runs with a publishable key, and with STPAPIClient.shared and the call client a fixture
    /// passes for that key, whose requests never leave the process: a request whose URL path
    /// contains a key of `answers` gets that JSON, and every other request a 400
    /// invalid_request_error. `requests` is what the run sent.
    static func withFailingStripeAPI<T>(
        answering answers: [String: [String: Any]] = [:],
        _ run: () throws -> T
    ) rethrows -> T {
        let clients = [
            STPAPIClient.shared,
            CallAPIClients.client(for: ProcessClientGuard.CallClient(publishableKey: "pk_test_bridge_contracts", stripeAccountId: nil)),
        ]
        let saved = clients.map { ($0.apiURL, $0.urlSession) }
        defer {
            for (client, (apiURL, urlSession)) in zip(clients, saved) {
                (client.apiURL, client.urlSession) = (apiURL, urlSession)
            }
            FailingAPIURLProtocol.state.reset([:])
        }
        FailingAPIURLProtocol.state.reset(answers)
        let session = URLSessionConfiguration.ephemeral
        session.protocolClasses = [FailingAPIURLProtocol.self]
        for client in clients {
            client.apiURL = URL(string: "https://bridge-contracts.test")!
            client.urlSession = URLSession(configuration: session)
        }
        return try withPublishableKey(run)
    }

    /// The requests sent inside the current `withFailingStripeAPI` run.
    static var stubbedRequests: [URLRequest] { FailingAPIURLProtocol.state.requests }
}

/// Records the client secret the module confirms with; the customer completes every flow with a card.
final class RecordingLinkController: LinkControllerBridging {
    private(set) var confirmedClientSecret: String?

    var paymentMethodPreview: LinkController.PaymentMethodPreview? { nil }

    private let paymentMethod = STPPaymentMethod.decodedObject(fromAPIResponse: [
        "id": "pm_bridge_contracts",
        "object": "payment_method",
        "type": "card",
        "livemode": false,
        "created": 1_700_000_000,
        "card": ["brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030],
    ])!

    func present(
        email: String,
        phoneNumber: String?,
        from presentingViewController: UIViewController,
        completion: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    ) {
        completion(.success(.completed(paymentMethod)))
    }

    func confirmSetupIntent(
        clientSecret: String,
        from presentingViewController: UIViewController,
        completion: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    ) {
        confirmedClientSecret = clientSecret
        completion(.success(.completed(paymentMethod)))
    }
}

/// Answers every request of the session it is installed in, whatever the host, so nothing
/// reaches the network.
private final class FailingAPIURLProtocol: URLProtocol {
    /// URLSession loads on its own queue, so the answers and recorded requests sit behind a lock.
    final class State: @unchecked Sendable {
        private let lock = NSLock()
        private var answers: [String: [String: Any]] = [:]
        private var recorded: [URLRequest] = []

        var requests: [URLRequest] { lock.withLock { recorded } }

        func reset(_ answers: [String: [String: Any]]) {
            lock.withLock { (self.answers, recorded) = (answers, []) }
        }

        func record(_ request: URLRequest) -> [String: Any]? {
            lock.withLock {
                recorded.append(request)
                let path = request.url?.path ?? ""
                // A confirm URL also contains `/checkout_client/`. The later match is the endpoint.
                var best: (index: String.Index, count: Int, value: [String: Any])?
                for (key, value) in answers {
                    guard let range = path.range(of: key) else { continue }
                    if let current = best {
                        let later = range.lowerBound > current.index
                        let sameAndLonger = range.lowerBound == current.index && key.count > current.count
                        if later || sameAndLonger {
                            best = (range.lowerBound, key.count, value)
                        }
                    } else {
                        best = (range.lowerBound, key.count, value)
                    }
                }
                return best?.value
            }
        }
    }

    static let state = State()

    override static func canInit(with request: URLRequest) -> Bool { true }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        // URLSession waits for startLoading to return before it accepts client
        // callbacks. Answering inline deadlocks the task until it times out.
        let request = request
        let client = client
        DispatchQueue.global(qos: .userInitiated).async {
            let answer = Self.state.record(request)
            let status = answer?["$status"] as? Int
            let body = (status == nil ? answer : answer?["$body"] as? [String: Any])
                ?? ["error": ["type": "invalid_request_error", "message": "Bridge contract stub"]]
            let code = status ?? (answer == nil ? 400 : 200)
            guard let url = request.url,
                  let response = HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: ["Content-Type": "application/json"])
            else {
                client?.urlProtocol(self, didFailWithError: URLError(.badURL))
                return
            }
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: (try? JSONSerialization.data(withJSONObject: body)) ?? Data())
            client?.urlProtocolDidFinishLoading(self)
        }
    }

    override func stopLoading() {}
}
