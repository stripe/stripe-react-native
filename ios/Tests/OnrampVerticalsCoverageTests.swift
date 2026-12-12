import React
@testable import stripe_react_native
@_spi(STP) import StripeCore
import StripeReactNativeCore
@testable import StripeReactNativePayments
import UIKit
import XCTest

#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(CryptoOnrampAlpha) import StripePaymentSheet

/// Exercises the onramp methods that stayed in `StripeSdkImpl+Verticals` after financial
/// connections moved to its package. The wallet cases follow `OnrampAuthenticateClientGuardTests`.
final class OnrampVerticalsCoverageTests: XCTestCase {
    private let processKey = "pk_test_onramp_verticals"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
    }

    override func tearDown() {
        saved.restore()
        super.tearDown()
    }

    @MainActor
    func test_onrampWalletMethods_withAConfiguredCoordinator_resolveTheCoordinatorResult() async throws {
        let coordinator = CoverageOnrampCoordinator()
        coordinator.ownershipChallenge = try ownershipChallenge()
        coordinator.consumerWallet = try consumerWallet()

        let registered = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.registerWalletAddress(address: "0xabc", network: "ethereum", resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(registered["error"])
        XCTAssertEqual(coordinator.registeredWalletAddress, "0xabc")
        XCTAssertEqual(coordinator.registeredWalletNetwork?.rawValue, "ethereum")

        let deleted = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.deleteWalletAddress(walletId: "wal_1", resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(deleted["error"])
        XCTAssertEqual(coordinator.deletedWalletId, "wal_1")

        let challenged = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.getWalletOwnershipChallenge(
                walletAddress: "0x1234",
                network: "solana",
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertNil(challenged["error"])
        XCTAssertEqual(coordinator.challengedWalletAddress, "0x1234")
        XCTAssertEqual(coordinator.challengedWalletNetwork?.rawValue, "solana")
        XCTAssertEqual(nestedString(challenged, "challenge", "challengeId"), "cwoc_123")
        XCTAssertEqual(nestedString(challenged, "challenge", "message"), "Sign this exact message")

        let submitted = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.submitWalletOwnershipSignature(
                challengeId: "cwoc_123",
                signature: "sig",
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertNil(submitted["error"])
        XCTAssertEqual(coordinator.submittedChallengeId, "cwoc_123")
        XCTAssertEqual(coordinator.submittedSignature, "sig")
        XCTAssertEqual(nestedString(submitted, "consumerWallet", "id"), "ccw_123")
        XCTAssertEqual(nestedBool(submitted, "consumerWallet", "verifiedOwnership"), true)
    }

    @MainActor
    func test_onrampWalletMethods_whenTheCoordinatorThrows_resolveFailed() async {
        let coordinator = CoverageOnrampCoordinator()
        coordinator.walletError = NSError(domain: "OnrampVerticalsCoverage", code: 1)

        let registered = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.registerWalletAddress(address: "0xabc", network: "ethereum", resolver: resolve, rejecter: reject)
        }
        assertFailed(registered)
        XCTAssertEqual(coordinator.registeredWalletAddress, "0xabc")

        let deleted = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.deleteWalletAddress(walletId: "wal_1", resolver: resolve, rejecter: reject)
        }
        assertFailed(deleted)

        let challenged = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.getWalletOwnershipChallenge(
                walletAddress: "0x1234",
                network: "solana",
                resolver: resolve,
                rejecter: reject
            )
        }
        assertFailed(challenged)

        let submitted = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.submitWalletOwnershipSignature(
                challengeId: "cwoc_123",
                signature: "sig",
                resolver: resolve,
                rejecter: reject
            )
        }
        assertFailed(submitted)
    }

    @MainActor
    func test_registerWalletAddress_withInvalidNetwork_resolvesUnknown() async {
        let resolved = await resolveConfigured(CoverageOnrampCoordinator()) { sdk, resolve, reject in
            sdk.registerWalletAddress(address: "0xabc", network: "not-a-network", resolver: resolve, rejecter: reject)
        }
        let error = resolved["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, ErrorType.Unknown)
        XCTAssertEqual(error?["message"] as? String, "Invalid network: not-a-network")
    }

    @MainActor
    func test_getWalletOwnershipChallenge_withInvalidNetwork_resolvesUnknown() async {
        let resolved = await resolveConfigured(CoverageOnrampCoordinator()) { sdk, resolve, reject in
            sdk.getWalletOwnershipChallenge(
                walletAddress: "0x1234",
                network: "not-a-network",
                resolver: resolve,
                rejecter: reject
            )
        }
        let error = resolved["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, ErrorType.Unknown)
        XCTAssertEqual(error?["message"] as? String, "Invalid network: not-a-network")
    }

    @MainActor
    func test_linkPhoneTokenAndIdentifierMethods_resolveTheCoordinatorResult() async throws {
        let coordinator = CoverageOnrampCoordinator()
        coordinator.submitResult = try submitIdentifiersResult()

        let linked = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.hasLinkAccount(email: "ada@example.com", resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(linked["error"])
        XCTAssertEqual(boolValue(linked["hasLinkAccount"]), true)
        XCTAssertEqual(coordinator.linkEmail, "ada@example.com")

        let registered = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.registerLinkUser(
                info: ["email": "ada@example.com", "phone": "+14155550100", "country": "US", "fullName": "Ada Lovelace"],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertNil(registered["error"])
        XCTAssertEqual(registered["customerId"] as? String, "cus_onramp")
        XCTAssertEqual(coordinator.registeredFullName, "Ada Lovelace")

        let phone = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.updatePhoneNumber(phone: "+14155550199", resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(phone["error"])
        XCTAssertEqual(coordinator.updatedPhone, "+14155550199")

        let loggedOut = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.logout(resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(loggedOut["error"])
        XCTAssertTrue(coordinator.didLogOut)

        let token = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.createCryptoPaymentToken(resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(token["error"])
        XCTAssertEqual(token["cryptoPaymentToken"] as? String, "cpt_123")

        let missing = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.retrieveMissingIdentifiers(resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(missing["error"])
        XCTAssertEqual(boolValue(missing["carfTinRequired"]), true)
        XCTAssertEqual(firstIdentifierType(missing), "ee_ik")

        let submitted = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.submitIdentifiers(
                identifiers: [["type": "ee_ik", "value": "ABC123"]],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertNil(submitted["error"])
        XCTAssertEqual(boolValue(submitted["completed"]), false)
        XCTAssertEqual(coordinator.submittedIdentifierCount, 1)
    }

    @MainActor
    func test_kycPresentationAndPaymentMethods_resolveTheCoordinatorResult() async {
        let coordinator = CoverageOnrampCoordinator()
        coordinator.collectResult = .completed(displayData: displayData(), kycInfo: kycInfo())

        let attached = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.attachKycInfo(info: ["firstName": "Ada"], resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(attached["error"])
        XCTAssertEqual(coordinator.attachedFirstName, "Ada")

        let attested = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentUserAttestation(resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual(attested["status"] as? String, "Confirmed")
        XCTAssertTrue(coordinator.didPresentAttestation)

        coordinator.attestationResult = .canceled
        let attestationCanceled = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentUserAttestation(resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((attestationCanceled["error"] as? NSDictionary)?["code"] as? String, ErrorType.Canceled)

        let fulfilled = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.fulfillKycRequirements(resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual(fulfilled["status"] as? String, "Submitted")
        XCTAssertTrue(coordinator.didFulfillKyc)

        let terms = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentTermsAndConditionsIfNeeded(resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual(terms["status"] as? String, "Accepted")
        XCTAssertTrue(coordinator.didPresentTerms)

        coordinator.termsResult = .notRequired
        let service = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentTermsOfServiceIfNeeded(resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual(service["status"] as? String, "NotRequired")
        XCTAssertTrue(coordinator.didPresentTermsOfService)

        let verified = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentKycInfoVerification(updatedAddressDictionary: nil, resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual(verified["status"] as? String, "Confirmed")
        XCTAssertNil(coordinator.verifiedAddressLine1)

        let updated = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentKycInfoVerification(
                updatedAddressDictionary: ["line1": "123 Main St", "city": "Paris"],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertEqual(updated["status"] as? String, "Confirmed")
        XCTAssertEqual(coordinator.verifiedAddressLine1, "123 Main St")

        coordinator.verifyResult = .updateAddress
        let needsAddress = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentKycInfoVerification(updatedAddressDictionary: nil, resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual(needsAddress["status"] as? String, "UpdateAddress")

        coordinator.verifyResult = .canceled
        let verificationCanceled = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentKycInfoVerification(updatedAddressDictionary: nil, resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((verificationCanceled["error"] as? NSDictionary)?["code"] as? String, ErrorType.Canceled)

        coordinator.identityResult = .completed
        let identity = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.verifyIdentity(resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(identity["error"])
        XCTAssertTrue(coordinator.didVerifyIdentity)

        coordinator.identityResult = .canceled
        let identityCanceled = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.verifyIdentity(resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((identityCanceled["error"] as? NSDictionary)?["code"] as? String, ErrorType.Canceled)

        let authorized = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.onrampAuthorize(linkAuthIntentId: "lai_123", resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual(authorized["status"] as? String, "Consented")
        XCTAssertEqual(authorized["customerId"] as? String, "cus_auth")
        XCTAssertEqual(coordinator.authorizedIntentId, "lai_123")

        coordinator.authorizationResult = .denied
        let denied = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.onrampAuthorize(linkAuthIntentId: "lai_123", resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual(denied["status"] as? String, "Denied")

        coordinator.authorizationResult = .canceled
        let authorizeCanceled = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.onrampAuthorize(linkAuthIntentId: "lai_123", resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((authorizeCanceled["error"] as? NSDictionary)?["code"] as? String, ErrorType.Canceled)

        let collected = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.collectPaymentMethod(paymentMethod: "Card", platformPayParams: [:], resolver: resolve, rejecter: reject)
        }
        XCTAssertNil(collected["error"])
        XCTAssertEqual(nestedString(collected, "displayData", "type"), "Card")
        XCTAssertEqual(nestedString(collected, "kycInfo", "firstName"), "Ada")
        XCTAssertEqual(coordinator.collectedKind, "card")

        coordinator.collectResult = .canceled
        let bank = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.collectPaymentMethod(
                paymentMethod: "BankAccount",
                platformPayParams: [:],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertEqual((bank["error"] as? NSDictionary)?["code"] as? String, ErrorType.Canceled)
        XCTAssertEqual(coordinator.collectedKind, "bankAccount")

        let either = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.collectPaymentMethod(
                paymentMethod: "CardAndBankAccount",
                platformPayParams: [:],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertEqual((either["error"] as? NSDictionary)?["code"] as? String, ErrorType.Canceled)
        XCTAssertEqual(coordinator.collectedKind, "cardAndBankAccount")
    }

    @MainActor
    func test_onrampMethods_whenTheCoordinatorThrows_resolveFailed() async throws {
        let coordinator = CoverageOnrampCoordinator()
        coordinator.methodError = NSError(domain: "OnrampVerticalsCoverage", code: 3)
        coordinator.submitResult = try submitIdentifiersResult()

        let calls: [(String, (StripeSdkImpl, @escaping RCTPromiseResolveBlock, @escaping RCTPromiseRejectBlock) -> Void)] = [
            ("hasLinkAccount", { sdk, resolve, reject in
                sdk.hasLinkAccount(email: "ada@example.com", resolver: resolve, rejecter: reject)
            }),
            ("registerLinkUser", { sdk, resolve, reject in
                sdk.registerLinkUser(info: ["email": "ada@example.com"], resolver: resolve, rejecter: reject)
            }),
            ("updatePhoneNumber", { sdk, resolve, reject in
                sdk.updatePhoneNumber(phone: "+14155550199", resolver: resolve, rejecter: reject)
            }),
            ("logout", { sdk, resolve, reject in sdk.logout(resolver: resolve, rejecter: reject) }),
            ("createCryptoPaymentToken", { sdk, resolve, reject in
                sdk.createCryptoPaymentToken(resolver: resolve, rejecter: reject)
            }),
            ("retrieveMissingIdentifiers", { sdk, resolve, reject in
                sdk.retrieveMissingIdentifiers(resolver: resolve, rejecter: reject)
            }),
            ("submitIdentifiers", { sdk, resolve, reject in
                sdk.submitIdentifiers(identifiers: [["type": "ee_ik", "value": "ABC"]], resolver: resolve, rejecter: reject)
            }),
            ("attachKycInfo", { sdk, resolve, reject in
                sdk.attachKycInfo(info: ["firstName": "Ada"], resolver: resolve, rejecter: reject)
            }),
            ("presentUserAttestation", { sdk, resolve, reject in
                sdk.presentUserAttestation(resolver: resolve, rejecter: reject)
            }),
            ("fulfillKycRequirements", { sdk, resolve, reject in
                sdk.fulfillKycRequirements(resolver: resolve, rejecter: reject)
            }),
            ("presentTermsAndConditionsIfNeeded", { sdk, resolve, reject in
                sdk.presentTermsAndConditionsIfNeeded(resolver: resolve, rejecter: reject)
            }),
            ("presentTermsOfServiceIfNeeded", { sdk, resolve, reject in
                sdk.presentTermsOfServiceIfNeeded(resolver: resolve, rejecter: reject)
            }),
            ("presentKycInfoVerification", { sdk, resolve, reject in
                sdk.presentKycInfoVerification(updatedAddressDictionary: nil, resolver: resolve, rejecter: reject)
            }),
            ("verifyIdentity", { sdk, resolve, reject in sdk.verifyIdentity(resolver: resolve, rejecter: reject) }),
            ("onrampAuthorize", { sdk, resolve, reject in
                sdk.onrampAuthorize(linkAuthIntentId: "lai_123", resolver: resolve, rejecter: reject)
            }),
            ("collectPaymentMethod", { sdk, resolve, reject in
                sdk.collectPaymentMethod(paymentMethod: "Card", platformPayParams: [:], resolver: resolve, rejecter: reject)
            }),
        ]

        for (name, call) in calls {
            let resolved = await resolveConfigured(coordinator, call)
            let error = resolved["error"] as? NSDictionary
            XCTAssertEqual(error?["code"] as? String, ErrorType.Failed, name)
        }
    }

    @MainActor
    func test_authenticateUserWithToken_mapsInvalidTokenAndGenericFailures() async {
        let invalid = CoverageOnrampCoordinator()
        invalid.authError = CryptoOnrampCoordinator.Error.seamlessSignInTokenInvalid(reason: "The sign-in token is expired.")
        let invalidResult = await resolveConfigured(invalid) { sdk, resolve, reject in
            sdk.authenticateUserWithToken("latcs_expired", resolver: resolve, rejecter: reject)
        }
        let invalidError = invalidResult["error"] as? NSDictionary
        XCTAssertEqual(invalidError?["code"] as? String, ErrorType.Failed)
        XCTAssertEqual(invalidError?["message"] as? String, "The sign-in token is expired.")

        let generic = CoverageOnrampCoordinator()
        generic.authError = NSError(domain: "OnrampVerticalsCoverage", code: 4)
        let genericResult = await resolveConfigured(generic) { sdk, resolve, reject in
            sdk.authenticateUserWithToken("latcs_generic", resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((genericResult["error"] as? NSDictionary)?["code"] as? String, ErrorType.Failed)
    }

    func test_configureOnramp_whenCoordinatorCreationThrows_resolvesFailed() {
        let sdk = StripeSdkImpl()
        sdk.createOnrampCoordinator = { _, _, _ in
            throw NSError(domain: "OnrampVerticalsCoverage", code: 5)
        }
        let error = resolveSync(
            description: "configureOnramp",
            call: { _, resolve, reject in
                sdk.configureOnramp(
                    config: ["merchantDisplayName": "Onramp coverage"],
                    client: nil,
                    resolver: resolve,
                    rejecter: reject
                )
            }
        )
        XCTAssertEqual(error?["code"] as? String, ErrorType.Failed)
    }

    @MainActor
    func test_argumentValidation_resolvesUnknownOrFailed() async {
        let coordinator = CoverageOnrampCoordinator()

        let badKyc = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.attachKycInfo(info: ["address": "nope"], resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((badKyc["error"] as? NSDictionary)?["code"] as? String, ErrorType.Unknown)
        XCTAssertEqual((badKyc["error"] as? NSDictionary)?["message"] as? String, "Invalid format for field: address")

        let badIdentifiers = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.submitIdentifiers(identifiers: ["nope"], resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((badIdentifiers["error"] as? NSDictionary)?["code"] as? String, ErrorType.Failed)

        let missingValue = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.submitIdentifiers(identifiers: [["type": "ee_ik"]], resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((missingValue["error"] as? NSDictionary)?["code"] as? String, ErrorType.Unknown)
        XCTAssertEqual(
            (missingValue["error"] as? NSDictionary)?["message"] as? String,
            "Invalid format for field: value"
        )

        let badAddress = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.presentKycInfoVerification(
                updatedAddressDictionary: ["city": 1],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertEqual((badAddress["error"] as? NSDictionary)?["code"] as? String, ErrorType.Failed)

        let unsupported = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.collectPaymentMethod(paymentMethod: "Nope", platformPayParams: [:], resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((unsupported["error"] as? NSDictionary)?["code"] as? String, ErrorType.Failed)

        let missingApplePay = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.collectPaymentMethod(
                paymentMethod: "PlatformPay",
                platformPayParams: [:],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertTrue(
            ((missingApplePay["error"] as? NSDictionary)?["message"] as? String)?.contains("applePay") == true
        )

        let applePayRequest = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.collectPaymentMethod(
                paymentMethod: "PlatformPay",
                platformPayParams: ["applePay": ["cartItems": []]],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertEqual((applePayRequest["error"] as? NSDictionary)?["code"] as? String, ErrorType.Failed)
    }

    @MainActor
    func test_unconfiguredOnrampMethods_resolveNotConfigured() async {
        let calls: [(StripeSdkImpl, @escaping RCTPromiseResolveBlock, @escaping RCTPromiseRejectBlock) -> Void] = [
            { sdk, resolve, reject in sdk.hasLinkAccount(email: "ada@example.com", resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.deleteWalletAddress(walletId: "wal_1", resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in
                sdk.submitWalletOwnershipSignature(challengeId: "cwoc_1", signature: "sig", resolver: resolve, rejecter: reject)
            },
            { sdk, resolve, reject in sdk.retrieveMissingIdentifiers(resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.presentUserAttestation(resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.fulfillKycRequirements(resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.presentTermsAndConditionsIfNeeded(resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.presentTermsOfServiceIfNeeded(resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.updatePhoneNumber(phone: "+14155550100", resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.logout(resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.verifyIdentity(resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.createCryptoPaymentToken(resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in sdk.onrampAuthorize(linkAuthIntentId: "lai_1", resolver: resolve, rejecter: reject) },
            { sdk, resolve, reject in
                sdk.performCheckout(onrampSessionId: "cos_1", resolver: resolve, rejecter: reject)
            },
        ]

        for call in calls {
            let resolved = await resolveFresh(call)
            XCTAssertEqual((resolved["error"] as? NSDictionary)?["message"] as? String, "Onramp is not configured.")
        }
    }

    @MainActor
    func test_performCheckout_resolvesCompletedCanceledAndMissingClientSecret() async {
        let completedCoordinator = CoverageOnrampCoordinator()
        let completedSdk = configuredSdk(coordinator: completedCoordinator)
        completedSdk.provideCheckoutClientSecret(clientSecret: "before-checkout")
        completedSdk.provideCheckoutClientSecret(clientSecret: nil)
        let completed = await resolveCheckout(completedSdk, sessionId: "cos_completed", clientSecret: "cs_test_123")
        XCTAssertNil(completed["error"])
        XCTAssertEqual(completedCoordinator.checkoutSessionId, "cos_completed")
        XCTAssertEqual(completedCoordinator.checkoutClientSecret, "cs_test_123")

        let canceledCoordinator = CoverageOnrampCoordinator()
        canceledCoordinator.checkoutResult = .canceled
        let canceled = await resolveCheckout(
            configuredSdk(coordinator: canceledCoordinator),
            sessionId: "cos_canceled",
            clientSecret: "cs_test_456"
        )
        XCTAssertEqual((canceled["error"] as? NSDictionary)?["code"] as? String, ErrorType.Canceled)

        let missingCoordinator = CoverageOnrampCoordinator()
        let missing = await resolveCheckout(
            configuredSdk(coordinator: missingCoordinator),
            sessionId: "cos_missing",
            clientSecret: nil
        )
        XCTAssertEqual((missing["error"] as? NSDictionary)?["code"] as? String, ErrorType.Failed)
        XCTAssertEqual(missingCoordinator.checkoutSessionId, "cos_missing")
    }

    @MainActor
    func test_getCryptoTokenDisplayData_mapsCardFundingBankAccountAndUnknown() async {
        let sdk = StripeSdkImpl()
        let debit = await resolve(sdk) { _, resolve, reject in
            sdk.getCryptoTokenDisplayData(
                token: ["card": ["brand": "visa", "funding": "debit", "last4": "4242"]],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertTrue((nestedString(debit, "displayData", "sublabel") ?? "").contains("4242"))

        let prepaid = await resolve(sdk) { _, resolve, reject in
            sdk.getCryptoTokenDisplayData(
                token: ["card": ["brand": "mastercard", "funding": "prepaid", "last4": "1111"]],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertEqual(nestedString(prepaid, "displayData", "type"), "Card")

        let other = await resolve(sdk) { _, resolve, reject in
            sdk.getCryptoTokenDisplayData(
                token: ["card": ["brand": "amex", "funding": "unknown", "last4": "0005"]],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertEqual(nestedString(other, "displayData", "type"), "Card")

        let bank = await resolve(sdk) { _, resolve, reject in
            sdk.getCryptoTokenDisplayData(
                token: ["us_bank_account": ["bank_name": "Bank of America", "last4": "6789"]],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertEqual(nestedString(bank, "displayData", "type"), "BankAccount")
        XCTAssertTrue((nestedString(bank, "displayData", "sublabel") ?? "").contains("6789"))

        let unknown = await resolve(sdk) { _, resolve, reject in
            sdk.getCryptoTokenDisplayData(token: ["crypto": "btc"], resolver: resolve, rejecter: reject)
        }
        XCTAssertEqual((unknown["error"] as? NSDictionary)?["code"] as? String, ErrorType.Unknown)
    }

    @MainActor
    private func configuredSdk(coordinator: CoverageOnrampCoordinator) -> StripeSdkImpl {
        let sdk = StripeSdkImpl()
        sdk.cryptoOnrampCoordinator = coordinator
        sdk.storedOnrampClient = nil
        return sdk
    }

    @MainActor
    private func resolveConfigured(
        _ coordinator: CoverageOnrampCoordinator,
        _ call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock, @escaping RCTPromiseRejectBlock) -> Void
    ) async -> NSDictionary {
        await resolve(configuredSdk(coordinator: coordinator), call)
    }

    @MainActor
    private func resolveFresh(
        _ call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock, @escaping RCTPromiseRejectBlock) -> Void
    ) async -> NSDictionary {
        await resolve(StripeSdkImpl(), call)
    }

    @MainActor
    private func resolve(
        _ sdk: StripeSdkImpl,
        _ call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock, @escaping RCTPromiseRejectBlock) -> Void
    ) async -> NSDictionary {
        await withCheckedContinuation { continuation in
            call(
                sdk,
                { value in
                    continuation.resume(returning: value as? NSDictionary ?? [:])
                },
                { _, _, _ in
                    continuation.resume(returning: [:])
                }
            )
        }
    }

    @MainActor
    private func resolveCheckout(
        _ sdk: StripeSdkImpl,
        sessionId: String,
        clientSecret: String?
    ) async -> NSDictionary {
        let finished = expectation(description: "performCheckout \(sessionId)")
        var resolved: NSDictionary?
        sdk.performCheckout(
            onrampSessionId: sessionId,
            resolver: { value in
                resolved = value as? NSDictionary
                finished.fulfill()
            },
            rejecter: { _, _, _ in finished.fulfill() }
        )
        let armed = expectation(description: "client secret \(sessionId)")
        Task { @MainActor in
            for _ in 0..<80 {
                if sdk.cryptoOnrampCheckoutClientSecretContinuation != nil {
                    armed.fulfill()
                    sdk.provideCheckoutClientSecret(clientSecret: clientSecret)
                    return
                }
                await Task.yield()
            }
        }
        await fulfillment(of: [armed, finished], timeout: 2)
        return resolved ?? [:]
    }

    private func resolveSync(
        description: String,
        call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock, @escaping RCTPromiseRejectBlock) -> Void
    ) -> NSDictionary? {
        var resolved: NSDictionary?
        let expectation = expectation(description: description)
        call(
            StripeSdkImpl(),
            { value in
                resolved = value as? NSDictionary
                expectation.fulfill()
            },
            { _, _, _ in expectation.fulfill() }
        )
        wait(for: [expectation], timeout: 1)
        return resolved?["error"] as? NSDictionary
    }

    private func assertFailed(_ resolved: NSDictionary) {
        XCTAssertEqual((resolved["error"] as? NSDictionary)?["code"] as? String, ErrorType.Failed)
    }

    private func boolValue(_ value: Any?) -> Bool? {
        if let bool = value as? Bool {
            return bool
        }
        return (value as? NSNumber)?.boolValue
    }

    private func firstIdentifierType(_ resolved: NSDictionary) -> String? {
        let identifiers = resolved["identifiers"]
        if let typed = identifiers as? [[String: String]] {
            return typed.first?["type"]
        }
        if let typed = identifiers as? [NSDictionary] {
            return typed.first?["type"] as? String
        }
        if let typed = identifiers as? NSArray {
            return (typed.firstObject as? NSDictionary)?["type"] as? String
        }
        return nil
    }

    private func nestedString(_ resolved: NSDictionary, _ key: String, _ field: String) -> String? {
        nestedValue(resolved, key)?[field] as? String
    }

    private func nestedBool(_ resolved: NSDictionary, _ key: String, _ field: String) -> Bool? {
        boolValue(nestedValue(resolved, key)?[field])
    }

    private func nestedValue(_ resolved: NSDictionary, _ key: String) -> NSDictionary? {
        if let map = resolved[key] as? NSDictionary {
            return map
        }
        guard let map = resolved[key] as? [String: Any] else {
            return nil
        }
        return map as NSDictionary
    }

    private func ownershipChallenge() throws -> WalletOwnershipChallenge {
        try JSONDecoder().decode(
            WalletOwnershipChallenge.self,
            from: Data(
                """
                {"challenge_id":"cwoc_123","wallet_address":"0x1234","network":"solana","message":"Sign this exact message","expires_at":"2026-07-15T16:00:00Z"}
                """.utf8
            )
        )
    }

    private func consumerWallet() throws -> CryptoConsumerWallet {
        try JSONDecoder().decode(
            CryptoConsumerWallet.self,
            from: Data(
                """
                {"id":"ccw_123","wallet_address":"0xabcd","network":"ethereum","verified_ownership":true}
                """.utf8
            )
        )
    }

    private func submitIdentifiersResult() throws -> SubmitIdentifiersResult {
        try JSONDecoder().decode(
            SubmitIdentifiersResult.self,
            from: Data(
                """
                {"completed":false,"identifiers":[{"type":"ee_ik","regulation":"eu_mica"}],"alternatives":[],"carf_tin_required":false,"invalid_identifiers":[]}
                """.utf8
            )
        )
    }

    private func displayData() -> PaymentMethodDisplayData {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 1, height: 1))
        let icon = renderer.image { context in
            UIColor.red.setFill()
            context.cgContext.fill(CGRect(x: 0, y: 0, width: 1, height: 1))
        }
        return PaymentMethodDisplayData(paymentMethodType: .card, icon: icon, label: "Link", sublabel: "Visa •••• 4242")
    }

    private func kycInfo() -> KycInfo {
        KycInfo(firstName: "Ada", lastName: nil, idNumber: nil, address: nil, dateOfBirth: nil)
    }
}

private final class CoverageOnrampCoordinator: CryptoOnrampCoordinating {
    var walletError: Error?
    var methodError: Error?
    var authError: Error?
    var ownershipChallenge: WalletOwnershipChallenge?
    var consumerWallet: CryptoConsumerWallet?
    var hasLinkAccountResult = true
    var registeredCustomerId = "cus_onramp"
    var requirements = ComplianceIdentifierRequirements(
        identifiers: [ComplianceIdentifierRequirement(type: .eeIK, regulation: .euMiCA)],
        alternatives: [],
        carfTinRequired: true
    )
    var submitResult: SubmitIdentifiersResult?
    var attestationResult: UserAttestationResult = .confirmed
    var fulfillResult: FulfillKYCRequirementsResult = .submitted
    var termsResult: PartnerTermsResult = .accepted
    var verifyResult: VerifyKYCResult = .confirmed
    var identityResult: IdentityVerificationResult = .completed
    var authorizationResult: AuthorizationResult = .consented(customerId: "cus_auth")
    var checkoutResult: CheckoutResult = .completed
    var collectResult: CollectPaymentMethodResult = .canceled
    var cryptoToken = "cpt_123"

    private(set) var registeredWalletAddress: String?
    private(set) var registeredWalletNetwork: CryptoNetwork?
    private(set) var deletedWalletId: String?
    private(set) var challengedWalletAddress: String?
    private(set) var challengedWalletNetwork: CryptoNetwork?
    private(set) var submittedChallengeId: String?
    private(set) var submittedSignature: String?
    private(set) var linkEmail: String?
    private(set) var registeredFullName: String?
    private(set) var updatedPhone: String?
    private(set) var didLogOut = false
    private(set) var attachedFirstName: String?
    private(set) var submittedIdentifierCount: Int?
    private(set) var didPresentAttestation = false
    private(set) var didFulfillKyc = false
    private(set) var didPresentTerms = false
    private(set) var didPresentTermsOfService = false
    private(set) var verifiedAddressLine1: String?
    private(set) var didVerifyIdentity = false
    private(set) var authorizedIntentId: String?
    private(set) var collectedKind: String?
    private(set) var checkoutSessionId: String?
    private(set) var checkoutClientSecret: String?

    func hasLinkAccount(with email: String) async throws -> Bool {
        linkEmail = email
        if let methodError { throw methodError }
        return hasLinkAccountResult
    }

    func registerLinkUser(email: String, fullName: String?, phone: String, country: String) async throws -> String {
        registeredFullName = fullName
        if let methodError { throw methodError }
        return registeredCustomerId
    }

    func updatePhoneNumber(to phoneNumber: String) async throws {
        updatedPhone = phoneNumber
        if let methodError { throw methodError }
    }

    func authenticateUserWithToken(_ linkAuthTokenClientSecret: String) async throws {
        if let authError { throw authError }
    }

    func authorize(linkAuthIntentId: String, from viewController: UIViewController) async throws -> AuthorizationResult {
        authorizedIntentId = linkAuthIntentId
        if let methodError { throw methodError }
        return authorizationResult
    }

    func attachKYCInfo(info: KycInfo) async throws {
        attachedFirstName = info.firstName
        if let methodError { throw methodError }
    }

    func retrieveMissingIdentifiers() async throws -> ComplianceIdentifierRequirements {
        if let methodError { throw methodError }
        return requirements
    }

    func submitIdentifiers(_ identifiers: [ComplianceIdentifier]) async throws -> SubmitIdentifiersResult {
        submittedIdentifierCount = identifiers.count
        if let methodError { throw methodError }
        guard let submitResult else {
            throw NSError(domain: "OnrampVerticalsCoverage", code: 2)
        }
        return submitResult
    }

    func presentUserAttestation(from viewController: UIViewController) async throws -> UserAttestationResult {
        didPresentAttestation = true
        if let methodError { throw methodError }
        return attestationResult
    }

    func fulfillKYCRequirements(from viewController: UIViewController) async throws -> FulfillKYCRequirementsResult {
        didFulfillKyc = true
        if let methodError { throw methodError }
        return fulfillResult
    }

    func presentTermsAndConditionsIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult {
        didPresentTerms = true
        if let methodError { throw methodError }
        return termsResult
    }

    func presentTermsOfServiceIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult {
        didPresentTermsOfService = true
        if let methodError { throw methodError }
        return termsResult
    }

    func verifyKYCInfo(updatedAddress: Address?, from viewController: UIViewController) async throws -> VerifyKYCResult {
        verifiedAddressLine1 = updatedAddress?.line1
        if let methodError { throw methodError }
        return verifyResult
    }

    func verifyIdentity(from viewController: UIViewController) async throws -> IdentityVerificationResult {
        didVerifyIdentity = true
        if let methodError { throw methodError }
        return identityResult
    }

    func registerWalletAddress(walletAddress: String, network: CryptoNetwork) async throws {
        registeredWalletAddress = walletAddress
        registeredWalletNetwork = network
        if let walletError { throw walletError }
    }

    func deleteWalletAddress(walletId: String) async throws {
        deletedWalletId = walletId
        if let walletError { throw walletError }
    }

    func getWalletOwnershipChallenge(walletAddress: String, network: CryptoNetwork) async throws -> WalletOwnershipChallenge {
        challengedWalletAddress = walletAddress
        challengedWalletNetwork = network
        if let walletError { throw walletError }
        guard let ownershipChallenge else {
            throw NSError(domain: "OnrampVerticalsCoverage", code: 2)
        }
        return ownershipChallenge
    }

    func submitWalletOwnershipSignature(challengeId: String, signature: String) async throws -> CryptoConsumerWallet {
        submittedChallengeId = challengeId
        submittedSignature = signature
        if let walletError { throw walletError }
        guard let consumerWallet else {
            throw NSError(domain: "OnrampVerticalsCoverage", code: 2)
        }
        return consumerWallet
    }

    func createCryptoPaymentToken() async throws -> String {
        if let methodError { throw methodError }
        return cryptoToken
    }

    func collectPaymentMethod(
        type: PaymentMethodType,
        from viewController: UIViewController
    ) async throws -> CollectPaymentMethodResult {
        switch type {
        case .card: collectedKind = "card"
        case .bankAccount: collectedKind = "bankAccount"
        case .cardAndBankAccount: collectedKind = "cardAndBankAccount"
        case .applePay: collectedKind = "applePay"
        }
        if let methodError { throw methodError }
        return collectResult
    }

    func performCheckout(
        onrampSessionId: String,
        authenticationContext: STPAuthenticationContext,
        onrampSessionClientSecretProvider: @escaping (_ onrampSessionId: String) async throws -> String
    ) async throws -> CheckoutResult {
        checkoutSessionId = onrampSessionId
        checkoutClientSecret = try await onrampSessionClientSecretProvider(onrampSessionId)
        if let methodError { throw methodError }
        return checkoutResult
    }

    func logOut() async throws {
        didLogOut = true
        if let methodError { throw methodError }
    }
}
#endif
