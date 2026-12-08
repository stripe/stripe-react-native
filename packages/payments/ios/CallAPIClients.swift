import Foundation
import StripePayments
import StripeReactNativeCore

/// `STPAPIClient` instances for call clients, one per key and account. A call that passes a client
/// gets one of these even when it equals the installed client, because install mutates
/// `STPAPIClient.shared` in place and would move any object built on it.
public enum CallAPIClients {
    private struct Key: Hashable {
        let publishableKey: String
        let stripeAccountId: String
    }

    private static let lock = NSLock()
    private static var clients: [Key: STPAPIClient] = [:]

    /// The call's own client whenever it passes a publishable key, including when that key is not
    /// installed. `STPAPIClient.shared` only when the call passes no key and a client is installed.
    /// Nothing installed and no key returns an empty client, never `.shared`.
    public static func client(for args: NSDictionary?) -> STPAPIClient {
        if let publishableKey = args?["publishableKey"] as? String, !publishableKey.isEmpty {
            let stripeAccountId = (args?["stripeAccountId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            return client(for: ProcessClientGuard.CallClient(publishableKey: publishableKey, stripeAccountId: stripeAccountId))
        }
        guard isInstalled else {
            return uninstalledClient()
        }
        return .shared
    }

    private static var _uninstalledClient: STPAPIClient?

    private static func uninstalledClient() -> STPAPIClient {
        lock.withLock {
            if let _uninstalledClient {
                return _uninstalledClient
            }
            let client = STPAPIClient(publishableKey: "")
            _uninstalledClient = client
            return client
        }
    }

    static func client(for call: ProcessClientGuard.CallClient) -> STPAPIClient {
        let key = Key(publishableKey: call.publishableKey, stripeAccountId: call.stripeAccountId ?? "")
        return lock.withLock {
            if let existing = clients[key] {
                return existing
            }
            let apiClient = STPAPIClient(publishableKey: call.publishableKey)
            apiClient.stripeAccount = call.stripeAccountId
            apiClient.appInfo = STPAPIClient.shared.appInfo
            clients[key] = apiClient
            return apiClient
        }
    }

    private static var isInstalled: Bool {
        StripeClientHolder.process != nil
    }
}
