import React
@_spi(STP) import StripeCore
import StripeReactNativeCore
@_spi(CryptoOnrampAlpha) @testable import StripeReactNativeOnramp
import StripeReactNativePayments
import XCTest

#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(CryptoOnrampAlpha) import StripePaymentSheet

final class OnrampAuthenticateClientGuardTests: XCTestCase {
    private let processKey = "pk_test_onramp_auth_process"
    private let nonProcessClient: NSDictionary = [
        "publishableKey": "pk_test_onramp_auth_call",
        "stripeAccountId": "acct_onramp_auth_call",
    ]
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

    func test_configureOnramp_withNonProcessClient_resolvesClientMismatchWithoutCreatingACoordinator() {
        let sdk = OnrampSdkImpl()
        var created = false
        sdk.createOnrampCoordinator = { _, _, _ in
            created = true
            return TrackingOnrampCoordinator()
        }

        let error = invokeConfigureOnramp(sdk, client: nonProcessClient)

        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertTrue((error?["message"] as? String)?.contains("configureOnramp") == true)
        XCTAssertFalse(created)
        XCTAssertNil(sdk.cryptoOnrampCoordinator)
    }

    func test_authenticateUserWithToken_afterAnInstallThatReplacesTheConfiguredClient_resolvesClientMismatch() {
        let coordinator = TrackingOnrampCoordinator()
        let sdk = OnrampSdkImpl()
        sdk.createOnrampCoordinator = { _, _, _ in coordinator }
        installProcess(nonProcessClient)
        XCTAssertNil(invokeConfigureOnramp(sdk, client: nonProcessClient))
        installProcess(["publishableKey": processKey])

        let error = resolveAuthenticate(sdk)

        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertTrue((error?["message"] as? String)?.contains("authenticateUserWithToken") == true)
        XCTAssertFalse(coordinator.authenticateUserWithTokenCalled)
    }

    @MainActor
    func test_authenticateUserWithToken_withADifferentStoredOnrampClient_resolvesClientMismatch() async {
        let coordinator = TrackingOnrampCoordinator()
        let sdk = configuredSdk(coordinator: coordinator, storedClient: nonProcessClient)

        let error = await resolveAuthenticateAsync(sdk).error

        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertTrue((error?["message"] as? String)?.contains("authenticateUserWithToken") == true)
        XCTAssertFalse(coordinator.authenticateUserWithTokenCalled)
    }

    @MainActor
    func test_authenticateUserWithToken_withTheProcessStoredClient_callsCoordinator() async {
        let coordinator = TrackingOnrampCoordinator()
        let sdk = configuredSdk(
            coordinator: coordinator,
            storedClient: ["publishableKey": processKey]
        )

        let outcome = await resolveAuthenticateAsync(sdk)

        XCTAssertNil(outcome.error)
        XCTAssertTrue(coordinator.authenticateUserWithTokenCalled)
    }

