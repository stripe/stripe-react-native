import Foundation
import React
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(ReactNativeSDK) import StripePayments
@_spi(CryptoOnrampAlpha) @_spi(ReactNativeSDK) @_spi(AppearanceAPIAdditionsPreview) import StripePaymentSheet
@_spi(ReactNativeSDK) import StripePaymentsUI
import StripeReactNativeCore
import StripeReactNativePayments
import UIKit

@objc public protocol OnrampSdkEmitter: AnyObject {
    func emitOnCheckoutClientSecretRequested(_ value: [String: Any])
}

func findPresenter(from uiViewController: UIViewController) -> UIViewController {
    var presentingViewController: UIViewController =
        uiViewController.view.window?.rootViewController ?? uiViewController
    while let presented = presentingViewController.presentedViewController {
        presentingViewController = presented
    }
    return presentingViewController
}

private final class OnrampState: NSObject {
    let lock = NSLock()
    var coordinator: CryptoOnrampCoordinating?
    var client: NSDictionary?
    var configureGeneration = 0
    var continuation: CheckedContinuation<String, Error>?
    var createCoordinator: (STPAPIClient, OnrampMappers.OnrampConfiguration, [SDKVersion]) async throws -> CryptoOnrampCoordinating = { apiClient, configuration, additionalSDKVersions in
        try await CryptoOnrampCoordinator.create(
            apiClient: apiClient,
            appearance: configuration.appearance,
            cryptoCustomerID: configuration.cryptoCustomerId,
            additionalSDKVersions: additionalSDKVersions,
            countryHint: configuration.countryHint,
            linkCardBrandAcceptance: configuration.linkCardBrandAcceptance
        )
    }
}

@objc(OnrampSdkImpl)
public class OnrampSdkImpl: NSObject, STPAuthenticationContext {
    @objc public static let shared = OnrampSdkImpl()
    @objc public weak var emitter: OnrampSdkEmitter?
    private let onrampState = OnrampState()

    var cryptoOnrampCoordinator: CryptoOnrampCoordinating? {
        get { onrampState.lock.withLock { onrampState.coordinator } }
        set { onrampState.lock.withLock { onrampState.coordinator = newValue } }
    }

    var storedOnrampClient: NSDictionary? {
        get { onrampState.lock.withLock { onrampState.client } }
        set { onrampState.lock.withLock { onrampState.client = newValue } }
    }

    var onrampConfigureGeneration: Int {
        get { onrampState.lock.withLock { onrampState.configureGeneration } }
        set { onrampState.lock.withLock { onrampState.configureGeneration = newValue } }
    }

    var createOnrampCoordinator: (STPAPIClient, OnrampMappers.OnrampConfiguration, [SDKVersion]) async throws -> CryptoOnrampCoordinating {
        get { onrampState.createCoordinator }
        set { onrampState.createCoordinator = newValue }
    }

    var cryptoOnrampCheckoutClientSecretContinuation: CheckedContinuation<String, Error>? {
        onrampState.lock.withLock { onrampState.continuation }
    }

    /// Stores the wait for the checkout client secret. An earlier wait can no longer be answered, so it fails.
    func storeCheckoutClientSecretContinuation(_ continuation: CheckedContinuation<String, Error>) {
        let previous = onrampState.lock.withLock { () -> CheckedContinuation<String, Error>? in
            let previous = onrampState.continuation
            onrampState.continuation = continuation
            return previous
        }
        previous?.resume(throwing: Self.checkoutClientSecretError())
    }

    private func takeCheckoutClientSecretContinuation() -> CheckedContinuation<String, Error>? {
        onrampState.lock.withLock { () -> CheckedContinuation<String, Error>? in
            let continuation = onrampState.continuation
            onrampState.continuation = nil
            return continuation
        }
    }

    /// Fails a checkout that is waiting for its client secret. Called on module invalidate and when a
    /// configure stores a new coordinator, because no JS is left to answer the wait.
    @objc public func failPendingCheckoutClientSecret() {
        takeCheckoutClientSecretContinuation()?.resume(throwing: Self.checkoutClientSecretError())
    }

    private static func checkoutClientSecretError() -> NSError {
        NSError(
            domain: ErrorType.Failed,
            code: -1,
            userInfo: [NSLocalizedDescriptionKey: "Failed to provide checkout client secret"]
        )
    }

    private var onrampAdditionalSDKVersions: [SDKVersion] {
        guard let version = STPAPIClient.shared.appInfo?.version, !version.isEmpty else {
            return []
        }
        return [SDKVersion(name: "stripe-react-native", version: version)]
    }

