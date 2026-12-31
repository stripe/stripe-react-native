import Foundation
import React
@testable import stripe_react_native
@_spi(STP) @_spi(InternalOnlyAPI) import StripeCore
@_spi(STP) import StripePayments
import StripeReactNativeCore
@testable import StripeReactNativePayments

/// One runner per bridge method. Each calls the production mapper with the
/// fixture input and returns the objects the assertion keys resolve against.
@MainActor
enum BridgeRunners {
    typealias Runner = (BridgeFixture) throws -> BridgeObservation

    static let forMethod: [String: Runner] = [
        coreRunners,
        paymentRunners,
        customerSheetAndPlatformPayRunners,
        checkoutAndVerticalRunners,
        componentRunners,
    ].reduce(into: [:]) { all, runners in all.merge(runners) { first, _ in first } }

    private static let coreRunners: [String: Runner] = [
        "StripeSdk.initialise": rootInitialise,
        "StripeCoreSdk.initialise": initialise,
        "StripeCoreSdk.configure": configure,
        "StripeCoreSdk.getConstants": getConstants,
        "StripeCoreSdk.createRadarSession": createRadarSession,
    ]

    struct MissingInput: Error { let name: String }

    static func require<T>(_ value: T?, _ name: String) throws -> T {
        guard let value else { throw MissingInput(name: name) }
        return value
    }

    /// Calls a StripeSdkImpl method that resolves before any network call.
    static func moduleResult(_ call: (stripe_react_native.StripeSdkImpl, Resolution) -> Void) -> BridgeObservation {
        let resolution = Resolution()
        call(stripe_react_native.StripeSdkImpl(), resolution)
        return BridgeObservation(roots: ["result": resolution.result])
    }

    /// Calls a payments StripeSdkImpl method that resolves before any network call.
    static func paymentsModuleResult(
        _ call: (StripeReactNativePayments.StripeSdkImpl, Resolution) -> Void
    ) -> BridgeObservation {
        let resolution = Resolution()
        call(StripeReactNativePayments.StripeSdkImpl(), resolution)
        return BridgeObservation(roots: ["result": resolution.result])
    }

    static func paymentMethodType(_ params: NSDictionary) throws -> STPPaymentMethodType {
        try require(Mappers.mapToPaymentMethodType(type: params["paymentMethodType"] as? String), "paymentMethodType")
    }

    /// Runs `body`, then puts back the process client, `urlScheme`, and
    /// `merchantIdentifier` that `StripeSdkImpl` writes through to.
    static func withSavedHolder<T>(_ body: () throws -> T) rethrows -> T {
        let savedProcess = StripeClientHolder.process
        let savedScheme = StripeClientHolder.urlScheme
        let savedMerchant = StripeClientHolder.merchantIdentifier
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
        return try body()
    }

    /// Captures what a resolve block receives; `nil` until it is called.
    final class Resolution {
        private(set) var called = false
        private(set) var value: Any?
        // Weak, not unowned: runners that read `result` without `wait()` drop the
        // Resolution while the SDK call is still in flight, and the late callback
        // then fires during whichever test is spinning the main run loop.
        lazy var resolve: RCTPromiseResolveBlock = { [weak self] value in
            self?.called = true
            self?.value = value
        }
        lazy var reject: RCTPromiseRejectBlock = { [weak self] code, message, _ in
            self?.called = true
            self?.value = ["rejected": ["code": code as Any, "message": message as Any]] as NSDictionary
        }
        var result: Any? { called ? value : "<unresolved>" }

        /// Spins the main run loop until the resolve block runs, for methods
        /// that resolve from DispatchQueue.main.async or a Task.
        func wait(timeout: TimeInterval = 5) -> Self {
            let deadline = Date().addingTimeInterval(timeout)
            while !called && Date() < deadline {
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            return self
        }
    }

