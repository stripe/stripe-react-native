//
//  CustomerSheetView.swift
//  stripe-react-native
//
//  Created by Charles Cruzan on 08/28/23.
//

import Foundation
import React
@_spi(ReactNativeSDK) import StripePaymentSheet
extension StripeSdkImpl {
    @MainActor
    @objc(initCustomerSheet:customerAdapterOverrides:client:resolver:rejecter:)
    public func initCustomerSheet(params: NSDictionary,
                                  customerAdapterOverrides: NSDictionary,
                                  client: NSDictionary?,
                                  resolver resolve: @escaping RCTPromiseResolveBlock,
                                  rejecter reject: @escaping RCTPromiseRejectBlock) {
        customerSessionRequests?.invalidate()
        customerSessionRequests = nil
        invalidateCustomerAdapterContinuations()

        do {
            customerSheetConfiguration = CustomerSheetUtils.buildCustomerSheetConfiguration(
                appearance: try PaymentSheetAppearance.buildAppearanceFromParams(userParams: params["appearance"] as? NSDictionary),
                style: Mappers.mapToUserInterfaceStyle(params["style"] as? String),
                removeSavedPaymentMethodMessage: params["removeSavedPaymentMethodMessage"] as? String,
                returnURL: params["returnURL"] as? String,
                headerTextForSelectionScreen: params["headerTextForSelectionScreen"] as? String,
                applePayEnabled: params["applePayEnabled"] as? Bool,
                merchantDisplayName: params["merchantDisplayName"] as? String,
                billingDetailsCollectionConfiguration: params["billingDetailsCollectionConfiguration"] as? NSDictionary,
                defaultBillingDetails: params["defaultBillingDetails"] as? NSDictionary,
                preferredNetworks: params["preferredNetworks"] as? [Int],
                allowsRemovalOfLastSavedPaymentMethod: params["allowsRemovalOfLastSavedPaymentMethod"] as? Bool,
                opensCardScannerAutomatically: params["opensCardScannerAutomatically"] as? Bool,
                cardBrandAcceptance: StripeSdkImpl.computeCardBrandAcceptance(params: params)
            )
        } catch {
            resolve(
                Errors.createError(ErrorType.Failed, error.localizedDescription)
            )
            return
        }
        customerSheetConfiguration.apiClient = CallAPIClients.client(for: client)

        let intentConfigurationBase = params["intentConfiguration"] as? NSDictionary
        let customerEphemeralKeySecret = params["customerEphemeralKeySecret"] as? String

        if intentConfigurationBase != nil && customerEphemeralKeySecret != nil {
            resolve(Errors.createError(ErrorType.Failed, "You must provide either `intentConfiguration` or `customerEphemeralKeySecret`, but not both"))
            return
        } else if let intentConfigurationBase = intentConfigurationBase {
            let epoch = customerAdapterEpoch
            let intentConfiguration: CustomerSheet.IntentConfiguration = CustomerSheet.IntentConfiguration(
                paymentMethodTypes: intentConfigurationBase["paymentMethodTypes"] as? [String],
                onBehalfOf: intentConfigurationBase["onBehalfOf"] as? String,
                setupIntentClientSecretProvider: { [epoch] in
                    return try await withCheckedThrowingContinuation { continuation in
                        let installed = self.installCustomerAdapterContinuation(epoch: epoch) {
                            self.clientSecretProviderSetupIntentClientSecretCallback = { clientSecret in
                                continuation.resume(returning: clientSecret)
                            }
                            self.clientSecretProviderSetupIntentClientSecretFailure = { error in
                                continuation.resume(throwing: error)
                            }
                        }
                        guard installed else {
                            continuation.resume(throwing: CancellationError())
                            return
                        }
                        self.emitter?.emitOnCustomerSessionProviderSetupIntentClientSecret()
                    }
                }
            )

            let requests = CustomerSessionRequestRegistry()
            customerSessionRequests = requests
            let customerSessionClientSecretProvider: () async throws -> CustomerSessionClientSecret = {
                return try await requests.request { requestId in
                    guard let emitter = self.emitter else {
                        throw CancellationError()
                    }
                    emitter.emitOnCustomerSessionProviderCustomerSessionClientSecret(["requestId": requestId])
                }
            }

            if rejectIfNotInstalled(resolve) {
                return
            }
            customerSheet = CustomerSheet(configuration: customerSheetConfiguration, intentConfiguration: intentConfiguration, customerSessionClientSecretProvider: customerSessionClientSecretProvider)
        } else if customerEphemeralKeySecret != nil {
            guard let customerId = params["customerId"] as? String else {
                resolve(Errors.createError(ErrorType.Failed, "You must provide `customerId`"))
                return
            }

            if rejectIfNotInstalled(resolve) {
                return
            }
            customerAdapter = CustomerSheetUtils.buildStripeCustomerAdapter(
                customerId: customerId,
                ephemeralKeySecret: customerEphemeralKeySecret!,
                setupIntentClientSecret: params["setupIntentClientSecret"] as? String,
                customerAdapter: customerAdapterOverrides,
                apiClient: customerSheetConfiguration.apiClient,
                stripeSdk: self
            )
            customerSheet = CustomerSheet(configuration: customerSheetConfiguration, customer: customerAdapter!)
        } else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide either `intentConfiguration` or `customerEphemeralKeySecret`"))
            return
        }

