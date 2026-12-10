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
    private static weak var _owner: AnyObject?
    private static let invalidatedOwners = NSHashTable<AnyObject>.weakObjects()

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

    /// Writes the process client and `STPAPIClient.shared` in one step.
    /// Clears the recorded owner. Leaves the current url scheme and merchant identifier in place.
    public static func installProcess(_ value: Process?) {
        lock.withLock {
            writeProcess(value)
            _owner = nil
        }
    }

    /// Drops the process client, its url scheme and merchant id, and `STPAPIClient.shared`.
    /// The holder outlives a JS reload. A new runtime clears only when no live owner holds
    /// the install, and `invalidate` clears only when that runtime still owns it.
    public static func clear() {
        lock.withLock { writeClear() }
    }

    /// Clears when the current owner is missing or its runtime was invalidated.
    public static func clearForNewRuntime() {
        lock.withLock {
            if let owner = _owner, !invalidatedOwners.contains(owner) {
                return
            }
            writeClear()
        }
    }

    public static func markRuntimeInvalidated(_ owner: AnyObject) {
        lock.withLock { invalidatedOwners.add(owner) }
    }

    /// Clears when `owner` is still the runtime that installed the client.
    public static func clearIfOwnedBy(_ owner: AnyObject) {
        lock.withLock {
            guard _owner === owner else { return }
            writeClear()
        }
    }

    /// Writes the process client, its url scheme and merchant id, and `STPAPIClient.shared` in one step.
    /// A nil process clears the url scheme and merchant id too.
    /// An owner already in `invalidatedOwners` does not write, and stays in that set.
    /// A nil owner clears the recorded owner so a previous runtime cannot invalidate this client.
    /// Returns false when that write is skipped.
    @discardableResult
    public static func installProcess(
        _ value: Process?,
        urlScheme: String?,
        merchantIdentifier: String?,
        owner: AnyObject? = nil
    ) -> Bool {
        lock.withLock {
            if let owner, invalidatedOwners.contains(owner) {
                return false
            }
            writeProcess(value)
            _urlScheme = value == nil ? nil : urlScheme
            _merchantIdentifier = value == nil ? nil : merchantIdentifier
            _owner = owner
            return true
        }
    }

    private static func writeClear() {
        writeProcess(nil)
        _urlScheme = nil
        _merchantIdentifier = nil
        _owner = nil
    }

    private static func writeProcess(_ value: Process?) {
        STPAPIClient.shared.publishableKey = value?.publishableKey
        StripeAPI.defaultPublishableKey = value?.publishableKey
        STPAPIClient.shared.stripeAccount = value?.stripeAccountId
        _process = value
    }
}
