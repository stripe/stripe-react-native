//
//  StripeSdk+PaymentSheet.swift
//  stripe-react-native
//
//  Created by Charles Cruzan on 1/6/23.
//

import Foundation
import React
@_spi(ExperimentalAllowsRemovalOfLastSavedPaymentMethodAPI) @_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet
import StripeReactNativeCore

extension StripeSdkImpl {
    internal func buildPaymentSheetConfiguration(
            params: NSDictionary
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
                    merchantIdentifier: merchantIdentifierForPlatformPayCreate(params["client"] as? NSDictionary),
                    merchantCountryCode: applePayParams["merchantCountryCode"] as? String,
                    paymentSummaryItems: applePayParams["cartItems"] as? [[String: Any]],
                    buttonType: applePayParams["buttonType"] as? NSNumber,
                    customHandlers: buildCustomerHandlersForPaymentSheet(
                        applePayParams: applePayParams,
                        sheetId: params["sheetId"] as? String
                    )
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

            if let address = defaultBillingDetails["address"] as? [String: Any] {
            configuration.defaultBillingDetails.address = .init(city: address["city"] as? String,
                                                                country: address["country"] as? String,
                                                                line1: address["line1"] as? String,
                                                                line2: address["line2"] as? String,
                                                                postalCode: address["postalCode"] as? String,
                                                                state: address["state"] as? String)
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
            sheetId: params["sheetId"] as? String
          )
        }

        if let termsDisplay = StripeSdkImpl.mapToTermsDisplay(params: params) {
            configuration.termsDisplay = termsDisplay
        }

