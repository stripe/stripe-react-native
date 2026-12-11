import Foundation
import React
@testable import stripe_react_native
@_spi(STP) @_spi(InternalOnlyAPI) import StripeCore
@_spi(STP) @_spi(InternalOnlyAPI) import StripePayments
@_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments

/// One runner per bridge method. Each calls the production mapper with the
/// fixture input and returns the objects the assertion keys resolve against.
@MainActor
enum BridgeRunners {
    typealias Runner = (BridgeFixture) throws -> BridgeObservation

    static let forMethod: [String: Runner] = [
        coreAndConfirmRunners,
        paymentSheetAndEmbeddedRunners,
        customerSheetAndPlatformPayRunners,
        checkoutAndVerticalRunners,
        componentRunners,
        issuingRunners,
    ].reduce(into: [:]) { all, runners in all.merge(runners) { first, _ in first } }

    private static let coreAndConfirmRunners: [String: Runner] = [
        "StripeSdk.initialise": initialise,
        "StripeSdk.configure": configure,
        "StripeSdk.getConstants": getConstants,
        "StripeSdk.createRadarSession": createRadarSession,
        "StripePayments.createPaymentMethod": createPaymentMethod,
        "StripePayments.confirmPayment": confirmPayment,
        "StripePayments.confirmSetupIntent": confirmSetupIntent,
        "StripePayments.createToken": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            return try withInstalledStripeClient(fixture) {
                moduleResult { sdk, resolution in
                    sdk.createToken(params: params, client: fixture.dictionary("client"), resolver: resolution.resolve, rejecter: resolution.reject)
                }
            }
        },
        "StripeSdk.verifyMicrodeposits": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
            return try withInstalledStripeClient(fixture) {
                moduleResult { sdk, resolution in
                    sdk.verifyMicrodeposits(
                        isPaymentIntent: fixture.bool("isPaymentIntent"),
                        clientSecret: clientSecret as NSString,
                        params: params,
                        client: fixture.dictionary("client"),
                        resolver: resolution.resolve,
                        rejecter: resolution.reject
                    )
                }
            }
        },
        "StripePayments.handleNextAction": { fixture in
            let clientSecret = try require(fixture.string("paymentIntentClientSecret"), "paymentIntentClientSecret")
            return failingAPIResult { sdk, resolution in
                sdk.handleNextAction(
                    paymentIntentClientSecret: clientSecret,
                    returnURL: fixture.string("returnURL"),
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripePayments.handleNextActionForSetup": { fixture in
            let clientSecret = try require(fixture.string("setupIntentClientSecret"), "setupIntentClientSecret")
            return failingAPIResult { sdk, resolution in
                sdk.handleNextActionForSetup(
                    setupIntentClientSecret: clientSecret,
                    returnURL: fixture.string("returnURL"),
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripePayments.retrievePaymentIntent": { fixture in
            let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
            return failingAPIResult { sdk, resolution in
                sdk.retrievePaymentIntent(
                    clientSecret: clientSecret,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripePayments.retrieveSetupIntent": { fixture in
            let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
            return failingAPIResult { sdk, resolution in
                sdk.retrieveSetupIntent(
                    clientSecret: clientSecret,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripePayments.createTokenForCVCUpdate": { fixture in
            failingAPIResult { sdk, resolution in
                sdk.createTokenForCVCUpdate(
                    cvc: fixture.string("cvc"),
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
        "StripeSdk.collectBankAccount": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
            let savedProcess = StripeClientHolder.process
            StripeClientHolder.installProcess(.init(publishableKey: "pk_test_bridge_process", stripeAccountId: "acct_bridge_process"))
            defer { StripeClientHolder.installProcess(savedProcess) }
            return moduleResult { sdk, resolution in
                sdk.collectBankAccount(
                    isPaymentIntent: fixture.bool("isPaymentIntent"),
                    clientSecret: clientSecret as NSString,
                    params: params,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        },
    ]

    struct MissingInput: Error { let name: String }

    static func require<T>(_ value: T?, _ name: String) throws -> T {
        guard let value else { throw MissingInput(name: name) }
        return value
    }

    /// `rejectIfNotInstalled` runs before argument validation. Install the same process
    /// client as the other runners (`pk_test_bridge_contracts`) so a call client with that
    /// key is equal, and a null call client still has a process client. A fixture that
    /// expects the not-initialized error runs with nothing installed.
    static func withInstalledStripeClient<T>(_ fixture: BridgeFixture, _ run: () throws -> T) rethrows -> T {
        let expectsMissingClient = fixture.expected.contains { _, value in
            (value as? String)?.contains("has not been initialized") == true
        }
        if expectsMissingClient {
            return try run()
        }
        return try withPublishableKey(run)
    }

    /// Calls a StripeSdkImpl method that resolves before any network call.
    static func moduleResult(_ call: (StripeSdkImpl, Resolution) -> Void) -> BridgeObservation {
        let resolution = Resolution()
        call(StripeSdkImpl(), resolution)
        return BridgeObservation(roots: ["result": resolution.result])
    }

    /// Calls a StripeSdkImpl method whose API requests get the stubbed failure, and waits for it.
    static func failingAPIResult(_ call: (StripeSdkImpl, Resolution) -> Void) -> BridgeObservation {
        withFailingStripeAPI {
            let resolution = Resolution()
            call(StripeSdkImpl(), resolution)
            return BridgeObservation(roots: ["result": resolution.wait().result])
        }
    }

    static func paymentMethodType(_ params: NSDictionary) throws -> STPPaymentMethodType {
        try require(Mappers.mapToPaymentMethodType(type: params["paymentMethodType"] as? String), "paymentMethodType")
    }

    private static func createPaymentMethod(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let params = try require(fixture.dictionary("params"), "params")
        let options = try require(fixture.dictionary("options"), "options")
        let factory = PaymentMethodFactory(
            paymentMethodData: params["paymentMethodData"] as? NSDictionary,
            options: options,
            cardFieldView: nil,
            cardFormView: nil
        )
        do {
            let paymentMethodParams = try require(try factory.createParams(paymentMethodType: paymentMethodType(params)), "paymentMethodParams")
            return BridgeObservation(roots: ["api": STPFormEncoder.dictionary(forObject: paymentMethodParams)])
        } catch is PaymentMethodError {
            return moduleResult { sdk, resolution in
                sdk.createPaymentMethod(params: params, options: options, client: fixture.dictionary("client"), resolver: resolution.resolve, rejecter: resolution.reject)
            }
        }
    }

    private static func confirmPayment(_ fixture: BridgeFixture) throws -> BridgeObservation {
        // initStripe stores the urlScheme the return URL is built from.
        let sdk = StripeSdkImpl()
        sdk.urlScheme = "bridgecontracts"
        let params = fixture.dictionary("params")
        let (missingTypeError, type) = sdk.getPaymentMethodType(params: params)
        let (error, intentParams) = sdk.createPaymentIntentParams(
            paymentIntentClientSecret: try require(fixture.string("paymentIntentClientSecret"), "paymentIntentClientSecret"),
            paymentMethodType: type,
            paymentMethodData: params?["paymentMethodData"] as? NSDictionary,
            options: try require(fixture.dictionary("options"), "options")
        )
        return BridgeObservation(roots: [
            "api": STPFormEncoder.dictionary(forObject: intentParams),
            "result": missingTypeError ?? error,
            "paymentHandler": selectedPaymentHandler(sdk, fixture),
        ])
    }

    private static func confirmSetupIntent(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let params = try require(fixture.dictionary("params"), "params")
        // initStripe stores the urlScheme the return URL is built from.
        let sdk = StripeSdkImpl()
        sdk.urlScheme = "bridgecontracts"
        let (error, confirmParams) = sdk.createSetupIntentParams(
            setupIntentClientSecret: try require(fixture.string("paymentIntentClientSecret"), "paymentIntentClientSecret"),
            paymentMethodType: try paymentMethodType(params),
            paymentMethodData: params["paymentMethodData"] as? NSDictionary,
            options: try require(fixture.dictionary("options"), "options")
        )
        return BridgeObservation(roots: [
            "api": STPFormEncoder.dictionary(forObject: confirmParams),
            "result": error,
            "paymentHandler": selectedPaymentHandler(sdk, fixture),
        ])
    }

    /// Confirm and next-action always use the shared handler; non-process call clients hard-fail first.
    private static func selectedPaymentHandler(_ sdk: StripeSdkImpl, _ fixture: BridgeFixture) -> STPPaymentHandler {
        STPPaymentHandler.shared()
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

    private static let paymentSheetAndEmbeddedRunners: [String: Runner] = [
        "StripePayments.initPaymentSheet": initPaymentSheet,
        "StripePayments.presentPaymentSheet": { fixture in
            let options = try require(fixture.dictionary("options"), "options")
            let resolution = Resolution()
            StripeSdkImpl().presentPaymentSheet(options: options, resolver: resolution.resolve, rejecter: resolution.reject)
            return BridgeObservation(roots: ["result": resolution.wait().result])
        },
        "StripePayments.confirmPaymentSheetPayment": { fixture in
            let options = try require(fixture.dictionary("options"), "options")
            let resolution = Resolution()
            StripeSdkImpl().confirmPaymentSheetPayment(options: options, resolver: resolution.resolve, rejecter: resolution.reject)
            return BridgeObservation(roots: ["result": resolution.wait().result])
        },
        "StripePayments.intentCreationCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return moduleResult { sdk, resolution in
                sdk.intentCreationCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.platformPayIntentCreationCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return moduleResult { sdk, resolution in
                sdk.platformPayIntentCreationCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.confirmationTokenCreationCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return moduleResult { sdk, resolution in
                sdk.confirmationTokenCreationCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.customPaymentMethodResultCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return moduleResult { sdk, resolution in
                sdk.customPaymentMethodResultCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.createEmbeddedPaymentElement": createEmbeddedPaymentElement,
        "StripePayments.updateEmbeddedPaymentElement": updateEmbeddedPaymentElement,
        "StripePayments.confirmEmbeddedPaymentElement": { fixture in
            let viewTag = try require(fixture.input["viewTag"] as? NSNumber, "viewTag").intValue
            return moduleResult { sdk, resolution in
                sdk.confirmEmbeddedPaymentElement(
                    viewTag: viewTag,
                    confirmSurfaceId: fixture.string("confirmSurfaceId"),
                    resolve: resolution.resolve,
                    reject: resolution.reject
                )
            }
        },
    ]

    private static func intentConfiguration(_ sdk: StripeSdkImpl, _ params: NSDictionary?) -> Any? {
        guard let params else { return nil }
        switch sdk.buildIntentConfiguration(intentConfigurationParams: params) {
        case .success(let intentConfiguration): return intentConfiguration
        case .failure(let error): return ["error": error.message] as NSDictionary
        }
    }

    private static func initPaymentSheet(_ fixture: BridgeFixture) throws -> BridgeObservation {
        try withInstalledStripeClient(fixture) {
            let sdk = StripeSdkImpl()
            let params = try require(fixture.dictionary("params"), "params")
            let (_, configuration) = sdk.buildPaymentSheetConfiguration(params: params)
            let resolution = Resolution()
            sdk.initPaymentSheet(params: params, client: fixture.dictionary("client"), resolver: resolution.resolve, rejecter: resolution.reject)
            return BridgeObservation(
                roots: [
                    "result": resolution.result,
                    "configuration": configuration,
                    // Configuration.style is computed from a private styleRawValue.
                    "style": configuration.map { "\($0.style)" },
                    // A closure on iOS; Android stores the details.
                    "shippingDetails": configuration?.shippingDetails(),
                    "preferredNetworks": configuration?.preferredNetworks?.map(cardBrandName),
                    "allowedCardFundingTypes": configuration.map(cardFundingTypeNames),
                    "termsDisplay": configuration.map(termsDisplayByCode),
                    "intentConfiguration": intentConfiguration(sdk, params["intentConfiguration"] as? NSDictionary),
                    "sheet": sdk.paymentSheet,
                ],
                aliases: customerAliases.merging([
                    "sheet.paymentIntentClientSecret": "sheet.mode.paymentIntentClientSecret",
                    "configuration.style": "style",
                    "configuration.shippingDetails": "shippingDetails",
                    "configuration.preferredNetworks": "preferredNetworks",
                    "configuration.allowedCardFundingTypes": "allowedCardFundingTypes",
                    "configuration.termsDisplay": "termsDisplay",
                ]) { first, _ in first }
            )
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

    /// CardFundingType is an OptionSet; list its members in Android's order.
    private static func cardFundingTypeNames(_ configuration: PaymentSheet.Configuration) -> [String] {
        let types: [(PaymentSheet.CardFundingType, String)] = [
            (.debit, "debit"), (.credit, "credit"), (.prepaid, "prepaid"), (.unknown, "unknown"),
        ]
        return types.filter { configuration.allowedCardFundingTypes.contains($0.0) }.map { $0.1 }
    }

    private static func termsDisplayByCode(_ configuration: PaymentSheet.Configuration) -> NSDictionary {
        var result: [String: Any] = [:]
        for (type, display) in configuration.termsDisplay {
            result[STPPaymentMethod.string(from: type) ?? "\(type.rawValue)"] = display
        }
        return result as NSDictionary
    }

    private static let customerAliases = [
        "configuration.customer.ephemeralKeySecret": "configuration.customer.customerAccessProvider.legacyCustomerEphemeralKey",
    ]

    private static func createEmbeddedPaymentElement(_ fixture: BridgeFixture) throws -> BridgeObservation {
        try withInstalledStripeClient(fixture) {
            let sdk = StripeSdkImpl()
            let configurationParams = try require(fixture.dictionary("configuration"), "configuration")
            let intentConfigParams = try require(fixture.dictionary("intentConfig"), "intentConfig")
            let (_, configuration) = sdk.buildEmbeddedPaymentElementConfiguration(params: configurationParams)
            let intent = intentConfiguration(sdk, intentConfigParams)
            var roots: [String: Any?] = ["configuration": configuration, "intentConfiguration": intent]
            // createEmbeddedPaymentElement fails before EmbeddedPaymentElement.create
            // (network) when either parse fails, so call it only in that case.
            if intent is NSDictionary || configuration == nil {
                let emitter = BridgeRecordingEmitter()
                sdk.emitter = emitter
                let resolution = Resolution()
                sdk.createEmbeddedPaymentElement(
                    intentConfig: intentConfigParams,
                    configuration: configurationParams,
                    client: fixture.dictionary("client"),
                    resolve: resolution.resolve,
                    reject: resolution.reject
                )
                roots["result"] = resolution.result
                roots["events"] = emitter.events as NSDictionary
            }
            return BridgeObservation(roots: roots, aliases: customerAliases)
        }
    }

    private static func updateEmbeddedPaymentElement(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let sdk = StripeSdkImpl()
        let intentConfig = try require(fixture.dictionary("intentConfig"), "intentConfig")
        let resolution = Resolution()
        sdk.updateEmbeddedPaymentElement(intentConfig: intentConfig, resolve: resolution.resolve, reject: resolution.reject)
        return BridgeObservation(roots: [
            "result": resolution.wait().result,
            "intentConfiguration": intentConfiguration(sdk, intentConfig),
        ])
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
                let savedKey = (client.publishableKey, client.stripeAccount, StripeAPI.defaultPublishableKey)
                StripeClientHolder.installProcess(nil)
                defer {
                    StripeClientHolder.installProcess(savedProcess)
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
                radarResult()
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
            return try withMissingRadarSession { radarResult() }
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
            radarResult()
        }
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
        let saved = (shared.publishableKey, shared.stripeAccount, shared.appInfo, StripeAPI.defaultPublishableKey)
        let appInfo = STPAppInfo(name: "bridge-contracts", partnerId: nil, version: nil, url: nil)
        StripeClientHolder.installProcess(.init(publishableKey: "pk_test_bridge_process", stripeAccountId: "acct_bridge_process"))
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
            StripeClientHolder.installProcess(savedProcess)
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
            let savedKey = (shared.publishableKey, shared.stripeAccount, StripeAPI.defaultPublishableKey)
            StripeClientHolder.installProcess(nil)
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
                StripeClientHolder.installProcess(savedProcess)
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

    /// Seeds the opposite fraud-signals flag and a 9 minute 3DS timeout so each write is visible.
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

    /// Seeds the opposite fraud-signals flag and a 9 minute 3DS timeout, which initialise must keep.
    private static func initialise(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let client = STPAPIClient.shared
        let settings = STPPaymentHandler.shared().threeDSCustomizationSettings
        let params = try require(fixture.dictionary("params"), "params")
        let savedProcess = StripeClientHolder.process
        let saved = (client.publishableKey, client.stripeAccount, client.appInfo, StripeAPI.defaultPublishableKey)
        let savedRoot = (settings.authenticationTimeout, StripeAPI.advancedFraudSignalsEnabled)
        StripeAPI.advancedFraudSignalsEnabled = !((params["advancedFraudSignalsEnabled"] as? Bool) ?? false)
        settings.authenticationTimeout = 9
        defer {
            StripeClientHolder.installProcess(savedProcess)
            client.publishableKey = saved.0
            client.stripeAccount = saved.1
            client.appInfo = saved.2
            StripeAPI.defaultPublishableKey = saved.3
            settings.authenticationTimeout = savedRoot.0
            StripeAPI.advancedFraudSignalsEnabled = savedRoot.1
        }

        let sdk = StripeSdkImpl()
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
                "sdk": sdk,
                "threeDS": [
                    "authenticationTimeout": settings.authenticationTimeout,
                ] as NSDictionary,
            ],
            aliases: ["threeDS.timeout": "threeDS.authenticationTimeout"]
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
