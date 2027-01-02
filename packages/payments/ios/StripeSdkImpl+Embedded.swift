//
//  EmbeddedPaymentElementManager.swift
//  stripe-react-native
//
//  Created by Nick Porter on 4/15/25.
//

import Foundation
import React
@_spi(ReactNativeSDK) import StripeCore
@_spi(ExperimentalAllowsRemovalOfLastSavedPaymentMethodAPI) @_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet
import StripeReactNativeCore

extension StripeSdkImpl {
  static let embeddedReloadMessage =
    "This Embedded Payment Element is no longer loaded. Load it again."

  // MARK: Public API wrappers

  @objc(createEmbeddedPaymentElement:configuration:resolve:reject:)
  public func createEmbeddedPaymentElement(intentConfig: NSDictionary,
                                           configuration: NSDictionary,
                                           resolve: @escaping RCTPromiseResolveBlock,
                                           reject: @escaping RCTPromiseRejectBlock) {
    let confirmSurfaceId = configuration["confirmSurfaceId"] as? String
    let typedEvents = configuration["paymentsTypedEvents"] as? Bool == true
    let intentConfiguration: PaymentSheet.IntentConfiguration
    switch buildIntentConfiguration(
      intentConfigurationParams: intentConfig,
      source: "embedded",
      sheetId: typedEvents ? confirmSurfaceId : nil
    ) {
    case .success(let builtIntentConfig):
      intentConfiguration = builtIntentConfig
    case .failure(let error):
      emitLoadingFailed(message: error.message, confirmSurfaceId: confirmSurfaceId, typedEvents: typedEvents)
      resolve(nil)
      return
    }

    if let client = configuration["client"] as? NSDictionary {
      guard let publishableKey = client["publishableKey"] as? String, !publishableKey.isEmpty else {
        emitLoadingFailed(
          message: "You must provide publishableKey",
          confirmSurfaceId: confirmSurfaceId,
          typedEvents: typedEvents
        )
        resolve(nil)
        return
      }
    }
    let built = buildEmbeddedPaymentElementConfiguration(params: configuration)
    guard let builtConfiguration = built.configuration else {
      emitLoadingFailed(
        message: "Invalid configuration",
        confirmSurfaceId: confirmSurfaceId,
        typedEvents: typedEvents
      )
      resolve(nil)
      return
    }

    Task {
      do {
        let embeddedPaymentElement = try await EmbeddedPaymentElement.create(
          intentConfiguration: intentConfiguration,
          configuration: builtConfiguration
        )
        DispatchQueue.main.async {
          self.attachEmbeddedIfAllowed(
            embeddedPaymentElement,
            confirmSurfaceId: confirmSurfaceId,
            typedEvents: typedEvents,
            resolve: resolve,
            reject: reject
          )
        }
      } catch {
        emitLoadingFailed(error: error, confirmSurfaceId: confirmSurfaceId, typedEvents: typedEvents)
        // Resolve so the JS hook can finish loading; loading errors are
        // surfaced through the embeddedPaymentElementLoadingFailed event.
        resolve(nil)
      }
    }
  }

  @nonobjc
  func attachEmbeddedIfAllowed(
    _ element: EmbeddedPaymentElement,
    confirmSurfaceId: String?,
    typedEvents: Bool = false,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    if !LiveSheet.shared.isOnScreen() {
      attachEmbedded(element, confirmSurfaceId: confirmSurfaceId, typedEvents: typedEvents)
      resolve(nil)
      return
    }
    guard LiveSheet.shared.isHeldByEmbedded() else {
      reject(ErrorType.Failed, LiveSheet.message, nil)
      return
    }
    let current = embeddedInstance
    DispatchQueue.main.asyncAfter(deadline: .now() + LiveSheet.embeddedLeaveWait) {
      // A newer element may have taken the place during the wait. Keep that one.
      if LiveSheet.shared.isOnScreen() || self.embeddedInstance !== current {
        reject(ErrorType.Failed, LiveSheet.message, nil)
        return
      }
      self.attachEmbedded(element, confirmSurfaceId: confirmSurfaceId, typedEvents: typedEvents)
      resolve(nil)
    }
  }

  /// Wires up a freshly created element and emits its initial height /
  /// payment-option state to JS.
  @nonobjc
  private func attachEmbedded(_ element: EmbeddedPaymentElement, confirmSurfaceId: String?, typedEvents: Bool) {
    if embeddedInstance !== element {
      embeddedInstance?.delegate = nil
    }
    element.delegate = embeddedInstanceDelegate
    element.presentingViewController = RCTPresentedViewController()
    self.embeddedInstance = element
    self.embeddedConfirmSurfaceId = confirmSurfaceId
    self.embeddedUsesTypedEvents = typedEvents

    embeddedInstanceDelegate.embeddedPaymentElementDidUpdateHeight(embeddedPaymentElement: element)
    embeddedInstanceDelegate.embeddedPaymentElementDidUpdatePaymentOption(embeddedPaymentElement: element)
  }

