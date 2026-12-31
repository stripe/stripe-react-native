import React
@_spi(STP) @_spi(ReactNativeSDK) import StripeCore
@_spi(STP) import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

private func installProcess(publishableKey: String, stripeAccountId: String?) {
    _ = StripeClientHolder.installProcess(
        .init(publishableKey: publishableKey, stripeAccountId: stripeAccountId),
        urlScheme: nil,
        merchantIdentifier: nil
    )
}

final class CallAPIClientsTests: XCTestCase {
    private let processKey = "pk_test_callapi_process"
    private let callKey = "pk_test_callapi_call"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        installProcess(publishableKey: processKey, stripeAccountId: nil)
        STPAPIClient.shared.appInfo = STPAppInfo(name: "callapi-tests", partnerId: nil, version: "9.9.9", url: nil)
        RecordingAPI.stub(STPAPIClient.shared, host: "shared.test")
    }

    override func tearDown() {
        saved.restore()
        RecordingAPI.reset()
        super.tearDown()
    }

    func test_client_forArgsEqualToTheInstalledClient_isDedicatedAndKeepsItsKeyAfterAnotherInstall() {
        let equal = CallAPIClients.client(publishableKey: processKey, stripeAccountId: nil)

        XCTAssertFalse(equal === STPAPIClient.shared)
        XCTAssertTrue(CallAPIClients.client(publishableKey: processKey, stripeAccountId: "") === equal)
        XCTAssertEqual(equal.publishableKey, processKey)
        XCTAssertNil(equal.stripeAccount)

        installProcess(publishableKey: callKey, stripeAccountId: "acct_callapi_later")

        XCTAssertEqual(equal.publishableKey, processKey)
        XCTAssertNil(equal.stripeAccount)
    }

    func test_client_isNotSharedWhenNoClientIsInstalled() {
        StripeClientHolder.clear()
        let call = CallAPIClients.client(publishableKey: callKey, stripeAccountId: nil)
        XCTAssertFalse(call === STPAPIClient.shared)
        XCTAssertEqual(call.publishableKey, callKey)
        installProcess(publishableKey: "", stripeAccountId: nil)
        XCTAssertFalse(CallAPIClients.client(publishableKey: callKey, stripeAccountId: nil) === STPAPIClient.shared)
    }

    func test_client_forADifferentClient_carriesTheCallKeyAccountAndSharedAppInfo() {
        let apiClient = CallAPIClients.client(publishableKey: callKey, stripeAccountId: "acct_callapi_one")

        XCTAssertFalse(apiClient === STPAPIClient.shared)
        XCTAssertEqual(apiClient.publishableKey, callKey)
        XCTAssertEqual(apiClient.stripeAccount, "acct_callapi_one")
        XCTAssertEqual(apiClient.appInfo?.name, "callapi-tests")
        XCTAssertEqual(apiClient.appInfo?.version, "9.9.9")
        XCTAssertEqual(STPAPIClient.shared.publishableKey, processKey)
        XCTAssertNil(STPAPIClient.shared.stripeAccount)
    }

    func test_client_refreshesAppInfoOnACacheHit() {
        let first = CallAPIClients.client(publishableKey: callKey, stripeAccountId: "acct_callapi_appinfo")
        XCTAssertEqual(first.appInfo?.name, "callapi-tests")

        STPAPIClient.shared.appInfo = STPAppInfo(name: "callapi-later", partnerId: nil, version: "8.8.8", url: nil)
        let again = CallAPIClients.client(publishableKey: callKey, stripeAccountId: "acct_callapi_appinfo")

        XCTAssertTrue(again === first)
        XCTAssertEqual(again.appInfo?.name, "callapi-later")
        XCTAssertEqual(again.appInfo?.version, "8.8.8")
    }

    func test_client_isCachedPerKeyAndAccount() {
        let first = CallAPIClients.client(publishableKey: callKey, stripeAccountId: "acct_callapi_cache")
        let again = CallAPIClients.client(publishableKey: callKey, stripeAccountId: "acct_callapi_cache")
        let otherAccount = CallAPIClients.client(publishableKey: callKey, stripeAccountId: "acct_callapi_other")
        let accountOnly = CallAPIClients.client(publishableKey: processKey, stripeAccountId: "acct_callapi_cache")

        XCTAssertTrue(first === again)
        XCTAssertFalse(first === otherAccount)
        XCTAssertFalse(first === accountOnly)
        XCTAssertEqual(accountOnly.publishableKey, processKey)
        XCTAssertEqual(accountOnly.stripeAccount, "acct_callapi_cache")
    }

    func test_passedClientWithEmptyOrMissingKey_resolvesFailedAndDoesNotUseShared() {
        let empty = requests { sdk, resolve in
            sdk.retrievePaymentIntent(
                clientSecret: "pi_callapi_secret_abc",
                client: ["publishableKey": ""],
                resolver: resolve,
                rejecter: { _, _, _ in }
            )
        }
        XCTAssertTrue(empty.isEmpty)

        var emptyResult: NSDictionary?
        StripeSdkImpl().retrievePaymentIntent(
            clientSecret: "pi_callapi_secret_abc",
            client: ["publishableKey": ""],
            resolver: { emptyResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((emptyResult?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((emptyResult?["error"] as? NSDictionary)?["message"] as? String, "You must provide publishableKey")

        var missingResult: NSDictionary?
        StripeSdkImpl().createTokenForCVCUpdate(
            cvc: "123",
            client: ["stripeAccountId": "acct_callapi_missing"],
            resolver: { missingResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((missingResult?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((missingResult?["error"] as? NSDictionary)?["message"] as? String, "You must provide publishableKey")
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

        let processClient = CallAPIClients.client(publishableKey: processKey, stripeAccountId: nil)
        RecordingAPI.stub(processClient, host: "call-process.test")
        let equal = requests { sdk, resolve in
            sdk.createPaymentMethod(
                params: params,
                options: [:],
                client: ["publishableKey": processKey],
                resolver: resolve,
                rejecter: { _, _, _ in }
            )
        }
        XCTAssertEqual(equal.map(\.host), ["call-process.test"])
        XCTAssertEqual(equal.first?.authorization, "Bearer \(processKey)")
        XCTAssertNil(equal.first?.account)

        let absent = requests { sdk, resolve in
            sdk.createPaymentMethod(params: params, options: [:], client: nil, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(absent.map(\.host), ["shared.test"])
        XCTAssertEqual(absent.first?.authorization, "Bearer \(processKey)")
    }

    func test_createTokenForCVCUpdate_usesTheCallClient() {
        let call = callArgs("acct_callapi_cvc")
        let sent = requests { sdk, resolve in
            sdk.createTokenForCVCUpdate(cvc: "123", client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(sent.map(\.host), ["call-acct_callapi_cvc.test"])
        XCTAssertEqual(sent.first?.authorization, "Bearer \(callKey)")
        XCTAssertEqual(sent.first?.account, "acct_callapi_cvc")
        XCTAssertEqual(sent.first?.path, "/tokens")

        let absent = requests { sdk, resolve in
            sdk.createTokenForCVCUpdate(cvc: "123", client: nil, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(absent.map(\.host), ["shared.test"])
        XCTAssertEqual(absent.first?.authorization, "Bearer \(processKey)")
    }

    func test_retrieve_usesTheCallClient() {
        let call = callArgs("acct_callapi_retrieve")
        let host = "call-acct_callapi_retrieve.test"

        let paymentIntent = requests { sdk, resolve in
            sdk.retrievePaymentIntent(clientSecret: "pi_callapi_secret_abc", client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(paymentIntent.map(\.host), [host])
        XCTAssertEqual(paymentIntent.first?.authorization, "Bearer \(callKey)")
        XCTAssertEqual(paymentIntent.first?.account, "acct_callapi_retrieve")
        XCTAssertEqual(paymentIntent.first?.path, "/payment_intents/pi_callapi")

        let setupIntent = requests { sdk, resolve in
            sdk.retrieveSetupIntent(clientSecret: "seti_callapi_secret_abc", client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(setupIntent.map(\.host), [host])
        XCTAssertEqual(setupIntent.first?.authorization, "Bearer \(callKey)")
        XCTAssertEqual(setupIntent.first?.account, "acct_callapi_retrieve")

        let absentPayment = requests { sdk, resolve in
            sdk.retrievePaymentIntent(clientSecret: "pi_callapi_secret_abc", client: nil, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(absentPayment.map(\.host), ["shared.test"])
        XCTAssertEqual(absentPayment.first?.authorization, "Bearer \(processKey)")

        let absentSetup = requests { sdk, resolve in
            sdk.retrieveSetupIntent(clientSecret: "seti_callapi_secret_abc", client: nil, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(absentSetup.map(\.host), ["shared.test"])
        XCTAssertEqual(absentSetup.first?.authorization, "Bearer \(processKey)")
    }

    func test_callWithAClient_worksWhenNothingIsInstalled() {
        StripeClientHolder.clear()
        XCTAssertNil(StripeClientHolder.process)

        let call = callArgs("acct_callapi_uninstalled")
        let sent = requests { sdk, resolve in
            sdk.retrievePaymentIntent(clientSecret: "pi_callapi_secret_abc", client: call, resolver: resolve, rejecter: { _, _, _ in })
        }
        XCTAssertEqual(sent.map(\.host), ["call-acct_callapi_uninstalled.test"])
        XCTAssertEqual(sent.first?.authorization, "Bearer \(callKey)")
        XCTAssertEqual(sent.first?.account, "acct_callapi_uninstalled")

        var missing: NSDictionary?
        StripeSdkImpl().retrievePaymentIntent(
            clientSecret: "pi_callapi_secret_abc",
            client: nil,
            resolver: { missing = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((missing?["error"] as? NSDictionary)?["code"] as? String, "Failed")
    }

    /// A differing call client whose requests the stub records under `call-<account>.test`.
    private func callArgs(_ account: String) -> NSDictionary {
        let args: NSDictionary = ["publishableKey": callKey, "stripeAccountId": account]
        RecordingAPI.stub(
            CallAPIClients.client(publishableKey: callKey, stripeAccountId: account),
            host: "call-\(account).test"
        )
        return args
    }

    private func requests(_ call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock) -> Void) -> [RecordingAPI.Request] {
        let sdk = StripeSdkImpl()
        return RecordingAPI.requests { done in call(sdk) { _ in done() } }
    }
}

/// Process client and `STPAPIClient.shared` state the tests change, restored in tearDown.
struct ProcessAPIClientState {
    private let process = StripeClientHolder.process
    private let defaultPublishableKey = StripeAPI.defaultPublishableKey
    private let appInfo = STPAPIClient.shared.appInfo
    private let apiURL = STPAPIClient.shared.apiURL
    private let urlSession = STPAPIClient.shared.urlSession

    func restore() {
        if let process {
            _ = StripeClientHolder.installProcess(
                process,
                urlScheme: nil,
                merchantIdentifier: nil
            )
        } else {
            StripeClientHolder.clear()
        }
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
