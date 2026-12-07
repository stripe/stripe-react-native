import StripeReactNativeCore
import XCTest

final class CoreConstantsTests: XCTestCase {
    func test_getConstants_exposesApiVersionsAndSystemInfo() {
        let constants = StripeSdkModule.shared.getConstants()
        let api = constants["API_VERSIONS"] as? [AnyHashable: Any]
        let system = constants["SYSTEM_INFO"] as? [AnyHashable: Any]
        XCTAssertNotNil(api?["CORE"] as? String)
        XCTAssertNotNil(api?["ISSUING"] as? String)
        XCTAssertNotNil(system?["sdkVersion"] as? String)
        XCTAssertEqual(system?["isNewArchitecture"] as? Bool, true)
        XCTAssertNotNil(system?["reactNativeVersion"] as? String)
    }

    func test_handleURLCallback_resolvesBool() {
        let expectation = expectation(description: "handleURLCallback")
        var handled: Bool?
        StripeSdkModule.shared.handleURLCallback(
            url: "not-a-url",
            resolver: { value in
                handled = value as? Bool
                expectation.fulfill()
            },
            rejecter: { _, _, _ in
                XCTFail("unexpected reject")
                expectation.fulfill()
            }
        )
        wait(for: [expectation], timeout: 2)
        XCTAssertEqual(handled, false)
    }
}
