import XCTest

final class BridgeFixtureFamilyTests: XCTestCase {
    func test_familyFilterLimitsFixturesAndAnEmptyValueLoadsEveryFixture() throws {
        unsetenv("BRIDGE_FIXTURE_FAMILIES")
        defer { unsetenv("BRIDGE_FIXTURE_FAMILIES") }
        let all = try BridgeFixture.all()
        XCTAssertTrue(all.allSatisfy { $0.name.hasPrefix("core/") })

        setenv("BRIDGE_FIXTURE_FAMILIES", "core", 1)
        let core = try BridgeFixture.all()
        XCTAssertTrue(core.allSatisfy { $0.name.hasPrefix("core/") })
        XCTAssertEqual(core.map(\.name), all.filter { $0.name.hasPrefix("core/") }.map(\.name))
        XCTAssertFalse(core.contains { !$0.name.hasPrefix("core/") })

        setenv("BRIDGE_FIXTURE_FAMILIES", "payment-sheet", 1)
        XCTAssertTrue(try BridgeFixture.all().isEmpty)

        setenv("BRIDGE_FIXTURE_FAMILIES", "", 1)
        let emptied = try BridgeFixture.all()
        XCTAssertEqual(emptied.map(\.name), all.map(\.name))
    }
}