        return (nil, configuration)
    }

    internal func preparePaymentSheetInstance(
        params: NSDictionary,
        configuration: PaymentSheet.Configuration,
        resolve: @escaping RCTPromiseResolveBlock
    ) {
        let sheetId = params["sheetId"] as? String
        func installPaymentSheet(_ sheet: PaymentSheet, load: LoadedPaymentSheet.Load) {
            let resolvers = loadedPaymentSheet.installSheet(sheet, load: load, sheetId: sheetId)
            if !resolvers.isEmpty {
                flowControllerUpdateSettler?.settle(
                    Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage)
                )
                flowControllerUpdateSettler = nil
            }
            resolvers.forEach { $0([]) }
        }

        if let paymentIntentClientSecret = params["paymentIntentClientSecret"] as? String {
            if !Errors.isPIClientSecretValid(clientSecret: paymentIntentClientSecret) {
                resolve(Errors.createError(ErrorType.Failed, "`secret` format does not match expected client secret formatting."))
                return
            }

            let (load, replaced) = loadedPaymentSheet.beginLoad(resolve, sheetId: sheetId)
            replaced.forEach { $0(Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage)) }
            if params["customFlow"] as? Bool == true {
                loadFlowController(.paymentIntent(paymentIntentClientSecret, configuration), load: load, sheetId: sheetId)
            } else {
                installPaymentSheet(
                    PaymentSheet(paymentIntentClientSecret: paymentIntentClientSecret, configuration: configuration),
                    load: load
                )
            }
        } else if let setupIntentClientSecret = params["setupIntentClientSecret"] as? String {
            if !Errors.isSetiClientSecretValid(clientSecret: setupIntentClientSecret) {
                resolve(Errors.createError(ErrorType.Failed, "`secret` format does not match expected client secret formatting."))
                return
            }

            let (load, replaced) = loadedPaymentSheet.beginLoad(resolve, sheetId: sheetId)
            replaced.forEach { $0(Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage)) }
            if params["customFlow"] as? Bool == true {
                loadFlowController(.setupIntent(setupIntentClientSecret, configuration), load: load, sheetId: sheetId)
            } else {
                installPaymentSheet(
                    PaymentSheet(setupIntentClientSecret: setupIntentClientSecret, configuration: configuration),
                    load: load
                )
            }
        } else {
            guard let intentConfiguration = params["intentConfiguration"] as? NSDictionary else {
                resolve(Errors.createError(ErrorType.Failed, "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration` is required"))
                return
            }
            let intentConfig: PaymentSheet.IntentConfiguration
            switch buildIntentConfiguration(
                intentConfigurationParams: intentConfiguration,
                source: "paymentSheet",
                sheetId: sheetId
            ) {
            case .success(let builtIntentConfig):
                intentConfig = builtIntentConfig
            case .failure(let error):
                resolve(Errors.createError(ErrorType.Failed, error.message))
                return
            }

            let (load, replaced) = loadedPaymentSheet.beginLoad(resolve, sheetId: sheetId)
            replaced.forEach { $0(Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage)) }
            if params["customFlow"] as? Bool == true {
                loadFlowController(.intentConfiguration(intentConfig, configuration), load: load, sheetId: sheetId)
            } else {
                installPaymentSheet(
                    PaymentSheet(
                        intentConfiguration: intentConfig,
                        configuration: configuration
                    ),
                    load: load
                )
            }
        }
    }

    func updateLoadedFlowController(
        params: NSDictionary,
        resolve: @escaping RCTPromiseResolveBlock
    ) {
        guard let flowController = paymentSheetFlowController else {
            resolve(Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage))
            return
        }
        guard let intentConfiguration = params["intentConfiguration"] as? NSDictionary else {
            resolve(Errors.createError(ErrorType.Failed, "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration` is required"))
            return
        }
        let intentConfig: PaymentSheet.IntentConfiguration
        switch buildIntentConfiguration(
            intentConfigurationParams: intentConfiguration,
            source: "paymentSheet",
            sheetId: params["sheetId"] as? String
        ) {
        case .success(let builtIntentConfig):
            intentConfig = builtIntentConfig
        case .failure(let error):
            resolve(Errors.createError(ErrorType.Failed, error.message))
            return
        }
        flowControllerUpdateSettler?.settle(
            Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage)
        )
        let settler = PromiseSettler(resolve)
        flowControllerUpdateSettler = settler
        flowController.update(intentConfiguration: intentConfig) { [weak self] error in
            guard let self, self.flowControllerUpdateSettler === settler else { return }
            if let error {
                settler.settle(Errors.createError(ErrorType.Failed, error as NSError))
                return
            }
            self.flowControllerUpdateSettler = nil
            let option = Mappers.createResult("paymentOption", flowController.paymentOptionResult())
            settler.settle(option)
        }
    }

    private func loadFlowController(_ input: PaymentSheetFlowControllerCreateInput, load: LoadedPaymentSheet.Load, sheetId: String?) {
        createPaymentSheetFlowController(input) { [weak self, loadedPaymentSheet] result in
            guard self != nil else {
                let error = Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage)
                loadedPaymentSheet.failLoad(load).forEach { $0(error) }
                return
            }
            switch result {
            case .failure(let error):
                let error = Errors.createError(ErrorType.Failed, error as NSError)
                loadedPaymentSheet.failLoad(load).forEach { $0(error) }
            case .success(let flowController):
                let option = Mappers.createResult("paymentOption", flowController.paymentOptionResult())
                let resolvers = loadedPaymentSheet.installFlowController(flowController, load: load, sheetId: sheetId)
                if !resolvers.isEmpty {
                    self?.flowControllerUpdateSettler?.settle(
                        Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage)
                    )
                    self?.flowControllerUpdateSettler = nil
                }
                resolvers.forEach { $0(option) }
            }
        }
    }

    public static func computeCardBrandAcceptance(params: NSDictionary, key: String = "cardBrandAcceptance") -> PaymentSheet.CardBrandAcceptance {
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

    @_spi(CardFundingFilteringPrivatePreview) public static func computeAllowedCardFundingTypes(params: NSDictionary) -> PaymentSheet.CardFundingType? {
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

    public struct IntentConfigurationParamsError: Error {
        public let message: String
        init(message: String) { self.message = message }
    }

    public func buildIntentConfiguration(
        intentConfigurationParams: NSDictionary,
        source: String,
        sheetId: String? = nil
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
            source: source,
            sheetId: sheetId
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
        source: String = "paymentSheet",
        sheetId: String? = nil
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
                    let requestId = UUID().uuidString
                    let pending = self.confirmationTokenCreationResults.begin(requestId)
                    self.emitPaymentSheetConfirmationToken([
                        "confirmationToken": Mappers.mapFromConfirmationToken(confirmationToken) ?? NSNull(),
                        "requestId": requestId,
                        "source": source,
                    ], sheetId: sheetId)
                    do {
                        return try await pending.value()
                    } catch {
                        throw ConfirmationError(errorMessage: error.localizedDescription)
                    }
                })
        } else {
            intentConfiguration = PaymentSheet.IntentConfiguration.init(
                mode: mode,
                paymentMethodTypes: paymentMethodTypes,
                onBehalfOf: onBehalfOf,
                confirmHandler: { paymentMethod, shouldSavePaymentMethod in
                    let requestId = UUID().uuidString
                    let pending = self.intentCreationResults.begin(requestId)
                    self.emitPaymentSheetConfirm([
                        "paymentMethod": Mappers.mapFromPaymentMethod(paymentMethod) ?? NSNull(),
                        "shouldSavePaymentMethod": shouldSavePaymentMethod,
                        "requestId": requestId,
                        "source": source,
                    ], sheetId: sheetId)
                    do {
                        return try await pending.value()
                    } catch {
                        throw ConfirmationError(errorMessage: error.localizedDescription)
                    }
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

    public func buildCustomerHandlersForPaymentSheet(
        applePayParams: NSDictionary,
        sheetId: String? = nil
    ) -> PaymentSheet.ApplePayConfiguration.Handlers? {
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
                    self.emitPaymentSheetOrderTracking(sheetId: sheetId)
                }
            }
        }()
        return PaymentSheet.ApplePayConfiguration.Handlers(paymentRequestHandler: { request in
            do {
                try request.configureRequestType(requestParams: applePayParams["request"] as? NSDictionary)
            } catch {
                // At this point, we can't resolve a promise with an error object, so our best option is to create a redbox error
                RCTMakeAndLogError(error.localizedDescription, nil, nil)
            }
            return request
        }, authorizationResultHandler: authorizationResultHandler)
    }

    public static func mapToCollectionMode(str: String?) -> PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode {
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

    public static func mapToAddressCollectionMode(str: String?) -> PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode {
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

    public static func mapToLinkDisplay(value: String?) -> PaymentSheet.LinkConfiguration.Display {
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
    public struct ParsedCustomPaymentMethod {
      public let id: String
      public let subtitle: String?
      public let disableBillingDetailCollection: Bool
      init(id: String, subtitle: String?, disableBillingDetailCollection: Bool) {
        self.id = id
        self.subtitle = subtitle
        self.disableBillingDetailCollection = disableBillingDetailCollection
      }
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
    public static func parseCustomPaymentMethods(from config: NSDictionary) -> [ParsedCustomPaymentMethod] {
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
      sheetId: String?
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
          sheetId: sheetId
        )
      )
    }

    // MARK: - Common Custom Payment Method Handler

    public static func createCustomPaymentMethodConfirmHandler(
      sdkImpl: StripeSdkImpl?,
      sheetId: String? = nil
    ) -> PaymentSheet.CustomPaymentMethodConfiguration.CustomPaymentMethodConfirmHandler {
      return { customPaymentMethod, billingDetails in
        // Send event to JS with the custom payment method data
        let customPaymentMethodDict: [String: Any] = [
            "id": customPaymentMethod.id
        ]

        let billingDetailsDict = Mappers.mapFromBillingDetails(billingDetails: billingDetails)
        let payload: [String: Any] = [
          "customPaymentMethod": customPaymentMethodDict,
          "billingDetails": billingDetailsDict,
        ]

        guard let sdkImpl else {
          return .failed(error: ConfirmationError(errorMessage: "Internal error: no custom payment method callback"))
        }

        let requestId = UUID().uuidString
        var requestPayload = payload
        requestPayload["requestId"] = requestId
        let pending = sdkImpl.customPaymentMethodResults.begin(requestId)
        sdkImpl.emitPaymentSheetCustomPaymentMethod(requestPayload, sheetId: sheetId)

        do {
          return try await pending.value()
        } catch {
          return .failed(error: ConfirmationError(errorMessage: error.localizedDescription))
        }
      }
    }
}
