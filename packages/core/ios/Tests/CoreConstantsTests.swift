import React
@_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) @_spi(STP) import StripeCore
import StripePayments
import StripeReactNativeCore
import XCTest

private final class StripeURLCallbackSpy: NSObject, STPURLCallbackListener {
    var handled = false

    func handleURLCallback(_ url: URL) -> Bool {
        handled = true
        return true
    }
}

/// Answers Stripe API and telemetry requests in-process so Radar tests never
/// leave the simulator. `STPAPIClient.shared` is the client production Radar uses.
private final class RadarAPIStubURLProtocol: URLProtocol {
    final class State: @unchecked Sendable {
        private let lock = NSLock()
        private var radarStatus = 200
        private var radarBody: [String: Any] = [:]
        private var recorded: [URLRequest] = []

        var requests: [URLRequest] { lock.withLock { recorded } }

        func reset(radarStatus: Int, radarBody: [String: Any]) {
            lock.withLock {
                self.radarStatus = radarStatus
                self.radarBody = radarBody
                recorded = []
            }
        }

        func record(_ request: URLRequest) -> (Int, [String: Any]) {
            lock.withLock {
                recorded.append(request)
                let path = request.url?.path ?? ""
                let host = request.url?.host ?? ""
                if path.contains("radar/session") {
                    return (radarStatus, radarBody)
                }
                if host.contains("m.stripe.com") {
                    return (200, ["muid": "muid_cov2", "guid": "guid_cov2", "sid": "sid_cov2"])
                }
                return (599, ["error": ["type": "invalid_request_error", "message": "unexpected stub URL \(path)"]])
            }
        }
    }

    static let state = State()

