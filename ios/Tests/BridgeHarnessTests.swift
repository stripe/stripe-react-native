import XCTest

@MainActor
final class BridgeHarnessTests: XCTestCase {
    func test_bridgeAssertReportsPresentEmptyObjectAndListFailures() {
        let presentMissing = BridgeAssert.failures(
            fixture(["value": BridgeAssert.present]),
            BridgeObservation(roots: [:])
        )
        XCTAssertEqual(presentMissing, ["value: expected a value, found <missing>"])

        let presentNull = BridgeAssert.failures(
            fixture(["value": BridgeAssert.present]),
            BridgeObservation(roots: ["value": NSNull()])
        )
        XCTAssertEqual(presentNull, ["value: expected a value, found nil"])

        let presentOk = BridgeAssert.failures(
            fixture(["value": BridgeAssert.present]),
            BridgeObservation(roots: ["value": "pk"])
        )
        XCTAssertTrue(presentOk.isEmpty)

        let emptyObject = BridgeAssert.failures(
            fixture(["obj": [:] as NSDictionary]),
            BridgeObservation(roots: ["obj": ["k": "v"] as NSDictionary])
        )
        XCTAssertEqual(emptyObject, ["obj: expected an empty object, found [\"k\": \"v\"]"])

        let emptyObjectOk = BridgeAssert.failures(
            fixture(["obj": [:] as NSDictionary]),
            BridgeObservation(roots: ["obj": [:] as NSDictionary])
        )
        XCTAssertTrue(emptyObjectOk.isEmpty)

        let notAList = BridgeAssert.failures(
            fixture(["items": ["a"] as NSArray]),
            BridgeObservation(roots: ["items": "a"])
        )
        XCTAssertEqual(notAList, ["items: expected a list, found \"a\""])

        let wrongCount = BridgeAssert.failures(
            fixture(["items": ["a", "b"] as NSArray]),
            BridgeObservation(roots: ["items": ["a"] as NSArray])
        )
        XCTAssertEqual(wrongCount, ["items: expected 2 items, found 1: [\"a\"]"])

        let listOk = BridgeAssert.failures(
            fixture(["items": ["a"] as NSArray]),
            BridgeObservation(roots: ["items": ["a"] as NSArray])
        )
        XCTAssertTrue(listOk.isEmpty)
    }

    func test_emptyOrMissingFixtureDirectoryLoadsNoFixtures() throws {
        let empty = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: empty, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: empty) }
        XCTAssertTrue(try BridgeFixture.all(in: empty).isEmpty)

        let missing = empty.appendingPathComponent("missing")
        XCTAssertTrue(try BridgeFixture.all(in: missing).isEmpty)
    }

    func test_requireThrowsWhenTheNamedInputIsMissing() {
        XCTAssertThrowsError(try BridgeRunners.require(nil as String?, "params")) { error in
            XCTAssertEqual((error as? BridgeRunners.MissingInput)?.name, "params")
        }
        XCTAssertEqual(try BridgeRunners.require("pk", "params"), "pk")
    }

    private func fixture(_ expected: [String: Any]) -> BridgeFixture {
        BridgeFixture(
            name: "unit",
            method: "StripeSdk.initialise",
            platforms: ["ios"],
            input: [:],
            expected: expected.keys.sorted().map { ($0, expected[$0]!) }
        )
    }
}
