import Foundation
import React
@testable import stripe_react_native
@_spi(STP) import StripeCore
@_spi(STP) @_spi(InternalOnlyAPI) import StripePayments
@_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments

/// Confirm, Payment Sheet, and Embedded Payment Element runners.
extension BridgeRunners {
    static let paymentRunners: [String: Runner] = [
        "StripeSdk.createPaymentMethod": createPaymentMethod,
        "StripeSdk.confirmPayment": confirmPaymentsPayment,
        "StripeSdk.confirmSetupIntent": confirmPaymentsSetupIntent,
        "StripeSdk.createToken": createToken,
        "StripePayments.createPaymentMethod": createPaymentMethod,
        "StripePayments.confirmPayment": confirmPaymentsPayment,
        "StripePayments.confirmSetupIntent": confirmPaymentsSetupIntent,
        "StripePayments.createToken": createToken,
        "StripePayments.retrievePaymentIntent": retrievePaymentsPaymentIntent,
        "StripePayments.retrieveSetupIntent": retrievePaymentsSetupIntent,
        "StripePayments.createTokenForCVCUpdate": createPaymentsTokenForCVCUpdate,
        "StripePayments.handleNextAction": handlePaymentsNextAction,
        "StripePayments.handleNextActionForSetup": handlePaymentsNextActionForSetup,
        "StripeSdk.verifyMicrodeposits": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
            let isPaymentIntent = fixture.bool("isPaymentIntent")
            // Amounts that are not length 2 fail before any network call.
            if let amounts = params["amounts"] as? NSArray, amounts.count != 2 {
                return moduleResult { sdk, resolution in
                    sdk.verifyMicrodeposits(
                        isPaymentIntent: isPaymentIntent,
                        clientSecret: clientSecret as NSString,
                        params: params,
                        resolver: resolution.resolve,
                        rejecter: resolution.reject
                    )
                }
            }
            return try withFailingStripeAPI {
                let sdk = stripe_react_native.StripeSdkImpl()
                let resolution = Resolution()
                sdk.verifyMicrodeposits(
                    isPaymentIntent: isPaymentIntent,
                    clientSecret: clientSecret as NSString,
                    params: params,
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
                waitForStubbedRequest(containing: "verify_microdeposits")
                return BridgeObservation(roots: [
                    "result": resolution.wait().result,
                    "isPaymentIntent": observedIsPaymentIntent(fromStubbedRequestsContaining: "verify_microdeposits"),
                ])
            }
        },
        "StripeSdk.collectBankAccount": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
            let isPaymentIntent = fixture.bool("isPaymentIntent")
            let billingDetails = (params["paymentMethodData"] as? NSDictionary)?["billingDetails"] as? NSDictionary
            let name = billingDetails?["name"] as? String
            let savedProcess = StripeClientHolder.process
            let savedScheme = StripeClientHolder.urlScheme
            let savedMerchant = StripeClientHolder.merchantIdentifier
            _ = StripeClientHolder.installProcess(
                .init(publishableKey: "pk_test_bridge_process", stripeAccountId: "acct_bridge_process"),
                urlScheme: savedScheme,
                merchantIdentifier: savedMerchant
            )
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
            if name == nil || name?.isEmpty == true {
                return moduleResult { sdk, resolution in
                    sdk.collectBankAccount(
                        isPaymentIntent: isPaymentIntent,
                        clientSecret: clientSecret as NSString,
                        params: params,
                        resolver: resolution.resolve,
                        rejecter: resolution.reject
                    )
                }
            }
            return try withFailingStripeAPI {
                let sdk = stripe_react_native.StripeSdkImpl()
                let resolution = Resolution()
                sdk.collectBankAccount(
                    isPaymentIntent: isPaymentIntent,
                    clientSecret: clientSecret as NSString,
                    params: params,
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
                waitForStubbedRequest(containing: "link_account_sessions")
                return BridgeObservation(roots: [
                    "result": resolution.wait().result,
                    "isPaymentIntent": observedIsPaymentIntent(fromStubbedRequestsContaining: "link_account_sessions"),
                ])
            }
        },
        "StripeSdk.initPaymentSheet": initPaymentSheet,
        "StripePayments.initPaymentSheet": initPaymentSheet,
        "StripeSdk.presentPaymentSheet": presentPaymentSheet,
        "StripePayments.presentPaymentSheet": presentPaymentSheet,
        "StripeSdk.intentCreationCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return paymentsModuleResult { sdk, resolution in
                sdk.intentCreationCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.intentCreationCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return paymentsModuleResult { sdk, resolution in
                sdk.intentCreationCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripeSdk.confirmationTokenCreationCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return paymentsModuleResult { sdk, resolution in
                sdk.confirmationTokenCreationCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.confirmationTokenCreationCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return paymentsModuleResult { sdk, resolution in
                sdk.confirmationTokenCreationCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripeSdk.customPaymentMethodResultCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return paymentsModuleResult { sdk, resolution in
                sdk.customPaymentMethodResultCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.customPaymentMethodResultCallback": { fixture in
            let result = try require(fixture.dictionary("result"), "result")
            return paymentsModuleResult { sdk, resolution in
                sdk.customPaymentMethodResultCallback(result: result, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripeSdk.createEmbeddedPaymentElement": createEmbeddedPaymentElement,
        "StripeSdk.updateEmbeddedPaymentElement": updateEmbeddedPaymentElement,
        "StripePayments.createEmbeddedPaymentElement": createEmbeddedPaymentElement,
        "StripePayments.updateEmbeddedPaymentElement": updateEmbeddedPaymentElement,
    ]

    private static func installHolderValues(urlScheme: String?, merchantIdentifier: String?) {
        let process = StripeClientHolder.process
            ?? .init(
                publishableKey: STPAPIClient.shared.publishableKey ?? "pk_test_bridge_contracts",
                stripeAccountId: STPAPIClient.shared.stripeAccount
            )
        _ = StripeClientHolder.installProcess(
            process,
            urlScheme: urlScheme,
            merchantIdentifier: merchantIdentifier
        )
    }

    /// Spins the main run loop until the failing API stub records a matching path.
    private static func waitForStubbedRequest(containing needle: String) {
        let deadline = Date().addingTimeInterval(5)
        while Date() < deadline {
            if stubbedRequests.contains(where: { $0.url?.path.contains(needle) == true }) {
                return
            }
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
    }

    /// PaymentIntent requests use `/payment_intents/`; SetupIntent requests use `/setup_intents/`.
    private static func observedIsPaymentIntent(fromStubbedRequestsContaining needle: String) -> Bool? {
        guard let path = stubbedRequests.compactMap({ $0.url?.path }).first(where: { $0.contains(needle) }) else {
            return nil
        }
        if path.contains("/payment_intents/") { return true }
        if path.contains("/setup_intents/") { return false }
        return nil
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
            return paymentsModuleResult { sdk, resolution in
                sdk.createPaymentMethod(params: params, options: options, client: fixture.dictionary("client"), resolver: resolution.resolve, rejecter: resolution.reject)
            }
        }
    }

    private static func createToken(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let params = try require(fixture.dictionary("params"), "params")
        return paymentsModuleResult { sdk, resolution in
            sdk.createToken(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
        }
    }

    private static func confirmPaymentsPayment(_ fixture: BridgeFixture) throws -> BridgeObservation {
        try withSavedHolder {
            installHolderValues(urlScheme: "bridgecontracts", merchantIdentifier: StripeClientHolder.merchantIdentifier)
            if let client = fixture.dictionary("client"),
               (client["publishableKey"] as? String)?.isEmpty != false {
                return paymentsModuleResult { sdk, resolution in
                    sdk.confirmPayment(
                        paymentIntentClientSecret: fixture.string("paymentIntentClientSecret") ?? "",
                        params: fixture.dictionary("params"),
                        options: fixture.dictionary("options") ?? [:],
                        client: client,
                        resolver: resolution.resolve,
                        rejecter: resolution.reject
                    )
                }
            }
            // Confirm uses options.returnURL when it isn't empty, else urlScheme://safepay.
            let sdk = StripeReactNativePayments.StripeSdkImpl()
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
            ])
        }
    }

    private static func confirmPaymentsSetupIntent(_ fixture: BridgeFixture) throws -> BridgeObservation {
        try withSavedHolder {
            installHolderValues(urlScheme: "bridgecontracts", merchantIdentifier: StripeClientHolder.merchantIdentifier)
            if let client = fixture.dictionary("client"),
               (client["publishableKey"] as? String)?.isEmpty != false {
                return paymentsModuleResult { sdk, resolution in
                    sdk.confirmSetupIntent(
                        setupIntentClientSecret: fixture.string("paymentIntentClientSecret") ?? "",
                        params: fixture.dictionary("params") ?? [:],
                        options: fixture.dictionary("options") ?? [:],
                        client: client,
                        resolver: resolution.resolve,
                        rejecter: resolution.reject
                    )
                }
            }
            let params = try require(fixture.dictionary("params"), "params")
            // Confirm uses options.returnURL when it isn't empty, else urlScheme://safepay.
            let sdk = StripeReactNativePayments.StripeSdkImpl()
            let (error, confirmParams) = sdk.createSetupIntentParams(
                setupIntentClientSecret: try require(fixture.string("paymentIntentClientSecret"), "paymentIntentClientSecret"),
                paymentMethodType: try paymentMethodType(params),
                paymentMethodData: params["paymentMethodData"] as? NSDictionary,
                options: try require(fixture.dictionary("options"), "options")
            )
            return BridgeObservation(roots: [
                "api": STPFormEncoder.dictionary(forObject: confirmParams),
                "result": error,
            ])
        }
    }

    private static func intentConfiguration(_ sdk: StripeReactNativePayments.StripeSdkImpl, _ params: NSDictionary?) -> Any? {
        guard let params else { return nil }
        switch sdk.buildIntentConfiguration(intentConfigurationParams: params, source: "paymentSheet") {
        case .success(let intentConfiguration): return intentConfiguration
        case .failure(let error): return ["error": error.message] as NSDictionary
        }
    }

    private static func presentPaymentSheet(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let options = try require(fixture.dictionary("options"), "options")
        let resolution = Resolution()
        StripeReactNativePayments.StripeSdkImpl().presentPaymentSheet(options: options, resolver: resolution.resolve, rejecter: resolution.reject)
        return BridgeObservation(roots: ["result": resolution.wait().result])
    }

    private static func initPaymentSheet(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let params = try require(fixture.dictionary("params"), "params")
        let (_, configuration) = sdk.buildPaymentSheetConfiguration(params: params)
        let resolution = Resolution()
        sdk.initPaymentSheet(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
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
        let sdk = StripeReactNativePayments.StripeSdkImpl()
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
                resolve: resolution.resolve,
                reject: resolution.reject
            )
            roots["result"] = resolution.result
            roots["events"] = emitter.events as NSDictionary
        }
        return BridgeObservation(roots: roots, aliases: customerAliases)
    }

    private static func updateEmbeddedPaymentElement(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let intentConfig = try require(fixture.dictionary("intentConfig"), "intentConfig")
        let resolution = Resolution()
        sdk.updateEmbeddedPaymentElement(intentConfig: intentConfig, resolve: resolution.resolve, reject: resolution.reject)
        return BridgeObservation(roots: [
            "result": resolution.wait().result,
            "intentConfiguration": intentConfiguration(sdk, intentConfig),
        ])
    }

    private static func handlePaymentsNextAction(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let clientSecret = try require(fixture.string("paymentIntentClientSecret"), "paymentIntentClientSecret")
        return try withSavedHolder {
            installHolderValues(urlScheme: "bridgecontracts", merchantIdentifier: StripeClientHolder.merchantIdentifier)
            return paymentsModuleResult { sdk, resolution in
                sdk.handleNextAction(
                    paymentIntentClientSecret: clientSecret,
                    returnURL: fixture.string("returnURL"),
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        }
    }

    private static func handlePaymentsNextActionForSetup(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let clientSecret = try require(fixture.string("setupIntentClientSecret"), "setupIntentClientSecret")
        return try withSavedHolder {
            installHolderValues(urlScheme: "bridgecontracts", merchantIdentifier: StripeClientHolder.merchantIdentifier)
            return paymentsModuleResult { sdk, resolution in
                sdk.handleNextActionForSetup(
                    setupIntentClientSecret: clientSecret,
                    returnURL: fixture.string("returnURL"),
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        }
    }

    private static func retrievePaymentsPaymentIntent(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
        return try paymentsCallClientResult(fixture) {
            let resolution = Resolution()
            StripeReactNativePayments.StripeSdkImpl().retrievePaymentIntent(
                clientSecret: clientSecret,
                client: fixture.dictionary("client"),
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            return resolution.wait().result
        }
    }

    private static func retrievePaymentsSetupIntent(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let clientSecret = try require(fixture.string("clientSecret"), "clientSecret")
        return try paymentsCallClientResult(fixture) {
            let resolution = Resolution()
            StripeReactNativePayments.StripeSdkImpl().retrieveSetupIntent(
                clientSecret: clientSecret,
                client: fixture.dictionary("client"),
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            return resolution.wait().result
        }
    }

    private static func createPaymentsTokenForCVCUpdate(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let cvc = try require(fixture.string("cvc"), "cvc")
        return try paymentsCallClientResult(fixture) {
            let resolution = Resolution()
            StripeReactNativePayments.StripeSdkImpl().createTokenForCVCUpdate(
                cvc: cvc,
                client: fixture.dictionary("client"),
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            return resolution.wait().result
        }
    }

    /// Runs a payments call with a client and reports the key and account on the request that left.
    private static func paymentsCallClientResult(
        _ fixture: BridgeFixture,
        _ call: () -> Any
    ) throws -> BridgeObservation {
        try withFailingStripeAPI {
            let client = try require(fixture.dictionary("client"), "client")
            let publishableKey = try require(client["publishableKey"] as? String, "client.publishableKey")
            let stripeAccountId = client["stripeAccountId"] as? String
            // A dedicated call client does not use STPAPIClient.shared's stubbed session.
            let apiClient = CallAPIClients.client(
                publishableKey: publishableKey,
                stripeAccountId: stripeAccountId
            )
            let saved = (apiClient.apiURL, apiClient.urlSession)
            defer { (apiClient.apiURL, apiClient.urlSession) = saved }
            apiClient.apiURL = STPAPIClient.shared.apiURL
            apiClient.urlSession = STPAPIClient.shared.urlSession
            let result = call()
            waitForStubbedRequest(containing: "/")
            let request = stubbedRequests.first
            let authorization = request?.value(forHTTPHeaderField: "Authorization") ?? ""
            let reportedKey =
                authorization.hasPrefix("Bearer ") ? String(authorization.dropFirst("Bearer ".count)) : authorization
            return BridgeObservation(roots: [
                "result": result,
                "callClient": [
                    "publishableKey": reportedKey,
                    "stripeAccountId": request?.value(forHTTPHeaderField: "Stripe-Account") as Any,
                ] as NSDictionary,
            ])
        }
    }
}
