import Foundation
@testable import StripeReactNativePayments
import XCTest

/// The legacy module registers as the unextracted emitter. Payment events use
/// `StripePaymentsModule`, which is a different emitter. Financial Connections
/// events come from `StripeFinancialConnectionsModule` in its own package.
final class UnextractedEmitterTests: XCTestCase {
    func test_legacyModuleIsUnextractedEmitter() throws {
        let savedUnextracted = StripeSdkImpl.shared.unextractedEmitter
        let savedPayments = StripeSdkImpl.shared.emitter
        defer {
            StripeSdkImpl.shared.unextractedEmitter = savedUnextracted
            StripeSdkImpl.shared.emitter = savedPayments
        }

        let legacy = try module("StripeLegacySdkModule")
        let payments = try module("StripePaymentsModule")

        XCTAssertIdentical(StripeSdkImpl.shared.unextractedEmitter as AnyObject?, legacy)
        XCTAssertIdentical(StripeSdkImpl.shared.emitter as AnyObject?, payments)
    }

    private func module(_ name: String) throws -> NSObject {
        let moduleClass = try XCTUnwrap(NSClassFromString(name) as? NSObject.Type)
        return moduleClass.init()
    }
}