    override static func canInit(with request: URLRequest) -> Bool { true }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let request = request
        let client = client
        DispatchQueue.global(qos: .userInitiated).async {
            let (status, body) = Self.state.record(request)
            guard let url = request.url,
                  let response = HTTPURLResponse(
                    url: url,
                    statusCode: status,
                    httpVersion: nil,
                    headerFields: ["Content-Type": "application/json"]
                  )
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

final class CoreConstantsTests: XCTestCase {
    private var savedPublishableKey: String?
    private var savedStripeAccount: String?
    private var savedAppInfo: STPAppInfo?
    private var savedIsNewArchitecture: Bool?
    private var savedReactNativeVersion: String?
    private var savedFraudSignals: Bool?
    private var savedTimeout: Int?
    private var savedUiCustomization: STPThreeDSUICustomization?

    override func setUp() {
        super.setUp()
        savedPublishableKey = STPAPIClient.shared.publishableKey
        savedStripeAccount = STPAPIClient.shared.stripeAccount
        savedAppInfo = STPAPIClient.shared.appInfo
        savedIsNewArchitecture = ReactNativeAnalytics.isNewArchitecture
        savedReactNativeVersion = ReactNativeAnalytics.reactNativeVersion
        savedFraudSignals = StripeAPI.advancedFraudSignalsEnabled
        let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
        savedTimeout = settings.authenticationTimeout
        savedUiCustomization = settings.uiCustomization
    }

    override func tearDown() {
        StripeClientHolder.clear()
        STPAPIClient.shared.publishableKey = savedPublishableKey
        STPAPIClient.shared.stripeAccount = savedStripeAccount
        STPAPIClient.shared.appInfo = savedAppInfo
        ReactNativeAnalytics.isNewArchitecture = savedIsNewArchitecture
        ReactNativeAnalytics.reactNativeVersion = savedReactNativeVersion
        if let savedFraudSignals {
            StripeAPI.advancedFraudSignalsEnabled = savedFraudSignals
        }
        let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
        if let savedTimeout {
            settings.authenticationTimeout = savedTimeout
        }
        if let savedUiCustomization {
            settings.uiCustomization = savedUiCustomization
        }
        super.tearDown()
    }

    func test_getConstants_exposesApiVersionsAndSystemInfo() {
        let constants = StripeSdkModule.shared.getConstants()
        let api = constants["API_VERSIONS"] as? [AnyHashable: Any]
        let system = constants["SYSTEM_INFO"] as? [AnyHashable: Any]
        XCTAssertEqual(api?["CORE"] as? String, STPAPIClient.apiVersion)
        XCTAssertEqual(api?["ISSUING"] as? String, STPAPIClient.apiVersion)
        XCTAssertEqual(api?["ISSUING"] as? String, api?["CORE"] as? String)
        XCTAssertEqual(system?["sdkVersion"] as? String, StripeAPIConfiguration.STPSDKVersion)
        XCTAssertEqual(system?["isNewArchitecture"] as? Bool, true)
        let version = RCTGetReactNativeVersion()
        let expected =
            "\(version?["major"] ?? 0).\(version?["minor"] ?? 0).\(version?["patch"] ?? 0)"
        XCTAssertEqual(system?["reactNativeVersion"] as? String, expected)
        XCTAssertFalse(expected.isEmpty)
    }

    func test_configure_appliesThreeDSecureParams() {
        let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
        let previousTimeout = settings.authenticationTimeout
        let previousHeader = settings.uiCustomization.navigationBarCustomization.headerText
        defer {
            settings.authenticationTimeout = previousTimeout
            settings.uiCustomization.navigationBarCustomization.headerText = previousHeader
        }

        let expectation = expectation(description: "configure 3ds")
        var resolved: Any?
        StripeSdkModule.shared.configure(
            params: [
                "threeDSecureParams": [
                    "timeout": 9,
                    "navigationBar": ["headerText": "core-3ds"],
                ],
            ],
            resolver: { value in
                resolved = value
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("configure rejected")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertTrue(resolved is NSNull)
        XCTAssertEqual(settings.authenticationTimeout, 9)
        XCTAssertEqual(
            settings.uiCustomization.navigationBarCustomization.headerText,
            "core-3ds"
        )
    }

    func test_configure_appliesUiCustomizationWhenTimeoutIsAbsent() {
        let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
        let previousTimeout = settings.authenticationTimeout
        let previousHeader = settings.uiCustomization.navigationBarCustomization.headerText
        defer {
            settings.authenticationTimeout = previousTimeout
            settings.uiCustomization.navigationBarCustomization.headerText = previousHeader
        }

        let expectation = expectation(description: "configure 3ds without timeout")
        StripeSdkModule.shared.configure(
            params: [
                "threeDSecureParams": [
                    "navigationBar": ["headerText": "core-3ds-no-timeout"],
                ],
            ],
            resolver: { _ in expectation.fulfill() },
            rejecter: { _, _, _ in
                XCTFail("configure rejected")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertEqual(settings.authenticationTimeout, previousTimeout)
        XCTAssertEqual(
            settings.uiCustomization.navigationBarCustomization.headerText,
            "core-3ds-no-timeout"
        )
    }

    func test_handleURLCallback_resolvesBool() {
        let expectation = expectation(description: "handleURLCallback")
        var handled: Bool?
        StripeSdkModule.shared.handleURLCallback(
            url: "not-a-url",
            resolver: { value in
                handled = value as? Bool
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("unexpected reject")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertEqual(handled, false)
    }

    func test_handleURLCallback_asksStripeAPIForParseableURL() {
        let spy = StripeURLCallbackSpy()
        let url = URL(string: "myapp://safepay")!
        STPURLCallbackHandler.shared().register(spy, for: url)
        defer { STPURLCallbackHandler.shared().unregisterListener(spy) }

        let expectation = expectation(description: "handleURLCallback parseable")
        var handled: Bool?
        StripeSdkModule.shared.handleURLCallback(
            url: url.absoluteString,
            resolver: { value in
                handled = value as? Bool
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("unexpected reject")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertTrue(spy.handled)
        XCTAssertEqual(handled, true)
    }

    func test_createRadarSession_resolvesMissingInitWhenHolderIsEmpty() {
        StripeClientHolder.clear()
        let expectation = expectation(description: "missing radar client")
        var message: String?
        StripeSdkModule.shared.createRadarSession(
            client: nil,
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                message = error?["message"] as? String
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("missing init resolves; it does not reject")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertTrue(message?.contains("not been initialized") == true)
    }

    func test_createRadarSession_passedKeyStillRequiresProcessClientWhenHolderIsEmpty() {
        StripeClientHolder.clear()
        STPAPIClient.shared.publishableKey = "pk_test_stale_shared"
        let expectation = expectation(description: "radar passed key still needs process client")
        StripeSdkModule.shared.createRadarSession(
            client: [
                "publishableKey": "pk_test_passed",
                "stripeAccountId": "acct_passed",
            ],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertTrue((error?["message"] as? String)?.contains("not been initialized") == true)
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("createRadarSession resolves a Failed map")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertNil(StripeClientHolder.process)
    }

    func test_createRadarSession_usesPassedClientWhenItDiffersFromProcess() {
        withRecordedRadarClient(
            processKey: "pk_test_radar_process",
            processAccount: "acct_radar_process"
        ) { recorded in
            let expectation = expectation(description: "radar uses passed client")
            StripeSdkModule.shared.createRadarSession(
                client: [
                    "publishableKey": "pk_test_radar_call",
                    "stripeAccountId": "acct_radar_call",
                ],
                resolver: { _ in expectation.fulfill() },
                rejecter: { _, _, _ in
                    XCTFail("Radar call-client resolves; it does not reject")
                    expectation.fulfill()
                }
            )
            wait(for: [expectation], timeout: 2)
            let used = recorded()
            XCTAssertEqual(used?.publishableKey, "pk_test_radar_call")
            XCTAssertEqual(used?.stripeAccount, "acct_radar_call")
            XCTAssertFalse(used === STPAPIClient.shared)
            XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_test_radar_process")
            XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_test_radar_process")
        }
    }

    func test_createRadarSession_usesSharedWhenPassedClientMatchesProcess() {
        withRecordedRadarClient(
            processKey: "pk_test_radar_process",
            processAccount: "acct_radar_process"
        ) { recorded in
            let expectation = expectation(description: "radar uses process client")
            StripeSdkModule.shared.createRadarSession(
                client: [
                    "publishableKey": "pk_test_radar_process",
                    "stripeAccountId": "acct_radar_process",
                ],
                resolver: { _ in expectation.fulfill() },
                rejecter: { _, _, _ in
                    XCTFail("Radar process-client resolves; it does not reject")
                    expectation.fulfill()
                }
            )
            wait(for: [expectation], timeout: 2)
            XCTAssertTrue(recorded() === STPAPIClient.shared)
            XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_radar_process")
        }
    }

    func test_createRadarSession_usesPassedAccountWhenKeyMatchesProcess() {
        let savedLiveMode = STPAPIClient.shared.userKeyLiveMode
        STPAPIClient.shared.userKeyLiveMode = false
        defer { STPAPIClient.shared.userKeyLiveMode = savedLiveMode }
        withRecordedRadarClient(
            processKey: "pk_test_radar_process",
            processAccount: "acct_radar_process"
        ) { recorded in
            let expectation = expectation(description: "radar uses passed account")
            StripeSdkModule.shared.createRadarSession(
                client: [
                    "publishableKey": "pk_test_radar_process",
                    "stripeAccountId": "acct_radar_call",
                ],
                resolver: { _ in expectation.fulfill() },
                rejecter: { _, _, _ in
                    XCTFail("Radar call-account resolves; it does not reject")
                    expectation.fulfill()
                }
            )
            wait(for: [expectation], timeout: 2)
            let used = recorded()
            XCTAssertEqual(used?.publishableKey, "pk_test_radar_process")
            XCTAssertEqual(used?.stripeAccount, "acct_radar_call")
            XCTAssertFalse(used === STPAPIClient.shared)
            XCTAssertEqual(STPAPIClient.shared.stripeAccount, "acct_radar_process")
            XCTAssertEqual(used?.userKeyLiveMode, false)
        }
    }

    func test_createRadarSession_blankAccountMatchesProcessClientWithNoAccount() {
        withRecordedRadarClient(
            processKey: "pk_test_radar_process",
            processAccount: nil
        ) { recorded in
            let expectation = expectation(description: "radar blank account uses process client")
            StripeSdkModule.shared.createRadarSession(
                client: [
                    "publishableKey": "pk_test_radar_process",
                    "stripeAccountId": "   ",
                ],
                resolver: { _ in expectation.fulfill() },
                rejecter: { _, _, _ in
                    XCTFail("Radar blank account resolves; it does not reject")
                    expectation.fulfill()
                }
            )
            wait(for: [expectation], timeout: 2)
            XCTAssertTrue(recorded() === STPAPIClient.shared)
        }
    }

    func test_createRadarSession_resolvesIdFromStubbedSdkSuccess() {
        withStubbedRadarAPI(
            status: 200,
            body: ["id": "rse_cov2_success", "object": "radar.session"]
        ) {
            let expectation = expectation(description: "radar success")
            var resolved: NSDictionary?
            StripeSdkModule.shared.createRadarSession(
                client: nil,
                resolver: { value in
                    resolved = value as? NSDictionary
                    expectation.fulfill()
                },
                rejecter: { _, _, _ in
                    XCTFail("Radar success resolves {id}; it does not reject")
                    expectation.fulfill()
                }
            )
            wait(for: [expectation], timeout: 5)
            XCTAssertEqual(resolved?["id"] as? String, "rse_cov2_success")
            XCTAssertNil(resolved?["error"])
            XCTAssertTrue(
                RadarAPIStubURLProtocol.state.requests.contains {
                    ($0.url?.path ?? "").contains("radar/session")
                }
            )
        }
    }

    func test_createRadarSession_resolvesFailedMapFromStubbedSdkError() {
        withStubbedRadarAPI(
            status: 400,
            body: [
                "error": [
                    "type": "invalid_request_error",
                    "code": "resource_missing",
                    "message": "radar stub failed",
                ],
            ]
        ) {
            let expectation = expectation(description: "radar sdk failure")
            var error: NSDictionary?
            StripeSdkModule.shared.createRadarSession(
                client: nil,
                resolver: { value in
                    error = (value as? NSDictionary)?["error"] as? NSDictionary
                    expectation.fulfill()
                },
                rejecter: { _, _, _ in
                    XCTFail("Radar SDK failure resolves a Failed map; it does not reject")
                    expectation.fulfill()
                }
            )
            wait(for: [expectation], timeout: 5)
            XCTAssertEqual(error?["code"] as? String, "Failed")
            XCTAssertEqual(error?["message"] as? String, "radar stub failed")
            XCTAssertEqual(error?["type"] as? String, "invalid_request_error")
            XCTAssertEqual(error?["stripeErrorCode"] as? String, "resource_missing")
            XCTAssertEqual(error?["nativeErrorCode"] as? String, "com.stripe.lib:50")
            XCTAssertFalse((error?["message"] as? String)?.contains("not been initialized") == true)
            XCTAssertTrue(
                RadarAPIStubURLProtocol.state.requests.contains {
                    ($0.url?.path ?? "").contains("radar/session")
                }
            )
        }
    }

    func test_registeredInitialiseIsProcessClientPath() {
        let module = StripeSdkModule.shared
        XCTAssertTrue(module.responds(to: NSSelectorFromString("initialise:resolver:rejecter:")))
        XCTAssertFalse(
            module.responds(to: NSSelectorFromString("initialise:owner:resolver:rejecter:")),
            "owner-aware initialise:owner: is not part of this module"
        )
        let owner = NSObject()
        StripeSdkModule.bindProcessClientOwner(owner)
        let expectation = expectation(description: "registered initialise installs process client")
        var resolved: Any?
        module.initialise(
            params: [
                "publishableKey": "pk_test_registered_initialise",
                "appInfo": ["name": "core-module"],
            ],
            resolver: { value in
                resolved = value
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("initialise rejected")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertTrue(resolved is NSNull)
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_test_registered_initialise")
    }

    func test_unboundInitialiseDoesNotKeepPreviousOwner() {
        let owner = NSObject()
        StripeSdkModule.bindProcessClientOwner(owner)
        let first = expectation(description: "owned initialise")
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_test_owned_owner",
                "appInfo": ["name": "core-module"],
            ],
            resolver: { _ in first.fulfill() },
            rejecter: { _, _, _ in
                XCTFail("owned initialise rejected")
                first.fulfill()
            }
        )
        wait(for: [first], timeout: 2)
        StripeSdkModule.bindProcessClientOwner(nil)
        let second = expectation(description: "unbound initialise")
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_test_unbound_owner",
                "appInfo": ["name": "core-module"],
            ],
            resolver: { _ in second.fulfill() },
            rejecter: { _, _, _ in
                XCTFail("unbound initialise rejected")
                second.fulfill()
            }
        )
        wait(for: [second], timeout: 2)
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_test_unbound_owner")
        StripeSdkModule.clearProcessClient(ownedBy: owner)
        XCTAssertEqual(
            StripeClientHolder.process?.publishableKey,
            "pk_test_unbound_owner",
            "a later unbound initialise must not stay owned by the previous core runtime"
        )
    }

    func test_initialise_resolvesNullAndInstallsProcessClient() {
        let owner = NSObject()
        StripeSdkModule.bindProcessClientOwner(owner)
        let expectation = expectation(description: "initialise")
        var resolved: Any?
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_test_core_module",
                "stripeAccountId": "   ",
                "appInfo": ["name": "core-module"],
            ],
            resolver: { value in
                resolved = value
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("initialise rejected")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertTrue(resolved is NSNull)
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_test_core_module")
        XCTAssertNil(StripeClientHolder.process?.stripeAccountId)
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_test_core_module")
    }

    func test_initialise_forwardsUrlSchemeAndMerchantIdentifier() {
        let owner = NSObject()
        StripeSdkModule.bindProcessClientOwner(owner)
        let expectation = expectation(description: "initialise urlScheme and merchantIdentifier")
        var resolved: Any?
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_test_core_module",
                "appInfo": ["name": "core-module"],
                "urlScheme": "core-scheme",
                "merchantIdentifier": "merchant.com.stripe.core",
            ],
            resolver: { value in
                resolved = value
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("initialise rejected")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertTrue(resolved is NSNull)
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_test_core_module")
        XCTAssertEqual(StripeClientHolder.urlScheme, "core-scheme")
        XCTAssertEqual(StripeClientHolder.merchantIdentifier, "merchant.com.stripe.core")
    }

    func test_initialise_resolvesFailedWhenPublishableKeyIsMissing() {
        let expectation = expectation(description: "missing key")
        StripeSdkModule.shared.initialise(
            params: ["appInfo": ["name": "core-module"]],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("missing key resolves; it does not reject")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertNil(StripeClientHolder.process)
    }

    func test_initialise_resolvesFailedWhenAppInfoIsMissing() {
        let expectation = expectation(description: "missing appInfo")
        StripeSdkModule.shared.initialise(
            params: ["publishableKey": "pk_test_core_module"],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertEqual(error?["message"] as? String, "publishableKey and appInfo are required.")
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("missing appInfo resolves; it does not reject")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertNil(StripeClientHolder.process)
    }

    func test_initialiseAfterInvalidationDoesNotReportSuccess() {
        let owner = NSObject()
        StripeSdkModule.bindProcessClientOwner(owner)
        StripeSdkModule.clearProcessClient(ownedBy: owner)
        let expectation = expectation(description: "initialise after invalidate")
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": "pk_test_after_invalidate",
                "appInfo": ["name": "core-module"],
            ],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertTrue((error?["message"] as? String)?.contains("not been initialized") == true)
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("refused install resolves; it does not reject")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertNil(StripeClientHolder.process)
    }

    func test_invalidateClearsOwnedInstall() {
        let owner = NSObject()
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_test_owned", stripeAccountId: nil),
                urlScheme: nil,
                merchantIdentifier: nil,
                owner: owner
            )
        )
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, "pk_test_owned")
        StripeSdkModule.clearProcessClient(ownedBy: owner)
        XCTAssertNil(StripeClientHolder.process)
    }

    /// Records the `STPAPIClient` that `createRadarSession` runs on.
    private func withRecordedRadarClient(
        processKey: String,
        processAccount: String?,
        run: (@escaping () -> STPAPIClient?) -> Void
    ) {
        let owner = NSObject()
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: processKey, stripeAccountId: processAccount),
                urlScheme: nil,
                merchantIdentifier: nil,
                owner: owner
            )
        )
        let original = class_getInstanceMethod(
            STPAPIClient.self,
            NSSelectorFromString("createRadarSessionWithCompletion:")
        )
        let replacement = class_getInstanceMethod(
            STPAPIClient.self,
            #selector(STPAPIClient.coreConstants_recordRadarSession(_:))
        )
        XCTAssertNotNil(original)
        XCTAssertNotNil(replacement)
        method_exchangeImplementations(original!, replacement!)
        CoreConstantsRadarRecord.client = nil
        defer {
            method_exchangeImplementations(original!, replacement!)
            CoreConstantsRadarRecord.client = nil
            StripeClientHolder.clear()
        }
        run { CoreConstantsRadarRecord.client }
    }

    /// Installs a process client and stubs `STPAPIClient.shared`, the Radar client
    /// used when no client is passed or the passed client matches. Fraud-detection
    /// ids are seeded so the SDK does not need a live telemetry round trip before
    /// `radar/session`.
    private func withStubbedRadarAPI(
        status: Int,
        body: [String: Any],
        run: () -> Void
    ) {
        let owner = NSObject()
        XCTAssertTrue(
            StripeClientHolder.installProcess(
                .init(publishableKey: "pk_test_radar_cov2", stripeAccountId: nil),
                urlScheme: nil,
                merchantIdentifier: nil,
                owner: owner
            )
        )

        let fraud = FraudDetectionData.shared
        let savedFraud = (fraud.muid, fraud.guid, fraud.sid)
        fraud.muid = "muid_cov2"
        fraud.guid = "guid_cov2"
        fraud.sid = "sid_cov2"

        let client = STPAPIClient.shared
        let savedSession = client.urlSession
        let savedAPIURL = client.apiURL
        RadarAPIStubURLProtocol.state.reset(radarStatus: status, radarBody: body)
        URLProtocol.registerClass(RadarAPIStubURLProtocol.self)
        let session = URLSessionConfiguration.ephemeral
        session.protocolClasses = [RadarAPIStubURLProtocol.self]
        client.apiURL = URL(string: "https://radar-cov2.test/v1")!
        client.urlSession = URLSession(configuration: session)

        defer {
            client.urlSession = savedSession
            client.apiURL = savedAPIURL
            URLProtocol.unregisterClass(RadarAPIStubURLProtocol.self)
            RadarAPIStubURLProtocol.state.reset(radarStatus: 200, radarBody: [:])
            fraud.muid = savedFraud.0
            fraud.guid = savedFraud.1
            fraud.sid = savedFraud.2
            StripeClientHolder.clear()
        }
        run()
    }
}

@objc(StripeCoreSdkBridgeChecks)
public final class StripeCoreSdkBridgeChecks: NSObject {
    private static var savedFraudSignals: Bool?
    private static var savedPublishableKey: String?
    private static var savedStripeAccount: String?
    private static var savedLifecyclePublishableKey: String?
    private static var savedLifecycleAppInfo: STPAppInfo?
    private static var savedLifecycleIsNewArchitecture: Bool?
    private static var savedLifecycleReactNativeVersion: String?

    @objc(rememberFraudSignals)
    public static func rememberFraudSignals() {
        savedFraudSignals = StripeAPI.advancedFraudSignalsEnabled
        savedPublishableKey = STPAPIClient.shared.publishableKey
        savedStripeAccount = STPAPIClient.shared.stripeAccount
    }

    @objc(restoreFraudSignals)
    public static func restoreFraudSignals() {
        if let savedFraudSignals {
            StripeAPI.advancedFraudSignalsEnabled = savedFraudSignals
        }
        self.savedFraudSignals = nil
        if let savedPublishableKey {
            STPAPIClient.shared.publishableKey = savedPublishableKey
        }
        STPAPIClient.shared.stripeAccount = savedStripeAccount
        savedStripeAccount = nil
        savedPublishableKey = nil
        StripeClientHolder.clear()
    }

    @objc(rememberSharedClientState)
    public static func rememberSharedClientState() {
        savedLifecyclePublishableKey = STPAPIClient.shared.publishableKey
        savedLifecycleAppInfo = STPAPIClient.shared.appInfo
        savedLifecycleIsNewArchitecture = ReactNativeAnalytics.isNewArchitecture
        savedLifecycleReactNativeVersion = ReactNativeAnalytics.reactNativeVersion
    }

    @objc(restoreSharedClientState)
    public static func restoreSharedClientState() {
        STPAPIClient.shared.publishableKey = savedLifecyclePublishableKey
        STPAPIClient.shared.appInfo = savedLifecycleAppInfo
        ReactNativeAnalytics.isNewArchitecture = savedLifecycleIsNewArchitecture
        ReactNativeAnalytics.reactNativeVersion = savedLifecycleReactNativeVersion
        savedLifecyclePublishableKey = nil
        savedLifecycleAppInfo = nil
        savedLifecycleIsNewArchitecture = nil
        savedLifecycleReactNativeVersion = nil
        StripeClientHolder.clear()
    }

    @objc(assertFraudSignalsEnabled)
    public static func assertFraudSignalsEnabled() {
        XCTAssertTrue(StripeAPI.advancedFraudSignalsEnabled)
    }

    @objc(assertInitialisedWithPublishableKey:appName:appVersion:appURL:)
    public static func assertInitialised(
        publishableKey: String,
        appName: String,
        appVersion: String,
        appURL: String
    ) {
        XCTAssertEqual(StripeClientHolder.process?.publishableKey, publishableKey)
        let info = STPAPIClient.shared.appInfo
        XCTAssertEqual(info?.name, appName)
        XCTAssertEqual(info?.version, appVersion)
        XCTAssertEqual(info?.url, appURL)
    }

    @objc(assertConstantsMatchSdk:)
    public static func assertConstantsMatchSdk(_ constants: NSDictionary) {
        let api = constants["API_VERSIONS"] as? NSDictionary
        let system = constants["SYSTEM_INFO"] as? NSDictionary
        XCTAssertEqual(api?["CORE"] as? String, STPAPIClient.apiVersion)
        XCTAssertEqual(api?["ISSUING"] as? String, STPAPIClient.apiVersion)
        XCTAssertEqual(system?["sdkVersion"] as? String, StripeAPIConfiguration.STPSDKVersion)
    }

    @objc(installUnownedProcessWithPublishableKey:)
    public static func installUnownedProcess(publishableKey: String) {
        StripeClientHolder.installProcess(
            .init(publishableKey: publishableKey, stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil,
            owner: nil
        )
    }

    @objc(initialiseUnboundWithPublishableKey:)
    public static func initialiseUnbound(publishableKey: String) {
        StripeSdkModule.shared.initialise(
            params: [
                "publishableKey": publishableKey,
                "appInfo": ["name": "lifecycle"],
            ],
            resolver: { _ in },
            rejecter: { _, _, _ in XCTFail("unbound initialise rejected") }
        )
    }

    @objc(processPublishableKey)
    public static func processPublishableKey() -> String? {
        StripeClientHolder.process?.publishableKey
    }

    @objc(clearProcessClient)
    public static func clearProcessClient() {
        StripeClientHolder.clear()
    }
}

private enum CoreConstantsRadarRecord {
    static var client: STPAPIClient?
}

private extension STPAPIClient {
    @objc(coreConstants_recordRadarSession:)
    func coreConstants_recordRadarSession(_ completion: @escaping STPRadarSessionCompletionBlock) {
        CoreConstantsRadarRecord.client = self
        completion(STPRadarSession.decodedObject(fromAPIResponse: ["id": "rse_core_constants"]), nil)
    }
}
