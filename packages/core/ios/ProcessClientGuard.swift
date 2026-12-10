import Foundation

public enum ProcessClientGuard {
    public struct CallClient: Equatable {
        public let publishableKey: String
        public let stripeAccountId: String?
        public let merchantIdentifier: String?
        public let urlScheme: String?

        public init(
            publishableKey: String,
            stripeAccountId: String?,
            merchantIdentifier: String? = nil,
            urlScheme: String? = nil
        ) {
            self.publishableKey = publishableKey
            self.stripeAccountId = stripeAccountId
            self.merchantIdentifier = merchantIdentifier
            self.urlScheme = urlScheme
        }

        public static func == (lhs: CallClient, rhs: CallClient) -> Bool {
            sameClient(
                lhs.publishableKey, lhs.stripeAccountId,
                rhs.publishableKey, rhs.stripeAccountId
            )
        }
    }

    public struct ClientMismatch: Equatable {
        public let notInitialized: Bool
        public let message: String

        public init(notInitialized: Bool, message: String) {
            self.notInitialized = notInitialized
            self.message = message
        }
    }

    private static let notInitializedMessage =
        "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
    private static let keyPrefixes = ["pk_test_", "pk_live_"]

    public static func callClientOrNull(_ args: NSDictionary?) -> CallClient? {
        callClientOrNull(args, against: StripeClientHolder.process)
    }

    public static func callClientOrNull(_ args: NSDictionary?, against process: StripeClientHolder.Process?) -> CallClient? {
        guard let publishableKey = args?["publishableKey"] as? String else {
            return nil
        }
        let stripeAccountId = (args?["stripeAccountId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let merchantIdentifier = (args?["merchantIdentifier"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let urlScheme = (args?["urlScheme"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        if sameClient(
            publishableKey, stripeAccountId,
            process?.publishableKey, process?.stripeAccountId
        ) {
            return nil
        }
        return CallClient(
            publishableKey: publishableKey,
            stripeAccountId: stripeAccountId,
            merchantIdentifier: merchantIdentifier,
            urlScheme: urlScheme
        )
    }

    public static func mismatch(surface: String, call: CallClient?) -> ClientMismatch? {
        mismatch(surface: surface, call: call, against: StripeClientHolder.process)
    }

    public static func mismatch(
        surface: String,
        call: CallClient?,
        against process: StripeClientHolder.Process?
    ) -> ClientMismatch? {
        guard let process, !process.publishableKey.isEmpty else {
            return ClientMismatch(notInitialized: true, message: notInitializedMessage)
        }
        let installedKey = process.publishableKey
        let installedAccount = process.stripeAccountId
        let effective = call ?? CallClient(publishableKey: installedKey, stripeAccountId: installedAccount)
        if sameClient(effective.publishableKey, effective.stripeAccountId, installedKey, installedAccount) {
            return nil
        }
        return ClientMismatch(
            notInitialized: false,
            message: "\(surface) on iOS can only use the installed Stripe client. "
                + "This call's client is \(describe(effective.publishableKey, effective.stripeAccountId)). "
                + "The installed client is \(describe(installedKey, installedAccount)). "
                + "Use the root StripeClientProvider client for this call."
        )
    }

    /// Hard-fail surfaces run on `STPAPIClient.shared`. A publishable key or account that
    /// disagrees with the process snapshot is a client mismatch. The caller reports a
    /// missing process before this runs and passes the bound process here. Nil and empty
    /// accounts are equal. `callClientOrNull` does not use this, so call-client routing
    /// keeps the snapshot.
    public static func sharedDriftMismatch(
        surface: String,
        sharedPublishableKey: String?,
        sharedStripeAccountId: String?,
        against process: StripeClientHolder.Process
    ) -> ClientMismatch? {
        let sharedKey = sharedPublishableKey ?? ""
        let installedKey = process.publishableKey
        guard !sameClient(sharedKey, sharedStripeAccountId, installedKey, process.stripeAccountId) else {
            return nil
        }
        return ClientMismatch(
            notInitialized: false,
            message: "\(surface) on iOS can only use the installed Stripe client. "
                + "STPAPIClient.shared no longer matches the installed client: "
                + "the installed client is \(describe(installedKey, process.stripeAccountId)), "
                + "and STPAPIClient.shared holds \(describe(sharedKey, sharedStripeAccountId)). "
                + "Something outside the Stripe client changed STPAPIClient.shared; "
                + "install the client again with installStripeClient."
        )
    }

    private static func truncateKey(_ publishableKey: String) -> String {
        let prefix = keyPrefixes.first { publishableKey.hasPrefix($0) } ?? ""
        return "\(prefix)…\(publishableKey.dropFirst(prefix.count).suffix(4))"
    }

    private static func describe(_ publishableKey: String, _ stripeAccountId: String?) -> String {
        let account = stripeAccountId.flatMap { $0.isEmpty ? nil : $0 } ?? "none"
        return "\(truncateKey(publishableKey)) (stripeAccountId: \(account))"
    }

    private static func sameClient(
        _ publishableKey: String?,
        _ stripeAccountId: String?,
        _ otherPublishableKey: String?,
        _ otherStripeAccountId: String?
    ) -> Bool {
        publishableKey == otherPublishableKey
            && (stripeAccountId ?? "") == (otherStripeAccountId ?? "")
    }
}