    @objc(configureOnramp:client:resolver:rejecter:)
    public func configureOnramp(
        config: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        // authenticateUserWithToken reads STPAPIClient.shared, so a coordinator on another client cannot finish Link auth.
        if rejectNonProcessClient(client, surface: "configureOnramp", resolve: resolve) { return }

        let configuration = OnrampMappers.mapToOnrampConfiguration(config)
        let apiClient = CallAPIClients.client(for: client)
        let additionalSDKVersions = onrampAdditionalSDKVersions

        Task { @MainActor in
            onrampConfigureGeneration += 1
            let generation = onrampConfigureGeneration
            do {
                let coordinator = try await createOnrampCoordinator(apiClient, configuration, additionalSDKVersions)
                // An earlier configure that finishes last must not replace the latest one's coordinator.
                if generation == onrampConfigureGeneration {
                    storeConfiguredOnramp(coordinator, client: client)
                }
                resolve([:])  // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(hasLinkAccount:resolver:rejecter:)
    public func hasLinkAccount(
        email: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let hasLinkAccount = try await coordinator.hasLinkAccount(with: email)
                resolve(["hasLinkAccount": hasLinkAccount])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(registerLinkUser:resolver:rejecter:)
    public func registerLinkUser(
        info: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        let email = info["email"] as? String ?? ""
        let phone = info["phone"] as? String ?? ""
        let country = info["country"] as? String ?? ""
        let fullName = info["fullName"] as? String

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let customerId = try await coordinator.registerLinkUser(email: email, fullName: fullName, phone: phone, country: country)
                resolve(["customerId": customerId])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(authenticateUserWithToken:resolver:rejecter:)
    public func authenticateUserWithToken(
        _ linkAuthTokenClientSecret: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            if rejectNonProcessClient(storedOnrampClient, surface: "authenticateUserWithToken", resolve: resolve) { return }
            do {
                try await coordinator.authenticateUserWithToken(linkAuthTokenClientSecret)
                resolve([:])  // Return empty object on success
            } catch {
                if let onrampError = error as? CryptoOnrampCoordinator.Error,
                   case let .seamlessSignInTokenInvalid(reason) = onrampError {
                    let errorResult = OnrampErrors.messageError("Failed", reason ?? onrampError.localizedDescription)
                    resolve(["error": errorResult["error"]!])
                    return
                }

                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(registerWalletAddress:network:resolver:rejecter:)
    public func registerWalletAddress(
        address: String,
        network: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        guard let cryptoNetwork = CryptoNetwork(rawValue: network as String) else {
            let errorResult = OnrampErrors.messageError("Unknown", "Invalid network: \(network)")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                try await coordinator.registerWalletAddress(walletAddress: address, network: cryptoNetwork)
                resolve([:])  // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(deleteWalletAddress:resolver:rejecter:)
    public func deleteWalletAddress(
        walletId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                try await coordinator.deleteWalletAddress(walletId: walletId)
                resolve([:])  // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(getWalletOwnershipChallenge:network:resolver:rejecter:)
    public func getWalletOwnershipChallenge(
        walletAddress: String,
        network: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        guard let cryptoNetwork = CryptoNetwork(rawValue: network) else {
            let errorResult = OnrampErrors.messageError("Unknown", "Invalid network: \(network)")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let challenge = try await coordinator.getWalletOwnershipChallenge(
                    walletAddress: walletAddress,
                    network: cryptoNetwork
                )
                resolve(["challenge": OnrampMappers.mapFromWalletOwnershipChallenge(challenge)])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(submitWalletOwnershipSignature:signature:resolver:rejecter:)
    public func submitWalletOwnershipSignature(
        challengeId: String,
        signature: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let consumerWallet = try await coordinator.submitWalletOwnershipSignature(
                    challengeId: challengeId,
                    signature: signature
                )
                resolve(["consumerWallet": OnrampMappers.mapFromCryptoConsumerWallet(consumerWallet)])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(attachKycInfo:resolver:rejecter:)
    public func attachKycInfo(
        info: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        guard let kycInfoDictionary = info as? [String: Any] else {
            let errorResult = OnrampErrors.messageError("Failed", "Unexpected format of KYC info dictionary. Expected String keys.")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let kycInfo = try OnrampMappers.mapToKycInfo(kycInfoDictionary)
                try await coordinator.attachKYCInfo(info: kycInfo)
                resolve([:])  // Return empty object on success
            } catch {
                if let kycInfoError = error as? OnrampMappers.KycInfoError, case let .invalidField(field) = kycInfoError {
                    let errorResult = OnrampErrors.messageError("Unknown", "Invalid format for field: \(field)")
                    resolve(["error": errorResult["error"]!])
                } else {
                    let errorResult = OnrampErrors.createFailedError(error)
                    resolve(["error": errorResult["error"]!])
                }
            }
        }
    }

    @objc(retrieveMissingIdentifiers:rejecter:)
    public func retrieveMissingIdentifiers(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let requirements = try await coordinator.retrieveMissingIdentifiers()
                resolve(OnrampMappers.mapFromComplianceIdentifierRequirements(requirements))
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(submitIdentifiers:resolver:rejecter:)
    public func submitIdentifiers(
        identifiers: NSArray,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        guard let identifierDictionaries = identifiers as? [[String: Any]] else {
            let errorResult = OnrampErrors.messageError("Failed", "Unexpected format of identifiers array. Expected dictionaries with String keys.")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let complianceIdentifiers = try identifierDictionaries.map(OnrampMappers.mapToComplianceIdentifier)
                let result = try await coordinator.submitIdentifiers(complianceIdentifiers)
                resolve(OnrampMappers.mapFromSubmitIdentifiersResult(result))
            } catch {
                if let identifierError = error as? OnrampMappers.ComplianceIdentifierError,
                   case let .invalidField(field) = identifierError {
                    let errorResult = OnrampErrors.messageError("Unknown", "Invalid format for field: \(field)")
                    resolve(["error": errorResult["error"]!])
                } else {
                    let errorResult = OnrampErrors.createFailedError(error)
                    resolve(["error": errorResult["error"]!])
                }
            }
        }
    }

    @objc(presentUserAttestation:rejecter:)
    public func presentUserAttestation(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.presentUserAttestation(from: presentingViewController)
                switch result {
                case .confirmed:
                    resolve(["status": "Confirmed"])
                case .canceled:
                    let errorResult = OnrampErrors.messageError("Canceled", "User attestation was canceled")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(fulfillKycRequirements:rejecter:)
    public func fulfillKycRequirements(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presenter = findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.fulfillKYCRequirements(from: presenter)
                resolve(OnrampMappers.mapFromFulfillKYCRequirementsResult(result))
            } catch {
                resolve(OnrampErrors.createFailedError(error))
            }
        }
    }

    @objc(presentTermsAndConditionsIfNeeded:rejecter:)
    public func presentTermsAndConditionsIfNeeded(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presenter = findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.presentTermsAndConditionsIfNeeded(from: presenter)
                resolve(OnrampMappers.mapFromPartnerTermsResult(result))
            } catch {
                resolve(OnrampErrors.createFailedError(error))
            }
        }
    }

    @objc(presentTermsOfServiceIfNeeded:rejecter:)
    public func presentTermsOfServiceIfNeeded(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presenter = findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.presentTermsOfServiceIfNeeded(from: presenter)
                resolve(OnrampMappers.mapFromPartnerTermsResult(result))
            } catch {
                resolve(OnrampErrors.createFailedError(error))
            }
        }
    }

    @objc(presentKycInfoVerification:resolver:rejecter:)
    public func presentKycInfoVerification(
        updatedAddressDictionary: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        let updatedAddress: Address?
        if let updatedAddressDictionary {
            guard let typedDictionary = updatedAddressDictionary as? [String: String] else {
                let errorResult = OnrampErrors.messageError("Failed", "Unexpected format of address dictionary. Expected String keys and values.")
                resolve(["error": errorResult["error"]!])
                return
            }

            updatedAddress = OnrampMappers.mapToKycAddress(typedDictionary)
        } else {
            updatedAddress = nil
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.verifyKYCInfo(updatedAddress: updatedAddress, from: presentingViewController)
                switch result {
                case .confirmed:
                    resolve(["status": "Confirmed"])
                case .updateAddress:
                    resolve(["status": "UpdateAddress"])
                case .canceled:
                    let errorResult = OnrampErrors.messageError("Canceled", "KYC info verification was cancelled")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(updatePhoneNumber:resolver:rejecter:)
    public func updatePhoneNumber(
        phone: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                try await coordinator.updatePhoneNumber(to: phone)
                resolve([:]) // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(logout:rejecter:)
    public func logout(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        // Android nulls configuredOnrampClient before coordinator.logOut(), so a
        // later call reports Onramp as not configured. Drop the coordinator here
        // too, including when logOut throws, so iOS does not stay configured.
        guard let coordinator = takeConfiguredOnramp() else {
            let errorResult = OnrampErrors.createNotConfiguredError()
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            do {
                try await coordinator.logOut()
                resolve([:]) // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(verifyIdentity:rejecter:)
    public func verifyIdentity(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.verifyIdentity(from: presentingViewController)
                switch result {
                case .completed:
                    resolve([:])  // Return empty object on success
                case .canceled:
                    resolve(["error": OnrampErrors.messageError("Canceled", "Identity verification was cancelled")["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(collectPaymentMethod:platformPayParams:resolver:rejecter:)
    public func collectPaymentMethod(
        paymentMethod: String,
        platformPayParams: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        // Not-configured must win over the Apple Pay merchant-id check below.
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        var paymentMethodType: PaymentMethodType?
        switch paymentMethod {
        case "Card":
            paymentMethodType = .card
        case "BankAccount":
            paymentMethodType = .bankAccount
        case "CardAndBankAccount":
            paymentMethodType = .cardAndBankAccount
        case "PlatformPay":
            guard let applePayParams = platformPayParams["applePay"] as? NSDictionary else {
                resolve(OnrampErrors.messageError("Failed", "You must provide the `applePay` parameter."))
                return
            }
            let (error, paymentRequest) = OnrampApplePay.createPaymentRequest(merchantIdentifier: StripeClientHolder.merchantIdentifier, params: applePayParams)
            guard let paymentRequest else {
                resolve(OnrampErrors.messageError("Failed", "Unable to create Apple Pay payment request: \(String(describing: error))"))
                return
            }
            paymentMethodType = .applePay(paymentRequest: paymentRequest)
        default:
            resolve(OnrampErrors.messageError("Failed", "Unsupported payment method: \(paymentMethod)"))
            return
        }

        guard let paymentMethodType else {
            // In all non-assignment branches above, we've already called `resolve` with error, so simply return.
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.collectPaymentMethod(type: paymentMethodType, from: presentingViewController)
                switch result {
                case .canceled:
                    let errorResult = OnrampErrors.messageError("Canceled", "Payment collection was cancelled")
                    resolve(["error": errorResult["error"]!])
                case .completed(let displayData, let kycInfo):
                    var response: [String: Any] = ["displayData": OnrampMappers.paymentMethodDisplayDataToMap(displayData)]

                    if let kycInfo {
                        response["kycInfo"] = OnrampMappers.mapFromKycInfo(kycInfo)
                    }

                    resolve(response)
                @unknown default:
                    let errorResult = OnrampErrors.messageError("Failed", "Received an unexpected payment collection result")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(createCryptoPaymentToken:rejecter:)
    public func createCryptoPaymentToken(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let token = try await coordinator.createCryptoPaymentToken()
                resolve(["cryptoPaymentToken": token])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(performCheckout:resolver:rejecter:)
    public func performCheckout(
        onrampSessionId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let result = try await coordinator.performCheckout(onrampSessionId: onrampSessionId, authenticationContext: self) { [weak self] onrampSessionId in
                    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String, Error>) in
                        guard let self else {
                            continuation.resume(throwing: OnrampSdkImpl.checkoutClientSecretError())
                            return
                        }
                        // Store before emitting, so an answer that arrives at once finds the wait.
                        self.storeCheckoutClientSecretContinuation(continuation)
                        self.emitter?.emitOnCheckoutClientSecretRequested(["onrampSessionId": onrampSessionId])
                    }
                }
                switch result {
                case .completed:
                    resolve([:]) // Return empty object on success
                case .canceled:
                    let errorResult = OnrampErrors.messageError("Canceled", "Checkout was cancelled")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(provideCheckoutClientSecret:)
    public func provideCheckoutClientSecret(clientSecret: String?) {
        guard let continuation = takeCheckoutClientSecretContinuation() else {
            return
        }
        if let clientSecret {
            continuation.resume(returning: clientSecret)
        } else {
            continuation.resume(throwing: Self.checkoutClientSecretError())
        }
    }

    @objc(onrampAuthorize:resolver:rejecter:)
    public func onrampAuthorize(
        linkAuthIntentId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let authorizationResult = try await coordinator.authorize(linkAuthIntentId: linkAuthIntentId, from: presentingViewController)
                switch authorizationResult {
                case let .consented(customerId):
                    resolve(["status": "Consented", "customerId": customerId])
                case .denied:
                    resolve(["status": "Denied"])
                case.canceled:
                    let errorResult = OnrampErrors.messageError("Canceled", "Authorization was cancelled")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(getCryptoTokenDisplayData:resolver:rejecter:)
    public func getCryptoTokenDisplayData(
        token: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        let label = STPPaymentMethodType.link.displayName

        if let cardDetails = token["card"] as? [String: Any] {
            let brand = cardDetails["brand"] as? String ?? ""
            let funding = cardDetails["funding"] as? String ?? ""
            let last4 = cardDetails["last4"] as? String ?? ""

            let cardBrand = STPCard.brand(from: brand)
            let icon = STPImageLibrary.cardBrandImage(for: cardBrand)
            let brandName = STPCardBrandUtilities.stringFrom(cardBrand)

            let mappedFunding = STPCardFundingType(funding)
            let formattedBrandName = String(format: mappedFunding.displayNameWithBrand, brandName ?? "")
            let sublabel = "\(formattedBrandName) •••• \(last4)"

            let result = PaymentMethodDisplayData(paymentMethodType: .card, icon: icon, label: label, sublabel: sublabel)
            let displayData = OnrampMappers.paymentMethodDisplayDataToMap(result)

            resolve(["displayData": displayData])
        } else if let bankDetails = token["us_bank_account"] as? [String: Any] {
            let bankName = bankDetails["bank_name"] as? String ?? ""
            let last4 = bankDetails["last4"] as? String ?? ""

            let iconCode = PaymentSheetImageLibrary.bankIconCode(for: bankName)
            let icon = PaymentSheetImageLibrary.bankIcon(for: iconCode, iconStyle: .filled)
            let sublabel = "\(bankName) •••• \(last4)"

            let result = PaymentMethodDisplayData(paymentMethodType: .bankAccount, icon: icon, label: label, sublabel: sublabel)
            let displayData = OnrampMappers.paymentMethodDisplayDataToMap(result)

            resolve(["displayData": displayData])
        } else {
            let errorResult = OnrampErrors.messageError("Unknown", "'type' parameter not unknown.")
            resolve(["error": errorResult["error"]!])
        }
    }

    /// Checks for a `publishableKey`. Calls the resolve block with an error when one doesn’t exist.
    /// - Parameter resolve: The resolve block that is called with an error if no `publishableKey` is found.
    /// - Returns: `true` if a `publishableKey` was found. `false` otherwise.
    private func isPublishableKeyAvailable(_ resolve: @escaping RCTPromiseResolveBlock) -> Bool {
        if STPAPIClient.shared.publishableKey == nil {
            resolve(["error": OnrampErrors.missingInitError["error"]!])
            return false
        } else {
            return true
        }
    }

    /// Resolves the not-configured error before the method returns.
    /// Bridge fixtures read the promise as soon as the call returns, and `Task { @MainActor in }`
    /// runs only after that. The coordinator is stored behind a lock, so this check is safe on the
    /// React Native module queue. A configured call still loads the coordinator with `requireOnrampCoordinator` on the main actor.
    private func rejectIfOnrampNotConfigured(_ resolve: @escaping RCTPromiseResolveBlock) -> Bool {
        guard cryptoOnrampCoordinator == nil else {
            return false
        }
        let errorResult = OnrampErrors.createNotConfiguredError()
        resolve(["error": errorResult["error"]!])
        return true
    }

    private func storeConfiguredOnramp(_ coordinator: CryptoOnrampCoordinating, client: NSDictionary?) {
        cryptoOnrampCoordinator = coordinator
        storedOnrampClient = client
        failPendingCheckoutClientSecret()
    }

    /// Removes the configured coordinator and its client under one lock.
    private func takeConfiguredOnramp() -> CryptoOnrampCoordinating? {
        onrampState.lock.withLock {
            let coordinator = onrampState.coordinator
            onrampState.coordinator = nil
            onrampState.client = nil
            return coordinator
        }
    }

    /// Returns the shared `CryptoOnrampCoordinator`, calling the resolve block with an error if CryptoOnramp has not yet been configured.
    /// - Parameter resolve: The resolve block that is called with an error if CryptoOnramp has not yet been configured.
    /// - Returns: The shared `CryptoOnrampCoordinator`, nor `nil` if CryptoOnramp has not yet been configured.
    @MainActor private func requireOnrampCoordinator(_ resolve: @escaping RCTPromiseResolveBlock) -> CryptoOnrampCoordinating? {
        guard let coordinator = cryptoOnrampCoordinator else {
            let errorResult = OnrampErrors.createNotConfiguredError()
            resolve(["error": errorResult["error"]!])
            return nil
        }

        return coordinator
    }

    public func authenticationPresentingViewController() -> UIViewController {
        findPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
    }

    /// The merchant id stored with the installed client. Tests set this the same way init used to.
    var merchantIdentifier: String? {
        get { StripeClientHolder.merchantIdentifier }
        set { StripeClientHolder.setMerchantIdentifier(newValue) }
    }

    /// Same hard-fail as the payments module, without taking that module as a dependency.
    /// `configureOnramp` rejects a non-process client before creating a coordinator.
    /// `authenticateUserWithToken` checks again, for an install that lands after configure.
    func rejectNonProcessClient(_ client: NSDictionary?, surface: String, resolve: @escaping RCTPromiseResolveBlock) -> Bool {
        guard let process = StripeClientHolder.process else {
            resolve(OnrampErrors.missingInitError)
            return true
        }
        let shared = STPAPIClient.shared
        if let mismatch = ProcessClientGuard.sharedDriftMismatch(
            surface: surface,
            sharedPublishableKey: shared.publishableKey,
            sharedStripeAccountId: shared.stripeAccount,
            against: process
        ) {
            resolve(OnrampErrors.clientMismatch(mismatch))
            return true
        }
        guard let call = ProcessClientGuard.callClientOrNull(client, against: process),
              let mismatch = ProcessClientGuard.mismatch(surface: surface, call: call, against: process) else { return false }
        resolve(OnrampErrors.clientMismatch(mismatch))
        return true
    }

}

private extension STPCardFundingType {
    var displayNameWithBrand: String {
        switch self {
        case .credit: String.Localized.Funding.credit
        case .debit: String.Localized.Funding.debit
        case .prepaid: String.Localized.Funding.prepaid
        case .other: String.Localized.Funding.default
        }
    }

    init(_ typeString: String) {
        self = switch typeString {
        case "debit": .debit
        case "credit": .credit
        case "prepaid": .prepaid
        default: .other
        }
    }
}

@_spi(CryptoOnrampAlpha) public protocol CryptoOnrampCoordinating: AnyObject {
    func hasLinkAccount(with email: String) async throws -> Bool
    func registerLinkUser(email: String, fullName: String?, phone: String, country: String) async throws -> String
    func updatePhoneNumber(to phoneNumber: String) async throws
    func authenticateUserWithToken(_ linkAuthTokenClientSecret: String) async throws
    func authorize(linkAuthIntentId: String, from viewController: UIViewController) async throws -> AuthorizationResult
    func attachKYCInfo(info: KycInfo) async throws
    func retrieveMissingIdentifiers() async throws -> ComplianceIdentifierRequirements
    func submitIdentifiers(_ identifiers: [ComplianceIdentifier]) async throws -> SubmitIdentifiersResult
    @MainActor func presentUserAttestation(from viewController: UIViewController) async throws -> UserAttestationResult
    @MainActor func fulfillKYCRequirements(from viewController: UIViewController) async throws -> FulfillKYCRequirementsResult
    @MainActor func presentTermsAndConditionsIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult
    @MainActor func presentTermsOfServiceIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult
    func verifyKYCInfo(updatedAddress: Address?, from viewController: UIViewController) async throws -> VerifyKYCResult
    func verifyIdentity(from viewController: UIViewController) async throws -> IdentityVerificationResult
    func registerWalletAddress(walletAddress: String, network: CryptoNetwork) async throws
    func deleteWalletAddress(walletId: String) async throws
    func getWalletOwnershipChallenge(walletAddress: String, network: CryptoNetwork) async throws -> WalletOwnershipChallenge
    func submitWalletOwnershipSignature(challengeId: String, signature: String) async throws -> CryptoConsumerWallet
    @MainActor func collectPaymentMethod(type: PaymentMethodType, from viewController: UIViewController) async throws -> CollectPaymentMethodResult
    func createCryptoPaymentToken() async throws -> String
    func performCheckout(
        onrampSessionId: String,
        authenticationContext: STPAuthenticationContext,
        onrampSessionClientSecretProvider: @escaping (_ onrampSessionId: String) async throws -> String
    ) async throws -> CheckoutResult
    func logOut() async throws
}

extension CryptoOnrampCoordinator: CryptoOnrampCoordinating {}
