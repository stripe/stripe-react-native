//
//  EmbeddedPaymentElementManager.swift
//  stripe-react-native
//
//  Created by Nick Porter on 4/15/25.
//

import Foundation
import React
@_spi(ExperimentalAllowsRemovalOfLastSavedPaymentMethodAPI) @_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet

/// One embedded element. A superseded controller cannot confirm, update, or clear the replacement.
final class EmbeddedController {
    let apiClient: STPAPIClient
    var element: EmbeddedPaymentElement?
    var eventIdentity: ObjectIdentifier?
    var superseded = false
    private(set) var didClearLiveElement = false
    private(set) var didAttemptUpdate = false
    var confirmSurfaceId: String?

    init(apiClient: STPAPIClient) {
        self.apiClient = apiClient
    }

    func confirm(resolve: @escaping RCTPromiseResolveBlock) {
        guard !superseded else {
            resolve([
                "status": "failed",
                "error": "This Embedded Payment Element is no longer active.",
            ])
            return
        }
        guard let element else {
            resolve([
                "status": "failed",
                "error": "No EmbeddedPaymentElement instance — did you call create first?",
            ])
            return
        }
        DispatchQueue.main.async {
            element.presentingViewController = RCTPresentedViewController()
            element.confirm { result in
                switch result {
                case .completed:
                    resolve(["status": "completed"])
                case .canceled:
                    resolve(["status": "canceled"])
                case .failed(let error):
                    resolve([
                        "status": "failed",
                        "error": error.localizedDescription,
                    ])
                }
            }
        }
    }

    func updateElement(
        intentConfiguration: PaymentSheet.IntentConfiguration
    ) async -> EmbeddedPaymentElement.UpdateResult? {
        guard !superseded else { return nil }
        didAttemptUpdate = true
        guard let element else { return nil }
        return await element.update(intentConfiguration: intentConfiguration)
    }

    @discardableResult
    func clearPaymentOption() -> Bool {
        guard !superseded else { return false }
        didClearLiveElement = true
        // EmbeddedPaymentElement is @MainActor. Stay synchronous so this
        // controller's element is cleared before we return.
        let clearLiveElement = {
            MainActor.assumeIsolated {
                self.element?.clearPaymentOption()
            }
        }
        if Thread.isMainThread {
            clearLiveElement()
        } else {
            DispatchQueue.main.sync(execute: clearLiveElement)
        }
        return true
    }
}

@objc(StripeSdkImpl)
extension StripeSdkImpl {

  // MARK: Public API wrappers

  @objc(createEmbeddedPaymentElement:configuration:client:resolve:reject:)
  public func createEmbeddedPaymentElement(intentConfig: NSDictionary,
                                           configuration: NSDictionary,
                                           client: NSDictionary?,
                                           resolve: @escaping RCTPromiseResolveBlock,
                                           reject: @escaping RCTPromiseRejectBlock) {
    if rejectIfNotInstalled(resolve) {
      return
    }
    let generation = reserveEmbeddedGeneration()
    let confirmSurfaceId = configuration["confirmSurfaceId"] as? String
    let intentConfiguration: PaymentSheet.IntentConfiguration
    switch buildIntentConfiguration(intentConfigurationParams: intentConfig, confirmSurfaceId: confirmSurfaceId) {
    case .success(let builtIntentConfig):
      intentConfiguration = builtIntentConfig
    case .failure(let error):
      releaseReservedEmbeddedGeneration(generation)
      emitLoadingFailed(message: error.message, confirmSurfaceId: confirmSurfaceId, failureKind: "configure")
      resolve(nil)
      return
    }

    guard var configuration = buildEmbeddedPaymentElementConfiguration(params: configuration, client: client).configuration else {
      releaseReservedEmbeddedGeneration(generation)
      emitLoadingFailed(message: "Invalid configuration", confirmSurfaceId: confirmSurfaceId, failureKind: "configure")
      resolve(nil)
      return
    }
    applyCallClientEmbeddedOverrides(&configuration, client: client)
    let apiClient = configuration.apiClient

    Task {
      do {
        let embeddedPaymentElement = try await EmbeddedPaymentElement.create(
          intentConfiguration: intentConfiguration,
          configuration: configuration
        )
        if attachEmbedded(
          embeddedPaymentElement,
          apiClient: apiClient,
          confirmSurfaceId: confirmSurfaceId,
          generation: generation
        ) {
          resolve(nil)
        } else {
          resolve(Errors.createError(ErrorType.Failed, "This Embedded Payment Element is no longer active."))
        }
      } catch {
        releaseReservedEmbeddedGeneration(generation)
        emitLoadingFailed(error: error, confirmSurfaceId: confirmSurfaceId, failureKind: "configure")
        // Resolve so the JS hook can finish loading; loading errors are
        // surfaced through the embeddedPaymentElementLoadingFailed event.
        resolve(nil)
      }
    }
  }

