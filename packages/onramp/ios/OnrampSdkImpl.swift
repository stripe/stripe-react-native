import AuthenticationServices
import Foundation
import PassKit
import React
@_spi(ReactNativeSDK) import StripeCore
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(ReactNativeSDK) import StripePayments
@_spi(CryptoOnrampAlpha) @_spi(ReactNativeSDK) @_spi(AppearanceAPIAdditionsPreview) import StripePaymentSheet
@_spi(ReactNativeSDK) import StripePaymentsUI
import StripeReactNativeCore
import StripeReactNativePayments
import UIKit

@objc(OnrampSdkImpl)
public class OnrampSdkImpl: NSObject {

    @objc public static let shared = OnrampSdkImpl()

    @objc public weak var onrampEmitter: StripeOnrampSdkEmitter?

    var merchantIdentifier: String? {
        StripeClientHolder.merchantIdentifier
    }

    var cryptoOnrampCoordinator: CryptoOnrampCoordinating?
    var cryptoOnrampCheckoutClientSecretContinuation: CheckedContinuation<String, Error>?
    var sessionPublishableKey: String?
    var sessionStripeAccountId: String?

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
        guard let apiClient = apiClientForOnramp(client, resolve: resolve) else {
            return
        }

        let configuration = Mappers.mapToOnrampConfiguration(config)