    /// STPCardBrand is an Objective-C enum, so it has no readable case name.
    static func cardBrandName(_ brand: STPCardBrand) -> String {
        switch brand {
        case .visa: return "visa"
        case .amex: return "americanExpress"
        case .mastercard: return "masterCard"
        case .discover: return "discover"
        case .JCB: return "jcb"
        case .dinersClub: return "dinersClub"
        case .unionPay: return "unionPay"
        case .cartesBancaires: return "cartesBancaires"
        default: return "unknown"
        }
    }

    private static func createRadarSession(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let fraud = FraudDetectionData.shared
        let savedFraud = (fraud.muid, fraud.guid, fraud.sid)
        fraud.muid = fraud.muid ?? "muid_bridge"
        fraud.guid = fraud.guid ?? "guid_bridge"
        fraud.sid = fraud.sid ?? "sid_bridge"
        defer {
            fraud.muid = savedFraud.0
            fraud.guid = savedFraud.1
            fraud.sid = savedFraud.2
        }

        let name = fixture.name
        if let client = fixture.dictionary("client") {
            if name.hasSuffix("without-init.json") {
                return try radarWithClientWithoutInit(client)
            }
            return try radarWithClient(client)
        }
        if name.hasSuffix("without-init.json") {
            return withFailingStripeAPI {
                let client = STPAPIClient.shared
                let savedProcess = StripeClientHolder.process
                let savedScheme = StripeClientHolder.urlScheme
                let savedMerchant = StripeClientHolder.merchantIdentifier
                let savedKey = (client.publishableKey, client.stripeAccount, StripeAPI.defaultPublishableKey)
                StripeClientHolder.clear()
                defer {
                    if let savedProcess {
                        _ = StripeClientHolder.installProcess(
                            savedProcess,
                            urlScheme: savedScheme,
                            merchantIdentifier: savedMerchant
                        )
                    }
                    client.publishableKey = savedKey.0
                    client.stripeAccount = savedKey.1
                    StripeAPI.defaultPublishableKey = savedKey.2
                }
                return radarResult()
            }
        }
        if name.hasSuffix("success.json") {
            return withFailingStripeAPI(answering: [
                "radar/session": ["id": "rse_bridge_contracts"],
            ]) {
                radarOnProcessClient { radarResult() }
            }
        }
        if name.hasSuffix("stripe-error.json") {
            return radarApiError(
                status: 400,
                type: "invalid_request_error",
                message: "Radar is unavailable",
                code: "radar_session_failed",
                declineCode: nil
            )
        }
        if name.hasSuffix("card-error.json") {
            return radarApiError(message: "Card was declined for radar")
        }
        if name.hasSuffix("invalid-request-error.json") {
            return radarApiError(message: "Invalid radar request")
        }
        if name.hasSuffix("authentication-error.json") {
            return radarApiError(message: "Radar authentication failed")
        }
        if name.hasSuffix("stripe-exception.json") {
            return radarApiError(message: "Radar permission denied")
        }
        if name.hasSuffix("missing-session.json") {
            return try withMissingRadarSession { radarOnProcessClient { radarResult() } }
        }
        throw MissingInput(name: "unsupported createRadarSession fixture \(name)")
    }

    /// A card decline whose `decline_code` the shared error map must keep.
    private static func radarApiError(
        status: Int = 402,
        type: String = "card_error",
        message: String,
        code: String = "card_declined",
        declineCode: String? = "insufficient_funds"
    ) -> BridgeObservation {
        var error: [String: Any] = [
            "type": type,
            "message": message,
            "code": code,
        ]
        if let declineCode {
            error["decline_code"] = declineCode
        }
        return withFailingStripeAPI(answering: [
            "radar/session": [
                "$status": status,
                "$body": ["error": error],
            ],
        ]) {
            radarOnProcessClient { radarResult() }
        }
    }

