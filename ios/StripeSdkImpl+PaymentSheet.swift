//
//  StripeSdk+PaymentSheet.swift
//  stripe-react-native
//
//  Created by Charles Cruzan on 1/6/23.
//

import Foundation
import React
@_spi(ExperimentalAllowsRemovalOfLastSavedPaymentMethodAPI) @_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet

/// One native Payment Sheet. A superseded session cannot present or confirm the replacement.
final class PaymentSheetSession {
    let generation: UInt
    let apiClient: STPAPIClient
    let intentIdentity: String
    var sheet: PaymentSheet?
    var flowController: PaymentSheet.FlowController?
    var confirmSurfaceId: String?
    var superseded = false

    init(generation: UInt, apiClient: STPAPIClient, intentIdentity: String) {
        self.generation = generation
        self.apiClient = apiClient
        self.intentIdentity = intentIdentity
    }
}

extension StripeSdkImpl {
    internal func buildPaymentSheetConfiguration(
            params: NSDictionary,
            client: NSDictionary? = nil
    ) -> (error: NSDictionary?, configuration: PaymentSheet.Configuration?) {
        var configuration = PaymentSheet.Configuration()

        configuration.primaryButtonLabel = params["primaryButtonLabel"] as? String

        if let appearanceParams = params["appearance"] as? NSDictionary {
            do {
                configuration.appearance = try PaymentSheetAppearance.buildAppearanceFromParams(userParams: appearanceParams)
            } catch {
                return(error: Errors.createError(ErrorType.Failed, error.localizedDescription), configuration: nil)
            }
        }

        if let applePayParams = params["applePay"] as? NSDictionary {
            do {
                configuration.applePay = try ApplePayUtils.buildPaymentSheetApplePayConfig(
                    merchantIdentifier: merchantIdentifier(for: client),
                    merchantCountryCode: applePayParams["merchantCountryCode"] as? String,
                    paymentSummaryItems: applePayParams["cartItems"] as? [[String: Any]],
                    buttonType: applePayParams["buttonType"] as? NSNumber,
                    customHandlers: buildCustomerHandlersForPaymentSheet(applePayParams: applePayParams)
                )
            } catch {
                return(error: Errors.createError(ErrorType.Failed, error.localizedDescription), configuration: nil)
            }
        }

        if let linkParams = params["link"] as? NSDictionary {
            do {
              let display = StripeSdkImpl.mapToLinkDisplay(value: linkParams["display"] as? String)
              configuration.link = PaymentSheet.LinkConfiguration(display: display)
            } catch {
                return(error: Errors.createError(ErrorType.Failed, error.localizedDescription), configuration: nil)
            }
        }

        if let merchantDisplayName = params["merchantDisplayName"] as? String {
            configuration.merchantDisplayName = merchantDisplayName
        }

        if let returnURL = params["returnURL"] as? String {
            configuration.returnURL = returnURL
        }

        if let allowsDelayedPaymentMethods = params["allowsDelayedPaymentMethods"] as? Bool {
            configuration.allowsDelayedPaymentMethods = allowsDelayedPaymentMethods
        }

        if let removeSavedPaymentMethodMessage = params["removeSavedPaymentMethodMessage"] as? String {
            configuration.removeSavedPaymentMethodMessage = removeSavedPaymentMethodMessage
        }

        if let billingConfigParams = params["billingDetailsCollectionConfiguration"] as? [String: Any?] {
            configuration.billingDetailsCollectionConfiguration.name = StripeSdkImpl.mapToCollectionMode(str: billingConfigParams["name"] as? String)
            configuration.billingDetailsCollectionConfiguration.phone = StripeSdkImpl.mapToCollectionMode(str: billingConfigParams["phone"] as? String)
            configuration.billingDetailsCollectionConfiguration.email = StripeSdkImpl.mapToCollectionMode(str: billingConfigParams["email"] as? String)
            configuration.billingDetailsCollectionConfiguration.address = StripeSdkImpl.mapToAddressCollectionMode(str: billingConfigParams["address"] as? String)
            configuration.billingDetailsCollectionConfiguration.attachDefaultsToPaymentMethod = billingConfigParams["attachDefaultsToPaymentMethod"] as? Bool == true
        }

        if let defaultBillingDetails = params["defaultBillingDetails"] as? [String: Any?] {
            configuration.defaultBillingDetails.name = defaultBillingDetails["name"] as? String
            configuration.defaultBillingDetails.email = defaultBillingDetails["email"] as? String
            configuration.defaultBillingDetails.phone = defaultBillingDetails["phone"] as? String

            if let address = defaultBillingDetails["address"] as? [String: String] {
            configuration.defaultBillingDetails.address = .init(city: address["city"],
                                                                country: address["country"],
                                                                line1: address["line1"],
                                                                line2: address["line2"],
                                                                postalCode: address["postalCode"],
                                                                state: address["state"])
            }

        }

        if let defaultShippingDetails = params["defaultShippingDetails"] as? NSDictionary {
            configuration.shippingDetails = {
                return AddressSheetUtils.buildAddressDetails(params: defaultShippingDetails)
            }
        }

        if #available(iOS 13.0, *) {
            if let style = params["style"] as? String {
                configuration.style = Mappers.mapToUserInterfaceStyle(style)
            }
        }

