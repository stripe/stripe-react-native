import XCTest

final class BridgeRunnersResolutionTests: XCTestCase {
    func test_lateResolutionCallbacksAreIgnoredAfterTheResolutionIsReleased() {
        var strong: BridgeRunners.Resolution? = BridgeRunners.Resolution()
        weak let resolution = strong
        let resolve = strong!.resolve
        let reject = strong!.reject
        strong = nil

        resolve("late")
        reject("code", "message", nil)

        XCTAssertNil(resolution)
    }

    func test_rejectRecordsTheFailureWhileTheResolutionIsAlive() {
        let resolution = BridgeRunners.Resolution()
        resolution.reject("Failed", "nope", nil)
        XCTAssertTrue(resolution.called)
        let payload = resolution.value as? NSDictionary
        let rejected = payload?["rejected"] as? NSDictionary
        XCTAssertEqual(rejected?["code"] as? String, "Failed")
        XCTAssertEqual(rejected?["message"] as? String, "nope")
    }
}