  @nonobjc
  func embeddedEventPayload(_ payload: [String: Any] = [:]) -> [String: Any] {
    var next = payload
    if let embeddedConfirmSurfaceId {
      next["confirmSurfaceId"] = embeddedConfirmSurfaceId
    }
    return next
  }

  @nonobjc
  func embeddedSurfaceMatches(_ confirmSurfaceId: String?) -> Bool {
    confirmSurfaceId == embeddedConfirmSurfaceId
  }

  @nonobjc
  func emitEmbeddedHeight(_ payload: [String: Any]) {
    if embeddedUsesTypedEvents {
      paymentsTypedEmitter?.emitOnEmbeddedPaymentElementDidUpdateHeight(payload)
    } else {
      emitter?.emitEmbeddedPaymentElementDidUpdateHeight(payload)
    }
  }

  @nonobjc
  func emitEmbeddedPaymentOption(_ payload: [String: Any]) {
    if embeddedUsesTypedEvents {
      paymentsTypedEmitter?.emitOnEmbeddedPaymentElementDidUpdatePaymentOption(payload)
    } else {
      emitter?.emitEmbeddedPaymentElementDidUpdatePaymentOption(payload)
    }
  }

  @nonobjc
  func emitEmbeddedLoadingFailed(_ payload: [String: Any], typedEvents: Bool? = nil) {
    if typedEvents ?? embeddedUsesTypedEvents {
      paymentsTypedEmitter?.emitOnEmbeddedPaymentElementLoadingFailed(payload)
    } else {
      emitter?.emitEmbeddedPaymentElementLoadingFailed(payload)
    }
  }

  @nonobjc
  func emitEmbeddedConfirmComplete(_ payload: [String: Any], typedEvents: Bool? = nil) {
    if typedEvents ?? embeddedUsesTypedEvents {
      paymentsTypedEmitter?.emitOnEmbeddedPaymentElementConfirmComplete(payload)
    } else {
      emitter?.emitEmbeddedPaymentElementFormSheetConfirmComplete(payload)
    }
  }

  @nonobjc
  func emitEmbeddedRowSelection(_ payload: [String: Any], typedEvents: Bool? = nil) {
    if typedEvents ?? embeddedUsesTypedEvents {
      paymentsTypedEmitter?.emitOnEmbeddedPaymentElementRowSelectionImmediateAction(payload)
    } else {
      emitter?.emitEmbeddedPaymentElementRowSelectionImmediateAction(payload)
    }
  }

  @nonobjc
  func emitEmbeddedWillPresent(_ payload: [String: Any]) {
    if embeddedUsesTypedEvents {
      return
    }
    emitter?.emitEmbeddedPaymentElementWillPresent(payload)
  }

  @nonobjc
  private func emitLoadingFailed(message: String, confirmSurfaceId: String?, typedEvents: Bool) {
    var payload: [String: Any] = ["message": message]
    if let confirmSurfaceId {
      payload["confirmSurfaceId"] = confirmSurfaceId
    }
    self.emitEmbeddedLoadingFailed(payload, typedEvents: typedEvents)
  }

  @nonobjc
  private func emitLoadingFailed(error: Error, confirmSurfaceId: String?, typedEvents: Bool) {
    emitLoadingFailed(message: error.localizedDescription, confirmSurfaceId: confirmSurfaceId, typedEvents: typedEvents)
  }

  @nonobjc
  private func resolveEmbeddedUpdateResult(
    _ updateResult: EmbeddedPaymentElement.UpdateResult,
    confirmSurfaceId: String?,
    resolve: @escaping RCTPromiseResolveBlock
  ) {
    switch updateResult {
    case .succeeded:
      resolve(["status": "succeeded"])
    case .canceled:
      resolve(["status": "canceled"])
    case .failed(let error):
      var payload: [String: Any] = ["message": error.localizedDescription]
      if let confirmSurfaceId {
        payload["confirmSurfaceId"] = confirmSurfaceId
      }
      self.emitEmbeddedLoadingFailed(payload)
      // We don't resolve with an error b/c loading errors are handled via the embeddedPaymentElementLoadingFailed event
      resolve(nil)
    }
  }

