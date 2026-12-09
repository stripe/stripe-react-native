//
//  ReactNativeCustomerAdapter.swift
//  stripe-react-native
//
//  Created by Charlie Cruzan on 9/5/23.
//

import Foundation
@_spi(ReactNativeSDK) import StripePaymentSheet

class ReactNativeCustomerAdapter: StripeCustomerAdapter {
    var overridesFetchPaymentMethods: Bool
    var overridesAttachPaymentMethod: Bool
    var overridesDetachPaymentMethod: Bool
    var overridesSetSelectedPaymentOption: Bool
    var overridesFetchSelectedPaymentOption: Bool
    var overridesSetupIntentClientSecretForCustomerAttach: Bool
    var stripeSdk: StripeSdkImpl
    let customerAdapterEpoch: Int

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
        apiClient: STPAPIClient,
        stripeSdk: StripeSdkImpl
    ) {
        self.overridesFetchPaymentMethods = fetchPaymentMethods
        self.overridesAttachPaymentMethod = attachPaymentMethod
        self.overridesDetachPaymentMethod = detachPaymentMethod
        self.overridesSetSelectedPaymentOption = setSelectedPaymentOption
        self.overridesFetchSelectedPaymentOption = fetchSelectedPaymentOption
        self.overridesSetupIntentClientSecretForCustomerAttach = setupIntentClientSecretForCustomerAttach
        self.stripeSdk = stripeSdk
        self.customerAdapterEpoch = stripeSdk.customerAdapterEpoch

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
            return try await withCheckedThrowingContinuation { continuation in
                fetchPaymentMethods(continuation: continuation)
            }
        } else {
            return try await super.fetchPaymentMethods()
        }
    }

    override func attachPaymentMethod(_ paymentMethodId: String) async throws {
        if self.overridesAttachPaymentMethod {
            try await withCheckedThrowingContinuation { continuation in
                attachPaymentMethod(paymentMethodId, continuation: continuation)
            }
        } else {
            return try await super.attachPaymentMethod(paymentMethodId)
        }
    }

    override func detachPaymentMethod(paymentMethodId: String) async throws {
        if self.overridesDetachPaymentMethod {
            try await withCheckedThrowingContinuation { continuation in
                detachPaymentMethod(paymentMethodId, continuation: continuation)
            }
        } else {
            return try await super.detachPaymentMethod(paymentMethodId: paymentMethodId)
        }
    }

    override func setSelectedPaymentOption(paymentOption: CustomerPaymentOption?) async throws {
        if self.overridesSetSelectedPaymentOption {
            try await withCheckedThrowingContinuation { continuation in
                setSelectedPaymentOption(paymentOption, continuation: continuation)
            }
        } else {
            return try await super.setSelectedPaymentOption(paymentOption: paymentOption)
        }
    }

    override func fetchSelectedPaymentOption() async throws -> CustomerPaymentOption? {
        if self.overridesFetchSelectedPaymentOption {
            return try await withCheckedThrowingContinuation { continuation in
                fetchSelectedPaymentOption(continuation: continuation)
            }
        } else {
            return try await super.fetchSelectedPaymentOption()
        }
    }

    override func setupIntentClientSecretForCustomerAttach() async throws -> String {
        if self.overridesSetupIntentClientSecretForCustomerAttach {
            return try await withCheckedThrowingContinuation { continuation in
                setupIntentClientSecretForCustomerAttach(continuation: continuation)
            }
        } else {
            return try await super.setupIntentClientSecretForCustomerAttach()
        }
    }
}

extension ReactNativeCustomerAdapter {
    func fetchPaymentMethods(continuation: CheckedContinuation<[STPPaymentMethod], Error>) {
        let epoch = customerAdapterEpoch
        let gate = AdapterResumeGate()
        DispatchQueue.main.async {
            guard self.stripeSdk.installCustomerAdapterContinuation(epoch: epoch, {
                self.stripeSdk.fetchPaymentMethodsCallback = { methods in
                    gate.resume { continuation.resume(returning: methods) }
                }
                self.stripeSdk.fetchPaymentMethodsFailure = { error in
                    gate.resume { continuation.resume(throwing: error) }
                }
            }) else {
                continuation.resume(throwing: CancellationError())
                return
            }
            self.stripeSdk.emitter?.emitOnCustomerAdapterFetchPaymentMethodsCallback()
        }
    }