  /// Wires up a freshly created element and emits its initial height /
  /// payment-option state to JS.
  @nonobjc
  @discardableResult
  func adoptEmbeddedController(apiClient: STPAPIClient) -> EmbeddedController {
    let generation = reserveEmbeddedGeneration()
    guard let controller = adoptEmbeddedController(apiClient: apiClient, generation: generation) else {
      preconditionFailure("A generation reserved for adopt must be current")
    }
    return controller
  }

  /// Returns nil when this create is behind the reserved high-water mark.
  /// A failed newer create must not let this older one supersede the current element.
  @nonobjc
  @discardableResult
  func adoptEmbeddedController(apiClient: STPAPIClient, generation: UInt) -> EmbeddedController? {
    guard generation > embeddedGeneration, generation >= reservedEmbeddedGeneration else {
      return nil
    }
    reservedEmbeddedGeneration = generation
    let retiredSurface = embeddedController?.confirmSurfaceId
    embeddedGeneration = generation
    embeddedController?.superseded = true
    embeddedController?.element?.delegate = nil
    if let retiredSurface, !retiredSurface.isEmpty {
      failPendingConfirms(surfaceId: retiredSurface, message: "This Embedded Payment Element is no longer active.")
    }
    embeddedInstance = nil
    let controller = EmbeddedController(apiClient: apiClient)
    embeddedController = controller
    return controller
  }

  @nonobjc
  private func emitLoadingFailed(message: String, confirmSurfaceId: String?, failureKind: String) {
    var payload: [String: Any] = [
      "message": message,
      "failureKind": failureKind,
    ]
    if let confirmSurfaceId, !confirmSurfaceId.isEmpty {
      payload["confirmSurfaceId"] = confirmSurfaceId
    }
    self.emitter?.emitEmbeddedPaymentElementLoadingFailed(payload)
  }

  @nonobjc
  private func emitLoadingFailed(error: Error, confirmSurfaceId: String?, failureKind: String) {
    emitLoadingFailed(
      message: error.localizedDescription,
      confirmSurfaceId: confirmSurfaceId,
      failureKind: failureKind
    )
  }

  @nonobjc
  func resolveEmbeddedUpdateResult(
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
      emitLoadingFailed(error: error, confirmSurfaceId: confirmSurfaceId, failureKind: "update")
      // We don't resolve with an error b/c loading errors are handled via the embeddedPaymentElementLoadingFailed event
      resolve(nil)
    }
  }

  @objc(confirmEmbeddedPaymentElement:confirmSurfaceId:resolve:reject:)
  public func confirmEmbeddedPaymentElement(viewTag: NSInteger,
                                            confirmSurfaceId: String?,
                                            resolve: @escaping RCTPromiseResolveBlock,
                                            reject: @escaping RCTPromiseRejectBlock) {
      _ = viewTag
      if embeddedController != nil {
          guard let controller = embeddedController(matchingSurface: confirmSurfaceId) else {
              resolve([
                "status": "failed",
                "error": "This Embedded Payment Element is no longer active.",
              ])
              return
          }
          confirmEmbedded(controller, resolve: resolve)
          return
      }
      resolve([
        "status": "failed",
        "error": "No EmbeddedPaymentElement instance — did you call create first?",
      ])
  }

  @nonobjc
  func confirmEmbedded(_ controller: EmbeddedController, resolve: @escaping RCTPromiseResolveBlock) {
      controller.confirm(resolve: resolve)
  }

  @objc(updateEmbeddedPaymentElement:resolve:reject:)
  public func updateEmbeddedPaymentElement(
    intentConfig: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    let requestedSurface = intentConfig["confirmSurfaceId"] as? String
    let pinned = embeddedController
    if pinned != nil {
      guard let controller = embeddedController(matchingSurface: requestedSurface), controller === pinned else {
        resolve([
          "status": "failed",
          "error": "This Embedded Payment Element is no longer active.",
        ])
        return
      }
    }
    let intentConfiguration: PaymentSheet.IntentConfiguration
    switch buildIntentConfiguration(
      intentConfigurationParams: intentConfig,
      confirmSurfaceId: requestedSurface
    ) {
    case .success(let builtIntentConfig):
      intentConfiguration = builtIntentConfig
    case .failure(let error):
      resolve(Errors.createError(ErrorType.Failed, error.message))
      return
    }

    let controller = pinned
    Task {
      guard let controller else {
        resolve(Errors.createError(
          ErrorType.Failed,
          "No EmbeddedPaymentElement instance — did you call create first?"
        ))
        return
      }
      guard embeddedController(matchingSurface: requestedSurface) === controller else {
        resolve([
          "status": "failed",
          "error": "This Embedded Payment Element is no longer active.",
        ])
        return
      }
      guard let updateResult = await controller.updateElement(intentConfiguration: intentConfiguration) else {
        resolve(Errors.createError(
          ErrorType.Failed,
          "No EmbeddedPaymentElement instance — did you call create first?"
        ))
        return
      }

      self.resolveEmbeddedUpdateResult(updateResult, confirmSurfaceId: requestedSurface, resolve: resolve)
    }
  }

  @objc(clearEmbeddedPaymentOptionWithConfirmSurfaceId:)
  public func clearEmbeddedPaymentOption(confirmSurfaceId: String?) {
    guard let controller = embeddedController(matchingSurface: confirmSurfaceId) else { return }
    clearEmbedded(controller)
  }

  @nonobjc
  @discardableResult
  func clearEmbedded(_ controller: EmbeddedController) -> Bool {
    controller.clearPaymentOption()
  }

}