  @objc(confirmEmbeddedPaymentElement:resolve:reject:)
  public func confirmEmbeddedPaymentElement(confirmSurfaceId: String?,
                                            resolve: @escaping RCTPromiseResolveBlock,
                                            reject: @escaping RCTPromiseRejectBlock) {
      DispatchQueue.main.async { [weak self] in
          guard let self = self else { return }
          if !self.embeddedSurfaceMatches(confirmSurfaceId) {
              resolve([
                "status": "failed",
                "error": StripeSdkImpl.embeddedReloadMessage,
              ])
              return
          }
          if LiveSheet.shared.isOnScreen() && LiveSheet.shared.isHeldByEmbedded() == false {
              resolve([
                "status": "failed",
                "error": LiveSheet.message,
              ])
              return
          }
          guard let embeddedInstance = self.embeddedInstance else {
              resolve([
                "status": "failed",
                "error": "No EmbeddedPaymentElement instance — did you call create first?",
              ])
              return
          }
          embeddedInstance.presentingViewController = RCTPresentedViewController()
          embeddedInstance.confirm { result in
              var payload: [String: Any]
              switch result {
              case .completed:
                  payload = ["status": "completed"]
              case .canceled:
                  payload = ["status": "canceled"]
              case .failed(let error):
                  payload = [
                    "status": "failed",
                    "error": error.localizedDescription,
                  ]
              }
              resolve(payload)
          }
      }
  }

  @objc(updateEmbeddedPaymentElement:resolve:reject:)
  public func updateEmbeddedPaymentElement(
    intentConfig: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let confirmSurfaceId = intentConfig["confirmSurfaceId"] as? String
    let intentConfiguration: PaymentSheet.IntentConfiguration
    switch buildIntentConfiguration(
      intentConfigurationParams: intentConfig,
      source: "embedded",
      sheetId: embeddedUsesTypedEvents ? confirmSurfaceId : nil
    ) {
    case .success(let builtIntentConfig):
      intentConfiguration = builtIntentConfig
    case .failure(let error):
      resolve(Errors.createError(ErrorType.Failed, error.message))
      return
    }

    Task { @MainActor in
      if !self.embeddedSurfaceMatches(confirmSurfaceId) {
        resolve(Errors.createError(ErrorType.Failed, StripeSdkImpl.embeddedReloadMessage))
        return
      }
      guard let updateResult = await self.embeddedInstance?.update(intentConfiguration: intentConfiguration) else {
        resolve(Errors.createError(
          ErrorType.Failed,
          "No EmbeddedPaymentElement instance — did you call create first?"
        ))
        return
      }

      self.resolveEmbeddedUpdateResult(
        updateResult,
        confirmSurfaceId: confirmSurfaceId,
        resolve: resolve
      )
    }
  }

  @objc(clearEmbeddedPaymentOption:)
  public func clearEmbeddedPaymentOption(_ confirmSurfaceId: String?) {
    DispatchQueue.main.async {
      guard self.embeddedSurfaceMatches(confirmSurfaceId) else { return }
      self.embeddedInstance?.clearPaymentOption()
    }
  }

}

// MARK: EmbeddedPaymentElementDelegate

class StripeSdkEmbeddedPaymentElementDelegate: EmbeddedPaymentElementDelegate {
  weak var sdkImpl: StripeSdkImpl?

  init(sdkImpl: StripeSdkImpl) {
    self.sdkImpl = sdkImpl
  }

  func embeddedPaymentElementDidUpdateHeight(embeddedPaymentElement: StripePaymentSheet.EmbeddedPaymentElement) {
    let newHeight = embeddedPaymentElement.view.systemLayoutSizeFitting(CGSize(width: embeddedPaymentElement.view.bounds.width, height: UIView.layoutFittingCompressedSize.height)).height
    self.sdkImpl?.emitEmbeddedHeight(
      self.sdkImpl?.embeddedEventPayload(["height": newHeight]) ?? ["height": newHeight]
    )
  }

  func embeddedPaymentElementDidUpdatePaymentOption(embeddedPaymentElement: EmbeddedPaymentElement) {
    let displayDataDict = embeddedPaymentElement.paymentOption?.toDictionary()
    self.sdkImpl?.emitEmbeddedPaymentOption(
      self.sdkImpl?.embeddedEventPayload(["paymentOption": displayDataDict as Any])
        ?? ["paymentOption": displayDataDict as Any]
    )
  }

  func embeddedPaymentElementWillPresent(embeddedPaymentElement: EmbeddedPaymentElement) {
    self.sdkImpl?.emitEmbeddedWillPresent(
      self.sdkImpl?.embeddedEventPayload() ?? [:]
    )
  }
}

// MARK: Config parsing

