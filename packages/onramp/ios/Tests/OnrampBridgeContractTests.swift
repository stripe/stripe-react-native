import Foundation
@_spi(ReactNativeSDK) import StripeCore
@_spi(STP) import StripePayments
@_spi(CryptoOnrampAlpha) import StripePaymentSheet
import StripeReactNativeCore
import UIKit
import XCTest

#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(CryptoOnrampAlpha) @testable import StripeReactNativeOnramp

/// Runs the OnrampSdk fixtures in packages/bridge-contracts/fixtures through the Onramp module
/// and checks the shared and ios assertions. The root BridgeContractTests runs the other modules.
@MainActor
final class OnrampBridgeContractTests: XCTestCase {
    func test_onrampFixturesMatchTheIOSMappers() throws {
        let fixtures = try BridgeFixture.all().filter { $0.method.hasPrefix("OnrampSdk.") }
        XCTAssertFalse(fixtures.isEmpty, "No Onramp bridge contract fixtures found in \(BridgeFixture.directory.path)")
        for fixture in fixtures where fixture.platforms.contains("ios") {
            guard let runner = BridgeRunners.onrampRunners[fixture.method] else {
                XCTFail("No iOS runner for \(fixture.method) (\(fixture.name))")
                continue
            }
            do {
                let failures = BridgeAssert.failures(fixture, try runner(fixture))
                if !failures.isEmpty {
                    XCTFail("\(fixture.name):\n  " + failures.joined(separator: "\n  "))
                }
            } catch {
                XCTFail("\(fixture.name): runner threw \(error)")
            }
        }
    }
}