    /// Radar needs a process client. The module builds its `STPAPIClient` from it, and
    /// `withFailingStripeAPI` stubs the session configuration that new clients copy.
    private static func radarOnProcessClient<T>(_ run: () throws -> T) rethrows -> T {
        let savedProcess = StripeClientHolder.process
        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_bridge_contracts", stripeAccountId: nil))
        defer { StripeClientHolder.installProcess(savedProcess) }
        return try run()
    }

    /// The API callback has neither a session nor an error, which the module maps itself.
    private static func withMissingRadarSession<T>(_ run: () throws -> T) throws -> T {
        let original = class_getInstanceMethod(
            STPAPIClient.self,
            NSSelectorFromString("createRadarSessionWithCompletion:")
        )
        let replacement = class_getInstanceMethod(
            STPAPIClient.self,
            #selector(STPAPIClient.bridge_createRadarSessionWithoutResult(_:))
        )
        guard let original, let replacement else {
            throw MissingInput(name: "createRadarSession could not be replaced")
        }
        method_exchangeImplementations(original, replacement)
        defer { method_exchangeImplementations(original, replacement) }
        return try run()
    }

    private static func radarResult() -> BridgeObservation {
        let resolution = Resolution()
        StripeSdkModule.shared.createRadarSession(client: nil, resolver: resolution.resolve, rejecter: resolution.reject)
        return BridgeObservation(roots: ["result": resolution.wait().result as Any])
    }

    /// Installs a process client, records the API client the module creates the session on,
    /// and reports the installed client after the call.
    private static func radarWithClient(_ client: NSDictionary) throws -> BridgeObservation {
        let shared = STPAPIClient.shared
        let savedProcess = StripeClientHolder.process
        let savedScheme = StripeClientHolder.urlScheme
        let savedMerchant = StripeClientHolder.merchantIdentifier
        let saved = (shared.publishableKey, shared.stripeAccount, shared.appInfo, StripeAPI.defaultPublishableKey)
        let appInfo = STPAppInfo(name: "bridge-contracts", partnerId: nil, version: nil, url: nil)
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_bridge_process", stripeAccountId: "acct_bridge_process"),
            urlScheme: savedScheme,
            merchantIdentifier: savedMerchant
        )
        shared.appInfo = appInfo
        recordedRadarClient = nil
        let original = class_getInstanceMethod(
            STPAPIClient.self,
            NSSelectorFromString("createRadarSessionWithCompletion:")
        )
        let replacement = class_getInstanceMethod(
            STPAPIClient.self,
            #selector(STPAPIClient.bridge_recordRadarSession(_:))
        )
        guard let original, let replacement else {
            throw MissingInput(name: "createRadarSession could not be replaced")
        }
        method_exchangeImplementations(original, replacement)
        defer {
            method_exchangeImplementations(original, replacement)
            if let savedProcess {
                _ = StripeClientHolder.installProcess(
                    savedProcess,
                    urlScheme: savedScheme,
                    merchantIdentifier: savedMerchant
                )
            } else {
                StripeClientHolder.clear()
            }
            (shared.publishableKey, shared.stripeAccount, shared.appInfo) = (saved.0, saved.1, saved.2)
            StripeAPI.defaultPublishableKey = saved.3
            recordedRadarClient = nil
        }

        let resolution = Resolution()
        StripeSdkModule.shared.createRadarSession(client: client, resolver: resolution.resolve, rejecter: resolution.reject)
        let result = resolution.wait().result
        let used = try require(recordedRadarClient, "the API client createRadarSession used")
        return BridgeObservation(roots: [
            "result": result as Any,
            "radarClient": [
                "publishableKey": used.publishableKey as Any,
                "stripeAccountId": used.stripeAccount as Any,
                "isProcessClient": used === shared,
                "sharesAppInfo": used.appInfo === appInfo,
            ] as NSDictionary,
            "installed": [
                "publishableKey": shared.publishableKey as Any,
                "stripeAccountId": shared.stripeAccount as Any,
            ] as NSDictionary,
        ])
    }