extension StripeSdkImpl {
  @nonobjc
  internal func buildEmbeddedPaymentElementConfiguration(
    params: NSDictionary
  ) -> (error: NSDictionary?, configuration: EmbeddedPaymentElement.Configuration?) {
    var configuration = EmbeddedPaymentElement.Configuration()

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
          merchantIdentifier: self.merchantIdentifierForPlatformPayCreate(params["client"] as? NSDictionary),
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
      let display = StripeSdkImpl.mapToLinkDisplay(value: linkParams["display"] as? String)
      configuration.link = PaymentSheet.LinkConfiguration(display: display)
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

    if let embeddedViewDisplaysMandateText = params["embeddedViewDisplaysMandateText"] as? Bool {
      configuration.embeddedViewDisplaysMandateText = embeddedViewDisplaysMandateText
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
      let customerEphemeralKeySecret = params["customerEphemeralKeySecret"] as? String
      let customerClientSecret = params["customerSessionClientSecret"] as? String
      if customerEphemeralKeySecret != nil && customerClientSecret != nil {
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

    if let paymentMethodOrder = params["paymentMethodOrder"] as? [String] {
      configuration.paymentMethodOrder = paymentMethodOrder
    }

    if let opensCardScannerAutomatically = params["opensCardScannerAutomatically"] as? Bool {
      configuration.opensCardScannerAutomatically = opensCardScannerAutomatically
    }

    configuration.cardBrandAcceptance = StripeSdkImpl.computeCardBrandAcceptance(params: params)
    if let allowedCardFundingTypes = StripeSdkImpl.computeAllowedCardFundingTypes(params: params) {
        configuration.allowedCardFundingTypes = allowedCardFundingTypes
    }

    if let formSheetActionParams = params["formSheetAction"] as? NSDictionary,
       let actionType = formSheetActionParams["type"] as? String {
      if actionType == "confirm" {
        let confirmSurfaceId = params["confirmSurfaceId"] as? String
        let typedEvents = params["paymentsTypedEvents"] as? Bool == true
        configuration.formSheetAction = .confirm { [weak self] (result: EmbeddedPaymentElementResult) in
          guard let self = self else { return }
          var resultDict: [String: Any]
          switch result {
          case .completed:
            resultDict = ["status": "completed"]
          case .canceled:
            resultDict = ["status": "canceled"]
          case .failed(let error):
            resultDict = [
              "status": "failed",
              "error": error.localizedDescription,
            ]
          }
          if let confirmSurfaceId {
            resultDict["confirmSurfaceId"] = confirmSurfaceId
          }

          // Send the result back to JS via an event.
          self.emitEmbeddedConfirmComplete(resultDict, typedEvents: typedEvents)
        }
      } else if actionType == "continue" {
        configuration.formSheetAction = .continue
      }
    }

    if let rowSelectionBehaviorParams = params["rowSelectionBehavior"] as? NSDictionary,
       let behaviorType = rowSelectionBehaviorParams["type"] as? String {
      if behaviorType == "default" {
        configuration.rowSelectionBehavior = .default
      } else if behaviorType == "immediateAction" {
        let confirmSurfaceId = params["confirmSurfaceId"] as? String
        let typedEvents = params["paymentsTypedEvents"] as? Bool == true
        configuration.rowSelectionBehavior = .immediateAction { [weak self] in
          var payload: [String: Any] = [:]
          if let confirmSurfaceId {
            payload["confirmSurfaceId"] = confirmSurfaceId
          }
          self?.emitEmbeddedRowSelection(payload, typedEvents: typedEvents)
        }
      }
    }
      // Parse custom payment method configuration
      if let customPaymentMethodConfig = params["customPaymentMethodConfiguration"] as? NSDictionary {
        let parsedMethods = StripeSdkImpl.parseCustomPaymentMethods(from: customPaymentMethodConfig)

        if !parsedMethods.isEmpty {
          let customMethods = parsedMethods.map { parsed in
            var customPaymentMethod = EmbeddedPaymentElement.CustomPaymentMethodConfiguration.CustomPaymentMethod(
              id: parsed.id,
              subtitle: parsed.subtitle
            )
            customPaymentMethod.disableBillingDetailCollection = parsed.disableBillingDetailCollection
            return customPaymentMethod
          }

          configuration.customPaymentMethodConfiguration = .init(
            customPaymentMethods: customMethods,
            customPaymentMethodConfirmHandler: StripeSdkImpl.createCustomPaymentMethodConfirmHandler(
              sdkImpl: self,
              sheetId: (params["paymentsTypedEvents"] as? Bool == true)
                ? params["confirmSurfaceId"] as? String
                : nil
            )
          )
        }
      }

    if let client = params["client"] as? NSDictionary {
      guard let publishableKey = client["publishableKey"] as? String, !publishableKey.isEmpty else {
        return (Errors.createError(ErrorType.Failed, "You must provide publishableKey"), nil)
      }
      let stripeAccountId = (client["stripeAccountId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
      configuration.apiClient = CallAPIClients.client(
        publishableKey: publishableKey,
        stripeAccountId: stripeAccountId
      )
    }

    return (nil, configuration)
  }

}