    @MainActor
    func test_logout_clearsTheCoordinatorSoALaterCallIsNotConfigured() async {
        let coordinator = TrackingOnrampCoordinator()
        let sdk = configuredSdk(
            coordinator: coordinator,
            storedClient: ["publishableKey": processKey]
        )
        let loggedOut = expectation(description: "logout")
        sdk.logout(
            resolver: { _ in loggedOut.fulfill() },
            rejecter: { _, _, _ in }
        )
        await fulfillment(of: [loggedOut], timeout: 1)

        XCTAssertTrue(coordinator.logOutCalled)
        XCTAssertNil(sdk.cryptoOnrampCoordinator)
        XCTAssertNil(sdk.storedOnrampClient)
        let error = await resolveAuthenticateAsync(sdk).error
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "Onramp is not configured.")
    }

    @MainActor
    func test_authenticateUserWithToken_withNoStoredOnrampClient_callsCoordinator() async {
        let coordinator = TrackingOnrampCoordinator()
        let sdk = configuredSdk(coordinator: coordinator, storedClient: nil)

        let outcome = await resolveAuthenticateAsync(sdk)

        XCTAssertNil(outcome.error)
        XCTAssertTrue(coordinator.authenticateUserWithTokenCalled)
    }

    @MainActor
    func test_overlappingConfigures_keepTheLaterClientsCoordinatorWhenTheEarlierCompletesLast() async {
        let processClient: NSDictionary = ["publishableKey": processKey]
        let sdk = OnrampSdkImpl()
        let creations = PendingCoordinatorCreations(expectation: expectation(description: "both creations started"))
        sdk.createOnrampCoordinator = { apiClient, _, _ in
            try await withCheckedThrowingContinuation { creations.add(apiClient: apiClient, continuation: $0) }
        }
        let configure = { (client: NSDictionary) -> XCTestExpectation in
            let configured = self.expectation(description: "configureOnramp \(client)")
            sdk.configureOnramp(
                config: ["merchantDisplayName": "Onramp overlap"],
                client: client,
                resolver: { _ in configured.fulfill() },
                rejecter: { _, _, _ in }
            )
            return configured
        }
        var resolved = [configure(processClient)]
        installProcess(nonProcessClient)
        resolved.append(configure(nonProcessClient))
        await fulfillment(of: [creations.started], timeout: 1)
        let earlier = TrackingOnrampCoordinator()
        let later = TrackingOnrampCoordinator()
        XCTAssertTrue(creations.pending[0].apiClient === CallAPIClients.client(for: processClient))
        XCTAssertTrue(creations.pending[1].apiClient === CallAPIClients.client(for: nonProcessClient))
        creations.pending[1].continuation.resume(returning: later)
        await fulfillment(of: [resolved[1]], timeout: 1)
        creations.pending[0].continuation.resume(returning: earlier)
        await fulfillment(of: [resolved[0]], timeout: 1)

        XCTAssertTrue((sdk.cryptoOnrampCoordinator as? TrackingOnrampCoordinator) === later)
        XCTAssertEqual(sdk.storedOnrampClient, nonProcessClient)
        installProcess(processClient)
        let error = await resolveAuthenticateAsync(sdk).error
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertFalse(earlier.authenticateUserWithTokenCalled)
        XCTAssertFalse(later.authenticateUserWithTokenCalled)
    }

    @MainActor
    func test_authenticateUserWithToken_checksTheStoredClientOnTheMainThread() async {
        let sdk = configuredSdk(coordinator: TrackingOnrampCoordinator(), storedClient: nonProcessClient)
        let checked = expectation(description: "authenticateUserWithToken")
        final class Recorded: @unchecked Sendable {
            var isMainThread = false
            var result: NSDictionary?
        }
        let recorded = Recorded()

        DispatchQueue.global().async {
            sdk.authenticateUserWithToken(
                "latcs_test_onramp_auth",
                resolver: { value in
                    recorded.isMainThread = Thread.isMainThread
                    recorded.result = value as? NSDictionary
                    checked.fulfill()
                },
                rejecter: { _, _, _ in }
            )
        }

        await fulfillment(of: [checked], timeout: 1)

        let error = recorded.result?["error"] as? NSDictionary
        XCTAssertEqual(error?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertTrue(recorded.isMainThread)
    }

    func test_registerWalletAddress_withNoCoordinatorAndInvalidNetwork_resolvesNotConfigured() {
        let error = resolveOnramp(
            description: "registerWalletAddress",
            call: { sdk, resolve, reject in
                sdk.registerWalletAddress(
                    address: "0xabc",
                    network: "not-a-network",
                    resolver: resolve,
                    rejecter: reject
                )
            }
        )

        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "Onramp is not configured.")
    }

    func test_getWalletOwnershipChallenge_withNoCoordinatorAndInvalidNetwork_resolvesNotConfigured() {
        let error = resolveOnramp(
            description: "getWalletOwnershipChallenge",
            call: { sdk, resolve, reject in
                sdk.getWalletOwnershipChallenge(
                    walletAddress: "0xabc",
                    network: "not-a-network",
                    resolver: resolve,
                    rejecter: reject
                )
            }
        )

        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "Onramp is not configured.")
    }

    private func installProcess(_ client: NSDictionary) {
        StripeClientHolder.installProcess(.init(
            publishableKey: (client["publishableKey"] as? String) ?? "",
            stripeAccountId: client["stripeAccountId"] as? String
        ))
    }

    private func invokeConfigureOnramp(_ sdk: OnrampSdkImpl, client: NSDictionary?) -> NSDictionary? {
        var resolved: NSDictionary?
        let configured = expectation(description: "configureOnramp")
        sdk.configureOnramp(
            config: ["merchantDisplayName": "Onramp auth guard"],
            client: client,
            resolver: { value in
                resolved = value as? NSDictionary
                configured.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [configured], timeout: 1)
        return resolved?["error"] as? NSDictionary
    }

    @MainActor
    private func configuredSdk(
        coordinator: TrackingOnrampCoordinator,
        storedClient: NSDictionary?
    ) -> OnrampSdkImpl {
        let sdk = OnrampSdkImpl()
        sdk.cryptoOnrampCoordinator = coordinator
        sdk.storedOnrampClient = storedClient
        return sdk
    }

    private func resolveOnramp(
        description: String,
        call: (OnrampSdkImpl, @escaping RCTPromiseResolveBlock, @escaping RCTPromiseRejectBlock) -> Void
    ) -> NSDictionary? {
        var resolved: NSDictionary?
        let expectation = expectation(description: description)
        call(
            OnrampSdkImpl(),
            { value in
                resolved = value as? NSDictionary
                expectation.fulfill()
            },
            { _, _, _ in }
        )
        wait(for: [expectation], timeout: 1)
        return resolved?["error"] as? NSDictionary
    }

    private func resolveAuthenticate(_ sdk: OnrampSdkImpl) -> NSDictionary? {
        var resolved: NSDictionary?
        let expectation = expectation(description: "authenticateUserWithToken")
        sdk.authenticateUserWithToken(
            "latcs_test_onramp_auth",
            resolver: { value in
                resolved = value as? NSDictionary
                expectation.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [expectation], timeout: 1)
        return resolved?["error"] as? NSDictionary
    }

    private struct AuthenticateOutcome {
        let error: NSDictionary?
    }

    private func resolveAuthenticateAsync(_ sdk: OnrampSdkImpl) async -> AuthenticateOutcome {
        await withCheckedContinuation { continuation in
            sdk.authenticateUserWithToken(
                "latcs_test_onramp_auth",
                resolver: { value in
                    let resolved = value as? NSDictionary
                    continuation.resume(
                        returning: AuthenticateOutcome(error: resolved?["error"] as? NSDictionary)
                    )
                },
                rejecter: { _, _, _ in }
            )
        }
    }
}

/// Holds each coordinator creation open until the test finishes it.
private final class PendingCoordinatorCreations {
    let started: XCTestExpectation
    private(set) var pending: [(apiClient: STPAPIClient, continuation: CheckedContinuation<CryptoOnrampCoordinating, Error>)] = []

    init(expectation: XCTestExpectation) {
        started = expectation
        started.expectedFulfillmentCount = 2
    }

    func add(apiClient: STPAPIClient, continuation: CheckedContinuation<CryptoOnrampCoordinating, Error>) {
        pending.append((apiClient, continuation))
        started.fulfill()
    }
}

/// Records whether `authenticateUserWithToken` was invoked, and runs `performCheckout` through
/// `performCheckoutHandler`. Other coordinator entry points are unused.
final class TrackingOnrampCoordinator: CryptoOnrampCoordinating {
    private(set) var authenticateUserWithTokenCalled = false
    private(set) var logOutCalled = false
    var performCheckoutHandler: ((_ clientSecretProvider: @escaping (String) async throws -> String) async throws -> CheckoutResult)?

    func authenticateUserWithToken(_ linkAuthTokenClientSecret: String) async throws {
        authenticateUserWithTokenCalled = true
    }

    func hasLinkAccount(with email: String) async throws -> Bool { fatalError("not used") }
    func registerLinkUser(email: String, fullName: String?, phone: String, country: String) async throws -> String {
        fatalError("not used")
    }

    func updatePhoneNumber(to phoneNumber: String) async throws { fatalError("not used") }
    func authorize(linkAuthIntentId: String, from viewController: UIViewController) async throws -> AuthorizationResult {
        fatalError("not used")
    }

    func attachKYCInfo(info: KycInfo) async throws { fatalError("not used") }
    func retrieveMissingIdentifiers() async throws -> ComplianceIdentifierRequirements { fatalError("not used") }
    func submitIdentifiers(_ identifiers: [ComplianceIdentifier]) async throws -> SubmitIdentifiersResult {
        fatalError("not used")
    }

    func presentUserAttestation(from viewController: UIViewController) async throws -> UserAttestationResult {
        fatalError("not used")
    }

    func fulfillKYCRequirements(from viewController: UIViewController) async throws -> FulfillKYCRequirementsResult {
        fatalError("not used")
    }

    func presentTermsAndConditionsIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult {
        fatalError("not used")
    }

    func presentTermsOfServiceIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult {
        fatalError("not used")
    }

    func verifyKYCInfo(updatedAddress: Address?, from viewController: UIViewController) async throws -> VerifyKYCResult {
        fatalError("not used")
    }

    func verifyIdentity(from viewController: UIViewController) async throws -> IdentityVerificationResult {
        fatalError("not used")
    }

    func registerWalletAddress(walletAddress: String, network: CryptoNetwork) async throws { fatalError("not used") }
    func deleteWalletAddress(walletId: String) async throws { fatalError("not used") }
    func getWalletOwnershipChallenge(walletAddress: String, network: CryptoNetwork) async throws -> WalletOwnershipChallenge {
        fatalError("not used")
    }

    func submitWalletOwnershipSignature(challengeId: String, signature: String) async throws -> CryptoConsumerWallet {
        fatalError("not used")
    }

    func createCryptoPaymentToken() async throws -> String { fatalError("not used") }
    func collectPaymentMethod(type: PaymentMethodType, from viewController: UIViewController) async throws -> CollectPaymentMethodResult {
        fatalError("not used")
    }

    func performCheckout(
        onrampSessionId: String,
        authenticationContext: STPAuthenticationContext,
        onrampSessionClientSecretProvider: @escaping (_ onrampSessionId: String) async throws -> String
    ) async throws -> CheckoutResult {
        guard let performCheckoutHandler else { fatalError("not used") }
        return try await performCheckoutHandler(onrampSessionClientSecretProvider)
    }

    func logOut() async throws { logOutCalled = true }
}
#endif