    /// Calls with a client while the shared client has no key, and reports whether the session
    /// was requested on an API client other than the shared one.
    private static func radarWithClientWithoutInit(_ client: NSDictionary) throws -> BridgeObservation {
        try withFailingStripeAPI {
            let shared = STPAPIClient.shared
            let savedProcess = StripeClientHolder.process
            let savedScheme = StripeClientHolder.urlScheme
            let savedMerchant = StripeClientHolder.merchantIdentifier
            let savedKey = (shared.publishableKey, shared.stripeAccount, StripeAPI.defaultPublishableKey)
            StripeClientHolder.clear()
            recordedRadarClient = nil
            let original = class_getInstanceMethod(
                STPAPIClient.self,
                NSSelectorFromString("createRadarSessionWithCompletion:")
            )
            let replacement = class_getInstanceMethod(
                STPAPIClient.self,
                #selector(STPAPIClient.bridge_recordRadarSessionThenRequest(_:))
            )
            guard let original, let replacement else {
                throw MissingInput(name: "createRadarSession could not be replaced")
            }
            method_exchangeImplementations(original, replacement)
            defer {
                method_exchangeImplementations(original, replacement)
                if let savedProcess {
                    _ = StripeClientHolder.installProcess(
                        savedProcess,
                        urlScheme: savedScheme,
                        merchantIdentifier: savedMerchant
                    )
                }
                shared.publishableKey = savedKey.0
                shared.stripeAccount = savedKey.1
                StripeAPI.defaultPublishableKey = savedKey.2
                recordedRadarClient = nil
            }

            let resolution = Resolution()
            StripeSdkModule.shared.createRadarSession(client: client, resolver: resolution.resolve, rejecter: resolution.reject)
            let result = resolution.wait().result
            let used = try require(recordedRadarClient, "the API client createRadarSession used")
            return BridgeObservation(roots: [
                "result": result as Any,
                "callClientCreated": used !== shared,
            ])
        }
    }

    private static func getConstants(_ fixture: BridgeFixture) throws -> BridgeObservation {
        BridgeObservation(roots: [
            "constants": shapeConstants(StripeSdkModule.shared.getConstants()),
        ])
    }

    private static func shapeConstants(_ raw: [AnyHashable: Any]) -> [String: Any] {
        let api = raw["API_VERSIONS"] as? [AnyHashable: Any] ?? [:]
        let system = raw["SYSTEM_INFO"] as? [AnyHashable: Any] ?? [:]
        func present(_ value: Any?) -> Bool {
            value is String || value is Bool || value is NSNumber
        }
        return [
            "API_VERSIONS": [
                "CORE": present(api["CORE"]),
                "ISSUING": present(api["ISSUING"]),
            ],
            "SYSTEM_INFO": [
                "sdkVersion": present(system["sdkVersion"]),
                "osVersion": present(system["osVersion"]),
                "deviceType": present(system["deviceType"]),
                "appName": present(system["appName"]),
                "appVersion": present(system["appVersion"]),
                "isNewArchitecture": present(system["isNewArchitecture"]),
                "reactNativeVersion": present(system["reactNativeVersion"]),
            ],
        ]
    }