        resolve([])
    }

    @objc public func invalidateCustomerSessionRequests() {
        DispatchQueue.main.async {
            self.customerSessionRequests?.invalidate()
            self.customerSessionRequests = nil
        }
    }

    @objc(presentCustomerSheet:resolver:rejecter:)
    public func presentCustomerSheet(params: NSDictionary,
                                     resolver resolve: @escaping RCTPromiseResolveBlock,
                                     rejecter reject: @escaping RCTPromiseRejectBlock) {
        DispatchQueue.main.async {
            self.customerSheetViewController = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
            if let customerSheetViewController = self.customerSheetViewController {
                customerSheetViewController.modalPresentationStyle = CustomerSheetUtils.getModalPresentationStyle(params["presentationStyle"] as? String)
                customerSheetViewController.modalTransitionStyle = CustomerSheetUtils.getModalTransitionStyle(params["animationStyle"] as? String)
                if let customerSheet = self.customerSheet {
                    if self.rejectIfNotInstalled(resolve) {
                        return
                    }
                    if let timeout = params["timeout"] as? Double {
                        self.scheduleOnMain(timeout / 1000) {
                            if let customerSheetViewController = self.customerSheetViewController {
                                customerSheetViewController.dismiss(animated: true)
                                resolve(Errors.createError(ErrorType.Timeout, "The payment has timed out."))
                            }
                        }
                    }
                    customerSheet.present(
                        from: customerSheetViewController, completion: { result in
                            resolve(CustomerSheetUtils.interpretResult(result: result))
                        })
                } else {
                    resolve(Errors.createError(ErrorType.Failed, "CustomerSheet has not been properly initialized."))
                    return
                }
            }
        }
    }

    @objc(retrieveCustomerSheetPaymentOptionSelection:rejecter:)
    public func retrieveCustomerSheetPaymentOptionSelection(resolver resolve: @escaping RCTPromiseResolveBlock,
                                                            rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let customerSheet = customerSheet else {
            resolve(Errors.createError(ErrorType.Failed, "CustomerSheet has not been properly initialized."))
            return
        }

        Task {
            var payload: NSDictionary = [:]
            var paymentMethodOption: CustomerSheet.PaymentOptionSelection?
            do {
                paymentMethodOption = try await customerSheet.retrievePaymentOptionSelection()
            } catch {
                resolve(Errors.createError(ErrorType.Failed, error as NSError))
                return
            }

            switch paymentMethodOption {
            case .applePay(let paymentOptionDisplayData):
                payload = CustomerSheetUtils.buildPaymentOptionResult(label: paymentOptionDisplayData.label, imageData: paymentOptionDisplayData.image.pngData()?.base64EncodedString(), paymentMethod: nil)
            case .paymentMethod(let paymentMethod, let paymentOptionDisplayData):
                payload = CustomerSheetUtils.buildPaymentOptionResult(label: paymentOptionDisplayData.label, imageData: paymentOptionDisplayData.image.pngData()?.base64EncodedString(), paymentMethod: paymentMethod)
            case .none:
                break
            }
            resolve(payload)
        }
    }

    @objc(customerAdapterFetchPaymentMethodsCallback:resolver:rejecter:)
    public func customerAdapterFetchPaymentMethodsCallback(paymentMethods: [NSDictionary],
                                                           resolver resolve: @escaping RCTPromiseResolveBlock,
                                                           rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let fetchPaymentMethodsCallback = self.fetchPaymentMethodsCallback else {
            resolve(Errors.createError(ErrorType.Failed, "Internal error: no customer adapter fetch payment methods callback"))
            return
        }
        self.fetchPaymentMethodsCallback = nil
        self.fetchPaymentMethodsFailure = nil
        let decodedPaymentMethods = paymentMethods.compactMap { STPPaymentMethod.decodedObject(fromAPIResponse: $0 as? [AnyHashable: Any]) }
        fetchPaymentMethodsCallback(decodedPaymentMethods)
        resolve([])
    }

    @objc(customerAdapterAttachPaymentMethodCallback:resolver:rejecter:)
    public func customerAdapterAttachPaymentMethodCallback(unusedPaymentMethod: NSDictionary,
                                                           resolver resolve: @escaping RCTPromiseResolveBlock,
                                                           rejecter reject: @escaping RCTPromiseRejectBlock) {
        let callback = attachPaymentMethodCallback
        attachPaymentMethodCallback = nil
        attachPaymentMethodFailure = nil
        callback?()
        resolve([])
    }

    @objc(customerAdapterDetachPaymentMethodCallback:resolver:rejecter:)
    public func customerAdapterDetachPaymentMethodCallback(unusedPaymentMethod: NSDictionary,
                                                           resolver resolve: @escaping RCTPromiseResolveBlock,
                                                           rejecter reject: @escaping RCTPromiseRejectBlock) {
        let callback = detachPaymentMethodCallback
        detachPaymentMethodCallback = nil
        detachPaymentMethodFailure = nil
        callback?()
        resolve([])
    }

    @objc(customerAdapterSetSelectedPaymentOptionCallback:rejecter:)
    public func customerAdapterSetSelectedPaymentOptionCallback(resolver resolve: @escaping RCTPromiseResolveBlock,
                                                                rejecter reject: @escaping RCTPromiseRejectBlock) {
        let callback = setSelectedPaymentOptionCallback
        setSelectedPaymentOptionCallback = nil
        setSelectedPaymentOptionFailure = nil
        callback?()
        resolve([])
    }

    @objc(customerAdapterFetchSelectedPaymentOptionCallback:resolver:rejecter:)
    public func customerAdapterFetchSelectedPaymentOptionCallback(paymentOption: String?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        let callback = fetchSelectedPaymentOptionCallback
        fetchSelectedPaymentOptionCallback = nil
        fetchSelectedPaymentOptionFailure = nil
        if let paymentOption = paymentOption {
            callback?(CustomerPaymentOption.init(value: paymentOption))
        } else {
            callback?(nil)
        }
        resolve([])
    }

    @objc(customerAdapterSetupIntentClientSecretForCustomerAttachCallback:resolver:rejecter:)
    public func customerAdapterSetupIntentClientSecretForCustomerAttachCallback(clientSecret: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        let callback = setupIntentClientSecretForCustomerAttachCallback
        setupIntentClientSecretForCustomerAttachCallback = nil
        setupIntentClientSecretForCustomerAttachFailure = nil
        callback?(clientSecret)
        resolve([])
    }

    @objc(clientSecretProviderSetupIntentClientSecretCallback:resolver:rejecter:)
    public func clientSecretProviderSetupIntentClientSecretCallback(setupIntentClientSecret: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        let callback = clientSecretProviderSetupIntentClientSecretCallback
        clientSecretProviderSetupIntentClientSecretCallback = nil
        clientSecretProviderSetupIntentClientSecretFailure = nil
        callback?(setupIntentClientSecret)
        resolve([])
    }

    @objc(customerAdapterCallbackFailed:message:resolver:rejecter:)
    public func customerAdapterCallbackFailed(callback: String,
                                              message: String,
                                              resolver resolve: @escaping RCTPromiseResolveBlock,
                                              rejecter reject: @escaping RCTPromiseRejectBlock) {
        let error = NSError(
            domain: "StripeReactNative",
            code: 0,
            userInfo: [NSLocalizedDescriptionKey: message]
        )
        let resumed: Bool
        switch callback {
        case "fetchPaymentMethods":
            resumed = resumeAdapterFailure(fetchPaymentMethodsFailure, error) {
                self.fetchPaymentMethodsFailure = nil
                self.fetchPaymentMethodsCallback = nil
            }
        case "attachPaymentMethod":
            resumed = resumeAdapterFailure(attachPaymentMethodFailure, error) {
                self.attachPaymentMethodFailure = nil
                self.attachPaymentMethodCallback = nil
            }
        case "detachPaymentMethod":
            resumed = resumeAdapterFailure(detachPaymentMethodFailure, error) {
                self.detachPaymentMethodFailure = nil
                self.detachPaymentMethodCallback = nil
            }
        case "setSelectedPaymentOption":
            resumed = resumeAdapterFailure(setSelectedPaymentOptionFailure, error) {
                self.setSelectedPaymentOptionFailure = nil
                self.setSelectedPaymentOptionCallback = nil
            }
        case "fetchSelectedPaymentOption":
            resumed = resumeAdapterFailure(fetchSelectedPaymentOptionFailure, error) {
                self.fetchSelectedPaymentOptionFailure = nil
                self.fetchSelectedPaymentOptionCallback = nil
            }
        case "setupIntentClientSecretForCustomerAttach":
            resumed = resumeAdapterFailure(setupIntentClientSecretForCustomerAttachFailure, error) {
                self.setupIntentClientSecretForCustomerAttachFailure = nil
                self.setupIntentClientSecretForCustomerAttachCallback = nil
            }
        case "setupIntentClientSecret":
            resumed = resumeAdapterFailure(clientSecretProviderSetupIntentClientSecretFailure, error) {
                self.clientSecretProviderSetupIntentClientSecretFailure = nil
                self.clientSecretProviderSetupIntentClientSecretCallback = nil
            }
        default:
            resolve(Errors.createError(ErrorType.Failed, "Unknown customer adapter callback"))
            return
        }
        if !resumed {
            resolve(Errors.createError(ErrorType.Failed, "Internal error: customer adapter callback is no longer active"))
            return
        }
        resolve([])
    }

    private func resumeAdapterFailure(
        _ failure: ((Error) -> Void)?,
        _ error: Error,
        clear: () -> Void
    ) -> Bool {
        guard let failure else { return false }
        clear()
        failure(error)
        return true
    }

    func invalidateCustomerAdapterContinuations() {
        customerAdapterEpoch += 1
        let pendingFailures = [
            fetchPaymentMethodsFailure,
            attachPaymentMethodFailure,
            detachPaymentMethodFailure,
            setSelectedPaymentOptionFailure,
            fetchSelectedPaymentOptionFailure,
            setupIntentClientSecretForCustomerAttachFailure,
            clientSecretProviderSetupIntentClientSecretFailure,
        ].compactMap { $0 }
        fetchPaymentMethodsCallback = nil
        attachPaymentMethodCallback = nil
        detachPaymentMethodCallback = nil
        setSelectedPaymentOptionCallback = nil
        fetchSelectedPaymentOptionCallback = nil
        setupIntentClientSecretForCustomerAttachCallback = nil
        clientSecretProviderSetupIntentClientSecretCallback = nil
        fetchPaymentMethodsFailure = nil
        attachPaymentMethodFailure = nil
        detachPaymentMethodFailure = nil
        setSelectedPaymentOptionFailure = nil
        fetchSelectedPaymentOptionFailure = nil
        setupIntentClientSecretForCustomerAttachFailure = nil
        clientSecretProviderSetupIntentClientSecretFailure = nil
        let cancellation = CancellationError()
        pendingFailures.forEach { $0(cancellation) }
    }

    @discardableResult
    func installCustomerAdapterContinuation(epoch: Int, _ install: () -> Void) -> Bool {
        guard epoch == customerAdapterEpoch else { return false }
        install()
        return true
    }

    @MainActor
    @objc(clientSecretProviderCustomerSessionClientSecretCallback:resolver:rejecter:)
    public func clientSecretProviderCustomerSessionClientSecretCallback(customerSessionClientSecretDict: NSDictionary, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let requestId = customerSessionClientSecretDict["requestId"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "Missing CustomerSession request ID"))
            return
        }

        let result: Result<CustomerSessionClientSecret, Error>
        if let error = customerSessionClientSecretDict["error"] as? String {
            result = .failure(NSError(domain: "StripeReactNative", code: 0, userInfo: [NSLocalizedDescriptionKey: error]))
        } else if let customerId = customerSessionClientSecretDict["customerId"] as? String, !customerId.isEmpty,
                  let clientSecret = customerSessionClientSecretDict["clientSecret"] as? String, !clientSecret.isEmpty {
            result = .success(CustomerSessionClientSecret(customerId: customerId, clientSecret: clientSecret))
        } else {
            result = .failure(NSError(domain: "StripeReactNative", code: 0, userInfo: [NSLocalizedDescriptionKey: "Invalid CustomerSessionClientSecret format"]))
        }

        guard customerSessionRequests?.complete(requestId: requestId, result: result) == true else {
            resolve(Errors.createError(ErrorType.Failed, "Unknown or completed CustomerSession request ID"))
            return
        }
        resolve([])
    }
}
