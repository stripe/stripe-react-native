import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

/// Runs every iOS fixture in packages/bridge-contracts/fixtures through the
/// production mapper for its method and checks the shared and ios assertions.
/// Methods that moved to StripeFinancialConnectionsClient are skipped here and
/// run by FinancialConnectionsBridgeContractTests. Fixture files stay put.
/// See CONTRIBUTING.md, "Bridge contract fixtures".
@MainActor
final class BridgeContractTests: XCTestCase {
    /// Owned by StripeFinancialConnectionsClient. The scan no longer requires a payments runner.
    private let financialConnectionsMethods: Set<String> = [
        "StripeFinancialConnections.collectBankAccount",
        "StripeFinancialConnections.collectBankAccountToken",
        "StripeFinancialConnections.collectFinancialConnectionsAccounts",
        "StripeFinancialConnections.verifyMicrodeposits",
    ]

    func test_fixturesMatchTheIOSMappers() throws {
        let fixtures = try BridgeFixture.all()
        XCTAssertFalse(fixtures.isEmpty, "No bridge contract fixtures found in \(BridgeFixture.directory.path)")
        var checked = 0
        for fixture in fixtures where fixture.platforms.contains("ios") {
            if financialConnectionsMethods.contains(fixture.method) { continue }
            guard let runner = BridgeRunners.forMethod[fixture.method] else {
                XCTFail("No iOS runner for \(fixture.method) (\(fixture.name))")
                continue
            }
            do {
                let failures = BridgeAssert.failures(fixture, try runner(fixture))
                if !failures.isEmpty {
                    XCTFail("\(fixture.name):\n  " + failures.joined(separator: "\n  "))
                }
            } catch {
                XCTFail("\(fixture.name): runner threw \(error)")
            }
            checked += 1
        }
        print("Bridge contract fixtures checked on iOS: \(checked)")
    }
}
