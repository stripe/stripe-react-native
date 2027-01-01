import Foundation

/// Owns the pending Customer Sheet questions for one sheet instance.
final class CustomerSheetJsRequests {
    private let pending = CallbackRegistry<NSDictionary>()
    private var closed = false
    private let lock = NSLock()

    func begin(_ requestId: String) throws -> CallbackWaiter<NSDictionary> {
        lock.lock()
        defer { lock.unlock() }
        if closed {
            throw CallbackRegistryFailure(reason: "CustomerSheet was destroyed.")
        }
        return pending.begin(requestId)
    }

    @discardableResult
    func resolve(_ requestId: String, _ value: NSDictionary) -> Bool {
        lock.lock()
        let isClosed = closed
        lock.unlock()
        if isClosed {
            return false
        }
        return pending.resolve(requestId, value)
    }

    func failAll(_ reason: String) {
        lock.lock()
        closed = true
        lock.unlock()
        pending.failAll(reason)
    }
}
