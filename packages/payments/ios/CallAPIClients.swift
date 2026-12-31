import Foundation
import StripePayments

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

    static func client(publishableKey: String, stripeAccountId: String?) -> STPAPIClient {
        let key = Key(publishableKey: publishableKey, stripeAccountId: stripeAccountId ?? "")
        return lock.withLock {
            if let existing = clients[key] {
                existing.appInfo = STPAPIClient.shared.appInfo
                return existing
            }
            let apiClient = STPAPIClient(publishableKey: publishableKey)
            apiClient.stripeAccount = stripeAccountId
            apiClient.appInfo = STPAPIClient.shared.appInfo
            clients[key] = apiClient
            return apiClient
        }
    }
}