    func attachPaymentMethod(_ paymentMethodId: String, continuation: CheckedContinuation<Void, Error>) {
        let epoch = customerAdapterEpoch
        let gate = AdapterResumeGate()
        DispatchQueue.main.async {
            guard self.stripeSdk.installCustomerAdapterContinuation(epoch: epoch, {
                self.stripeSdk.attachPaymentMethodCallback = {
                    gate.resume { continuation.resume(returning: ()) }
                }
                self.stripeSdk.attachPaymentMethodFailure = { error in
                    gate.resume { continuation.resume(throwing: error) }
                }
            }) else {
                continuation.resume(throwing: CancellationError())
                return
            }
            self.stripeSdk.emitter?.emitOnCustomerAdapterAttachPaymentMethodCallback(["paymentMethodId": paymentMethodId])
        }
    }

    func detachPaymentMethod(_ paymentMethodId: String, continuation: CheckedContinuation<Void, Error>) {
        let epoch = customerAdapterEpoch
        let gate = AdapterResumeGate()
        DispatchQueue.main.async {
            guard self.stripeSdk.installCustomerAdapterContinuation(epoch: epoch, {
                self.stripeSdk.detachPaymentMethodCallback = {
                    gate.resume { continuation.resume(returning: ()) }
                }
                self.stripeSdk.detachPaymentMethodFailure = { error in
                    gate.resume { continuation.resume(throwing: error) }
                }
            }) else {
                continuation.resume(throwing: CancellationError())
                return
            }
            self.stripeSdk.emitter?.emitOnCustomerAdapterDetachPaymentMethodCallback(["paymentMethodId": paymentMethodId])
        }
    }

    func setSelectedPaymentOption(_ paymentOption: CustomerPaymentOption?, continuation: CheckedContinuation<Void, Error>) {
        let epoch = customerAdapterEpoch
        let gate = AdapterResumeGate()
        DispatchQueue.main.async {
            guard self.stripeSdk.installCustomerAdapterContinuation(epoch: epoch, {
                self.stripeSdk.setSelectedPaymentOptionCallback = {
                    gate.resume { continuation.resume(returning: ()) }
                }
                self.stripeSdk.setSelectedPaymentOptionFailure = { error in
                    gate.resume { continuation.resume(throwing: error) }
                }
            }) else {
                continuation.resume(throwing: CancellationError())
                return
            }
            self.stripeSdk.emitter?.emitOnCustomerAdapterSetSelectedPaymentOptionCallback(["paymentOption": paymentOption?.value])
        }
    }

    func fetchSelectedPaymentOption(continuation: CheckedContinuation<CustomerPaymentOption?, Error>) {
        let epoch = customerAdapterEpoch
        let gate = AdapterResumeGate()
        DispatchQueue.main.async {
            guard self.stripeSdk.installCustomerAdapterContinuation(epoch: epoch, {
                self.stripeSdk.fetchSelectedPaymentOptionCallback = { option in
                    gate.resume { continuation.resume(returning: option) }
                }
                self.stripeSdk.fetchSelectedPaymentOptionFailure = { error in
                    gate.resume { continuation.resume(throwing: error) }
                }
            }) else {
                continuation.resume(throwing: CancellationError())
                return
            }
            self.stripeSdk.emitter?.emitOnCustomerAdapterFetchSelectedPaymentOptionCallback()
        }
    }

    func setupIntentClientSecretForCustomerAttach(continuation: CheckedContinuation<String, Error>) {
        let epoch = customerAdapterEpoch
        let gate = AdapterResumeGate()
        DispatchQueue.main.async {
            guard self.stripeSdk.installCustomerAdapterContinuation(epoch: epoch, {
                self.stripeSdk.setupIntentClientSecretForCustomerAttachCallback = { secret in
                    gate.resume { continuation.resume(returning: secret) }
                }
                self.stripeSdk.setupIntentClientSecretForCustomerAttachFailure = { error in
                    gate.resume { continuation.resume(throwing: error) }
                }
            }) else {
                continuation.resume(throwing: CancellationError())
                return
            }
            self.stripeSdk.emitter?.emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback()
        }
    }
}

/// Each customer-adapter answer resumes its continuation once.
/// A destroyed sheet's success and failure cannot both resume, and a second
/// answer cannot resume the same slot.
private final class AdapterResumeGate {
    private var resumed = false
    private let lock = NSLock()

    func resume(_ body: () -> Void) {
        lock.lock()
        let alreadyResumed = resumed
        if !alreadyResumed {
            resumed = true
        }
        lock.unlock()
        if !alreadyResumed {
            body()
        }
    }
}