// MARK: EmbeddedPaymentElementDelegate

class StripeSdkEmbeddedPaymentElementDelegate: EmbeddedPaymentElementDelegate {
  weak var sdkImpl: StripeSdkImpl?

  init(sdkImpl: StripeSdkImpl) {
    self.sdkImpl = sdkImpl
  }

  func embeddedPaymentElementDidUpdateHeight(embeddedPaymentElement: StripePaymentSheet.EmbeddedPaymentElement) {
    guard sdkImpl?.acceptsEmbeddedEvent(ObjectIdentifier(embeddedPaymentElement)) == true else { return }
    let newHeight = embeddedPaymentElement.view.systemLayoutSizeFitting(CGSize(width: embeddedPaymentElement.view.bounds.width, height: UIView.layoutFittingCompressedSize.height)).height
    self.sdkImpl?.emitter?.emitEmbeddedPaymentElementDidUpdateHeight(
      embeddedEventPayload(embeddedPaymentElement, ["height": newHeight])
    )
  }

  func embeddedPaymentElementDidUpdatePaymentOption(embeddedPaymentElement: EmbeddedPaymentElement) {
    guard sdkImpl?.acceptsEmbeddedEvent(ObjectIdentifier(embeddedPaymentElement)) == true else { return }
    let displayDataDict = embeddedPaymentElement.paymentOption?.toDictionary()
    self.sdkImpl?.emitter?.emitEmbeddedPaymentElementDidUpdatePaymentOption(
      embeddedEventPayload(embeddedPaymentElement, ["paymentOption": displayDataDict as Any])
    )
  }

  private func embeddedEventPayload(
    _ element: EmbeddedPaymentElement,
    _ body: [String: Any]
  ) -> [String: Any] {
    var payload = body
    guard let surfaceId = sdkImpl?.embeddedController?.confirmSurfaceId, !surfaceId.isEmpty,
          sdkImpl?.embeddedController?.eventIdentity == ObjectIdentifier(element) else {
      return payload
    }
    payload["confirmSurfaceId"] = surfaceId
    return payload
  }

  func embeddedPaymentElementWillPresent(embeddedPaymentElement: EmbeddedPaymentElement) {
    guard sdkImpl?.acceptsEmbeddedEvent(ObjectIdentifier(embeddedPaymentElement)) == true else { return }
    self.sdkImpl?.emitter?.emitEmbeddedPaymentElementWillPresent()
  }
}

private enum EmbeddedGenerationBox {
  static var committed: UInt8 = 0
  static var reserved: UInt8 = 0
}

// MARK: Config parsing

extension StripeSdkImpl {
  var embeddedGeneration: UInt {
    get {
      (objc_getAssociatedObject(self, &EmbeddedGenerationBox.committed) as? NSNumber)?.uintValue ?? 0
    }
    set {
      objc_setAssociatedObject(
        self,
        &EmbeddedGenerationBox.committed,
        NSNumber(value: newValue),
        .OBJC_ASSOCIATION_RETAIN_NONATOMIC
      )
    }
  }