        if let customerId = params["customerId"] as? String {
            var customerEphemeralKeySecret = params["customerEphemeralKeySecret"] as? String
            var customerClientSecret = params["customerSessionClientSecret"] as? String
            if let customerEphemeralKeySecret, let customerClientSecret {
                return(error: Errors.createError(ErrorType.Failed, "`customerEphemeralKeySecret` and `customerSessionClientSecret` cannot both be set"), configuration: nil)
            } else if let customerEphemeralKeySecret {
                if !Errors.isEKClientSecretValid(clientSecret: customerEphemeralKeySecret) {
                    return(error: Errors.createError(ErrorType.Failed, "`customerEphemeralKeySecret` format does not match expected client secret formatting."), configuration: nil)
                }
                configuration.customer = .init(id: customerId, ephemeralKeySecret: customerEphemeralKeySecret)
            } else if let customerClientSecret {
                configuration.customer = .init(id: customerId, customerSessionClientSecret: customerClientSecret)
            }
        }

        if let preferredNetworksAsInts = params["preferredNetworks"] as? [Int] {
            configuration.preferredNetworks = preferredNetworksAsInts.map(Mappers.intToCardBrand).compactMap { $0 }
        }

        if let allowsRemovalOfLastSavedPaymentMethod = params["allowsRemovalOfLastSavedPaymentMethod"] as? Bool {
            configuration.allowsRemovalOfLastSavedPaymentMethod = allowsRemovalOfLastSavedPaymentMethod
        }

        if let opensCardScannerAutomatically = params["opensCardScannerAutomatically"] as? Bool {
            configuration.opensCardScannerAutomatically = opensCardScannerAutomatically
        }

        if let paymentMethodOrder = params["paymentMethodOrder"] as? [String] {
            configuration.paymentMethodOrder = paymentMethodOrder
        }

        switch params["paymentMethodLayout"] as? String? {
        case "Horizontal":
            configuration.paymentMethodLayout = .horizontal
        case "Vertical":
            configuration.paymentMethodLayout = .vertical
        default:
            configuration.paymentMethodLayout = .automatic
        }

        configuration.cardBrandAcceptance = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        if let allowedCardFundingTypes = StripeSdkImpl.computeAllowedCardFundingTypes(params: params) {
            configuration.allowedCardFundingTypes = allowedCardFundingTypes
        }

        // Parse custom payment method configuration
        if let customPaymentMethodConfig = params["customPaymentMethodConfiguration"] as? [String: Any] {
            configuration.customPaymentMethodConfiguration = StripeSdkImpl.buildCustomPaymentMethodConfiguration(
            from: customPaymentMethodConfig,
            sdkImpl: self,
            confirmSurfaceId: params["confirmSurfaceId"] as? String
          )
        }

        if let termsDisplay = StripeSdkImpl.mapToTermsDisplay(params: params) {
            configuration.termsDisplay = termsDisplay
        }

