import Foundation

/// A waiter returned by `CallbackRegistry.begin`. Await `value()` for the result.
public final class CallbackWaiter<Value>: @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<Value, Error>?
    private var result: Result<Value, Error>?

    fileprivate init() {}

    public func value() async throws -> Value {
        try await withCheckedThrowingContinuation { continuation in
            lock.lock()
            if let result {
                lock.unlock()
                continuation.resume(with: result)
                return
            }
            self.continuation = continuation
            lock.unlock()
        }
    }

    fileprivate func complete(_ result: Result<Value, Error>) {
        lock.lock()
        if self.result != nil {
            lock.unlock()
            return
        }
        self.result = result
        let continuation = self.continuation
        self.continuation = nil
        lock.unlock()
        continuation?.resume(with: result)
    }
}

/// Holds in-flight callbacks keyed by a request id that native creates.
/// `begin` registers a waiter, `resolve` completes that waiter, `fail` fails
/// one waiter, and `failAll` fails every waiter. A missing, unknown, or
/// finished id completes nothing.
public final class CallbackRegistry<Value> {
    private var pending: [String: CallbackWaiter<Value>] = [:]
    private let lock = NSLock()

    public init() {}

    public func begin(_ requestId: String) -> CallbackWaiter<Value> {
        let waiter = CallbackWaiter<Value>()
        lock.lock()
        pending[requestId] = waiter
        lock.unlock()
        return waiter
    }

    @discardableResult
    public func resolve(_ requestId: String, _ value: Value) -> Bool {
        lock.lock()
        let waiter = pending.removeValue(forKey: requestId)
        lock.unlock()
        guard let waiter else { return false }
        waiter.complete(.success(value))
        return true
    }

    @discardableResult
    func fail(_ requestId: String, _ reason: String) -> Bool {
        lock.lock()
        let waiter = pending.removeValue(forKey: requestId)
        lock.unlock()
        guard let waiter else { return false }
        waiter.complete(.failure(CallbackRegistryFailure(reason: reason)))
        return true
    }

    public func failAll(_ reason: String) {
        lock.lock()
        let waiters = Array(pending.values)
        pending.removeAll()
        lock.unlock()
        let error = CallbackRegistryFailure(reason: reason)
        waiters.forEach { $0.complete(.failure(error)) }
    }
}

struct CallbackRegistryFailure: Error, LocalizedError {
    let reason: String

    init(reason: String) {
        self.reason = reason
    }

    var errorDescription: String? { reason }
}
