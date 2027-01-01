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
    @objc(initCustomerSheet:customerAdapterOverrides:client:usesTypedEvents:resolver:rejecter:)
    public func initCustomerSheet(params: NSDictionary,
                                  customerAdapterOverrides: NSDictionary,
                                  client: NSDictionary?,
                                  usesTypedEvents: Bool = false,
                                  resolver resolve: @escaping RCTPromiseResolveBlock,
                                  rejecter reject: @escaping RCTPromiseRejectBlock) {
        var configuration: CustomerSheet.Configuration
        do {
            configuration = CustomerSheetUtils.buildCustomerSheetConfiguration(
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

        let intentConfigurationBase = params["intentConfiguration"] as? NSDictionary
        let customerEphemeralKeySecret = params["customerEphemeralKeySecret"] as? String

        if intentConfigurationBase != nil && customerEphemeralKeySecret != nil {
            resolve(Errors.createError(ErrorType.Failed, "You must provide either `intentConfiguration` or `customerEphemeralKeySecret`, but not both"))
            return
        }

        let apiClient: STPAPIClient
        if client != nil {
            guard let callClient = apiClientForCall(client, resolve: resolve) else {
                return
            }
            apiClient = callClient
        } else {
            apiClient = .shared
        }
        configuration.apiClient = apiClient

        let requests = CustomerSheetJsRequests()
        let newSheet: CustomerSheet
        var newAdapter: StripeCustomerAdapter?
        var newSessionRequests: CustomerSessionRequestRegistry?

        if let intentConfigurationBase = intentConfigurationBase {
            let intentConfiguration: CustomerSheet.IntentConfiguration = CustomerSheet.IntentConfiguration(
                paymentMethodTypes: intentConfigurationBase["paymentMethodTypes"] as? [String],
                onBehalfOf: intentConfigurationBase["onBehalfOf"] as? String,
                setupIntentClientSecretProvider: { [requests] in
                    let response = try await self.askCustomerSheetJs(requests) { requestId in
                        self.emitCustomerSheetSetupIntentClientSecret(["requestId": requestId])
                    }
                    guard let clientSecret = response["clientSecret"] as? String else {
                        throw NSError(
                            domain: "StripeReactNative",
                            code: 0,
                            userInfo: [NSLocalizedDescriptionKey: "Missing SetupIntent client secret"]
                        )
                    }
                    return clientSecret
                }
            )

            let sessionRequests = CustomerSessionRequestRegistry()
            newSessionRequests = sessionRequests
            let customerSessionClientSecretProvider: () async throws -> CustomerSessionClientSecret = {
                return try await sessionRequests.request { requestId in
                    guard self.customerSheetHasEmitter() else {
                        throw CancellationError()
                    }
                    self.emitCustomerSheetCustomerSessionClientSecret(["requestId": requestId])
                }
            }

            newSheet = CustomerSheet(configuration: configuration, intentConfiguration: intentConfiguration, customerSessionClientSecretProvider: customerSessionClientSecretProvider)
        } else if customerEphemeralKeySecret != nil {
            guard let customerId = params["customerId"] as? String else {
                resolve(Errors.createError(ErrorType.Failed, "You must provide `customerId`"))
                return
            }

            newAdapter = CustomerSheetUtils.buildStripeCustomerAdapter(
                customerId: customerId,
                ephemeralKeySecret: customerEphemeralKeySecret!,
                setupIntentClientSecret: params["setupIntentClientSecret"] as? String,
                customerAdapter: customerAdapterOverrides,
                stripeSdk: self,
                requests: requests,
                apiClient: apiClient
            )
            newSheet = CustomerSheet(configuration: configuration, customer: newAdapter!)
        } else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide either `intentConfiguration` or `customerEphemeralKeySecret`"))
            return
        }

        customerSheetRequests.failAll("CustomerSheet was replaced.")
        customerSessionRequests?.invalidate()
        customerSheetRequests = requests
        customerSessionRequests = newSessionRequests
        customerSheetConfiguration = configuration
        customerAdapter = newAdapter ?? customerAdapter
        customerSheet = newSheet
        customerSheetUsesTypedEvents = usesTypedEvents

        resolve([])
    }

    @objc(presentCustomerSheet:resolver:rejecter:)
    public func presentCustomerSheet(params: NSDictionary,
                                     resolver resolve: @escaping RCTPromiseResolveBlock,
                                     rejecter reject: @escaping RCTPromiseRejectBlock) {
        if customerSheetConfiguration.apiClient.publishableKey == nil {
            resolve(
                Errors.createError(ErrorType.Failed, "No publishable key set. Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.")
            )
            return
        }

        DispatchQueue.main.async {
            let customerSheetViewController = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
            self.customerSheetViewController = customerSheetViewController
            customerSheetViewController.modalPresentationStyle = CustomerSheetUtils.getModalPresentationStyle(params["presentationStyle"] as? String)
            customerSheetViewController.modalTransitionStyle = CustomerSheetUtils.getModalTransitionStyle(params["animationStyle"] as? String)
            guard let customerSheet = self.customerSheet else {
                resolve(Errors.createError(ErrorType.Failed, "CustomerSheet has not been properly initialized."))
                return
            }
            let owner: AnyObject = customerSheet
            LiveSheet.shared.takeSheetOrWait(owner: owner, presenter: customerSheetViewController) { taken in
                if !taken {
                    resolve(Errors.createError(ErrorType.Failed, LiveSheet.message))
                    return
                }
                let settler = PromiseSettler(resolve)
                if let timeout = params["timeout"] as? Double {
                    self.scheduleOnMain(timeout / 1000) {
                        if settler.settle(Errors.createError(ErrorType.Timeout, "The payment has timed out.")) {
                            customerSheetViewController.dismiss(animated: true)
                            LiveSheet.shared.releaseIfOwner(owner)
                        }
                    }
                }
                self.presentCustomerSheetView(customerSheet, customerSheetViewController) { [weak owner] result in
                    if settler.settle(CustomerSheetUtils.interpretResult(result: result)), let owner {
                        LiveSheet.shared.releaseIfOwner(owner)
                    }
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

    @objc(customerSheetRequestCallback:resolver:rejecter:)
    public func customerSheetRequestCallback(response: NSDictionary,
                                             resolver resolve: @escaping RCTPromiseResolveBlock,
                                             rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let requestId = response["requestId"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "Missing Customer Sheet request ID"))
            return
        }
        guard customerSheetRequests.resolve(requestId, response) else {
            resolve(Errors.createError(ErrorType.Failed, "Unknown or completed Customer Sheet request ID"))
            return
        }
        resolve([])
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