        return (nil, configuration)
    }

    static func paymentSheetIntentIdentity(_ params: NSDictionary) -> String {
        if let secret = params["paymentIntentClientSecret"] as? String, !secret.isEmpty {
            return "payment_intent:" + secret
        }
        if let secret = params["setupIntentClientSecret"] as? String, !secret.isEmpty {
            return "setup_intent:" + secret
        }
        if let intent = params["intentConfiguration"] as? NSDictionary {
            let mode = intent["mode"] as? NSDictionary
            let type = mode?["type"] as? String ?? ""
            let amount = (mode?["amount"] as? NSNumber)?.stringValue ?? ""
            let currency = mode?["currencyCode"] as? String ?? ""
            return "intent:\(type):\(amount):\(currency)"
        }
        return "unknown"
    }

    func reservePaymentSheetGeneration() -> UInt {
        let generation = max(paymentSheetGeneration, reservedPaymentSheetGeneration) &+ 1
        reservedPaymentSheetGeneration = generation
        return generation
    }

    func releaseReservedPaymentSheetGeneration(_ generation: UInt) {
        // High-water mark. A failed create leaves the reservation in place.
        if generation > reservedPaymentSheetGeneration {
            reservedPaymentSheetGeneration = generation
        }
    }

    /// Makes `generation` the current sheet when it is still the newest reserved create.
    /// A completion behind that mark does not publish or retire the newer surface.
    /// A failed init never calls this, so the previous sheet stays current.
    @discardableResult
    func commitPaymentSheetSession(
        generation: UInt,
        apiClient: STPAPIClient,
        intentIdentity: String
    ) -> PaymentSheetSession? {
        guard generation > paymentSheetGeneration, generation >= reservedPaymentSheetGeneration else {
            return nil
        }
        reservedPaymentSheetGeneration = generation
        let retiredSurface = paymentSheetSession?.confirmSurfaceId
        paymentSheetGeneration = generation
        paymentSheetSession?.superseded = true
        paymentSheetSession?.sheet = nil
        paymentSheetSession?.flowController = nil
        let previousIntent = paymentSheetIntentCreationCallback
        paymentSheetIntentCreationCallback = nil
        previousIntent?(.failure(ConfirmationError(errorMessage: "This Payment Sheet is no longer active.")))
        let previousToken = paymentSheetConfirmationTokenIntentCreationCallback
        paymentSheetConfirmationTokenIntentCreationCallback = nil
        previousToken?(.failure(ConfirmationError(errorMessage: "This Payment Sheet is no longer active.")))
        if let retiredSurface, !retiredSurface.isEmpty {
            failPendingConfirms(surfaceId: retiredSurface, message: "This Payment Sheet is no longer active.")
        }
        let session = PaymentSheetSession(
            generation: generation,
            apiClient: apiClient,
            intentIdentity: intentIdentity
        )
        paymentSheetSession = session
        paymentSheet = nil
        paymentSheetFlowController = nil
        return session
    }

    @discardableResult
    func beginPaymentSheetSession(apiClient: STPAPIClient, intentIdentity: String) -> PaymentSheetSession {
        commitPaymentSheetSession(
            generation: reservePaymentSheetGeneration(),
            apiClient: apiClient,
            intentIdentity: intentIdentity
        )!
    }

    func paymentSheetSurfaceError(requestedSurfaceId: String?) -> NSDictionary? {
        guard let requestedSurfaceId, !requestedSurfaceId.isEmpty else { return nil }
        guard let session = paymentSheetSession,
              !session.superseded,
              session.confirmSurfaceId == requestedSurfaceId else {
            return Errors.createError(ErrorType.Failed, "This Payment Sheet is no longer active.")
        }
        return nil
    }

    func claimPaymentSheetSession(generation: UInt) -> PaymentSheetSession? {
        guard let session = paymentSheetSession,
              !session.superseded,
              session.generation == generation,
              generation == paymentSheetGeneration else {
            return nil
        }
        return session
    }

    /// Installs a deferred-intent callback only for the sheet generation that created it.
    @discardableResult
    func assignPaymentSheetIntentCallback(
        generation: UInt?,
        _ callback: @escaping (Result<String, Error>) -> Void
    ) -> Bool {
        guard generation == nil || generation == paymentSheetGeneration else { return false }
        paymentSheetIntentCreationCallback = callback
        return true
    }

    @discardableResult
    func assignPaymentSheetConfirmationTokenCallback(
        generation: UInt?,
        _ callback: @escaping (Result<String, Error>) -> Void
    ) -> Bool {
        guard generation == nil || generation == paymentSheetGeneration else { return false }
        paymentSheetConfirmationTokenIntentCreationCallback = callback
        return true
    }

    func paymentSheetInactiveError(for session: PaymentSheetSession) -> NSDictionary? {
        guard session === paymentSheetSession, !session.superseded else {
            return Errors.createError(ErrorType.Failed, "This Payment Sheet is no longer active.")
        }
        return nil
    }

    internal func preparePaymentSheetInstance(
        params: NSDictionary,
        configuration: PaymentSheet.Configuration,
        resolve: @escaping RCTPromiseResolveBlock
    ) {
        if rejectIfNotInstalled(resolve) {
            return
        }

        func handlePaymentSheetFlowControllerResult(
            result: Result<PaymentSheet.FlowController, Error>,
            generation: UInt
        ) {
            switch result {
            case .failure(let error):
                resolve(Errors.createError(ErrorType.Failed, error as NSError))
            case .success(let paymentSheetFlowController):
                guard let session = self.claimPaymentSheetSession(generation: generation) else {
                    resolve(Errors.createError(ErrorType.Failed, "This Payment Sheet is no longer active."))
                    return
                }
                session.flowController = paymentSheetFlowController
                session.sheet = nil
                self.paymentSheetFlowController = paymentSheetFlowController
                self.paymentSheet = nil
                var result: NSDictionary?
                if let paymentOption = paymentSheetFlowController.paymentOption {
                    result = [
                        "label": paymentOption.label,
                        "image": paymentOption.image.pngData()?.base64EncodedString() ?? "",
                    ]
                }
                resolve(Mappers.createResult("paymentOption", result))
            }
        }

        func commitBuiltSheet(generation: UInt) -> Bool {
            guard commitPaymentSheetSession(
                generation: generation,
                apiClient: configuration.apiClient,
                intentIdentity: Self.paymentSheetIntentIdentity(params)
            ) != nil else {
                return false
            }
            paymentSheetSession?.confirmSurfaceId = params["confirmSurfaceId"] as? String
            return true
        }

        func installWhenReady(_ sheet: PaymentSheet, generation: UInt) {
            guard commitBuiltSheet(generation: generation) else {
                resolve(Errors.createError(ErrorType.Failed, "This Payment Sheet is no longer active."))
                return
            }
            installPaymentSheet(sheet, generation: generation)
            resolve([])
        }

        func createFlowControllerWhenReady(
            generation: UInt,
            create: (@escaping (Result<PaymentSheet.FlowController, Error>) -> Void) -> Void
        ) {
            create { result in
                switch result {
                case .failure(let error):
                    self.releaseReservedPaymentSheetGeneration(generation)
                    resolve(Errors.createError(ErrorType.Failed, error as NSError))
                case .success:
                    guard commitBuiltSheet(generation: generation) else {
                        resolve(Errors.createError(ErrorType.Failed, "This Payment Sheet is no longer active."))
                        return
                    }
                    handlePaymentSheetFlowControllerResult(result: result, generation: generation)
                }
            }
        }

        if let paymentIntentClientSecret = params["paymentIntentClientSecret"] as? String {
            if !Errors.isPIClientSecretValid(clientSecret: paymentIntentClientSecret) {
                resolve(Errors.createError(ErrorType.Failed, "`secret` format does not match expected client secret formatting."))
                return
            }

            if params["customFlow"] as? Bool == true {
                let generation = reservePaymentSheetGeneration()
                createFlowControllerWhenReady(generation: generation) { completion in
                    PaymentSheet.FlowController.create(
                        paymentIntentClientSecret: paymentIntentClientSecret,
                        configuration: configuration
                    ) { result in
                        completion(result)
                    }
                }
            } else {
                let sheet = PaymentSheet(paymentIntentClientSecret: paymentIntentClientSecret, configuration: configuration)
                installWhenReady(sheet, generation: reservePaymentSheetGeneration())
            }
        } else if let setupIntentClientSecret = params["setupIntentClientSecret"] as? String {
            if !Errors.isSetiClientSecretValid(clientSecret: setupIntentClientSecret) {
                resolve(Errors.createError(ErrorType.Failed, "`secret` format does not match expected client secret formatting."))
                return
            }

            if params["customFlow"] as? Bool == true {
                let generation = reservePaymentSheetGeneration()
                createFlowControllerWhenReady(generation: generation) { completion in
                    PaymentSheet.FlowController.create(
                        setupIntentClientSecret: setupIntentClientSecret,
                        configuration: configuration
                    ) { result in
                        completion(result)
                    }
                }
            } else {
                let sheet = PaymentSheet(setupIntentClientSecret: setupIntentClientSecret, configuration: configuration)
                installWhenReady(sheet, generation: reservePaymentSheetGeneration())
            }
        } else {
            guard let intentConfiguration = params["intentConfiguration"] as? NSDictionary else {
                resolve(Errors.createError(ErrorType.Failed, "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration` is required"))
                return
            }
            // Reserve the generation the callbacks close over, but leave the current sheet in place until create succeeds.
            let generation = reservePaymentSheetGeneration()
            let intentConfig: PaymentSheet.IntentConfiguration
            switch buildIntentConfiguration(
                intentConfigurationParams: intentConfiguration,
                sheetGeneration: generation,
                confirmSurfaceId: params["confirmSurfaceId"] as? String
            ) {
            case .success(let builtIntentConfig):
                intentConfig = builtIntentConfig
            case .failure(let error):
                releaseReservedPaymentSheetGeneration(generation)
                resolve(Errors.createError(ErrorType.Failed, error.message))
                return
            }

            if params["customFlow"] as? Bool == true {
                createFlowControllerWhenReady(generation: generation) { completion in
                    PaymentSheet.FlowController.create(
                        intentConfiguration: intentConfig,
                        configuration: configuration
                    ) { result in
                        completion(result)
                    }
                }
            } else {
                let sheet = PaymentSheet(intentConfiguration: intentConfig, configuration: configuration)
                installWhenReady(sheet, generation: generation)
            }
        }
    }

    private func installPaymentSheet(_ sheet: PaymentSheet, generation: UInt) {
        guard let session = claimPaymentSheetSession(generation: generation) else { return }
        session.sheet = sheet
        session.flowController = nil
        paymentSheet = sheet
        paymentSheetFlowController = nil
    }

    internal static func computeCardBrandAcceptance(params: NSDictionary, key: String = "cardBrandAcceptance") -> PaymentSheet.CardBrandAcceptance {
      if let cardBrandAcceptanceParams = params[key] as? NSDictionary {
          if let filter = cardBrandAcceptanceParams["filter"] as? String {
              switch filter {
              case "all":
                return .all
              case "allowed":
                  if let brands = cardBrandAcceptanceParams["brands"] as? [String] {
                      let cardBrands = brands.compactMap { mapToCardBrandCategory(brand: $0) }
                    return .allowed(brands: cardBrands)
                  }
              case "disallowed":
                  if let brands = cardBrandAcceptanceParams["brands"] as? [String] {
                      let cardBrands = brands.compactMap { mapToCardBrandCategory(brand: $0) }
                    return .disallowed(brands: cardBrands)
                  }
              default:
                  break
              }
          }
      }

      return .all
    }

    private static func mapToCardBrandCategory(brand: String) -> PaymentSheet.CardBrandAcceptance.BrandCategory? {
        switch brand {
        case "visa":
            return .visa
        case "mastercard":
            return .mastercard
        case "amex":
            return .amex
        case "discover":
            return .discover
        default:
            return nil
        }
    }

    internal static func computeAllowedCardFundingTypes(params: NSDictionary) -> PaymentSheet.CardFundingType? {
        guard let cardFundingFiltering = params["cardFundingFiltering"] as? NSDictionary,
              let allowedTypes = cardFundingFiltering["allowedCardFundingTypes"] as? [String] else {
            return nil
        }

        var result: PaymentSheet.CardFundingType = []
        for type in allowedTypes {
            switch type {
            case "debit":
                result.insert(.debit)
            case "credit":
                result.insert(.credit)
            case "prepaid":
                result.insert(.prepaid)
            case "unknown":
                result.insert(.unknown)
            default:
                break
            }
        }
        return result.isEmpty ? nil : result
    }

    static func mapCaptureMethod(_ captureMethod: String?) -> PaymentSheet.IntentConfiguration.CaptureMethod {
        if let captureMethod = captureMethod {
            switch captureMethod {
            case "Automatic": return PaymentSheet.IntentConfiguration.CaptureMethod.automatic
            case "Manual": return PaymentSheet.IntentConfiguration.CaptureMethod.manual
            case "AutomaticAsync": return PaymentSheet.IntentConfiguration.CaptureMethod.automaticAsync
            default: return PaymentSheet.IntentConfiguration.CaptureMethod.automatic
            }
        }
        return PaymentSheet.IntentConfiguration.CaptureMethod.automatic
    }

    /// Returns an error message if `mode.type` is not `payment` or `setup`, or if `amount` or `currencyCode` is missing for `payment`.
    static func validateModeType(_ modeParams: NSDictionary) -> String? {
        let type = modeParams["type"] as? String
        if type == "payment" {
            if modeParams["amount"] as? NSNumber == nil {
                return "You must provide a value to `intentConfiguration.mode.amount`"
            }
            if modeParams["currencyCode"] as? String == nil {
                return "You must provide a value to `intentConfiguration.mode.currencyCode`"
            }
            return nil
        }
        if type == "setup" { return nil }
        return "`intentConfiguration.mode.type` must be either 'payment' or 'setup', but was '\(type ?? "nil")'"
    }

    struct IntentConfigurationParamsError: Error {
        let message: String
    }

    func buildIntentConfiguration(
        intentConfigurationParams: NSDictionary,
        sheetGeneration: UInt? = nil,
        confirmSurfaceId: String? = nil
    ) -> Result<PaymentSheet.IntentConfiguration, IntentConfigurationParamsError> {
        guard let modeParams = intentConfigurationParams["mode"] as? NSDictionary else {
            return .failure(IntentConfigurationParamsError(message: "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration.mode` is required"))
        }
        let hasConfirmHandler = intentConfigurationParams.object(forKey: "confirmHandler") != nil
        let hasConfirmationTokenHandler = intentConfigurationParams.object(forKey: "confirmationTokenConfirmHandler") != nil

        if !hasConfirmHandler && !hasConfirmationTokenHandler {
            return .failure(IntentConfigurationParamsError(message: "You must provide either `intentConfiguration.confirmHandler` or `intentConfiguration.confirmationTokenConfirmHandler` if you are not passing an intent client secret"))
        }

        if hasConfirmHandler && hasConfirmationTokenHandler {
            return .failure(IntentConfigurationParamsError(message: "You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both"))
        }
        if let modeError = StripeSdkImpl.validateModeType(modeParams) {
            return .failure(IntentConfigurationParamsError(message: modeError))
        }
        let captureMethodString = modeParams["captureMethod"] as? String
        return .success(buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: intentConfigurationParams["paymentMethodTypes"] as? [String],
            allowedPaymentMethodTypes: intentConfigurationParams["allowedPaymentMethodTypes"] as? [String],
            excludedPaymentMethodTypes: intentConfigurationParams["excludedPaymentMethodTypes"] as? [String],
            onBehalfOf: intentConfigurationParams["onBehalfOf"] as? String,
            captureMethod: StripeSdkImpl.mapCaptureMethod(captureMethodString),
            useConfirmationTokenCallback: hasConfirmationTokenHandler,
            sheetGeneration: sheetGeneration,
            confirmSurfaceId: confirmSurfaceId
        ))
    }

    func buildIntentConfiguration(
        modeParams: NSDictionary,
        paymentMethodTypes: [String]?,
        allowedPaymentMethodTypes: [String]? = nil,
        excludedPaymentMethodTypes: [String]? = nil,
        onBehalfOf: String?,
        captureMethod: PaymentSheet.IntentConfiguration.CaptureMethod,
        useConfirmationTokenCallback: Bool,
        sheetGeneration: UInt? = nil,
        confirmSurfaceId: String? = nil
    ) -> PaymentSheet.IntentConfiguration {
        var mode: PaymentSheet.IntentConfiguration.Mode
        if modeParams["type"] as? String == "payment" {
            mode = PaymentSheet.IntentConfiguration.Mode.payment(
                amount: modeParams["amount"] as? Int ?? 0,
                currency: modeParams["currencyCode"] as? String ?? "",
                setupFutureUsage: StripeSdkImpl.setupFutureUsageFromString(from: modeParams["setupFutureUsage"] as? String ?? ""),
                captureMethod: captureMethod,
                paymentMethodOptions: StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: modeParams["paymentMethodOptions"] as? NSDictionary ?? [:])
            )
        } else {
            mode = PaymentSheet.IntentConfiguration.Mode.setup(
                currency: modeParams["currencyCode"] as? String,
                setupFutureUsage: modeParams["setupFutureUsage"] as? String == "OffSession" ? .offSession : .onSession
            )
        }

        var intentConfiguration: PaymentSheet.IntentConfiguration
        if useConfirmationTokenCallback {
            intentConfiguration = PaymentSheet.IntentConfiguration.init(
                mode: mode,
                paymentMethodTypes: paymentMethodTypes,
                onBehalfOf: onBehalfOf,
                confirmationTokenConfirmHandler: { confirmationToken in
                    return try await withCheckedThrowingContinuation { continuation in
                        guard sheetGeneration == nil || sheetGeneration == self.paymentSheetGeneration else {
                            continuation.resume(throwing: CancellationError())
                            return
                        }
                        self.emitOwnedConfirmationToken(
                            surfaceId: confirmSurfaceId,
                            payload: [
                                "confirmationToken": Mappers.mapFromConfirmationToken(confirmationToken) ?? NSNull()
                            ],
                            callback: { result in
                                switch result {
                                case .success(let clientSecret):
                                    continuation.resume(returning: clientSecret)
                                case .failure(let error):
                                    continuation.resume(throwing: error)
                                }
                            }
                        )
                    }
                })
        } else {
            intentConfiguration = PaymentSheet.IntentConfiguration.init(
                mode: mode,
                paymentMethodTypes: paymentMethodTypes,
                onBehalfOf: onBehalfOf,
                confirmHandler: { paymentMethod, shouldSavePaymentMethod, intentCreationCallback in
                    guard sheetGeneration == nil || sheetGeneration == self.paymentSheetGeneration else {
                        intentCreationCallback(.failure(ConfirmationError(errorMessage: "This Payment Sheet is no longer active.")))
                        return
                    }
                    self.emitOwnedConfirmHandler(
                        surfaceId: confirmSurfaceId,
                        payload: [
                            "paymentMethod": Mappers.mapFromPaymentMethod(paymentMethod) ?? NSNull(),
                            "shouldSavePaymentMethod": shouldSavePaymentMethod,
                        ],
                        callback: intentCreationCallback
                    )
                })
        }
        intentConfiguration.allowedPaymentMethodTypes = allowedPaymentMethodTypes
        intentConfiguration.excludedPaymentMethodTypes = excludedPaymentMethodTypes
        return intentConfiguration
    }

    static func buildPaymentMethodOptions(paymentMethodOptionsParams: NSDictionary) -> PaymentSheet.IntentConfiguration.Mode.PaymentMethodOptions? {
        if let sfuDictionary = paymentMethodOptionsParams["setupFutureUsageValues"] as? NSDictionary {
            var setupFutureUsageValues: [STPPaymentMethodType: PaymentSheet.IntentConfiguration.SetupFutureUsage] = [:]

            for (paymentMethodCode, sfuValue) in sfuDictionary {
                if let paymentMethodCode = paymentMethodCode as? String,
                    let sfuString = sfuValue as? String {
                    let setupFutureUsage = setupFutureUsageFromString(from: sfuString)
                    let paymentMethodType = STPPaymentMethodType.fromIdentifier(paymentMethodCode)

                    if let setupFutureUsage = setupFutureUsage {
                        if paymentMethodType != .unknown {
                            setupFutureUsageValues[paymentMethodType] = setupFutureUsage
                        }
                    }
                }
            }

            if !setupFutureUsageValues.isEmpty {
                return PaymentSheet.IntentConfiguration.Mode.PaymentMethodOptions(setupFutureUsageValues: setupFutureUsageValues)
            }
        }

        return nil
    }

    static func setupFutureUsageFromString(from string: String) -> PaymentSheet.IntentConfiguration.SetupFutureUsage? {
        switch string {
        case "OnSession":
            return PaymentSheet.IntentConfiguration.SetupFutureUsage.onSession
        case "OffSession":
            return PaymentSheet.IntentConfiguration.SetupFutureUsage.offSession
        case "None":
            return PaymentSheet.IntentConfiguration.SetupFutureUsage.none
        default:
            return nil
        }
    }

    func buildCustomerHandlersForPaymentSheet(applePayParams: NSDictionary) -> PaymentSheet.ApplePayConfiguration.Handlers? {
        if applePayParams["request"] == nil {
            return nil
        }
        let authorizationResultHandler: PaymentSheet.ApplePayConfiguration.Handlers.AuthorizationResultHandler? = {
            guard applePayParams.object(forKey: "setOrderTracking") != nil else {
                return nil
            }
            return { result in
                await withCheckedContinuation { continuation in
                    // Set the handler first: this will be called from JS land after we `emitOnOrderTrackingCallback()`.
                    self.orderTrackingHandler = (result, { result in
                        continuation.resume(returning: result)
                    })
                    self.emitter?.emitOnOrderTrackingCallback()
                }
            }
        }()
        return PaymentSheet.ApplePayConfiguration.Handlers(paymentRequestHandler: { request in
            do {
                try request.configureRequestType(requestParams: applePayParams)
            } catch {
                // At this point, we can't resolve a promise with an error object, so our best option is to create a redbox error
                RCTMakeAndLogError(error.localizedDescription, nil, nil)
            }
            return request
        }, authorizationResultHandler: authorizationResultHandler)
    }

    internal static func mapToCollectionMode(str: String?) -> PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode {
        switch str {
        case "automatic":
            return .automatic
        case "never":
            return .never
        case "always":
            return .always
        default:
            return .automatic
        }
    }

    internal static func mapToAddressCollectionMode(str: String?) -> PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode {
        switch str {
        case "automatic":
            return .automatic
        case "never":
            return .never
        case "full":
            return .full
        default:
            return .automatic
        }
    }

    internal static func mapToTermsDisplay(params: NSDictionary) -> [STPPaymentMethodType: PaymentSheet.TermsDisplay]? {
        guard let termsDisplayDict = params["termsDisplay"] as? [String: String] else {
            return nil
        }

        var result: [STPPaymentMethodType: PaymentSheet.TermsDisplay] = [:]
        for (code, value) in termsDisplayDict {
            let paymentMethodType = STPPaymentMethodType.fromIdentifier(code)
            let termsDisplay: PaymentSheet.TermsDisplay? = switch value {
            case "never": .never
            case "automatic": .automatic
            default: nil
            }
            if paymentMethodType != .unknown, let termsDisplay {
                result[paymentMethodType] = termsDisplay
            }
        }

        return result.isEmpty ? nil : result
    }

    internal static func mapToLinkDisplay(value: String?) -> PaymentSheet.LinkConfiguration.Display {
        switch value {
        case "automatic":
            return .automatic
        case "never":
            return .never
        default:
            return .automatic
        }
    }

    // MARK: - Common Custom Payment Method Helper

    // Simple data structure for parsed custom payment method data
    struct ParsedCustomPaymentMethod {
      let id: String
      let subtitle: String?
      let disableBillingDetailCollection: Bool
    }

    // Simple parser that extracts data without type complexity
    static func parseCustomPaymentMethods(from config: [String: Any]) -> [ParsedCustomPaymentMethod] {
      guard let customMethods = config["customPaymentMethods"] as? [[String: Any]],
            !customMethods.isEmpty else { return [] }

      return customMethods.compactMap { methodDict in
        guard let id = methodDict["id"] as? String else { return nil }
        let subtitle = methodDict["subtitle"] as? String
        let disableBillingDetailCollection = methodDict["disableBillingDetailCollection"] as? Bool ?? true

        return ParsedCustomPaymentMethod(
          id: id,
          subtitle: subtitle,
          disableBillingDetailCollection: disableBillingDetailCollection
        )
      }
    }

    // Overload for NSDictionary
    static func parseCustomPaymentMethods(from config: NSDictionary) -> [ParsedCustomPaymentMethod] {
      guard let customPaymentMethods = config["customPaymentMethods"] as? NSArray,
            customPaymentMethods.count > 0 else { return [] }

      var parsedMethods: [ParsedCustomPaymentMethod] = []

      for customPaymentMethodData in customPaymentMethods {
        if let customPaymentMethodDict = customPaymentMethodData as? NSDictionary,
           let id = customPaymentMethodDict["id"] as? String {
          let subtitle = customPaymentMethodDict["subtitle"] as? String
          let disableBillingDetailCollection = customPaymentMethodDict["disableBillingDetailCollection"] as? Bool ?? true

          parsedMethods.append(ParsedCustomPaymentMethod(
            id: id,
            subtitle: subtitle,
            disableBillingDetailCollection: disableBillingDetailCollection
          ))
        }
      }

      return parsedMethods
    }

    private static func buildCustomPaymentMethodConfiguration(
      from config: [String: Any],
      sdkImpl: StripeSdkImpl,
      confirmSurfaceId: String?
    ) -> PaymentSheet.CustomPaymentMethodConfiguration? {
      let parsedMethods = parseCustomPaymentMethods(from: config)
      guard !parsedMethods.isEmpty else { return nil }

      let customMethods = parsedMethods.map { parsed in
         var cpm = PaymentSheet.CustomPaymentMethodConfiguration.CustomPaymentMethod(
          id: parsed.id,
          subtitle: parsed.subtitle
        )
        cpm.disableBillingDetailCollection = parsed.disableBillingDetailCollection
        return cpm
      }

      return .init(
        customPaymentMethods: customMethods,
        customPaymentMethodConfirmHandler: createCustomPaymentMethodConfirmHandler(
          sdkImpl: sdkImpl,
          confirmSurfaceId: confirmSurfaceId
        )
      )
    }

    // MARK: - Common Custom Payment Method Handler

    static func createCustomPaymentMethodConfirmHandler(
      sdkImpl: StripeSdkImpl?,
      confirmSurfaceId: String?
    ) -> PaymentSheet.CustomPaymentMethodConfiguration.CustomPaymentMethodConfirmHandler {
      return { customPaymentMethod, billingDetails in
        // Send event to JS with the custom payment method data
        let customPaymentMethodDict: [String: Any] = [
            "id": customPaymentMethod.id
        ]

        let billingDetailsDict = Mappers.mapFromBillingDetails(billingDetails: billingDetails)
        var payload: [String: Any] = [
          "customPaymentMethod": customPaymentMethodDict,
          "billingDetails": billingDetailsDict,
        ]
        if let confirmSurfaceId, !confirmSurfaceId.isEmpty {
          payload["confirmSurfaceId"] = confirmSurfaceId
        }

        // One continuation per confirm surface, so another flow cannot resume this one.
        return await withCheckedContinuation { continuation in
          sdkImpl?.registerCustomPaymentMethodContinuation(confirmSurfaceId: confirmSurfaceId) { result in
            continuation.resume(returning: result)
          }

          sdkImpl?.emitter?.emitOnCustomPaymentMethodConfirmHandlerCallback(payload)
        }
      }
    }

    func registerCustomPaymentMethodContinuation(
        confirmSurfaceId: String?,
        onResult: @escaping (PaymentSheetResult) -> Void
    ) {
        let displaced = customPaymentContinuations.add(confirmSurfaceId: confirmSurfaceId, resume: onResult)
        displaced?(.failed(error: ConfirmationError(errorMessage: "This Payment Sheet is no longer active.")))
    }

    func failCustomPaymentMethodContinuations(surfaceId: String?, message: String) {
        let waiting = customPaymentContinuations.remove(surfaceId: surfaceId)
        let failure = PaymentSheetResult.failed(error: ConfirmationError(errorMessage: message))
        waiting.forEach { $0(failure) }
    }

    /// Completes the continuation for this result's surface.
    /// A result with no surface id completes a continuation only when exactly one untagged continuation is waiting.
    /// Returns false when nothing is registered, so the legacy single callback can run.
    func deliverCustomPaymentMethodResult(
        _ result: NSDictionary,
        resolve: @escaping RCTPromiseResolveBlock
    ) -> Bool {
        switch customPaymentContinuations.take(confirmSurfaceId: result["confirmSurfaceId"] as? String) {
        case .idle:
            return false
        case .unmatched:
            resolve(Errors.createError(ErrorType.Failed, "Internal error: no custom payment method callback"))
            return true
        case .matched(let resume):
            resume(customPaymentSheetResult(from: result))
            resolve(NSNull())
            return true
        }
    }

    func customPaymentSheetResult(from result: NSDictionary) -> PaymentSheetResult {
        let status = result["status"] as? String ?? ""
        let errorMessage = result["error"] as? String
        switch status {
        case "completed":
            return .completed
        case "canceled":
            return .canceled
        case "failed":
            return .failed(error: ConfirmationError(errorMessage: errorMessage ?? "An unknown error occurred."))
        default:
            return .failed(error: ConfirmationError(errorMessage: "Unknown custom payment method result status"))
        }
    }

    private var customPaymentContinuations: CustomPaymentContinuationRegistry {
        customPaymentContinuationRegistryLock.lock()
        defer { customPaymentContinuationRegistryLock.unlock() }
        if let existing = objc_getAssociatedObject(self, &customPaymentContinuationRegistryKey) as? CustomPaymentContinuationRegistry {
            return existing
        }
        let created = CustomPaymentContinuationRegistry()
        objc_setAssociatedObject(
            self,
            &customPaymentContinuationRegistryKey,
            created,
            .OBJC_ASSOCIATION_RETAIN_NONATOMIC
        )
        return created
    }
}

