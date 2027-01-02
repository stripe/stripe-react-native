import Stripe
@_spi(ReactNativeSDK) import StripeCore
import StripeReactNativeCore
@testable import StripeReactNativeOnramp
import UIKit
import XCTest

#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(CryptoOnrampAlpha) import StripePaymentSheet

class OnrampSdkImplTests: XCTestCase {
    private var previousPublishableKey: String?

    override func setUp() {
        super.setUp()
        previousPublishableKey = STPAPIClient.shared.publishableKey
        STPAPIClient.shared.publishableKey = "pk_test_123"
    }

    override func tearDown() {
        STPAPIClient.shared.publishableKey = previousPublishableKey
        super.tearDown()
    }

    func test_configureOnramp_resolvesFailedWhenPassedClientHasNoKey() {
        let sdk = OnrampSdkImpl()
        let resolved = expectation(description: "configureOnramp resolves")
        sdk.configureOnramp(
            config: ["merchantDisplayName": "Test"],
            client: [:],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertEqual(error?["message"] as? String, "You must provide publishableKey")
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("configureOnramp should resolve a Failed map")
            }
        )
        wait(for: [resolved], timeout: 2)
    }

    func test_authenticateUserWithToken_failsWhenSessionClientIsNotInstalled() {
        let sdk = OnrampSdkImpl()
        let coordinator = FakeOnrampCoordinator()
        sdk.cryptoOnrampCoordinator = coordinator
        sdk.sessionPublishableKey = "pk_passed"
        sdk.sessionStripeAccountId = nil
        StripeClientHolder.installProcess(
            StripeClientHolder.Process(publishableKey: "pk_installed", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )

        let resolved = expectation(description: "authenticateUserWithToken resolves")
        sdk.authenticateUserWithToken(
            "latcs_123",
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("authenticateUserWithToken should resolve a mismatch")
            }
        )
        wait(for: [resolved], timeout: 2)
        StripeClientHolder.clear()
    }

    func test_attachKycInfo_resolvesFailureWhenCoordinatorThrows() {
        let sdk = OnrampSdkImpl()
        let coordinator = FakeOnrampCoordinator()
        coordinator.attachError = NSError(
            domain: "OnrampSdkImplTests",
            code: 1,
            userInfo: [NSLocalizedDescriptionKey: "attachKycInfo failed"]
        )
        sdk.cryptoOnrampCoordinator = coordinator

        let resolved = expectation(description: "attachKycInfo resolves")
        sdk.attachKycInfo(
            info: ["firstName": "Jane"],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertEqual(error?["message"] as? String, "attachKycInfo failed")
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("attachKycInfo should resolve a Failed map")
            }
        )

        wait(for: [resolved], timeout: 2)
        XCTAssertTrue(coordinator.attachCalled)
    }

    func test_attachKycInfo_resolvesUnknownWhenKycInfoIsMalformed() {
        let sdk = OnrampSdkImpl()
        let coordinator = FakeOnrampCoordinator()
        sdk.cryptoOnrampCoordinator = coordinator

        let resolved = expectation(description: "attachKycInfo resolves")
        sdk.attachKycInfo(
            info: ["address": "not-a-map"],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Unknown")
                XCTAssertEqual(error?["message"] as? String, "Invalid format for field: address")
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("attachKycInfo should resolve an Unknown map")
            }
        )

        wait(for: [resolved], timeout: 2)
        XCTAssertFalse(coordinator.attachCalled)
    }

    func test_registerLinkUser_usesEmptyDefaultsWhenFieldsAreNull() {
        let sdk = OnrampSdkImpl()
        let coordinator = FakeOnrampCoordinator()
        sdk.cryptoOnrampCoordinator = coordinator

        let resolved = expectation(description: "registerLinkUser resolves")
        sdk.registerLinkUser(
            info: [
                "email": NSNull(),
                "phone": NSNull(),
                "country": NSNull(),
                "fullName": NSNull(),
            ],
            resolver: { value in
                XCTAssertEqual((value as? NSDictionary)?["customerId"] as? String, "cus_123")
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("registerLinkUser should resolve a customer id")
            }
        )

        wait(for: [resolved], timeout: 2)
        XCTAssertEqual(coordinator.registeredEmail, "")
        XCTAssertEqual(coordinator.registeredPhone, "")
        XCTAssertEqual(coordinator.registeredCountry, "")
        XCTAssertNil(coordinator.registeredFullName)
    }

    func test_registerLinkUser_usesEmptyDefaultsWhenFieldsAreMalformed() {
        let sdk = OnrampSdkImpl()
        let coordinator = FakeOnrampCoordinator()
        sdk.cryptoOnrampCoordinator = coordinator

        let resolved = expectation(description: "registerLinkUser resolves")
        sdk.registerLinkUser(
            info: [
                "email": 12,
                "phone": true,
                "country": ["US"],
                "fullName": 7,
            ],
            resolver: { value in
                XCTAssertEqual((value as? NSDictionary)?["customerId"] as? String, "cus_123")
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("registerLinkUser should resolve a customer id")
            }
        )

        wait(for: [resolved], timeout: 2)
        XCTAssertEqual(coordinator.registeredEmail, "")
        XCTAssertEqual(coordinator.registeredPhone, "")
        XCTAssertEqual(coordinator.registeredCountry, "")
        XCTAssertNil(coordinator.registeredFullName)
    }

    func test_registerLinkUser_resolvesFailureWhenCoordinatorThrows() {
        let sdk = OnrampSdkImpl()
        let coordinator = FakeOnrampCoordinator()
        coordinator.registerError = NSError(
            domain: "OnrampSdkImplTests",
            code: 1,
            userInfo: [NSLocalizedDescriptionKey: "registerLinkUser failed"]
        )
        sdk.cryptoOnrampCoordinator = coordinator

        let resolved = expectation(description: "registerLinkUser resolves")
        sdk.registerLinkUser(
            info: ["email": "jenny@example.com"],
            resolver: { value in
                let error = (value as? NSDictionary)?["error"] as? NSDictionary
                XCTAssertEqual(error?["code"] as? String, "Failed")
                XCTAssertEqual(error?["message"] as? String, "registerLinkUser failed")
                resolved.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("registerLinkUser should resolve a Failed map")
            }
        )

        wait(for: [resolved], timeout: 2)
    }
}

