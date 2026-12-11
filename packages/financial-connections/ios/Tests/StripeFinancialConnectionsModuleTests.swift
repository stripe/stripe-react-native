import XCTest

/// Empty `addListener:` / `removeListeners:` exports replace RCTEventEmitter's
/// registration, so Financial Connections events never start observing.
final class StripeFinancialConnectionsModuleTests: XCTestCase {
    func test_moduleDoesNotOverrideListenerRegistration() throws {
        let moduleClass = try XCTUnwrap(
            NSClassFromString("StripeFinancialConnectionsModule"),
            "StripeFinancialConnectionsModule is not loaded"
        )

        XCTAssertFalse(
            declaresMethod(moduleClass, "addListener"),
            "addListener: must stay on RCTEventEmitter"
        )
        XCTAssertFalse(
            declaresMethod(moduleClass, "removeListeners"),
            "removeListeners: must stay on RCTEventEmitter"
        )
    }

    private func declaresMethod(_ cls: AnyClass, _ name: String) -> Bool {
        var count: UInt32 = 0
        guard let methods = class_copyMethodList(cls, &count) else {
            return false
        }
        defer { free(UnsafeMutableRawPointer(methods)) }
        let prefix = name + ":"
        for index in 0..<Int(count) {
            let selector = NSStringFromSelector(method_getName(methods[index]))
            if selector == name || selector.hasPrefix(prefix) {
                return true
            }
        }
        return false
    }
}
