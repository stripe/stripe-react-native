import Foundation
import StripeCore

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

    /// The runtime that last installed the process client, if that object is still alive.
    internal static var recordedOwner: AnyObject? {
        lock.withLock { _owner }
    }

    /// Drops the process client, its url scheme and merchant id, and
    /// `StripeAPI.defaultPublishableKey`. `STPAPIClient.shared.publishableKey` and
    /// `stripeAccount` stay as the last installed pair.
    /// The holder outlives a JS reload. A new runtime clears only when no live owner holds
    /// the install, and `markRuntimeInvalidated` clears only when that runtime still owns it.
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

    /// Records `owner` as dead and drops the client when that owner installed it.
    public static func markRuntimeInvalidated(_ owner: AnyObject) {
        lock.withLock {
            invalidatedOwners.add(owner)
            guard _owner === owner else { return }
            writeClear()
        }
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
            _owner = owner
            writeProcess(value)
            _urlScheme = value == nil ? nil : urlScheme
            _merchantIdentifier = value == nil ? nil : merchantIdentifier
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
        if let value {
            STPAPIClient.shared.publishableKey = value.publishableKey
            StripeAPI.defaultPublishableKey = value.publishableKey
            STPAPIClient.shared.stripeAccount = value.stripeAccountId
        } else {
            // stripe-ios has no public or ReactNativeSDK SPI that stores a
            // nil publishable key. The validating setter assertionFailures on nil
            // outside XCTest. Clear the holder and the default key. Leave
            // STPAPIClient.shared.publishableKey and stripeAccount as the last
            // installed pair so a later shared-client call is not sent to the
            // platform account.
            StripeAPI.defaultPublishableKey = nil
        }
        _process = value
    }
}
