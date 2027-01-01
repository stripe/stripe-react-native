import Foundation
import PassKit
import React
@testable import stripe_react_native
@_spi(STP) import StripeCore
@_spi(STP) import StripePayments
@_spi(PrivateBetaCustomerSheet) @_spi(STP) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments

extension BridgeRunners {
    static let customerSheetAndPlatformPayRunners: [String: Runner] = [
        "StripeSdk.initCustomerSheet": initCustomerSheet,
        "StripePayments.initCustomerSheet": initCustomerSheet,
        "StripeSdk.presentCustomerSheet": presentCustomerSheet,
        "StripePayments.presentCustomerSheet": presentCustomerSheet,
        "StripeSdk.customerSheetRequestCallback": customerSheetRequestCallback,
        "StripePayments.customerSheetRequestCallback": customerSheetRequestCallback,
        "StripeSdk.clientSecretProviderCustomerSessionClientSecretCallback": customerSessionClientSecretCallback,
        "StripePayments.clientSecretProviderCustomerSessionClientSecretCallback": customerSessionClientSecretCallback,
        "StripeSdk.isPlatformPaySupported": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            return moduleResult { _, resolution in
                StripeReactNativePayments.StripeSdkImpl().isPlatformPaySupported(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripePayments.isPlatformPaySupported": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            return moduleResult { _, resolution in
                StripeReactNativePayments.StripeSdkImpl().isPlatformPaySupported(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
        "StripeSdk.createPlatformPayPaymentMethod": applePayRequest,
        "StripePayments.createPlatformPayPaymentMethod": applePayRequest,
        "StripeSdk.confirmPlatformPay": applePayRequest,
        "StripePayments.confirmPlatformPay": applePayRequest,
        "StripeSdk.updatePlatformPaySheet": updatePlatformPaySheet,
        "StripePayments.updatePlatformPaySheet": updatePlatformPaySheet,
        "StripePayments.presentPlatformPay": presentPlatformPayCall,
        "StripePayments.platformPayIntentCreationCallback": platformPayIntentCreationCallback,
        "StripePayments.platformPaySheetUpdateCallback": platformPaySheetUpdateCallback,
    ]

    static func withPublishableKey<T>(_ run: () throws -> T) rethrows -> T {
        let client = STPAPIClient.shared
        let savedProcess = StripeClientHolder.process
        let saved = (client.publishableKey, client.stripeAccount, StripeAPI.defaultPublishableKey)
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_bridge_contracts", stripeAccountId: saved.1),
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
            client.publishableKey = saved.0
            client.stripeAccount = saved.1
            StripeAPI.defaultPublishableKey = saved.2
        }
        return try run()
    }

    private static func presentCustomerSheet(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let params = try require(fixture.dictionary("params"), "params")
        // The styles land on the host app's presenter, so they are put back afterwards.
        let presenter = StripeReactNativePayments.findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
        let saved = (presenter.modalPresentationStyle, presenter.modalTransitionStyle)
        defer { (presenter.modalPresentationStyle, presenter.modalTransitionStyle) = saved }
        return withPublishableKey {
            let resolution = Resolution()
            let sdk = StripeReactNativePayments.StripeSdkImpl()
            var scheduledWithoutSheet = 0
            sdk.scheduleOnMain = { _, _ in scheduledWithoutSheet += 1 }
            sdk.presentCustomerSheet(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
            let result = resolution.wait().result
            let styled = sdk.customerSheetViewController
            var timeout = presentedSheetTimeout(params)
            timeout["withoutSheet"] = scheduledWithoutSheet
            return BridgeObservation(roots: [
                "result": result,
                "presenter": [
                    "presentationStyle": styled.flatMap { presentationStyleNames[$0.modalPresentationStyle] } as Any,
                    "animationStyle": styled.flatMap { transitionStyleNames[$0.modalTransitionStyle] } as Any,
                ] as NSDictionary,
                "timeout": timeout as NSDictionary,
            ])
        }
    }

    private static func customerSheetRequestCallback(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let response = try require(fixture.dictionary("response"), "response")
        if response["paymentMethod"] != nil {
            return paymentMethodAnswers(response)
        }
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        var delivered: NSDictionary?
        if let requestId = response["requestId"] as? String, response["paymentMethods"] != nil {
            let waiter = try sdk.customerSheetRequests.begin(requestId)
            Task {
                delivered = try? await waiter.value()
            }
        }
        let resolution = Resolution()
        sdk.customerSheetRequestCallback(
            response: response,
            resolver: resolution.resolve,
            rejecter: resolution.reject
        )
        if response["paymentMethods"] != nil {
            spinMainRunLoop { delivered != nil }
        }
        return BridgeObservation(roots: ["result": resolution.result, "delivered": delivered as Any])
    }

    /// Answers a real attach and a real detach with the fixture's payment method, and reports
    /// how each adapter call ended. The adapter makes its own request ids.
    private static func paymentMethodAnswers(_ response: NSDictionary) -> BridgeObservation {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let emitter = BridgeRecordingEmitter()
        sdk.emitter = emitter
        let adapter = ReactNativeCustomerAdapter(
            fetchPaymentMethods: true,
            attachPaymentMethod: true,
            detachPaymentMethod: true,
            setSelectedPaymentOption: true,
            fetchSelectedPaymentOption: true,
            setupIntentClientSecretForCustomerAttach: true,
            customerId: "cus_bridge_contracts",
            ephemeralKeySecret: "ek_test_bridge_contracts",
            setupIntentClientSecret: nil,
            stripeSdk: sdk,
            requests: sdk.customerSheetRequests,
            apiClient: .shared
        )
        let calls: [(name: String, run: () async throws -> Void)] = [
            ("attach", { try await adapter.attachPaymentMethod("pm_bridge_contracts") }),
            ("detach", { try await adapter.detachPaymentMethod(paymentMethodId: "pm_bridge_contracts") }),
        ]
        var roots: [String: Any?] = [:]
        for call in calls {
            var outcome: String?
            Task { @MainActor in
                do {
                    try await call.run()
                    outcome = "completed"
                } catch {
                    outcome = error.localizedDescription
                }
            }
            spinMainRunLoop { emitter.events[call.name] != nil }
            let answer = NSMutableDictionary(dictionary: response)
            answer["requestId"] = (emitter.events[call.name] as? [String: Any])?["requestId"]
            let resolution = Resolution()
            sdk.customerSheetRequestCallback(
                response: answer,
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            spinMainRunLoop { outcome != nil }
            roots["result"] = resolution.result
            roots[call.name] = outcome
        }
        return BridgeObservation(roots: roots)
    }

    private static func customerSessionClientSecretCallback(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let answer = try require(fixture.dictionary("customerSessionClientSecret"), "customerSessionClientSecret")
        let resolution = Resolution()
        StripeReactNativePayments.StripeSdkImpl().clientSecretProviderCustomerSessionClientSecretCallback(
            customerSessionClientSecretDict: answer,
            resolver: resolution.resolve,
            rejecter: resolution.reject
        )
        return BridgeObservation(roots: ["result": resolution.wait().result])
    }

    /// presentCustomerSheet with a sheet initialised: the delay the module schedules the timeout
    /// with, and what it resolves when that work runs while the sheet is up. The sheet loads
    /// through the failing API, and the runner waits for UIKit to finish dismissing it.
    private static func presentedSheetTimeout(_ params: NSDictionary) -> [String: Any] {
        withFailingStripeAPI {
            let sdk = StripeReactNativePayments.StripeSdkImpl()
            let timedOut = Gate()
            sdk.customerSheet = CustomerSheet(
                configuration: CustomerSheet.Configuration(),
                customer: StripeCustomerAdapter(customerEphemeralKeyProvider: {
                    await timedOut.wait()
                    return CustomerEphemeralKey(customerId: "cus_bridge_contracts", ephemeralKeySecret: "ek_test_bridge_contracts")
                })
            )
            var scheduled: (delay: TimeInterval, work: () -> Void)?
            sdk.scheduleOnMain = { scheduled = ($0, $1) }
            let resolution = Resolution()
            sdk.presentCustomerSheet(params: params, resolver: resolution.resolve, rejecter: resolution.reject)
            // The load waits for the timeout. Otherwise a failed load can answer first,
            // and the first answer is the one that counts.
            spinMainRunLoop {
                scheduled != nil && sdk.customerSheetViewController?.presentedViewController != nil
            }
            scheduled?.work()
            let result = resolution.result
            timedOut.open()
            spinMainRunLoop { sdk.customerSheetViewController?.presentedViewController == nil }
            return [
                "scheduledMillis": scheduled.map { Int(($0.delay * 1000).rounded()) } as Any,
                "result": result as Any,
            ]
        }
    }

    /// Holds async work until the runner opens it.
    @MainActor
    private final class Gate {
        private var isOpen = false
        private var waiting: [CheckedContinuation<Void, Never>] = []

        nonisolated init() {}

        func wait() async {
            if isOpen { return }
            await withCheckedContinuation { waiting.append($0) }
        }

        func open() {
            isOpen = true
            waiting.forEach { $0.resume() }
            waiting = []
        }
    }

    private static func spinMainRunLoop(until done: () -> Bool) {
        let deadline = Date().addingTimeInterval(5)
        while !done() && Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
    }

    /// The prop names CustomerSheetUtils maps from.
    private static let presentationStyleNames: [UIModalPresentationStyle: String] = [
        .fullScreen: "fullscreen", .pageSheet: "pageSheet", .formSheet: "formSheet",
        .automatic: "automatic", .overFullScreen: "overFullScreen", .popover: "popover",
    ]
    private static let transitionStyleNames: [UIModalTransitionStyle: String] = [
        .flipHorizontal: "flip", .partialCurl: "curl", .crossDissolve: "dissolve", .coverVertical: "slide",
    ]

    private static func initCustomerSheet(_ fixture: BridgeFixture) throws -> BridgeObservation {
        try withFailingStripeAPI {
            try initCustomerSheetWithFailingAPI(fixture)
        }
    }

    private static func initCustomerSheetWithFailingAPI(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let resolution = Resolution()
        sdk.initCustomerSheet(
            params: try require(fixture.dictionary("params"), "params"),
            customerAdapterOverrides: try require(fixture.dictionary("customerAdapterOverrides"), "customerAdapterOverrides"),
            client: fixture.dictionary("client"),
            resolver: resolution.resolve,
            rejecter: resolution.reject
        )
        let configuration = sdk.customerSheetConfiguration
        return BridgeObservation(
            roots: [
                "result": resolution.result,
                "configuration": configuration,
                // CustomerSheet.Configuration.style is computed from a private styleRawValue.
                "style": "\(configuration.style)",
                "preferredNetworks": configuration.preferredNetworks?.map(cardBrandName),
                "customerAdapter": sdk.customerAdapter,
                "customerSheet": sdk.customerSheet,
            ],
            aliases: [
                "configuration.style": "style",
                "configuration.preferredNetworks": "preferredNetworks",
                "intentConfiguration": "customerSheet.customerSheetIntentConfiguration",
            ]
        )
    }

    /// Both Platform Pay entry points build the PKPaymentRequest the same way before presenting a sheet.
    /// A call with no client uses the identifier `initialise` stored. A passed client uses its own.
    private static func applePayRequest(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let applePay = try require(fixture.dictionary("params")?["applePay"] as? NSDictionary, "params.applePay")
        let client = STPAPIClient.shared
        let savedProcess = StripeClientHolder.process
        let saved = (client.publishableKey, client.stripeAccount, client.appInfo, StripeAPI.defaultPublishableKey)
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
            client.publishableKey = saved.0
            client.stripeAccount = saved.1
            client.appInfo = saved.2
            StripeAPI.defaultPublishableKey = saved.3
        }
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let resolution = Resolution()
        StripeSdkModule.shared.initialise(params: [
            "publishableKey": "pk_test_bridge_contracts",
            "merchantIdentifier": "merchant.com.stripe.bridge",
            "appInfo": ["name": "bridge-contracts"],
        ], resolver: resolution.resolve, rejecter: resolution.reject)
        let merchantIdentifier = sdk.merchantIdentifierForPlatformPayCreate(fixture.dictionary("client"))
        let (error, request) = ApplePayUtils.createPaymentRequest(
            merchantIdentifier: merchantIdentifier,
            params: applePay
        )
        return BridgeObservation(roots: ["applePayRequest": request, "result": error])
    }

    private static func presentPlatformPayCall(_ fixture: BridgeFixture) throws -> BridgeObservation {
        if fixture.dictionary("params")?["applePay"] == nil {
            let params = try require(fixture.dictionary("params"), "params")
            return paymentsModuleResult { sdk, resolution in
                sdk.presentPlatformPay(
                    params: params,
                    client: fixture.dictionary("client"),
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
        }
        let applePay = try require(fixture.dictionary("params")?["applePay"] as? NSDictionary, "params.applePay")
        let merchantIdentifier = StripeReactNativePayments.StripeSdkImpl().merchantIdentifierForPlatformPayCreate(
            fixture.dictionary("client")
        )
        let (error, request) = ApplePayUtils.createPaymentRequest(
            merchantIdentifier: merchantIdentifier,
            params: applePay
        )
        return BridgeObservation(roots: ["applePayRequest": request, "result": error])
    }

    private static func platformPayIntentCreationCallback(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let result = try require(fixture.dictionary("result"), "result")
        return paymentsModuleResult { sdk, resolution in
            sdk.platformPayIntentCreationCallback(
                result: result,
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
        }
    }

    private static func platformPaySheetUpdateCallback(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let result = try require(fixture.dictionary("result"), "result")
        return paymentsModuleResult { sdk, resolution in
            sdk.platformPaySheetUpdateCallback(
                result: result,
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
        }
    }

    private static func updatePlatformPaySheet(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let shippingMethods = fixture.array("shippingMethods") ?? []
        var update: PKPaymentRequestShippingMethodUpdate?
        // A fixture with shipping methods stands for a pending shipping-method change.
        if shippingMethods.count > 0 {
            sdk.shippingMethodUpdateCompletion = { update = $0 }
        }
        let resolution = Resolution()
        sdk.updatePlatformPaySheet(
            summaryItems: fixture.array("summaryItems") ?? [],
            shippingMethods: shippingMethods,
            errors: fixture.array("errors") as? [NSDictionary] ?? [],
            resolver: resolution.resolve,
            rejecter: resolution.reject
        )
        return BridgeObservation(roots: [
            "result": resolution.result,
            "summaryItems": sdk.applePaySummaryItems,
            "shippingMethods": sdk.applePayShippingMethods,
            "shippingMethodUpdate": update,
            "shippingAddressErrors": (sdk.applePayShippingAddressErrors ?? []).map(\.localizedDescription),
        ])
    }
}
