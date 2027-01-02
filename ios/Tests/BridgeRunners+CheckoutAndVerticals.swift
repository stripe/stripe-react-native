import Foundation
@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripeCore
import StripeFinancialConnections
@_spi(STP) import StripePayments
@_spi(LinkControllerPreview) @_spi(CryptoOnrampAlpha) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativeOnramp
@testable import StripeReactNativePayments
import UIKit

extension BridgeRunners {
    static let checkoutAndVerticalRunners: [String: Runner] = [
        "StripeSdk.createCheckout": createCheckout,
        "StripePayments.createCheckout": createCheckout,
        "StripeSdk.updateCheckoutShippingAddress": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let resolution = Resolution()
            StripeReactNativePayments.StripeSdkImpl().updateCheckoutShippingAddress(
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
        "StripePayments.updateCheckoutShippingAddress": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let resolution = Resolution()
            StripeReactNativePayments.StripeSdkImpl().updateCheckoutShippingAddress(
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
        "StripeSdk.confirmCheckout": { fixture in
            let controllerId = try require(fixture.string("controllerId"), "controllerId")
            let resolution = Resolution()
            StripeReactNativePayments.StripeSdkImpl().confirmCheckout(
                controllerId: controllerId,
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            return BridgeObservation(roots: [
                "result": resolution.wait().result,
                "completed": completedCheckout(controllerId: controllerId),
            ])
        },
        "StripePayments.confirmCheckout": { fixture in
            let controllerId = try require(fixture.string("controllerId"), "controllerId")
            let resolution = Resolution()
            StripeReactNativePayments.StripeSdkImpl().confirmCheckout(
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
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripeSdk.canAddCardToWallet": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let resolution = Resolution()
            stripe_react_native.StripeSdkImpl().canAddCardToWallet(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
            return BridgeObservation(roots: ["result": resolution.wait().result])
        },
        "StripeSdk.isCardInWallet": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            return moduleResult { sdk, resolution in
                sdk.isCardInWallet(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripeSdk.initLinkController": { fixture in
            try initLinkController(fixture)
        },
        "StripePayments.initLinkController": { fixture in
            try initLinkController(fixture)
        },
        "StripeSdk.presentLinkController": { _ in
            presentLinkController()
        },
        "StripePayments.presentLinkController": { _ in
            presentLinkController()
        },
        "StripeSdk.confirmLinkControllerSetupIntent": { fixture in
            try confirmLinkControllerSetupIntent(fixture)
        },
        "StripePayments.confirmLinkControllerSetupIntent": { fixture in
            try confirmLinkControllerSetupIntent(fixture)
        },
    ].merging(onrampRunners) { first, _ in first }

    private static func initLinkController(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let params = try require(fixture.dictionary("params"), "params")
        // LinkController.create loads an elements session, so the module creates a recording
        // controller instead; the roots are what the module passes to create.
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let controller = RecordingLinkController()
        var created: (apiClient: STPAPIClient, appearance: LinkAppearance?, configuration: LinkConfiguration)?
        sdk.createLinkController = { apiClient, appearance, configuration, completion in
            created = (apiClient, appearance, configuration)
            completion(.success(controller))
        }
        let savedProcess = StripeClientHolder.process
        let savedScheme = StripeClientHolder.urlScheme
        let savedMerchant = StripeClientHolder.merchantIdentifier
        if fixture.dictionary("client") == nil {
            _ = StripeClientHolder.installProcess(
                .init(publishableKey: "pk_test_bridge_contracts", stripeAccountId: nil),
                urlScheme: savedScheme,
                merchantIdentifier: savedMerchant
            )
        }
        defer {
            if let savedProcess {
                _ = StripeClientHolder.installProcess(
                    savedProcess,
                    urlScheme: savedScheme,
                    merchantIdentifier: savedMerchant
                )
            } else {
                StripeClientHolder.clear()
            }
        }
        let resolution = Resolution()
        sdk.initLinkController(
            params,
            client: fixture.dictionary("client"),
            resolver: resolution.resolve,
            rejecter: resolution.reject
        )
        return BridgeObservation(roots: [
            "configuration": created?.configuration as Any,
            "appearance": created?.appearance as Any,
            "publishableKey": created?.apiClient.publishableKey as Any,
            "stripeAccountId": created?.apiClient.stripeAccount as Any,
            "result": resolution.wait().result,
        ])
    }

    private static func presentLinkController() -> BridgeObservation {
        let observation = paymentsModuleResult { sdk, resolution in
            sdk.presentLinkController(resolution.resolve, rejecter: resolution.reject)
        }
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        sdk.linkController = RecordingLinkController()
        let presented = Resolution()
        sdk.presentLinkController(presented.resolve, rejecter: presented.reject)
        return BridgeObservation(roots: observation.roots.merging([
            "completed": presented.wait().result,
        ]) { first, _ in first })
    }

    private static func confirmLinkControllerSetupIntent(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let params = try require(fixture.dictionary("params"), "params")
        let observation = paymentsModuleResult { sdk, resolution in
            let client = fixture.dictionary("client")
            let savedProcess = StripeClientHolder.process
            if client != nil {
                StripeClientHolder.clear()
            }
            defer {
                if client != nil {
                    if let savedProcess {
                        _ = StripeClientHolder.installProcess(
                            savedProcess,
                            urlScheme: StripeClientHolder.urlScheme,
                            merchantIdentifier: StripeClientHolder.merchantIdentifier
                        )
                    } else {
                        StripeClientHolder.clear()
                    }
                }
            }
            sdk.confirmLinkControllerSetupIntent(params, client: client, resolver: resolution.resolve, rejecter: resolution.reject)
        }
        // A configured controller needs the network, so a module holding a recording one
        // shows the client secret the module hands it.
        let controller = RecordingLinkController()
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        sdk.linkController = controller
        let savedProcess = StripeClientHolder.process
        _ = StripeClientHolder.installProcess(
            savedProcess ?? .init(publishableKey: "pk_test_bridge_contracts", stripeAccountId: nil),
            urlScheme: StripeClientHolder.urlScheme,
            merchantIdentifier: StripeClientHolder.merchantIdentifier
        )
        defer {
            if let savedProcess {
                _ = StripeClientHolder.installProcess(
                    savedProcess,
                    urlScheme: StripeClientHolder.urlScheme,
                    merchantIdentifier: StripeClientHolder.merchantIdentifier
                )
            } else {
                StripeClientHolder.clear()
            }
        }
        let confirmed = Resolution()
        sdk.confirmLinkControllerSetupIntent(params, client: fixture.dictionary("client"), resolver: confirmed.resolve, rejecter: confirmed.reject)
        let completed = confirmed.wait().result
        return BridgeObservation(roots: observation.roots.merging([
            "controller": ["clientSecret": controller.confirmedClientSecret as Any] as NSDictionary,
            "completed": completed,
        ]) { first, _ in first })
    }

    /// Creates the controller through createCheckout, with the checkout session endpoints
    /// answered by CheckoutTestFixtures; the configuration root is the mapper createCheckout calls.
    /// When the mapper rejects the input, createCheckout rejects before any request.
    private static func createCheckout(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let params = try require(fixture.dictionary("params"), "params")
        let controllerId = try require(fixture.string("controllerId"), "controllerId")
        func create() -> Any? {
            let resolution = Resolution()
            let sdk = StripeReactNativePayments.StripeSdkImpl()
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
            let sdk = StripeReactNativePayments.StripeSdkImpl()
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
        call: (stripe_react_native.StripeSdkImpl, String, NSDictionary, Resolution) -> Void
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
                call(stripe_react_native.StripeSdkImpl(), clientSecret, params, resolution)
                return BridgeObservation(roots: ["result": resolution.result])
            }
        }
    }

    /// Runs with a publishable key and an STPAPIClient.shared whose requests never leave the
    /// process: a request whose URL path contains a key of `answers` gets that JSON, and every
    /// other request a 400 invalid_request_error. `requests` is what the run sent.
    static func withFailingStripeAPI<T>(
        answering answers: [String: [String: Any]] = [:],
        _ run: () throws -> T
    ) rethrows -> T {
        let client = STPAPIClient.shared
        let saved = (client.apiURL, client.urlSession)
        // A client the module builds itself copies this configuration when it is created.
        let shared = StripeAPIConfiguration.sharedUrlSessionConfiguration
        let savedProtocols = shared.protocolClasses
        defer {
            (client.apiURL, client.urlSession) = saved
            shared.protocolClasses = savedProtocols
            FailingAPIURLProtocol.state.reset([:])
        }
        FailingAPIURLProtocol.state.reset(answers)
        let session = URLSessionConfiguration.ephemeral
        session.protocolClasses = [FailingAPIURLProtocol.self]
        shared.protocolClasses = [FailingAPIURLProtocol.self] + (savedProtocols ?? [])
        client.apiURL = URL(string: "https://bridge-contracts.test")!
        client.urlSession = URLSession(configuration: session)
        return try withPublishableKey(run)
    }

    /// The requests sent inside the current `withFailingStripeAPI` run.
    static var stubbedRequests: [URLRequest] { FailingAPIURLProtocol.state.requests }
}

/// Records the client secret the module confirms with; the customer completes every flow with a card.
private final class RecordingLinkController: LinkControllerBridging {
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

#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp

extension BridgeRunners {
    /// Without a configured coordinator each call resolves its not-configured error; the
    /// mapper roots pin what the call would pass to the coordinator.
    static let onrampRunners: [String: Runner] = [
        "OnrampSdk.configureOnramp": { fixture in
            let config = try require(fixture.dictionary("config"), "config")
            // The only fixture is the call before initialise. Shared client state from
            // earlier fixtures would skip the missing-key rejection.
            let client = STPAPIClient.shared
            let saved = (client.publishableKey, StripeAPI.defaultPublishableKey)
            StripeAPI.defaultPublishableKey = nil
            client.publishableKey = nil
            defer {
                StripeAPI.defaultPublishableKey = saved.1
                client.publishableKey = saved.0
            }
            let observation = onrampModuleResult { sdk, resolution in
                sdk.configureOnramp(config: config, client: fixture.dictionary("client"), resolver: resolution.resolve, rejecter: resolution.reject)
            }
            return BridgeObservation(roots: observation.roots.merging([
                "configuration": Mappers.mapToOnrampConfiguration(config),
            ]) { first, _ in first })
        },
        "OnrampSdk.registerLinkUser": { fixture in
            let info = try require(fixture.dictionary("info"), "info")
            let observation = configuredResult { sdk, resolution in
                sdk.registerLinkUser(info: info, resolver: resolution.resolve, rejecter: resolution.reject)
            }
            // A configured coordinator needs the network, so a module holding a recording one
            // shows the user details the module hands it.
            let coordinator = RecordingOnrampCoordinator()
            withPublishableKey {
                let sdk = StripeReactNativeOnramp.OnrampSdkImpl()
                sdk.cryptoOnrampCoordinator = coordinator
                let registered = Resolution()
                sdk.registerLinkUser(info: info, resolver: registered.resolve, rejecter: registered.reject)
                _ = registered.wait()
            }
            return BridgeObservation(roots: observation.roots.merging([
                "info": coordinator.registeredUser as Any,
            ]) { first, _ in first })
        },
        "OnrampSdk.attachKycInfo": { fixture in
            let kycInfo = try require(fixture.dictionary("kycInfo"), "kycInfo")
            let observation = configuredResult { sdk, resolution in
                sdk.attachKycInfo(info: kycInfo, resolver: resolution.resolve, rejecter: resolution.reject)
            }
            return BridgeObservation(roots: observation.roots.merging([
                "kycInfo": try Mappers.mapToKycInfo(try require(kycInfo as? [String: Any], "kycInfo")),
            ]) { first, _ in first })
        },
        "OnrampSdk.submitIdentifiers": { fixture in
            let identifiers = try require(fixture.array("identifiers"), "identifiers")
            let observation = configuredResult { sdk, resolution in
                sdk.submitIdentifiers(identifiers: identifiers, resolver: resolution.resolve, rejecter: resolution.reject)
            }
            // ComplianceIdentifier is a struct, so its fields are read here.
            let mapped = try require(identifiers as? [[String: Any]], "identifiers")
                .map(Mappers.mapToComplianceIdentifier)
                .map { ["type": $0.type.rawValue, "value": $0.value] as NSDictionary }
            return BridgeObservation(roots: observation.roots.merging(["identifiers": mapped as NSArray]) { first, _ in first })
        },
        "OnrampSdk.presentKycInfoVerification": { fixture in
            let address = try require(fixture.dictionary("updatedAddress"), "updatedAddress")
            let observation = configuredResult { sdk, resolution in
                sdk.presentKycInfoVerification(
                    updatedAddressDictionary: address,
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
            return BridgeObservation(roots: observation.roots.merging([
                "address": Mappers.mapToKycAddress(try require(address as? [String: Any], "updatedAddress")),
            ]) { first, _ in first })
        },
        "OnrampSdk.collectPaymentMethod": { fixture in
            let paymentMethod = try require(fixture.string("paymentMethod"), "paymentMethod")
            let platformPayParams = try require(fixture.dictionary("platformPayParams"), "platformPayParams")
            let observation = configuredResult { sdk, resolution in
                sdk.collectPaymentMethod(
                    paymentMethod: paymentMethod,
                    platformPayParams: platformPayParams,
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
            // Installing the client stores the merchant identifier the Apple Pay request is built with.
            let coordinator = RecordingOnrampCoordinator()
            withPublishableKey {
                let sdk = StripeReactNativeOnramp.OnrampSdkImpl()
                let process = StripeClientHolder.process
                    ?? .init(publishableKey: "pk_test_bridge_contracts", stripeAccountId: nil)
                _ = StripeClientHolder.installProcess(
                    process,
                    urlScheme: StripeClientHolder.urlScheme,
                    merchantIdentifier: "merchant.com.stripe.bridge"
                )
                sdk.cryptoOnrampCoordinator = coordinator
                let collected = Resolution()
                sdk.collectPaymentMethod(
                    paymentMethod: paymentMethod,
                    platformPayParams: platformPayParams,
                    resolver: collected.resolve,
                    rejecter: collected.reject
                )
                _ = collected.wait()
            }
            var selection: [String: Any] = [:]
            switch coordinator.collectedType {
            case .applePay(let request)?:
                selection = ["kind": "applePay", "applePay": request]
            case .card?: selection = ["kind": "card"]
            case .bankAccount?: selection = ["kind": "bankAccount"]
            case .cardAndBankAccount?: selection = ["kind": "cardAndBankAccount"]
            case nil: break
            }
            return BridgeObservation(roots: observation.roots.merging([
                "selection": selection as NSDictionary,
            ]) { first, _ in first })
        },
        "OnrampSdk.getCryptoTokenDisplayData": { fixture in
            let token = try require(fixture.dictionary("token"), "token")
            return onrampModuleResult { sdk, resolution in
                sdk.getCryptoTokenDisplayData(token: token, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
    ]

    static func onrampModuleResult(_ call: (StripeReactNativeOnramp.OnrampSdkImpl, Resolution) -> Void) -> BridgeObservation {
        let resolution = Resolution()
        call(StripeReactNativeOnramp.OnrampSdkImpl(), resolution)
        return BridgeObservation(roots: ["result": resolution.result])
    }

    /// A publishable key is set, so the call reaches its coordinator check.
    private static func configuredResult(_ call: (StripeReactNativeOnramp.OnrampSdkImpl, Resolution) -> Void) -> BridgeObservation {
        withPublishableKey { onrampModuleResult(call) }
    }
}

/// Records what the module hands the coordinator for the calls the runners make; any other
/// call fails.
private final class RecordingOnrampCoordinator: CryptoOnrampCoordinating {
    struct NotRecorded: Error {}

    private(set) var registeredUser: NSDictionary?
    private(set) var collectedType: PaymentMethodType?

    func registerLinkUser(email: String, fullName: String?, phone: String, country: String) async throws -> String {
        registeredUser = ["email": email, "fullName": fullName as Any, "phone": phone, "country": country]
        return "cus_bridge_contracts"
    }

    func collectPaymentMethod(type: PaymentMethodType, from viewController: UIViewController) async throws -> CollectPaymentMethodResult {
        collectedType = type
        return .canceled
    }

    func hasLinkAccount(with email: String) async throws -> Bool { throw NotRecorded() }
    func updatePhoneNumber(to phoneNumber: String) async throws { throw NotRecorded() }
    func authenticateUserWithToken(_ linkAuthTokenClientSecret: String) async throws { throw NotRecorded() }
    func authorize(linkAuthIntentId: String, from viewController: UIViewController) async throws -> AuthorizationResult { throw NotRecorded() }
    func attachKYCInfo(info: KycInfo) async throws { throw NotRecorded() }
    func retrieveMissingIdentifiers() async throws -> ComplianceIdentifierRequirements { throw NotRecorded() }
    func submitIdentifiers(_ identifiers: [ComplianceIdentifier]) async throws -> SubmitIdentifiersResult { throw NotRecorded() }
    func presentUserAttestation(from viewController: UIViewController) async throws -> UserAttestationResult { throw NotRecorded() }
    func fulfillKYCRequirements(from viewController: UIViewController) async throws -> FulfillKYCRequirementsResult { throw NotRecorded() }
    func presentTermsAndConditionsIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult { throw NotRecorded() }
    func presentTermsOfServiceIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult { throw NotRecorded() }
    func verifyKYCInfo(updatedAddress: Address?, from viewController: UIViewController) async throws -> VerifyKYCResult { throw NotRecorded() }
    func verifyIdentity(from viewController: UIViewController) async throws -> IdentityVerificationResult { throw NotRecorded() }
    func registerWalletAddress(walletAddress: String, network: CryptoNetwork) async throws { throw NotRecorded() }
    func deleteWalletAddress(walletId: String) async throws { throw NotRecorded() }
    func getWalletOwnershipChallenge(walletAddress: String, network: CryptoNetwork) async throws -> WalletOwnershipChallenge { throw NotRecorded() }
    func submitWalletOwnershipSignature(challengeId: String, signature: String) async throws -> CryptoConsumerWallet { throw NotRecorded() }
    func createCryptoPaymentToken() async throws -> String { throw NotRecorded() }
    func performCheckout(
        onrampSessionId: String,
        authenticationContext: STPAuthenticationContext,
        onrampSessionClientSecretProvider: @escaping (_ onrampSessionId: String) async throws -> String
    ) async throws -> CheckoutResult { throw NotRecorded() }
    func logOut() async throws { throw NotRecorded() }
}
#else
extension BridgeRunners {
    static let onrampRunners: [String: Runner] = [:]
}
#endif
