//
//  EmbeddedPaymentElementManager.swift
//  stripe-react-native
//
//  Created by Nick Porter on 4/15/25.
//

import Foundation
import React
@_spi(ExperimentalAllowsRemovalOfLastSavedPaymentMethodAPI) @_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet

extension StripeSdkImpl {

  // MARK: Public API wrappers

  @objc(createEmbeddedPaymentElement:configuration:resolve:reject:)
  public func createEmbeddedPaymentElement(intentConfig: NSDictionary,
                                           configuration: NSDictionary,
                                           resolve: @escaping RCTPromiseResolveBlock,
                                           reject: @escaping RCTPromiseRejectBlock) {
    let intentConfiguration: PaymentSheet.IntentConfiguration
    switch buildIntentConfiguration(intentConfigurationParams: intentConfig, source: "embedded") {
    case .success(let builtIntentConfig):
      intentConfiguration = builtIntentConfig
    case .failure(let error):
      emitLoadingFailed(message: error.message)
      resolve(nil)
      return
    }

    guard let configuration = buildEmbeddedPaymentElementConfiguration(params: configuration).configuration else {
      emitLoadingFailed(message: "Invalid configuration")
      resolve(nil)
      return
    }

    Task {
      do {
        let embeddedPaymentElement = try await EmbeddedPaymentElement.create(
          intentConfiguration: intentConfiguration,
          configuration: configuration
        )
        DispatchQueue.main.async {
          self.attachEmbeddedIfAllowed(embeddedPaymentElement, resolve: resolve, reject: reject)
        }
      } catch {
        emitLoadingFailed(error: error)
        // Resolve so the JS hook can finish loading; loading errors are
        // surfaced through the embeddedPaymentElementLoadingFailed event.
        resolve(nil)
      }
    }
  }

  @nonobjc
  func attachEmbeddedIfAllowed(
    _ element: EmbeddedPaymentElement,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    if !LiveSheet.shared.isOnScreen() {
      attachEmbedded(element)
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
      self.attachEmbedded(element)
      resolve(nil)
    }
  }

  /// Wires up a freshly created element and emits its initial height /
  /// payment-option state to JS.
  @nonobjc
  private func attachEmbedded(_ element: EmbeddedPaymentElement) {
    element.delegate = embeddedInstanceDelegate
    element.presentingViewController = RCTPresentedViewController()
    self.embeddedInstance = element

    embeddedInstanceDelegate.embeddedPaymentElementDidUpdateHeight(embeddedPaymentElement: element)
    embeddedInstanceDelegate.embeddedPaymentElementDidUpdatePaymentOption(embeddedPaymentElement: element)
  }

  @nonobjc
  private func emitLoadingFailed(message: String) {
    self.emitter?.emitEmbeddedPaymentElementLoadingFailed(["message": message])
  }

  @nonobjc
  private func emitLoadingFailed(error: Error) {
    emitLoadingFailed(message: error.localizedDescription)
  }

  @nonobjc
  private func resolveEmbeddedUpdateResult(
    _ updateResult: EmbeddedPaymentElement.UpdateResult,
    resolve: @escaping RCTPromiseResolveBlock
  ) {
    switch updateResult {
    case .succeeded:
      resolve(["status": "succeeded"])
    case .canceled:
      resolve(["status": "canceled"])
    case .failed(let error):
      self.emitter?.emitEmbeddedPaymentElementLoadingFailed(["message": error.localizedDescription])
      // We don't resolve with an error b/c loading errors are handled via the embeddedPaymentElementLoadingFailed event
      resolve(nil)
    }
  }

  @objc(confirmEmbeddedPaymentElement:reject:)
  public func confirmEmbeddedPaymentElement(resolve: @escaping RCTPromiseResolveBlock,
                                            reject: @escaping RCTPromiseRejectBlock) {
      DispatchQueue.main.async { [weak self] in
          guard let self = self else { return }
          if LiveSheet.shared.isOnScreen() && LiveSheet.shared.isHeldByEmbedded() == false {
              resolve([
                "status": "failed",
                "error": LiveSheet.message,
              ])
              return
          }
          self.embeddedInstance?.presentingViewController = RCTPresentedViewController()
          self.embeddedInstance?.confirm { result in
              switch result {
              case .completed:
                  // Return an object with { status: 'completed' }
                  resolve(["status": "completed"])
              case .canceled:
                  // Return an object with { status: 'canceled' }
                  resolve(["status": "canceled"])
              case .failed(let error):
                  // Return an object with { status: 'failed', error }
                  resolve([
                    "status": "failed",
                    "error": error.localizedDescription,
                  ])
              }
          }
      }
  }

  @objc(updateEmbeddedPaymentElement:resolve:reject:)
  public func updateEmbeddedPaymentElement(
    intentConfig: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let intentConfiguration: PaymentSheet.IntentConfiguration
    switch buildIntentConfiguration(intentConfigurationParams: intentConfig, source: "embedded") {
    case .success(let builtIntentConfig):
      intentConfiguration = builtIntentConfig
    case .failure(let error):
      resolve(Errors.createError(ErrorType.Failed, error.message))
      return
    }

    Task {
      guard let updateResult = await self.embeddedInstance?.update(intentConfiguration: intentConfiguration) else {
        resolve(Errors.createError(
          ErrorType.Failed,
          "No EmbeddedPaymentElement instance — did you call create first?"
        ))
        return
      }

      self.resolveEmbeddedUpdateResult(updateResult, resolve: resolve)
    }
  }

  @objc(clearEmbeddedPaymentOption)
  public func clearEmbeddedPaymentOption() {
    DispatchQueue.main.async {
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
    self.sdkImpl?.emitter?.emitEmbeddedPaymentElementDidUpdateHeight(["height": newHeight])
  }

  func embeddedPaymentElementDidUpdatePaymentOption(embeddedPaymentElement: EmbeddedPaymentElement) {
    let displayDataDict = embeddedPaymentElement.paymentOption?.toDictionary()
    self.sdkImpl?.emitter?.emitEmbeddedPaymentElementDidUpdatePaymentOption(["paymentOption": displayDataDict as Any])
  }

  func embeddedPaymentElementWillPresent(embeddedPaymentElement: EmbeddedPaymentElement) {
    self.sdkImpl?.emitter?.emitEmbeddedPaymentElementWillPresent()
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
          merchantIdentifier: self.merchantIdentifier,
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
        configuration.formSheetAction = .confirm { [weak self] (result: EmbeddedPaymentElementResult) in
          guard let self = self else { return }
          let resultDict: [String: Any]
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

          // Send the result back to JS via an event.
          self.emitter?.emitEmbeddedPaymentElementFormSheetConfirmComplete(resultDict)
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
        configuration.rowSelectionBehavior = .immediateAction { [weak self] in
          // Send an event back to JS to notify that a row has been selected.
          // Replace the event name and body details as needed.
          self?.emitter?.emitEmbeddedPaymentElementRowSelectionImmediateAction()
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
            customPaymentMethodConfirmHandler: StripeSdkImpl.createCustomPaymentMethodConfirmHandler(sdkImpl: self)
          )
        }
      }

    return (nil, configuration)
  }

}
