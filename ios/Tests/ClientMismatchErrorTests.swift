@testable import stripe_react_native
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class ClientMismatchErrorTests: XCTestCase {
    private lazy var envelope: NSDictionary = {
        let url = BridgeFixture.directory
            .deletingLastPathComponent()
            .appendingPathComponent("envelopes/client-mismatch-error.json")
        let data = try! Data(contentsOf: url)
        return try! JSONSerialization.jsonObject(with: data) as! NSDictionary
    }()

    func test_createClientMismatchError_matchesSharedMismatchEnvelope() throws {
        let expected = try XCTUnwrap(envelope.value(forKeyPath: "mismatch.error") as? NSDictionary)
        let message = try XCTUnwrap(expected["message"] as? String)
        let result = Errors.createClientMismatchError(
            ProcessClientGuard.ClientMismatch(notInitialized: false, message: message)
        )
        assertEnvelope(result, matches: expected)
    }

    func test_createClientMismatchError_matchesSharedNotInitializedEnvelope() throws {
        let expected = try XCTUnwrap(envelope.value(forKeyPath: "notInitialized.error") as? NSDictionary)
        let message = try XCTUnwrap(expected["message"] as? String)
        let result = Errors.createClientMismatchError(
            ProcessClientGuard.ClientMismatch(notInitialized: true, message: message)
        )
        assertEnvelope(result, matches: expected)
    }

    private func assertEnvelope(_ result: NSDictionary, matches expected: NSDictionary) {
        let details = result["error"] as? NSDictionary
        XCTAssertNotNil(details)
        XCTAssertEqual(details?["code"] as? String, expected["code"] as? String)
        XCTAssertEqual(details?["message"] as? String, expected["message"] as? String)
        XCTAssertEqual(details?["localizedMessage"] as? String, expected["localizedMessage"] as? String)
        XCTAssertTrue(details?["declineCode"] is NSNull)
        XCTAssertTrue(details?["type"] is NSNull)
        if expected["stripeErrorCode"] is NSNull {
            XCTAssertTrue(details?["stripeErrorCode"] is NSNull)
        } else {
            XCTAssertEqual(details?["stripeErrorCode"] as? String, expected["stripeErrorCode"] as? String)
        }
    }
}
