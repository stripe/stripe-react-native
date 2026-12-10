import XCTest

final class PlatformFloorPodspecTests: XCTestCase {
  func testPodspecRejectsDisabledNewArchitecture() throws {
    let result = try String(contentsOf: podspecResultURL(), encoding: .utf8)
    let statusLine = result.split(separator: "\n", omittingEmptySubsequences: false).first.map(String.init) ?? ""
    XCTAssertTrue(statusLine.hasPrefix("status="), result)
    let status = Int(statusLine.dropFirst("status=".count))
    XCTAssertNotEqual(status, 0, result)
    XCTAssertTrue(
      result.contains(
        "stripe-react-native requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile."
      ),
      result
    )
  }

  /// The ReactTestAppTests host build phase writes this file. The simulator
  /// process cannot spawn the macOS Ruby that loads the podspec.
  private func podspecResultURL() throws -> URL {
    var url = URL(fileURLWithPath: #filePath)
    let fileManager = FileManager.default
    while url.path != "/" {
      url.deleteLastPathComponent()
      if fileManager.fileExists(atPath: url.appendingPathComponent("stripe-react-native.podspec").path) {
        return url.appendingPathComponent("ios/build/platform-floor-podspec.txt")
      }
    }
    struct MissingRepoRoot: Error {}
    throw MissingRepoRoot()
  }
}