private final class FakeOnrampCoordinator: CryptoOnrampCoordinating {
    var attachError: Error?
    var registerError: Error?
    var attachCalled = false
    var registeredEmail: String?
    var registeredFullName: String?
    var registeredPhone: String?
    var registeredCountry: String?

    func hasLinkAccount(with email: String) async throws -> Bool {
        unused()
    }

    func registerLinkUser(email: String, fullName: String?, phone: String, country: String) async throws -> String {
        registeredEmail = email
        registeredFullName = fullName
        registeredPhone = phone
        registeredCountry = country
        if let registerError {
            throw registerError
        }
        return "cus_123"
    }

    func updatePhoneNumber(to phoneNumber: String) async throws {
        unused()
    }

    func authenticateUserWithToken(_ linkAuthTokenClientSecret: String) async throws {
        unused()
    }

    func authorize(linkAuthIntentId: String, from viewController: UIViewController) async throws -> AuthorizationResult {
        unused()
    }

    func attachKYCInfo(info: KycInfo) async throws {
        attachCalled = true
        if let attachError {
            throw attachError
        }
    }

    func retrieveMissingIdentifiers() async throws -> ComplianceIdentifierRequirements {
        unused()
    }

    func submitIdentifiers(_ identifiers: [ComplianceIdentifier]) async throws -> SubmitIdentifiersResult {
        unused()
    }

    @MainActor
    func presentUserAttestation(from viewController: UIViewController) async throws -> UserAttestationResult {
        unused()
    }

    @MainActor
    func fulfillKYCRequirements(from viewController: UIViewController) async throws -> FulfillKYCRequirementsResult {
        unused()
    }

    @MainActor
    func presentTermsAndConditionsIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult {
        unused()
    }

    @MainActor
    func presentTermsOfServiceIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult {
        unused()
    }

    func verifyKYCInfo(updatedAddress: Address?, from viewController: UIViewController) async throws -> VerifyKYCResult {
        unused()
    }

    func verifyIdentity(from viewController: UIViewController) async throws -> IdentityVerificationResult {
        unused()
    }

    func registerWalletAddress(walletAddress: String, network: CryptoNetwork) async throws {
        unused()
    }

    func deleteWalletAddress(walletId: String) async throws {
        unused()
    }

    func getWalletOwnershipChallenge(
        walletAddress: String,
        network: CryptoNetwork
    ) async throws -> WalletOwnershipChallenge {
        unused()
    }

    func submitWalletOwnershipSignature(challengeId: String, signature: String) async throws -> CryptoConsumerWallet {
        unused()
    }

    @MainActor
    func collectPaymentMethod(
        type: PaymentMethodType,
        from viewController: UIViewController
    ) async throws -> CollectPaymentMethodResult {
        unused()
    }

    func createCryptoPaymentToken() async throws -> String {
        unused()
    }

    func performCheckout(
        onrampSessionId: String,
        authenticationContext: STPAuthenticationContext,
        onrampSessionClientSecretProvider: @escaping (_ onrampSessionId: String) async throws -> String
    ) async throws -> CheckoutResult {
        unused()
    }

    func logOut() async throws {
        unused()
    }

    private func unused() -> Never {
        fatalError("FakeOnrampCoordinator method was not stubbed")
    }
}
#endif
