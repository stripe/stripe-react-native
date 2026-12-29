import XCTest

final class BridgeFixtureFamilyTests: XCTestCase {
    func test_familyFilterLimitsFixturesAndAnEmptyValueLoadsEveryFixture() throws {
        unsetenv("BRIDGE_FIXTURE_FAMILIES")
        defer { unsetenv("BRIDGE_FIXTURE_FAMILIES") }
        let all = try BridgeFixture.all()
        XCTAssertFalse(all.isEmpty)
        let families = Set(all.compactMap { $0.name.split(separator: "/").first.map(String.init) })
        let only = families.contains("core") ? "core" : (families.sorted().first ?? "core")

        setenv("BRIDGE_FIXTURE_FAMILIES", only, 1)
        let filtered = try BridgeFixture.all()
        XCTAssertFalse(filtered.isEmpty)
        XCTAssertTrue(filtered.allSatisfy { $0.name.hasPrefix("\(only)/") })
        XCTAssertEqual(filtered.map(\.name), all.filter { $0.name.hasPrefix("\(only)/") }.map(\.name))
        XCTAssertFalse(filtered.contains { !$0.name.hasPrefix("\(only)/") })
        XCTAssertTrue(all.contains { !$0.name.hasPrefix("\(only)/") })

        setenv("BRIDGE_FIXTURE_FAMILIES", "not-a-family", 1)
        XCTAssertTrue(try BridgeFixture.all().isEmpty)

        setenv("BRIDGE_FIXTURE_FAMILIES", "", 1)
        let emptied = try BridgeFixture.all()
        XCTAssertEqual(emptied.map(\.name), all.map(\.name))
    }
}