    private static func configure(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
        let params = try require(fixture.dictionary("params"), "params")
        let saved = (settings.uiCustomization, settings.authenticationTimeout, StripeAPI.advancedFraudSignalsEnabled)
        StripeAPI.advancedFraudSignalsEnabled = !((params["advancedFraudSignalsEnabled"] as? Bool) ?? false)
        settings.authenticationTimeout = 9
        defer {
            settings.uiCustomization = saved.0
            settings.authenticationTimeout = saved.1
            StripeAPI.advancedFraudSignalsEnabled = saved.2
        }

        let resolution = Resolution()
        StripeSdkModule.shared.configure(params: params, resolver: resolution.resolve, rejecter: resolution.reject)

        return BridgeObservation(
            roots: [
                "result": resolution.result,
                "fraudSignals": [
                    "enabled": StripeAPI.advancedFraudSignalsEnabled,
                ] as NSDictionary,
                "threeDS": [
                    "uiCustomization": settings.uiCustomization,
                    "authenticationTimeout": settings.authenticationTimeout,
                ] as NSDictionary,
            ],
            aliases: [
                "threeDS.timeout": "threeDS.authenticationTimeout",
                "threeDS.backgroundColor": "threeDS.uiCustomization.backgroundColor",
                "threeDS.label": "threeDS.uiCustomization.labelCustomization",
                "threeDS.label.headingFontSize": "threeDS.uiCustomization.labelCustomization.headingFont.pointSize",
                "threeDS.label.textFontSize": "threeDS.uiCustomization.labelCustomization.font.pointSize",
                "threeDS.navigationBar": "threeDS.uiCustomization.navigationBarCustomization",
                "threeDS.textField": "threeDS.uiCustomization.textFieldCustomization",
                "threeDS.textField.borderRadius": "threeDS.uiCustomization.textFieldCustomization.cornerRadius",
            ]
        )
    }

    private static func rootInitialise(_ fixture: BridgeFixture) throws -> BridgeObservation {
        try withSavedHolder {
            let client = STPAPIClient.shared
            let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
            let saved = (client.publishableKey, client.stripeAccount, client.appInfo, StripeAPI.defaultPublishableKey, settings.uiCustomization)
            defer {
                client.publishableKey = saved.0
                client.stripeAccount = saved.1
                client.appInfo = saved.2
                StripeAPI.defaultPublishableKey = saved.3
                settings.uiCustomization = saved.4
            }

            let sdk = stripe_react_native.StripeSdkImpl()
            let resolution = Resolution()
            StripeSdkModule.shared.initialise(params: try require(fixture.dictionary("params"), "params"), resolver: resolution.resolve, rejecter: resolution.reject)

            return BridgeObservation(
                roots: [
                    "result": resolution.result,
                    "apiClient": [
                        "publishableKey": client.publishableKey as Any,
                        "stripeAccount": client.stripeAccount as Any,
                        "appInfo": client.appInfo as Any,
                    ] as NSDictionary,
                    "sdk": [
                        "urlScheme": sdk.urlScheme ?? NSNull(),
                        "merchantIdentifier": sdk.merchantIdentifier ?? NSNull(),
                    ] as NSDictionary,
                    "threeDS": [
                        "uiCustomization": settings.uiCustomization,
                        "authenticationTimeout": settings.authenticationTimeout,
                    ] as NSDictionary,
                ],
                aliases: [
                    "threeDS.timeout": "threeDS.authenticationTimeout",
                    "threeDS.backgroundColor": "threeDS.uiCustomization.backgroundColor",
                    "threeDS.label": "threeDS.uiCustomization.labelCustomization",
                    "threeDS.label.headingFontSize": "threeDS.uiCustomization.labelCustomization.headingFont.pointSize",
                    "threeDS.label.textFontSize": "threeDS.uiCustomization.labelCustomization.font.pointSize",
                    "threeDS.navigationBar": "threeDS.uiCustomization.navigationBarCustomization",
                    "threeDS.textField": "threeDS.uiCustomization.textFieldCustomization",
                    "threeDS.textField.borderRadius": "threeDS.uiCustomization.textFieldCustomization.cornerRadius",
                ]
            )
        }
    }

