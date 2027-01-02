//
//  ReactNativeCustomerAdapter.swift
//  stripe-react-native
//
//  Created by Charlie Cruzan on 9/5/23.
//

import Foundation
import StripePayments
@_spi(ReactNativeSDK) import StripePaymentSheet

class ReactNativeCustomerAdapter: StripeCustomerAdapter {
    var overridesFetchPaymentMethods: Bool
    var overridesAttachPaymentMethod: Bool
    var overridesDetachPaymentMethod: Bool
    var overridesSetSelectedPaymentOption: Bool
    var overridesFetchSelectedPaymentOption: Bool
    var overridesSetupIntentClientSecretForCustomerAttach: Bool
    var stripeSdk: StripeSdkImpl
    let requests: CustomerSheetJsRequests

    init(
        fetchPaymentMethods: Bool,
        attachPaymentMethod: Bool,
        detachPaymentMethod: Bool,
        setSelectedPaymentOption: Bool,
        fetchSelectedPaymentOption: Bool,
        setupIntentClientSecretForCustomerAttach: Bool,
        customerId: String,
        ephemeralKeySecret: String,
        setupIntentClientSecret: String?,
        stripeSdk: StripeSdkImpl,
        requests: CustomerSheetJsRequests,
        apiClient: STPAPIClient
    ) {
        self.overridesFetchPaymentMethods = fetchPaymentMethods
        self.overridesAttachPaymentMethod = attachPaymentMethod
        self.overridesDetachPaymentMethod = detachPaymentMethod
        self.overridesSetSelectedPaymentOption = setSelectedPaymentOption
        self.overridesFetchSelectedPaymentOption = fetchSelectedPaymentOption
        self.overridesSetupIntentClientSecretForCustomerAttach = setupIntentClientSecretForCustomerAttach
        self.stripeSdk = stripeSdk
        self.requests = requests

        if let setupIntentClientSecret = setupIntentClientSecret {
            super.init(
                customerEphemeralKeyProvider: {
                    return CustomerEphemeralKey(customerId: customerId, ephemeralKeySecret: ephemeralKeySecret)
                },
                setupIntentClientSecretProvider: {
                    return setupIntentClientSecret
                },
                apiClient: apiClient
            )
        } else {
            super.init(
                customerEphemeralKeyProvider: {
                    return CustomerEphemeralKey(customerId: customerId, ephemeralKeySecret: ephemeralKeySecret)
                },
                apiClient: apiClient
            )
        }
    }

    override func fetchPaymentMethods() async throws -> [STPPaymentMethod] {
        if self.overridesFetchPaymentMethods {
            let response = try await askJs { requestId in
                self.stripeSdk.emitter?.emitOnCustomerAdapterFetchPaymentMethodsCallback(["requestId": requestId])
            }
            guard let paymentMethods = response["paymentMethods"] as? [NSDictionary] else {
                throw NSError(
                    domain: "StripeReactNative",
                    code: 0,
                    userInfo: [NSLocalizedDescriptionKey: "Missing payment methods"]
                )
            }
            let decoded = paymentMethods.compactMap { STPPaymentMethod.decodedObject(fromAPIResponse: $0 as? [AnyHashable: Any]) }
            if decoded.count != paymentMethods.count {
                throw NSError(
                    domain: "StripeReactNative",
                    code: 0,
                    userInfo: [NSLocalizedDescriptionKey: "There was an error converting Payment Method JSON to a Stripe Payment Method"]
                )
            }
            return decoded
        } else {
            return try await super.fetchPaymentMethods()
        }
    }

    override func attachPaymentMethod(_ paymentMethodId: String) async throws {
        if self.overridesAttachPaymentMethod {
            _ = try await askJs { requestId in
                self.stripeSdk.emitter?.emitOnCustomerAdapterAttachPaymentMethodCallback([
                    "requestId": requestId,
                    "paymentMethodId": paymentMethodId,
                ])
            }
        } else {
            return try await super.attachPaymentMethod(paymentMethodId)
        }
    }

    override func detachPaymentMethod(paymentMethodId: String) async throws {
        if self.overridesDetachPaymentMethod {
            _ = try await askJs { requestId in
                self.stripeSdk.emitter?.emitOnCustomerAdapterDetachPaymentMethodCallback([
                    "requestId": requestId,
                    "paymentMethodId": paymentMethodId,
                ])
            }
        } else {
            return try await super.detachPaymentMethod(paymentMethodId: paymentMethodId)
        }
    }

    override func setSelectedPaymentOption(paymentOption: CustomerPaymentOption?) async throws {
        if self.overridesSetSelectedPaymentOption {
            _ = try await askJs { requestId in
                self.stripeSdk.emitter?.emitOnCustomerAdapterSetSelectedPaymentOptionCallback([
                    "requestId": requestId,
                    "paymentOption": paymentOption?.value as Any,
                ])
            }
        } else {
            return try await super.setSelectedPaymentOption(paymentOption: paymentOption)
        }
    }

    override func fetchSelectedPaymentOption() async throws -> CustomerPaymentOption? {
        if self.overridesFetchSelectedPaymentOption {
            let response = try await askJs { requestId in
                self.stripeSdk.emitter?.emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(["requestId": requestId])
            }
            if let paymentOption = response["paymentOption"] as? String {
                return CustomerPaymentOption(value: paymentOption)
            }
            return nil
        } else {
            return try await super.fetchSelectedPaymentOption()
        }
    }

    override func setupIntentClientSecretForCustomerAttach() async throws -> String {
        if self.overridesSetupIntentClientSecretForCustomerAttach {
            let response = try await askJs { requestId in
                self.stripeSdk.emitter?.emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback([
                    "requestId": requestId,
                ])
            }
            guard let clientSecret = response["clientSecret"] as? String else {
                throw NSError(
                    domain: "StripeReactNative",
                    code: 0,
                    userInfo: [NSLocalizedDescriptionKey: "Missing SetupIntent client secret"]
                )
            }
            return clientSecret
        } else {
            return try await super.setupIntentClientSecretForCustomerAttach()
        }
    }

    private func askJs(_ emit: @escaping (String) -> Void) async throws -> NSDictionary {
        try await stripeSdk.askCustomerSheetJs(requests, emit)
    }
}