        Task {
            do {
                cryptoOnrampCoordinator = try await CryptoOnrampCoordinator.create(
                    apiClient: apiClient,
                    appearance: configuration.appearance,
                    cryptoCustomerID: configuration.cryptoCustomerId,
                    additionalSDKVersions: onrampAdditionalSDKVersions,
                    countryHint: configuration.countryHint,
                    linkCardBrandAcceptance: configuration.linkCardBrandAcceptance
                )
                resolve([:])  // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(destroyOnramp:rejecter:)
    public func destroyOnramp(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        cryptoOnrampCoordinator = nil
        sessionPublishableKey = nil
        sessionStripeAccountId = nil
        resolve([:])
    }

    @objc(hasLinkAccount:resolver:rejecter:)
    public func hasLinkAccount(
        email: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        let email = info["email"] as? String ?? ""
        let phone = info["phone"] as? String ?? ""
        let country = info["country"] as? String ?? ""
        let fullName = info["fullName"] as? String

        Task {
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        if let mismatch = authenticateUserWithTokenMismatch() {
            resolve(Errors.createClientMismatchError(mismatch))
            return
        }

        Task {
            do {
                try await coordinator.authenticateUserWithToken(linkAuthTokenClientSecret)
                resolve([:])  // Return empty object on success
            } catch {
                if let onrampError = error as? CryptoOnrampCoordinator.Error,
                   case let .seamlessSignInTokenInvalid(reason) = onrampError {
                    let errorResult = Errors.createError(ErrorType.Failed, reason ?? onrampError.localizedDescription)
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        guard let cryptoNetwork = CryptoNetwork(rawValue: network as String) else {
            let errorResult = Errors.createError(ErrorType.Unknown, "Invalid network: \(network)")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task {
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        guard let cryptoNetwork = CryptoNetwork(rawValue: network) else {
            let errorResult = Errors.createError(ErrorType.Unknown, "Invalid network: \(network)")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task {
            do {
                let challenge = try await coordinator.getWalletOwnershipChallenge(
                    walletAddress: walletAddress,
                    network: cryptoNetwork
                )
                resolve(["challenge": Mappers.mapFromWalletOwnershipChallenge(challenge)])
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
            do {
                let consumerWallet = try await coordinator.submitWalletOwnershipSignature(
                    challengeId: challengeId,
                    signature: signature
                )
                resolve(["consumerWallet": Mappers.mapFromCryptoConsumerWallet(consumerWallet)])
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        guard let kycInfoDictionary = info as? [String: Any] else {
            let errorResult = Errors.createError(ErrorType.Failed, "Unexpected format of KYC info dictionary. Expected String keys.")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task {
            do {
                let kycInfo = try Mappers.mapToKycInfo(kycInfoDictionary)
                try await coordinator.attachKYCInfo(info: kycInfo)
                resolve([:])  // Return empty object on success
            } catch {
                if let kycInfoError = error as? Mappers.KycInfoError, case let .invalidField(field) = kycInfoError {
                    let errorResult = Errors.createError(ErrorType.Unknown, "Invalid format for field: \(field)")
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
            do {
                let requirements = try await coordinator.retrieveMissingIdentifiers()
                resolve(Mappers.mapFromComplianceIdentifierRequirements(requirements))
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        guard let identifierDictionaries = identifiers as? [[String: Any]] else {
            let errorResult = Errors.createError(ErrorType.Failed, "Unexpected format of identifiers array. Expected dictionaries with String keys.")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task {
            do {
                let complianceIdentifiers = try identifierDictionaries.map(Mappers.mapToComplianceIdentifier)
                let result = try await coordinator.submitIdentifiers(complianceIdentifiers)
                resolve(Mappers.mapFromSubmitIdentifiersResult(result))
            } catch {
                if let identifierError = error as? Mappers.ComplianceIdentifierError,
                   case let .invalidField(field) = identifierError {
                    let errorResult = Errors.createError(ErrorType.Unknown, "Invalid format for field: \(field)")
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.presentUserAttestation(from: presentingViewController)
                switch result {
                case .confirmed:
                    resolve(["status": "Confirmed"])
                case .canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "User attestation was canceled")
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task { @MainActor in
            do {
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.fulfillKYCRequirements(from: presenter)
                resolve(Mappers.mapFromFulfillKYCRequirementsResult(result))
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task { @MainActor in
            do {
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.presentTermsAndConditionsIfNeeded(from: presenter)
                resolve(Mappers.mapFromPartnerTermsResult(result))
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task { @MainActor in
            do {
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.presentTermsOfServiceIfNeeded(from: presenter)
                resolve(Mappers.mapFromPartnerTermsResult(result))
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        let updatedAddress: Address?
        if let updatedAddressDictionary {
            guard let typedDictionary = updatedAddressDictionary as? [String: Any] else {
                let errorResult = Errors.createError(ErrorType.Failed, "Unexpected format of address dictionary. Expected String keys.")
                resolve(["error": errorResult["error"]!])
                return
            }

            updatedAddress = Mappers.mapToKycAddress(typedDictionary)
        } else {
            updatedAddress = nil
        }

        Task {
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.verifyKYCInfo(updatedAddress: updatedAddress, from: presentingViewController)
                switch result {
                case .confirmed:
                    resolve(["status": "Confirmed"])
                case .updateAddress:
                    resolve(["status": "UpdateAddress"])
                case .canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "KYC info verification was cancelled")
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.verifyIdentity(from: presentingViewController)
                switch result {
                case .completed:
                    resolve([:])  // Return empty object on success
                case .canceled:
                    resolve(["error": Errors.createError(ErrorType.Canceled, "Identity verification was cancelled")["error"]!])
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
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
                resolve(Errors.createError(ErrorType.Failed, "You must provide the `applePay` parameter."))
                return
        }

            let (error, paymentRequest) = ApplePayUtils.createPaymentRequest(merchantIdentifier: merchantIdentifier, params: applePayParams)
            if let paymentRequest {
                paymentMethodType = .applePay(paymentRequest: paymentRequest)
            } else {
                resolve(Errors.createError(ErrorType.Failed, "Unable to create Apple Pay payment request: \(String(describing: error))"))
                return
            }
        default:
            resolve(Errors.createError(ErrorType.Failed, "Unsupported payment method: \(paymentMethod)"))
            return
        }

        guard let paymentMethodType else {
            // In all non-assignment branches above, we've already called `resolve` with error, so simply return.
            return
        }

        Task {
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.collectPaymentMethod(type: paymentMethodType, from: presentingViewController)
                switch result {
                case .canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "Payment collection was cancelled")
                    resolve(["error": errorResult["error"]!])
                case .completed(let displayData, let kycInfo):
                    var response: [String: Any] = ["displayData": Mappers.paymentMethodDisplayDataToMap(displayData)]

                    if let kycInfo {
                        response["kycInfo"] = Mappers.mapFromKycInfo(kycInfo)
                    }

                    resolve(response)
                @unknown default:
                    let errorResult = Errors.createError(ErrorType.Failed, "Received an unexpected payment collection result")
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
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
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
            do {
                let result = try await coordinator.performCheckout(onrampSessionId: onrampSessionId, authenticationContext: self) { [weak self] onrampSessionId in
                    self?.onrampEmitter?.emitOnCheckoutClientSecretRequested(["onrampSessionId": onrampSessionId])

                    let clientSecret = try await withCheckedThrowingContinuation { [weak self] continuation in
                        self?.cryptoOnrampCheckoutClientSecretContinuation = continuation
                    }

                    return clientSecret
                }
                switch result {
                case .completed:
                    resolve([:]) // Return empty object on success
                case .canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "Checkout was cancelled")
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
        if let clientSecret {
            cryptoOnrampCheckoutClientSecretContinuation?.resume(returning: clientSecret)
        } else {
            let error = NSError(
                domain: ErrorType.Failed,
                code: -1,
                userInfo: [NSLocalizedDescriptionKey: "Failed to provide checkout client secret"]
            )
            cryptoOnrampCheckoutClientSecretContinuation?.resume(throwing: error)
        }
        cryptoOnrampCheckoutClientSecretContinuation = nil
    }

    @objc(onrampAuthorize:resolver:rejecter:)
    public func onrampAuthorize(
        linkAuthIntentId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve), let coordinator = requireOnrampCoordinator(resolve) else {
            return
        }

        Task {
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let authorizationResult = try await coordinator.authorize(linkAuthIntentId: linkAuthIntentId, from: presentingViewController)
                switch authorizationResult {
                case let .consented(customerId):
                    resolve(["status": "Consented", "customerId": customerId])
                case .denied:
                    resolve(["status": "Denied"])
                case.canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "Authorization was cancelled")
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
            let displayData = Mappers.paymentMethodDisplayDataToMap(result)

            resolve(["displayData": displayData])
        } else if let bankDetails = token["us_bank_account"] as? [String: Any] {
            let bankName = bankDetails["bank_name"] as? String ?? ""
            let last4 = bankDetails["last4"] as? String ?? ""

            let iconCode = PaymentSheetImageLibrary.bankIconCode(for: bankName)
            let icon = PaymentSheetImageLibrary.bankIcon(for: iconCode, iconStyle: .filled)
            let sublabel = "\(bankName) •••• \(last4)"

            let result = PaymentMethodDisplayData(paymentMethodType: .bankAccount, icon: icon, label: label, sublabel: sublabel)
            let displayData = Mappers.paymentMethodDisplayDataToMap(result)

            resolve(["displayData": displayData])
        } else {
            let errorResult = Errors.createError(ErrorType.Unknown, "'type' parameter not unknown.")
            resolve(["error": errorResult["error"]!])
        }
    }

    /// Checks for a `publishableKey`. Calls the resolve block with an error when one doesn’t exist.
    /// - Parameter resolve: The resolve block that is called with an error if no `publishableKey` is found.
    /// - Returns: `true` if a `publishableKey` was found. `false` otherwise.
    private func isPublishableKeyAvailable(_ resolve: @escaping RCTPromiseResolveBlock) -> Bool {
        if cryptoOnrampCoordinator != nil {
            return true
        }
        if STPAPIClient.shared.publishableKey == nil {
            resolve(["error": Errors.MISSING_INIT_ERROR["error"]!])
            return false
        } else {
            return true
        }
    }

    /// A passed client gets its own `STPAPIClient`. No client uses the installed one.
    private func apiClientForOnramp(
        _ client: NSDictionary?,
        resolve: @escaping RCTPromiseResolveBlock
    ) -> STPAPIClient? {
        if let client {
            guard let publishableKey = client["publishableKey"] as? String, !publishableKey.isEmpty else {
                resolve(Errors.createError(ErrorType.Failed, "You must provide publishableKey"))
                return nil
            }
            let stripeAccountId = (client["stripeAccountId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            let apiClient = STPAPIClient(publishableKey: publishableKey)
            apiClient.stripeAccount = stripeAccountId
            apiClient.appInfo = STPAPIClient.shared.appInfo
            sessionPublishableKey = publishableKey
            sessionStripeAccountId = stripeAccountId
            return apiClient
        }
        guard isPublishableKeyAvailable(resolve) else {
            return nil
        }
        sessionPublishableKey = STPAPIClient.shared.publishableKey
        sessionStripeAccountId = STPAPIClient.shared.stripeAccount
        return .shared
    }

    /// `LinkAccountService.lookupLinkAuthToken` still uses the installed client.
    private func authenticateUserWithTokenMismatch() -> ProcessClientGuard.ClientMismatch? {
        guard let sessionKey = sessionPublishableKey else {
            return nil
        }
        guard let process = StripeClientHolder.process else {
            return ProcessClientGuard.ClientMismatch(
                message: "authenticateUserWithToken on iOS can only use the installed Stripe client. "
                    + "Nothing is installed. Use the root StripeClientProvider client for this call."
            )
        }
        return ProcessClientGuard.mismatch(
            surface: "authenticateUserWithToken",
            call: ProcessClientGuard.CallClient(
                publishableKey: sessionKey,
                stripeAccountId: sessionStripeAccountId
            ),
            against: process
        )
    }

    /// Returns the shared `CryptoOnrampCoordinating`, calling the resolve block with an error if CryptoOnramp has not yet been configured.
    /// - Parameter resolve: The resolve block that is called with an error if CryptoOnramp has not yet been configured.
    /// - Returns: The shared `CryptoOnrampCoordinating`, or `nil` if CryptoOnramp has not yet been configured.
    private func requireOnrampCoordinator(_ resolve: @escaping RCTPromiseResolveBlock) -> CryptoOnrampCoordinating? {
        guard let coordinator = cryptoOnrampCoordinator else {
            let errorResult = OnrampErrors.createNotConfiguredError()
            resolve(["error": errorResult["error"]!])
            return nil
        }

        return coordinator
    }

}

func findViewControllerPresenter(from uiViewController: UIViewController) -> UIViewController {
    // Note: creating a UIViewController inside here results in a nil window
    // This is a bit of a hack: We traverse the view hierarchy looking for the most reasonable VC to present from.
    // A VC hosted within a SwiftUI cell, for example, doesn't have a parent, so we need to find the UIWindow.
    var presentingViewController: UIViewController =
        uiViewController.view.window?.rootViewController ?? uiViewController

    // Find the most-presented UIViewController
    while let presented = presentingViewController.presentedViewController {
        presentingViewController = presented
    }

    return presentingViewController
}

extension OnrampSdkImpl: STPAuthenticationContext {
    public func authenticationPresentingViewController() -> UIViewController {
        return findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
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

protocol CryptoOnrampCoordinating: AnyObject {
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
