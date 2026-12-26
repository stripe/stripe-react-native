import Foundation
import React

@MainActor
enum BridgeRunners {
    struct MissingInput: Error { let name: String }

    static func require<T>(_ value: T?, _ name: String) throws -> T {
        guard let value else { throw MissingInput(name: name) }
        return value
    }

    /// Captures what a resolve block receives; `nil` until it is called.
    final class Resolution {
        private(set) var called = false
        private(set) var value: Any?
        // Weak, not unowned: runners that read `result` without waiting drop the
        // Resolution while the SDK call is still in flight, and the late callback
        // then fires during whichever test is spinning the main run loop.
        lazy var resolve: RCTPromiseResolveBlock = { [weak self] value in
            self?.called = true
            self?.value = value
        }
        lazy var reject: RCTPromiseRejectBlock = { [weak self] code, message, _ in
            self?.called = true
            self?.value = ["rejected": ["code": code as Any, "message": message as Any]] as NSDictionary
        }
        var result: Any? { called ? value : "<unresolved>" }
    }
}
