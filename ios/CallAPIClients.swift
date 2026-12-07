import Foundation
import StripePayments
import StripeReactNativeCore

/// `STPAPIClient` instances for call clients, one per key and account. A call that passes a client
/// gets one of these even when it equals the installed client, because install mutates
/// `STPAPIClient.shared` in place and would move any object built on it.
enum CallAPIClients {
    private struct Key: Hashable {
        let publishableKey: String
        let stripeAccountId: String
    }

    private static let lock = NSLock()
    private static var clients: [Key: STPAPIClient] = [:]

    /// The call's client when it differs from the installed one. Nil when no client is installed,
    /// so those calls keep today's not-initialized behavior on `STPAPIClient.shared`.
    static func callClient(_ args: NSDictionary?) -> ProcessClientGuard.CallClient? {
        guard let process = StripeClientHolder.process else {
            return nil
        }
        return ProcessClientGuard.callClientOrNull(args, against: process)
    }

    /// The call's own client whenever it passes one, and `STPAPIClient.shared` when it passes none
    /// or no client is installed.
    static func client(for args: NSDictionary?) -> STPAPIClient {
        guard isInstalled, let publishableKey = args?["publishableKey"] as? String else {
            return .shared
        }
        let stripeAccountId = (args?["stripeAccountId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        return client(for: ProcessClientGuard.CallClient(publishableKey: publishableKey, stripeAccountId: stripeAccountId))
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
