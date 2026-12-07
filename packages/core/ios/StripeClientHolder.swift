import Foundation
@_spi(ReactNativeSDK) import StripeCore
import StripePayments

public enum StripeClientHolder {
    public struct Process: Equatable {
        public let publishableKey: String
        public let stripeAccountId: String?

        public init(publishableKey: String, stripeAccountId: String?) {
            self.publishableKey = publishableKey
            self.stripeAccountId = stripeAccountId.flatMap { $0.isEmpty ? nil : $0 }
        }
    }

    private static let lock = NSLock()
    private static var _process: Process?
    private static var _urlScheme: String?
    private static var _merchantIdentifier: String?

    public static var process: Process? {
        lock.withLock { _process }
    }

    public static var urlScheme: String? {
        lock.withLock { _urlScheme }
    }

    public static var merchantIdentifier: String? {
        lock.withLock { _merchantIdentifier }
    }

    public static func setUrlScheme(_ value: String?) {
        lock.withLock { _urlScheme = value }
    }

    public static func setMerchantIdentifier(_ value: String?) {
        lock.withLock { _merchantIdentifier = value }
    }

    /// Writes the process client and `STPAPIClient.shared` in one step. Nil clears both.
    public static func installProcess(_ value: Process?) {
        lock.withLock { writeProcess(value) }
    }

    /// Writes the process client, its url scheme and merchant id, and `STPAPIClient.shared` in one step.
    /// A nil process clears the url scheme and merchant id too.
    public static func installProcess(_ value: Process?, urlScheme: String?, merchantIdentifier: String?) {
        lock.withLock {
            writeProcess(value)
            _urlScheme = value == nil ? nil : urlScheme
            _merchantIdentifier = value == nil ? nil : merchantIdentifier
        }
    }

    private static func writeProcess(_ value: Process?) {
        STPAPIClient.shared.publishableKey = value?.publishableKey
        StripeAPI.defaultPublishableKey = value?.publishableKey
        STPAPIClient.shared.stripeAccount = value?.stripeAccountId
        _process = value
    }
}
