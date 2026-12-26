import Foundation
import React
@testable import stripe_react_native
@_spi(STP) import StripeCore
@_spi(STP) import StripePayments
import StripeReactNativeCore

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
        "StripeSdk.initialise": initialise,
    ]

    struct MissingInput: Error { let name: String }

    static func require<T>(_ value: T?, _ name: String) throws -> T {
        guard let value else { throw MissingInput(name: name) }
        return value
    }

    /// Calls a StripeSdkImpl method that resolves before any network call.
    static func moduleResult(_ call: (StripeSdkImpl, Resolution) -> Void) -> BridgeObservation {
        let resolution = Resolution()
        call(StripeSdkImpl(), resolution)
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

    private static func initialise(_ fixture: BridgeFixture) throws -> BridgeObservation {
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

            let sdk = StripeSdkImpl()
            let resolution = Resolution()
            sdk.initialise(params: try require(fixture.dictionary("params"), "params"), resolver: resolution.resolve, rejecter: resolution.reject)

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
}