private var customPaymentContinuationRegistryKey: UInt8 = 0
private let customPaymentContinuationRegistryLock = NSLock()

private final class CustomPaymentContinuationRegistry: NSObject {
    enum Delivery {
        case idle
        case unmatched
        case matched((PaymentSheetResult) -> Void)
    }

    private var tagged: [String: (PaymentSheetResult) -> Void] = [:]
    private var untagged: [(PaymentSheetResult) -> Void] = []
    private let lock = NSLock()

    func add(
        confirmSurfaceId: String?,
        resume: @escaping (PaymentSheetResult) -> Void
    ) -> ((PaymentSheetResult) -> Void)? {
        lock.lock()
        let displaced: ((PaymentSheetResult) -> Void)?
        if let surfaceId = Self.normalized(confirmSurfaceId) {
            displaced = tagged.updateValue(resume, forKey: surfaceId)
        } else {
            untagged.append(resume)
            displaced = nil
        }
        lock.unlock()
        return displaced
    }

    func take(confirmSurfaceId: String?) -> Delivery {
        lock.lock()
        defer { lock.unlock() }
        guard !tagged.isEmpty || !untagged.isEmpty else { return .idle }
        if let surfaceId = Self.normalized(confirmSurfaceId) {
            guard let resume = tagged.removeValue(forKey: surfaceId) else { return .unmatched }
            return .matched(resume)
        }
        guard untagged.count == 1 else { return .unmatched }
        return .matched(untagged.removeFirst())
    }

    func remove(surfaceId: String?) -> [(PaymentSheetResult) -> Void] {
        lock.lock()
        let waiting: [(PaymentSheetResult) -> Void]
        if let surfaceId = Self.normalized(surfaceId) {
            waiting = tagged.removeValue(forKey: surfaceId).map { [$0] } ?? []
        } else {
            waiting = Array(tagged.values) + untagged
            tagged.removeAll()
            untagged.removeAll()
        }
        lock.unlock()
        return waiting
    }

    private static func normalized(_ surfaceId: String?) -> String? {
        guard let surfaceId, !surfaceId.isEmpty else { return nil }
        return surfaceId
    }
}