    /// Seeds the opposite fraud-signals flag and a 9 minute 3DS timeout. Core initialise does not apply them.
    /// StripeSdkImpl.initialise would overwrite the seeded timeout from threeDSecureParams.
    /// The fixture reads urlScheme on the returned sdk after this function returns, so the holder stays.
    private static func initialise(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let client = STPAPIClient.shared
        let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
        let params = try require(fixture.dictionary("params"), "params")
        let savedProcess = StripeClientHolder.process
        let savedScheme = StripeClientHolder.urlScheme
        let savedMerchant = StripeClientHolder.merchantIdentifier
        let saved = (client.publishableKey, client.stripeAccount, client.appInfo, StripeAPI.defaultPublishableKey, settings.uiCustomization)
        let savedRoot = (settings.authenticationTimeout, StripeAPI.advancedFraudSignalsEnabled)
        StripeAPI.advancedFraudSignalsEnabled = !((params["advancedFraudSignalsEnabled"] as? Bool) ?? false)
        settings.authenticationTimeout = 9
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
            client.publishableKey = saved.0
            client.stripeAccount = saved.1
            client.appInfo = saved.2
            StripeAPI.defaultPublishableKey = saved.3
            settings.uiCustomization = saved.4
            settings.authenticationTimeout = savedRoot.0
            StripeAPI.advancedFraudSignalsEnabled = savedRoot.1
        }

        let sdk = stripe_react_native.StripeSdkImpl()
        let resolution = Resolution()
        StripeSdkModule.shared.initialise(params: params, resolver: resolution.resolve, rejecter: resolution.reject)

        return BridgeObservation(
            roots: [
                "result": resolution.result,
                "apiClient": [
                    "publishableKey": client.publishableKey as Any,
                    "stripeAccount": client.stripeAccount as Any,
                    "appInfo": client.appInfo as Any,
                ] as NSDictionary,
                "fraudSignals": [
                    "enabled": StripeAPI.advancedFraudSignalsEnabled,
                ] as NSDictionary,
                "sdk": [
                    "urlScheme": sdk.urlScheme ?? NSNull(),
                    "merchantIdentifier": sdk.merchantIdentifier ?? NSNull(),
                ] as NSDictionary,
                "threeDS": [
                    "uiCustomization": settings.uiCustomization,
                    "authenticationTimeout": settings.authenticationTimeout,
                ] as NSDictionary,
            ],
            aliases: [
                "threeDS.timeout": "threeDS.authenticationTimeout",
                "threeDS.backgroundColor": "threeDS.uiCustomization.backgroundColor",
                "threeDS.label": "threeDS.uiCustomization.labelCustomization",
                "threeDS.label.headingFontSize": "threeDS.uiCustomization.labelCustomization.headingFont.pointSize",
                "threeDS.label.textFontSize": "threeDS.uiCustomization.labelCustomization.font.pointSize",
                "threeDS.navigationBar": "threeDS.uiCustomization.navigationBarCustomization",
                "threeDS.textField": "threeDS.uiCustomization.textFieldCustomization",
                "threeDS.textField.borderRadius": "threeDS.uiCustomization.textFieldCustomization.cornerRadius",
            ]
        )
    }
}

nonisolated(unsafe) private var recordedRadarClient: STPAPIClient?

private extension STPAPIClient {
    @objc(bridge_createRadarSessionWithoutResult:)
    func bridge_createRadarSessionWithoutResult(_ completion: @escaping STPRadarSessionCompletionBlock) {
        completion(nil, nil)
    }

    @objc(bridge_recordRadarSession:)
    func bridge_recordRadarSession(_ completion: @escaping STPRadarSessionCompletionBlock) {
        recordedRadarClient = self
        completion(STPRadarSession.decodedObject(fromAPIResponse: ["id": "rse_bridge_contracts"]), nil)
    }

    /// Exchanged with `createRadarSessionWithCompletion:`, so the call below runs the original.
    @objc(bridge_recordRadarSessionThenRequest:)
    dynamic func bridge_recordRadarSessionThenRequest(_ completion: @escaping STPRadarSessionCompletionBlock) {
        recordedRadarClient = self
        bridge_recordRadarSessionThenRequest(completion)
    }
}

extension StripeClientHolder {
    /// Installs `value` and keeps the url scheme and merchant id the holder already has.
    static func installProcess(_ value: Process?) {
        installProcess(value, urlScheme: urlScheme, merchantIdentifier: merchantIdentifier)
    }
}