extension BridgeRunners {
    /// Without a configured coordinator each call resolves its not-configured error; the
    /// mapper roots pin what the call would pass to the coordinator.
    static let onrampRunners: [String: Runner] = [
        "OnrampSdk.configureOnramp": { fixture in
            let config = try require(fixture.dictionary("config"), "config")
            // A call client is checked against the installed process client.
            if fixture.dictionary("client")?["publishableKey"] != nil {
                return configuredResult { sdk, resolution in
                    sdk.configureOnramp(config: config, client: fixture.dictionary("client"), resolver: resolution.resolve, rejecter: resolution.reject)
                }
            }
            // The other fixtures are the call before initialise. Shared client state from
            // earlier fixtures would skip the missing-key rejection.
            let client = STPAPIClient.shared
            let saved = (client.publishableKey, StripeAPI.defaultPublishableKey)
            StripeAPI.defaultPublishableKey = nil
            client.publishableKey = nil
            defer {
                StripeAPI.defaultPublishableKey = saved.1
                client.publishableKey = saved.0
            }
            let observation = onrampModuleResult { sdk, resolution in
                sdk.configureOnramp(config: config, client: fixture.dictionary("client"), resolver: resolution.resolve, rejecter: resolution.reject)
            }
            return BridgeObservation(roots: observation.roots.merging([
                "configuration": OnrampMappers.mapToOnrampConfiguration(config),
            ]) { first, _ in first })
        },
        "OnrampSdk.registerLinkUser": { fixture in
            let info = try require(fixture.dictionary("info"), "info")
            let observation = configuredResult { sdk, resolution in
                sdk.registerLinkUser(info: info, resolver: resolution.resolve, rejecter: resolution.reject)
            }
            // A configured coordinator needs the network, so a module holding a recording one
            // shows the user details the module hands it.
            let coordinator = RecordingOnrampCoordinator()
            withPublishableKey {
                let sdk = OnrampSdkImpl()
                MainActor.assumeIsolated {
                    sdk.cryptoOnrampCoordinator = coordinator
                }
                let registered = Resolution()
                sdk.registerLinkUser(info: info, resolver: registered.resolve, rejecter: registered.reject)
                _ = registered.wait()
            }
            return BridgeObservation(roots: observation.roots.merging([
                "info": coordinator.registeredUser as Any,
            ]) { first, _ in first })
        },
        "OnrampSdk.attachKycInfo": { fixture in
            let kycInfo = try require(fixture.dictionary("kycInfo"), "kycInfo")
            let observation = configuredResult { sdk, resolution in
                sdk.attachKycInfo(info: kycInfo, resolver: resolution.resolve, rejecter: resolution.reject)
            }
            return BridgeObservation(roots: observation.roots.merging([
                "kycInfo": try OnrampMappers.mapToKycInfo(try require(kycInfo as? [String: Any], "kycInfo")),
            ]) { first, _ in first })
        },
        "OnrampSdk.submitIdentifiers": { fixture in
            let identifiers = try require(fixture.array("identifiers"), "identifiers")
            let observation = configuredResult { sdk, resolution in
                sdk.submitIdentifiers(identifiers: identifiers, resolver: resolution.resolve, rejecter: resolution.reject)
            }
            // ComplianceIdentifier is a struct, so its fields are read here.
            let mapped = try require(identifiers as? [[String: Any]], "identifiers")
                .map(OnrampMappers.mapToComplianceIdentifier)
                .map { ["type": $0.type.rawValue, "value": $0.value] as NSDictionary }
            return BridgeObservation(roots: observation.roots.merging(["identifiers": mapped as NSArray]) { first, _ in first })
        },
        "OnrampSdk.presentKycInfoVerification": { fixture in
            let address = try require(fixture.dictionary("updatedAddress"), "updatedAddress")
            let observation = configuredResult { sdk, resolution in
                sdk.presentKycInfoVerification(
                    updatedAddressDictionary: address,
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
            return BridgeObservation(roots: observation.roots.merging([
                "address": OnrampMappers.mapToKycAddress(try require(address as? [String: Any], "updatedAddress")),
            ]) { first, _ in first })
        },
        "OnrampSdk.collectPaymentMethod": { fixture in
            let paymentMethod = try require(fixture.string("paymentMethod"), "paymentMethod")
            let platformPayParams = try require(fixture.dictionary("platformPayParams"), "platformPayParams")
            let observation = configuredResult { sdk, resolution in
                sdk.collectPaymentMethod(
                    paymentMethod: paymentMethod,
                    platformPayParams: platformPayParams,
                    resolver: resolution.resolve,
                    rejecter: resolution.reject
                )
            }
            // initStripe stores the merchant identifier the Apple Pay request is built with.
            let coordinator = RecordingOnrampCoordinator()
            withPublishableKey {
                let sdk = OnrampSdkImpl()
                sdk.merchantIdentifier = "merchant.com.stripe.bridge"
                MainActor.assumeIsolated {
                    sdk.cryptoOnrampCoordinator = coordinator
                }
                let collected = Resolution()
                sdk.collectPaymentMethod(
                    paymentMethod: paymentMethod,
                    platformPayParams: platformPayParams,
                    resolver: collected.resolve,
                    rejecter: collected.reject
                )
                _ = collected.wait()
            }
            var selection: [String: Any] = [:]
            switch coordinator.collectedType {
            case .applePay(let request)?:
                selection = ["kind": "applePay", "applePay": request]
            case .card?: selection = ["kind": "card"]
            case .bankAccount?: selection = ["kind": "bankAccount"]
            case .cardAndBankAccount?: selection = ["kind": "cardAndBankAccount"]
            case nil: break
            }
            return BridgeObservation(roots: observation.roots.merging([
                "selection": selection as NSDictionary,
            ]) { first, _ in first })
        },
        "OnrampSdk.getCryptoTokenDisplayData": { fixture in
            let token = try require(fixture.dictionary("token"), "token")
            return onrampModuleResult { sdk, resolution in
                sdk.getCryptoTokenDisplayData(token: token, resolver: resolution.resolve, rejecter: resolution.reject)
            }
        },
    ]

    /// A publishable key is set, so the call reaches its coordinator check.
    private static func onrampModuleResult(_ call: (OnrampSdkImpl, Resolution) -> Void) -> BridgeObservation {
        let resolution = Resolution()
        call(OnrampSdkImpl(), resolution)
        return BridgeObservation(roots: ["result": resolution.result])
    }

    private static func configuredResult(_ call: (OnrampSdkImpl, Resolution) -> Void) -> BridgeObservation {
        withPublishableKey { onrampModuleResult(call) }
    }
}

/// Records what the module hands the coordinator for the calls the runners make; any other
/// call fails.
private final class RecordingOnrampCoordinator: CryptoOnrampCoordinating {
    struct NotRecorded: Error {}

    private(set) var registeredUser: NSDictionary?
    private(set) var collectedType: PaymentMethodType?

    func registerLinkUser(email: String, fullName: String?, phone: String, country: String) async throws -> String {
        registeredUser = ["email": email, "fullName": fullName as Any, "phone": phone, "country": country]
        return "cus_bridge_contracts"
    }

    func collectPaymentMethod(type: PaymentMethodType, from viewController: UIViewController) async throws -> CollectPaymentMethodResult {
        collectedType = type
        return .canceled
    }

    func hasLinkAccount(with email: String) async throws -> Bool { throw NotRecorded() }
    func updatePhoneNumber(to phoneNumber: String) async throws { throw NotRecorded() }
    func authenticateUserWithToken(_ linkAuthTokenClientSecret: String) async throws { throw NotRecorded() }
    func authorize(linkAuthIntentId: String, from viewController: UIViewController) async throws -> AuthorizationResult { throw NotRecorded() }
    func attachKYCInfo(info: KycInfo) async throws { throw NotRecorded() }
    func retrieveMissingIdentifiers() async throws -> ComplianceIdentifierRequirements { throw NotRecorded() }
    func submitIdentifiers(_ identifiers: [ComplianceIdentifier]) async throws -> SubmitIdentifiersResult { throw NotRecorded() }
    func presentUserAttestation(from viewController: UIViewController) async throws -> UserAttestationResult { throw NotRecorded() }
    func fulfillKYCRequirements(from viewController: UIViewController) async throws -> FulfillKYCRequirementsResult { throw NotRecorded() }
    func presentTermsAndConditionsIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult { throw NotRecorded() }
    func presentTermsOfServiceIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult { throw NotRecorded() }
    func verifyKYCInfo(updatedAddress: Address?, from viewController: UIViewController) async throws -> VerifyKYCResult { throw NotRecorded() }
    func verifyIdentity(from viewController: UIViewController) async throws -> IdentityVerificationResult { throw NotRecorded() }
    func registerWalletAddress(walletAddress: String, network: CryptoNetwork) async throws { throw NotRecorded() }
    func deleteWalletAddress(walletId: String) async throws { throw NotRecorded() }
    func getWalletOwnershipChallenge(walletAddress: String, network: CryptoNetwork) async throws -> WalletOwnershipChallenge { throw NotRecorded() }
    func submitWalletOwnershipSignature(challengeId: String, signature: String) async throws -> CryptoConsumerWallet { throw NotRecorded() }
    func createCryptoPaymentToken() async throws -> String { throw NotRecorded() }
    func performCheckout(
        onrampSessionId: String,
        authenticationContext: STPAuthenticationContext,
        onrampSessionClientSecretProvider: @escaping (_ onrampSessionId: String) async throws -> String
    ) async throws -> CheckoutResult { throw NotRecorded() }
    func logOut() async throws { throw NotRecorded() }
}
#endif
