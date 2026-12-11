import React
@testable import stripe_react_native
@_spi(STP) import StripeCore
import StripeReactNativeCore
@testable import StripeReactNativePayments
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

    func test_authenticateUserWithToken_afterConfigureWithNonProcessClient_resolvesClientMismatch() {
        let coordinator = TrackingOnrampCoordinator()
        let sdk = StripeSdkImpl()
        sdk.createOnrampCoordinator = { _, _, _ in coordinator }
        invokeConfigureOnramp(sdk, client: nonProcessClient)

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
        let sdk = StripeSdkImpl()
        let creations = PendingCoordinatorCreations(expectation: expectation(description: "both creations started"))
        sdk.createOnrampCoordinator = { apiClient, _, _ in
            try await withCheckedThrowingContinuation { creations.add(apiClient: apiClient, continuation: $0) }
        }
        let resolved = [processClient, nonProcessClient].map { client in
            let configured = expectation(description: "configureOnramp \(client)")
            sdk.configureOnramp(
                config: ["merchantDisplayName": "Onramp overlap"],
                client: client,
                resolver: { _ in configured.fulfill() },
                rejecter: { _, _, _ in }
            )
            return configured
        }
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

    @MainActor
    func test_onrampWalletMethods_withAConfiguredCoordinator_resolveTheCoordinatorResult() async throws {
        let coordinator = TrackingOnrampCoordinator()
        coordinator.ownershipChallenge = try ownershipChallenge()
        coordinator.consumerWallet = try consumerWallet()

        let registered = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.registerWalletAddress(
                address: "0xabc",
                network: "ethereum",
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertNil(registered["error"])
        XCTAssertEqual(coordinator.registeredWalletAddress, "0xabc")
        XCTAssertEqual(coordinator.registeredWalletNetwork?.rawValue, "ethereum")

        let deleted = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.deleteWalletAddress(
                walletId: "wal_1",
                resolver: resolve,
                rejecter: reject
            )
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
        let coordinator = TrackingOnrampCoordinator()
        coordinator.walletError = NSError(domain: "OnrampWalletTests", code: 1)

        let registered = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.registerWalletAddress(
                address: "0xabc",
                network: "ethereum",
                resolver: resolve,
                rejecter: reject
            )
        }
        assertFailed(registered)
        XCTAssertEqual(coordinator.registeredWalletAddress, "0xabc")

        let deleted = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.deleteWalletAddress(
                walletId: "wal_1",
                resolver: resolve,
                rejecter: reject
            )
        }
        assertFailed(deleted)
        XCTAssertEqual(coordinator.deletedWalletId, "wal_1")

        let challenged = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.getWalletOwnershipChallenge(
                walletAddress: "0x1234",
                network: "solana",
                resolver: resolve,
                rejecter: reject
            )
        }
        assertFailed(challenged)
        XCTAssertEqual(coordinator.challengedWalletAddress, "0x1234")

        let submitted = await resolveConfigured(coordinator) { sdk, resolve, reject in
            sdk.submitWalletOwnershipSignature(
                challengeId: "cwoc_123",
                signature: "sig",
                resolver: resolve,
                rejecter: reject
            )
        }
        assertFailed(submitted)
        XCTAssertEqual(coordinator.submittedChallengeId, "cwoc_123")
    }

    @MainActor
    func test_registerWalletAddress_withInvalidNetwork_resolvesUnknown() async {
        let resolved = await resolveConfigured(TrackingOnrampCoordinator()) { sdk, resolve, reject in
            sdk.registerWalletAddress(
                address: "0xabc",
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
    func test_getWalletOwnershipChallenge_withInvalidNetwork_resolvesUnknown() async {
        let resolved = await resolveConfigured(TrackingOnrampCoordinator()) { sdk, resolve, reject in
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

    private func invokeConfigureOnramp(_ sdk: StripeSdkImpl, client: NSDictionary?) {
        let configured = expectation(description: "configureOnramp")
        sdk.configureOnramp(
            config: ["merchantDisplayName": "Onramp auth guard"],
            client: client,
            resolver: { _ in configured.fulfill() },
            rejecter: { _, _, _ in }
        )
        wait(for: [configured], timeout: 1)
    }

    @MainActor
    private func configuredSdk(
        coordinator: TrackingOnrampCoordinator,
        storedClient: NSDictionary?
    ) -> StripeSdkImpl {
        let sdk = StripeSdkImpl()
        sdk.cryptoOnrampCoordinator = coordinator
        sdk.storedOnrampClient = storedClient
        return sdk
    }

    private func resolveOnramp(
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
            { _, _, _ in }
        )
        wait(for: [expectation], timeout: 1)
        return resolved?["error"] as? NSDictionary
    }

    @MainActor
    private func resolveConfigured(
        _ coordinator: TrackingOnrampCoordinator,
        _ call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock, @escaping RCTPromiseRejectBlock) -> Void
    ) async -> NSDictionary {
        let sdk = configuredSdk(coordinator: coordinator, storedClient: nil)
        return await withCheckedContinuation { continuation in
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

    private func assertFailed(_ resolved: NSDictionary) {
        let error = resolved["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, ErrorType.Failed)
    }

    private func nestedString(_ resolved: NSDictionary, _ key: String, _ field: String) -> String? {
        nestedValue(resolved, key)?[field] as? String
    }

    private func nestedBool(_ resolved: NSDictionary, _ key: String, _ field: String) -> Bool? {
        let value = nestedValue(resolved, key)?[field]
        if let bool = value as? Bool {
            return bool
        }
        return (value as? NSNumber)?.boolValue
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
                {
                  "challenge_id": "cwoc_123",
                  "wallet_address": "0x1234",
                  "network": "solana",
                  "message": "Sign this exact message",
                  "expires_at": "2026-07-15T16:00:00Z"
                }
                """.utf8
            )
        )
    }

    private func consumerWallet() throws -> CryptoConsumerWallet {
        try JSONDecoder().decode(
            CryptoConsumerWallet.self,
            from: Data(
                """
                {
                  "id": "ccw_123",
                  "wallet_address": "0xabcd",
                  "network": "ethereum",
                  "verified_ownership": true
                }
                """.utf8
            )
        )
    }

    private func resolveAuthenticate(_ sdk: StripeSdkImpl) -> NSDictionary? {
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

    private func resolveAuthenticateAsync(_ sdk: StripeSdkImpl) async -> AuthenticateOutcome {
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

/// Records whether `authenticateUserWithToken` was invoked, and the wallet calls the verticals tests make.
private final class TrackingOnrampCoordinator: CryptoOnrampCoordinating {
    private(set) var authenticateUserWithTokenCalled = false
    var walletError: Error?
    var ownershipChallenge: WalletOwnershipChallenge?
    var consumerWallet: CryptoConsumerWallet?
    private(set) var registeredWalletAddress: String?
    private(set) var registeredWalletNetwork: CryptoNetwork?
    private(set) var deletedWalletId: String?
    private(set) var challengedWalletAddress: String?
    private(set) var challengedWalletNetwork: CryptoNetwork?
    private(set) var submittedChallengeId: String?
    private(set) var submittedSignature: String?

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

    func registerWalletAddress(walletAddress: String, network: CryptoNetwork) async throws {
        registeredWalletAddress = walletAddress
        registeredWalletNetwork = network
        if let walletError {
            throw walletError
        }
    }

    func deleteWalletAddress(walletId: String) async throws {
        deletedWalletId = walletId
        if let walletError {
            throw walletError
        }
    }

    func getWalletOwnershipChallenge(walletAddress: String, network: CryptoNetwork) async throws -> WalletOwnershipChallenge {
        challengedWalletAddress = walletAddress
        challengedWalletNetwork = network
        if let walletError {
            throw walletError
        }
        guard let ownershipChallenge else {
            throw NSError(domain: "OnrampWalletTests", code: 2)
        }
        return ownershipChallenge
    }

    func submitWalletOwnershipSignature(challengeId: String, signature: String) async throws -> CryptoConsumerWallet {
        submittedChallengeId = challengeId
        submittedSignature = signature
        if let walletError {
            throw walletError
        }
        guard let consumerWallet else {
            throw NSError(domain: "OnrampWalletTests", code: 2)
        }
        return consumerWallet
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
        fatalError("not used")
    }

    func logOut() async throws { fatalError("not used") }
}
#endif
