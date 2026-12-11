import PassKit
import React
@testable import stripe_react_native
@_spi(STP) @_spi(ReactNativeSDK) import StripeCore
@_spi(STP) import StripePayments
@_spi(LinkControllerPreview) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import UIKit
import XCTest

final class CallAPIClientsTests: XCTestCase {
    private let processKey = "pk_test_callapi_process"
    private let callKey = "pk_test_callapi_call"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
        STPAPIClient.shared.appInfo = STPAppInfo(name: "callapi-tests", partnerId: nil, version: "9.9.9", url: nil)
        RecordingAPI.stub(STPAPIClient.shared, host: "shared.test")
    }

    override func tearDown() {
        saved.restore()
        RecordingAPI.reset()
        super.tearDown()
    }

    func test_client_emptyKeyUsesSharedWhenInstalledAndTheEmptyClientWhenNot() {
        let empty = CallAPIClients.client(for: ["publishableKey": ""])
        XCTAssertTrue(empty === STPAPIClient.shared)
        XCTAssertEqual(empty.publishableKey, processKey)

        StripeClientHolder.installProcess(nil)
        let uninstalled = CallAPIClients.client(for: ["publishableKey": ""])
        XCTAssertFalse(uninstalled === STPAPIClient.shared)
        XCTAssertEqual(uninstalled.publishableKey, "")
        XCTAssertTrue(CallAPIClients.client(for: ["publishableKey": ""]) === uninstalled)
    }

    func test_client_isSharedForAbsentArgs() {
        XCTAssertTrue(CallAPIClients.client(for: nil) === STPAPIClient.shared)
    }

    func test_client_forArgsEqualToTheInstalledClient_isDedicatedAndKeepsItsKeyAfterAnotherInstall() {
        let equal = CallAPIClients.client(for: ["publishableKey": processKey])

        XCTAssertFalse(equal === STPAPIClient.shared)
        XCTAssertTrue(CallAPIClients.client(for: ["publishableKey": processKey, "stripeAccountId": ""]) === equal)
        XCTAssertEqual(equal.publishableKey, processKey)
        XCTAssertNil(equal.stripeAccount)

        StripeClientHolder.installProcess(.init(publishableKey: callKey, stripeAccountId: "acct_callapi_later"))

        XCTAssertEqual(equal.publishableKey, processKey)
        XCTAssertNil(equal.stripeAccount)
    }

    func test_client_isNotSharedWhenNoClientIsInstalled() {
        StripeClientHolder.installProcess(nil)
        let call = CallAPIClients.client(for: ["publishableKey": callKey])
        XCTAssertFalse(call === STPAPIClient.shared)
        XCTAssertEqual(call.publishableKey, callKey)
        let absent = CallAPIClients.client(for: nil)
        XCTAssertFalse(absent === STPAPIClient.shared)
        XCTAssertTrue(CallAPIClients.client(for: nil) === absent)
        StripeClientHolder.installProcess(.init(publishableKey: "", stripeAccountId: nil))
        XCTAssertFalse(CallAPIClients.client(for: ["publishableKey": callKey]) === STPAPIClient.shared)
    }

    func test_client_forADifferentClient_carriesTheCallKeyAccountAndSharedAppInfo() {
        let apiClient = CallAPIClients.client(for: ["publishableKey": callKey, "stripeAccountId": "acct_callapi_one"])

        XCTAssertFalse(apiClient === STPAPIClient.shared)
        XCTAssertEqual(apiClient.publishableKey, callKey)
        XCTAssertEqual(apiClient.stripeAccount, "acct_callapi_one")
        XCTAssertEqual(apiClient.appInfo?.name, "callapi-tests")
        XCTAssertEqual(apiClient.appInfo?.version, "9.9.9")
        XCTAssertEqual(STPAPIClient.shared.publishableKey, processKey)
        XCTAssertNil(STPAPIClient.shared.stripeAccount)
    }

    func test_client_isCachedPerKeyAndAccount() {
        let first = CallAPIClients.client(for: ["publishableKey": callKey, "stripeAccountId": "acct_callapi_cache"])
        let again = CallAPIClients.client(for: ["publishableKey": callKey, "stripeAccountId": "acct_callapi_cache"])
        let otherAccount = CallAPIClients.client(for: ["publishableKey": callKey, "stripeAccountId": "acct_callapi_other"])
        let accountOnly = CallAPIClients.client(for: ["publishableKey": processKey, "stripeAccountId": "acct_callapi_cache"])

        XCTAssertTrue(first === again)
        XCTAssertFalse(first === otherAccount)
        XCTAssertFalse(first === accountOnly)
        XCTAssertEqual(accountOnly.publishableKey, processKey)
        XCTAssertEqual(accountOnly.stripeAccount, "acct_callapi_cache")
    }

    func test_createPaymentMethod_usesTheClientItPasses() {
        let params: NSDictionary = ["paymentMethodType": "Card", "paymentMethodData": ["token": "tok_visa"]]
        let call = callArgs("acct_callapi_pm")

        let differing = requests { sdk, resolve in
            sdk.createPaymentMethod(params: params, options: [:], client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(differing.map(\.host), ["call-acct_callapi_pm.test"])
        XCTAssertEqual(differing.first?.authorization, "Bearer \(callKey)")
        XCTAssertEqual(differing.first?.account, "acct_callapi_pm")

        let processArgs: NSDictionary = ["publishableKey": processKey]
        RecordingAPI.stub(CallAPIClients.client(for: processArgs), host: "call-process.test")
        let equal = requests { sdk, resolve in
            sdk.createPaymentMethod(params: params, options: [:], client: processArgs, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(equal.map(\.host), ["call-process.test"])
        XCTAssertEqual(equal.first?.authorization, "Bearer \(processKey)")

        let absent = requests { sdk, resolve in
            sdk.createPaymentMethod(params: params, options: [:], client: nil, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(absent.map(\.host), ["shared.test"])
    }

    func test_createToken_usesTheCallClientForEveryType() {
        let call = callArgs("acct_callapi_token")
        let bankAccount: NSDictionary = [
            "type": "BankAccount", "accountNumber": "000123456789", "routingNumber": "110000000",
            "country": "US", "currency": "usd",
        ]
        let pii: NSDictionary = ["type": "Pii", "personalId": "000000000"]

        for params in [bankAccount, pii] {
            let sent = requests { sdk, resolve in
                sdk.createToken(params: params, client: call, resolver: resolve, rejecter: { _, _, _ in })
            }
            XCTAssertEqual(sent.map(\.host), ["call-acct_callapi_token.test"], "\(params["type"]!)")
            XCTAssertEqual(sent.first?.path, "/tokens")
        }

        let cardField = CardFieldView(frame: .zero)
        let cardParams = STPPaymentMethodCardParams()
        cardParams.number = "4242424242424242"
        cardParams.expMonth = NSNumber(value: 12)
        cardParams.expYear = NSNumber(value: 2030)
        cardParams.cvc = "123"
        cardField.cardParams = STPPaymentMethodParams(card: cardParams, billingDetails: nil, metadata: nil)
        let cardToken = RecordingAPI.requests { done in
            let sdk = StripeSdkImpl()
            sdk.cardFieldView = cardField
            sdk.createToken(params: ["type": "Card"], client: call, resolver: { _ in done() }, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(cardToken.map(\.host), ["call-acct_callapi_token.test"])
        XCTAssertEqual(cardToken.first?.path, "/tokens")

        let card = requests { sdk, resolve in
            sdk.createTokenForCVCUpdate(cvc: "123", client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(card.map(\.host), ["call-acct_callapi_token.test"])
    }

    func test_createToken_withoutAClient_usesTheSharedClient() {
        let sent = requests { sdk, resolve in
            sdk.createToken(params: ["type": "Pii", "personalId": "000000000"], client: nil, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(sent.map(\.host), ["shared.test"])
    }

    func test_retrieveAndVerify_useTheCallClient() {
        let call = callArgs("acct_callapi_retrieve")
        let host = "call-acct_callapi_retrieve.test"

        let paymentIntent = requests { sdk, resolve in
            sdk.retrievePaymentIntent(clientSecret: "pi_callapi_secret_abc", client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(paymentIntent.map(\.host), [host])
        XCTAssertEqual(paymentIntent.first?.path, "/payment_intents/pi_callapi")

        let setupIntent = requests { sdk, resolve in
            sdk.retrieveSetupIntent(clientSecret: "seti_callapi_secret_abc", client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(setupIntent.map(\.host), [host])

        let amounts = requests { sdk, resolve in
            sdk.verifyMicrodeposits(
                isPaymentIntent: true,
                clientSecret: "pi_callapi_secret_abc",
                params: ["amounts": [32, 45]],
                client: call,
                resolver: resolve,
                rejecter: { _, _, _ in }
            )
        }
        XCTAssertEqual(amounts.map(\.host), [host])

        let descriptor = requests { sdk, resolve in
            sdk.verifyMicrodeposits(
                isPaymentIntent: false,
                clientSecret: "seti_callapi_secret_abc",
                params: ["descriptorCode": "SM11AA"],
                client: call,
                resolver: resolve,
                rejecter: { _, _, _ in }
            )
        }
        XCTAssertEqual(descriptor.map(\.host), [host])
    }

    func test_createPlatformPayPaymentMethod_createsThePaymentMethodOnTheCallClient() throws {
        let sdk = StripeSdkImpl()
        sdk.merchantIdentifier = "merchant.com.stripe.process"
        let params: NSDictionary = [
            "applePay": [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [["paymentType": "Immediate", "label": "Call client", "amount": "1.00"]],
            ],
        ]
        let callClient: NSDictionary = ["publishableKey": callKey, "merchantIdentifier": "merchant.com.stripe.callapi"]
        RecordingAPI.stub(CallAPIClients.client(for: callClient), host: "call-different-applepay.test")
        var opened: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: params,
            usesDeprecatedTokenFlow: false,
            client: callClient,
            resolver: { opened = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotEqual(
            (opened?["error"] as? NSDictionary)?["stripeErrorCode"] as? String,
            "client_mismatch"
        )
        let controller = try XCTUnwrap(sdk.applePaymentAuthorizationController)

        let sent = RecordingAPI.requests(during: { done in
            sdk.createPlatformPayPaymentMethodResolver = { _ in done() }
            sdk.paymentAuthorizationViewController(controller, didAuthorizePayment: PKPayment(), handler: { _ in })
        })
        XCTAssertEqual(sent.map(\.host), ["call-different-applepay.test"])
        XCTAssertEqual(sent.first?.authorization, "Bearer \(callKey)")
        XCTAssertNotEqual(callKey, processKey)
        XCTAssertEqual(sdk.platformPayAPIClient.publishableKey, callKey)

        let clientBefore = sdk.platformPayAPIClient
        var second: Any?
        sdk.createPlatformPayPaymentMethod(params: params, usesDeprecatedTokenFlow: true, client: nil, resolver: { second = $0 }, rejecter: { _, _, _ in })
        XCTAssertTrue(sdk.platformPayAPIClient === clientBefore)
        XCTAssertFalse(clientBefore === STPAPIClient.shared)
        let error = (second as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["message"] as? String, "Apple Pay is already in progress")
    }

    func test_createPlatformPayPaymentMethod_rejectsADifferentClientBeforePresentingWhenConfirming() {
        let sdk = StripeSdkImpl()
        sdk.merchantIdentifier = "merchant.com.stripe.process"
        let params: NSDictionary = [
            "rejectClientMismatch": true,
            "applePay": [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [["paymentType": "Immediate", "label": "Call client", "amount": "1.00"]],
            ],
        ]
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: params,
            usesDeprecatedTokenFlow: false,
            client: ["publishableKey": callKey, "merchantIdentifier": "merchant.com.stripe.callapi"],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(
            (resolved?["error"] as? NSDictionary)?["stripeErrorCode"] as? String,
            "client_mismatch"
        )
        XCTAssertNil(sdk.applePaymentAuthorizationController)
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
    }

    func test_confirmPlatformPay_confirmsOnTheCallClientWheneverItPassesOne() throws {
        let sdk = StripeSdkImpl()
        let (_, request) = ApplePayUtils.createPaymentRequest(
            merchantIdentifier: "merchant.com.stripe.callapi",
            params: [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [["paymentType": "Immediate", "label": "Call client", "amount": "1.00"]],
            ]
        )
        let paymentRequest = try XCTUnwrap(request)
        let call = callArgs("acct_callapi_confirm")

        let differing = try XCTUnwrap(sdk.applePayContext(for: paymentRequest, client: call))
        let equalArgs: NSDictionary = ["publishableKey": processKey]
        let equal = try XCTUnwrap(sdk.applePayContext(for: paymentRequest, client: equalArgs))
        let absent = try XCTUnwrap(sdk.applePayContext(for: paymentRequest, client: nil))

        XCTAssertTrue(differing.apiClient === CallAPIClients.client(for: call))
        XCTAssertTrue(equal.apiClient === CallAPIClients.client(for: equalArgs))
        XCTAssertFalse(equal.apiClient === STPAPIClient.shared)
        XCTAssertTrue(absent.apiClient === STPAPIClient.shared)
    }

    func test_initLinkController_passesTheClientItPasses() {
        let sdk = StripeSdkImpl()
        var used: [STPAPIClient] = []
        sdk.createLinkController = { apiClient, _, _, completion in
            used.append(apiClient)
            completion(.failure(NSError(domain: "callapi", code: 1)))
        }
        sdk.initLinkController([:], client: callArgs("acct_callapi_link"), resolver: { _ in }, rejecter: { _, _, _ in })
        sdk.initLinkController([:], client: ["publishableKey": processKey], resolver: { _ in }, rejecter: { _, _, _ in })
        sdk.initLinkController([:], client: nil, resolver: { _ in }, rejecter: { _, _, _ in })

        XCTAssertEqual(used.count, 3)
        XCTAssertTrue(used[0] === CallAPIClients.client(for: callArgs("acct_callapi_link")))
        XCTAssertTrue(used[1] === CallAPIClients.client(for: ["publishableKey": processKey]))
        XCTAssertFalse(used[1] === STPAPIClient.shared)
        XCTAssertTrue(used[2] === STPAPIClient.shared)
    }

    @MainActor
    func test_initLinkController_aReplacedCompletionDoesNotPublish() {
        let sdk = StripeSdkImpl()
        let controllerA = StoredLinkController()
        let controllerB = StoredLinkController()
        var completions: [(Result<LinkControllerBridging, Error>) -> Void] = []
        sdk.createLinkController = { _, _, _, completion in
            completions.append(completion)
        }
        var resolvedA: NSDictionary?
        var resolvedB: NSDictionary?
        sdk.initLinkController(
            ["email": "a@example.com", "phoneNumber": "+15551111"],
            client: nil,
            resolver: { resolvedA = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        sdk.initLinkController(
            ["email": "b@example.com", "phoneNumber": "+15552222"],
            client: nil,
            resolver: { resolvedB = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        completions[1](.success(controllerB))
        completions[0](.success(controllerA))

        XCTAssertTrue(sdk.linkController === controllerB)
        XCTAssertEqual(sdk.linkControllerEmail, "b@example.com")
        XCTAssertEqual(sdk.linkControllerPhone, "+15552222")
        XCTAssertNil(resolvedB?["error"])
        XCTAssertEqual(
            (resolvedA?["error"] as? NSDictionary)?["code"] as? String,
            "Failed"
        )
        XCTAssertEqual(
            (resolvedA?["error"] as? NSDictionary)?["message"] as? String,
            "This Link controller was replaced before initialization finished."
        )
    }

    @MainActor
    func test_initLinkController_aFailedInitLeavesTheCurrentController() {
        let sdk = StripeSdkImpl()
        let current = StoredLinkController()
        sdk.createLinkController = { _, _, _, completion in
            completion(.success(current))
        }
        sdk.initLinkController(
            ["email": "current@example.com", "phoneNumber": "+15553333"],
            client: nil,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        var resolved: NSDictionary?
        sdk.createLinkController = { _, _, _, completion in
            completion(.failure(NSError(domain: "link", code: 1, userInfo: [NSLocalizedDescriptionKey: "link failed"])))
        }
        sdk.initLinkController(
            ["email": "next@example.com", "phoneNumber": "+15554444"],
            client: nil,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        XCTAssertTrue(sdk.linkController === current)
        XCTAssertEqual(sdk.linkControllerEmail, "current@example.com")
        XCTAssertEqual(sdk.linkControllerPhone, "+15553333")
        XCTAssertEqual((resolved?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((resolved?["error"] as? NSDictionary)?["message"] as? String, "link failed")
    }

    func test_initLinkController_createsTheControllerOnTheCallClient() {
        let call = callArgs("acct_callapi_linkcreate")
        let sent = requests { sdk, resolve in
            sdk.initLinkController([:], client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertFalse(sent.isEmpty)
        XCTAssertEqual(Set(sent.map(\.host)), ["call-acct_callapi_linkcreate.test"])
    }

    #if canImport(StripeCryptoOnramp)
    func test_configureOnramp_createsTheCoordinatorOnTheCallClient() {
        let call = callArgs("acct_callapi_onramp")
        let sent = requests { sdk, resolve in
            sdk.configureOnramp(config: ["merchantDisplayName": "Call client"], client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertFalse(sent.isEmpty)
        XCTAssertEqual(Set(sent.map(\.host)), ["call-acct_callapi_onramp.test"])
    }
    #endif

    func test_completedPaymentSheetLeavesTheReplacementSession() {
        let sdk = StripeSdkImpl()
        var configuration = PaymentSheet.Configuration()
        configuration.merchantDisplayName = "First"
        let firstSheet = PaymentSheet(paymentIntentClientSecret: "pi_first_secret_completion", configuration: configuration)
        configuration.merchantDisplayName = "Second"
        let secondSheet = PaymentSheet(paymentIntentClientSecret: "pi_second_secret_completion", configuration: configuration)

        let first = PaymentSheetSession(generation: 1)
        first.sheet = firstSheet
        let second = PaymentSheetSession(generation: 2)
        second.sheet = secondSheet
        sdk.paymentSheetSession = second
        sdk.paymentSheet = secondSheet
        sdk.paymentSheetGeneration = 2

        sdk.clearCompletedPaymentSheet(first, flowController: true)
        XCTAssertNil(first.flowController)
        XCTAssertTrue(sdk.paymentSheet === secondSheet)
        XCTAssertNil(sdk.paymentSheetFlowController)

        sdk.clearCompletedPaymentSheet(first, flowController: false)
        XCTAssertNil(first.sheet)
        XCTAssertNil(first.flowController)
        XCTAssertTrue(sdk.paymentSheet === secondSheet)
        XCTAssertTrue(sdk.paymentSheetSession === second)
        XCTAssertTrue(second.sheet === secondSheet)

        sdk.clearCompletedPaymentSheet(second, flowController: true)
        XCTAssertTrue(sdk.paymentSheet === secondSheet)
        XCTAssertNil(sdk.paymentSheetFlowController)

        sdk.clearCompletedPaymentSheet(second, flowController: false)
        XCTAssertNil(second.sheet)
        XCTAssertNil(sdk.paymentSheet)
        XCTAssertTrue(sdk.paymentSheetSession === second)
    }

    /// A differing call client whose requests the stub records under `call-<account>.test`.
    private func callArgs(_ account: String) -> NSDictionary {
        let args: NSDictionary = ["publishableKey": callKey, "stripeAccountId": account]
        RecordingAPI.stub(CallAPIClients.client(for: args), host: "call-\(account).test")
        return args
    }

    private func requests(_ call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock) -> Void) -> [RecordingAPI.Request] {
        let sdk = StripeSdkImpl()
        return RecordingAPI.requests { done in call(sdk) { _ in done() } }
    }
}

@MainActor
private final class StoredLinkController: LinkControllerBridging {
    var paymentMethodPreview: LinkController.PaymentMethodPreview? { nil }

    func present(
        email: String,
        phoneNumber: String?,
        from presentingViewController: UIViewController,
        completion: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    ) {}

    func confirmSetupIntent(
        clientSecret: String,
        from presentingViewController: UIViewController,
        completion: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    ) {}
}

/// Process client and `STPAPIClient.shared` state the tests change, restored in tearDown.
struct ProcessAPIClientState {
    private let process = StripeClientHolder.process
    private let defaultPublishableKey = StripeAPI.defaultPublishableKey
    private let appInfo = STPAPIClient.shared.appInfo
    private let apiURL = STPAPIClient.shared.apiURL
    private let urlSession = STPAPIClient.shared.urlSession

    func restore() {
        StripeClientHolder.installProcess(process)
        let shared = STPAPIClient.shared
        shared.appInfo = appInfo
        shared.apiURL = apiURL
        shared.urlSession = urlSession
        StripeAPI.defaultPublishableKey = defaultPublishableKey
    }
}

/// Points API clients at hosts that never leave the process and records what each request was
/// sent with. A request gets the body `answer` set for its path, or a 400 invalid_request_error.
final class RecordingAPI: URLProtocol {
    struct Request: Equatable {
        let host: String
        let path: String
        let authorization: String?
        let account: String?
    }

    private static let lock = NSLock()
    private static var recorded: [Request] = []
    private static var answers: [String: [String: Any]] = [:]

    static func stub(_ client: STPAPIClient, host: String) {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [RecordingAPI.self]
        client.apiURL = URL(string: "https://\(host)")!
        client.urlSession = URLSession(configuration: configuration)
    }

    static func reset() {
        lock.withLock {
            recorded = []
            answers = [:]
        }
    }

    /// Answers requests for `path` with a 200 and `body` until `reset()`.
    static func answer(_ path: String, with body: [String: Any]) {
        lock.withLock { answers[path] = body }
    }

    /// Runs `call`, waits until it calls `done`, and returns the requests it sent.
    static func requests(during call: (@escaping () -> Void) -> Void, timeout: TimeInterval = 10) -> [Request] {
        lock.withLock { recorded = [] }
        var finished = false
        call { finished = true }
        let deadline = Date().addingTimeInterval(timeout)
        while !finished && Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
        return lock.withLock { recorded }
    }

    override static func canInit(with request: URLRequest) -> Bool { true }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let url = request.url!
        let answer = Self.lock.withLock {
            Self.recorded.append(Request(
                host: url.host ?? "",
                path: url.path,
                authorization: request.value(forHTTPHeaderField: "Authorization"),
                account: request.value(forHTTPHeaderField: "Stripe-Account")
            ))
            return Self.answers[url.path]
        }
        let body = answer ?? ["error": ["type": "invalid_request_error", "message": "Call client stub"]]
        let response = HTTPURLResponse(url: url, statusCode: answer == nil ? 400 : 200, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: try! JSONSerialization.data(withJSONObject: body))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}