  var reservedEmbeddedGeneration: UInt {
    get {
      (objc_getAssociatedObject(self, &EmbeddedGenerationBox.reserved) as? NSNumber)?.uintValue ?? 0
    }
    set {
      objc_setAssociatedObject(
        self,
        &EmbeddedGenerationBox.reserved,
        NSNumber(value: newValue),
        .OBJC_ASSOCIATION_RETAIN_NONATOMIC
      )
    }
  }

  func reserveEmbeddedGeneration() -> UInt {
    let generation = max(embeddedGeneration, reservedEmbeddedGeneration) &+ 1
    reservedEmbeddedGeneration = generation
    return generation
  }

  func releaseReservedEmbeddedGeneration(_ generation: UInt) {
    // High-water mark. A failed create leaves the reservation in place.
    if generation > reservedEmbeddedGeneration {
      reservedEmbeddedGeneration = generation
    }
  }

  /// Installs `element` only when `generation` is still the newest reserved create.
  @discardableResult
  private func attachEmbedded(
    _ element: EmbeddedPaymentElement,
    apiClient: STPAPIClient,
    confirmSurfaceId: String?,
    generation: UInt
  ) -> Bool {
    guard let controller = adoptEmbeddedController(apiClient: apiClient, generation: generation) else {
      return false
    }
    controller.confirmSurfaceId = confirmSurfaceId
    controller.element = element
    controller.eventIdentity = ObjectIdentifier(element)
    element.delegate = embeddedInstanceDelegate
    element.presentingViewController = RCTPresentedViewController()
    self.embeddedInstance = element

    embeddedInstanceDelegate.embeddedPaymentElementDidUpdateHeight(embeddedPaymentElement: element)
    embeddedInstanceDelegate.embeddedPaymentElementDidUpdatePaymentOption(embeddedPaymentElement: element)
    return true
  }

  func embeddedController(matchingSurface confirmSurfaceId: String?) -> EmbeddedController? {
    guard let controller = embeddedController, !controller.superseded else {
      return nil
    }
    // The root element has no surface id. A payments controller must pass its own.
    guard let confirmSurfaceId, !confirmSurfaceId.isEmpty else {
      return controller
    }
    guard controller.confirmSurfaceId == confirmSurfaceId else {
      return nil
    }
    return controller
  }

  func acceptsEmbeddedEvent(_ identifier: ObjectIdentifier) -> Bool {
    guard let controller = embeddedController, !controller.superseded, controller.eventIdentity == identifier else {
      return false
    }
    return true
  }

  @nonobjc
  internal func buildEmbeddedPaymentElementConfiguration(
    params: NSDictionary,
    client: NSDictionary? = nil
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
          merchantIdentifier: merchantIdentifier(for: client),
          merchantCountryCode: applePayParams["merchantCountryCode"] as? String,
          paymentSummaryItems: applePayParams["cartItems"] as? [[String: Any]],
          buttonType: applePayParams["buttonType"] as? NSNumber,
          customHandlers: buildCustomerHandlersForPaymentSheet(
            applePayParams: applePayParams,
            confirmSurfaceId: params["confirmSurfaceId"] as? String
          )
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
          self.emitter?.emitEmbeddedPaymentElementFormSheetConfirmComplete(
            Self.payload(resultDict, confirmSurfaceId: params["confirmSurfaceId"] as? String)
          )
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
        let rowSurfaceId = params["confirmSurfaceId"] as? String
        configuration.rowSelectionBehavior = .immediateAction { [weak self] in
          // Send an event back to JS to notify that a row has been selected.
          self?.emitEmbeddedRowSelection(confirmSurfaceId: rowSurfaceId)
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
              confirmSurfaceId: params["confirmSurfaceId"] as? String
            )
          )
        }
      }

    return (nil, configuration)
  }

  static func payload(_ body: [String: Any], confirmSurfaceId: String?) -> [String: Any] {
    guard let confirmSurfaceId, !confirmSurfaceId.isEmpty else { return body }
    var payload = body
    payload["confirmSurfaceId"] = confirmSurfaceId
    return payload
  }

  func emitEmbeddedRowSelection(confirmSurfaceId: String?) {
    let payload = Self.payload([:], confirmSurfaceId: confirmSurfaceId)
    guard let emitter else { return }
    let selector = #selector(StripeSdkEmitter.emitEmbeddedPaymentElementRowSelectionImmediateActionPayload(_:))
    if !payload.isEmpty, let object = emitter as? NSObjectProtocol, object.responds(to: selector) {
      emitter.emitEmbeddedPaymentElementRowSelectionImmediateActionPayload?(payload)
      return
    }
    emitter.emitEmbeddedPaymentElementRowSelectionImmediateAction()
  }

}
