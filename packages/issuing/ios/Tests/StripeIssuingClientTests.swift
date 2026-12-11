import PassKit
import React
import StripeCore
@testable import StripeReactNativeIssuing
import XCTest

final class StripeIssuingClientTests: XCTestCase {
    func testIssuingApiVersionMatchesTheStripeClient() {
        XCTAssertEqual(StripeIssuingClient.issuingApiVersion(), STPAPIClient.apiVersion)
    }

    func testUnsupportedDeviceSkipsThePassLibrary() {
        let result = resolve(
            params: [
                "testEnv": false,
                "hasPairedAppleWatch": true,
                "primaryAccountIdentifier": "V-123",
            ],
            current: [makeClientPass("V-123")],
            remote: [makeClientPass("V-123")]
        )
        XCTAssertEqual(result.currentReads, 0)
        XCTAssertEqual(result.remoteReads, 0)
        XCTAssertEqual(result.body["canAddCard"] as? Bool, false)
        let details = result.body["details"] as? [String: Any]
        XCTAssertEqual(details?["status"] as? String, "UNSUPPORTED_DEVICE")
    }

    func testTestEnvResolvesPassLocationsFromTheInjectedSources() {
        let ready = resolve(
            params: [
                "testEnv": true,
                "hasPairedAppleWatch": false,
                "primaryAccountIdentifier": "V-123",
            ]
        )
        XCTAssertEqual(ready.currentReads, 1)
        XCTAssertEqual(ready.remoteReads, 0)
        XCTAssertEqual(ready.body["canAddCard"] as? Bool, true)
        XCTAssertEqual((ready.body["details"] as? [String: Any])?.isEmpty, true)

        let already = resolve(
            params: [
                "testEnv": true,
                "hasPairedAppleWatch": false,
                "primaryAccountIdentifier": "V-123",
            ],
            current: [makeClientPass("V-123")]
        )
        XCTAssertEqual(already.remoteReads, 0)
        XCTAssertEqual(already.body["canAddCard"] as? Bool, false)
        XCTAssertEqual(
            (already.body["details"] as? [String: Any])?["status"] as? String,
            "CARD_ALREADY_EXISTS"
        )

        let onPhone = resolve(
            params: [
                "testEnv": true,
                "hasPairedAppleWatch": true,
                "primaryAccountIdentifier": "V-123",
            ],
            current: [makeClientPass("V-123")]
        )
        XCTAssertEqual(onPhone.currentReads, 1)
        XCTAssertEqual(onPhone.remoteReads, 1)
        XCTAssertEqual(onPhone.body["canAddCard"] as? Bool, true)
        XCTAssertEqual(
            (onPhone.body["details"] as? [String: Any])?["status"] as? String,
            "CARD_EXISTS_ON_CURRENT_DEVICE"
        )

        let onWatch = resolve(
            params: [
                "testEnv": true,
                "hasPairedAppleWatch": true,
                "primaryAccountIdentifier": "V-123",
            ],
            remote: [makeClientPass("V-123")]
        )
        XCTAssertEqual(onWatch.body["canAddCard"] as? Bool, true)
        XCTAssertEqual(
            (onWatch.body["details"] as? [String: Any])?["status"] as? String,
            "CARD_EXISTS_ON_PAIRED_DEVICE"
        )

        let both = resolve(
            params: [
                "testEnv": true,
                "hasPairedAppleWatch": true,
                "primaryAccountIdentifier": "V-123",
            ],
            current: [makeClientPass("V-123")],
            remote: [makeClientPass("V-123")]
        )
        XCTAssertEqual(both.body["canAddCard"] as? Bool, false)
        XCTAssertEqual(
            (both.body["details"] as? [String: Any])?["status"] as? String,
            "CARD_ALREADY_EXISTS"
        )
    }

    private func resolve(
        params: [String: Any],
        current: [IssuingPassRecord] = [],
        remote: [IssuingPassRecord] = []
    ) -> (body: [String: Any], currentReads: Int, remoteReads: Int) {
        var currentReads = 0
        var remoteReads = 0
        var body: [String: Any]?
        var rejected = false
        StripeIssuingClient.shared.canAddCardToWallet(
            params: params as NSDictionary,
            resolver: { value in
                body = value as? [String: Any]
            },
            rejecter: { _, _, _ in
                rejected = true
            },
            currentPasses: {
                currentReads += 1
                return current
            },
            remotePasses: {
                remoteReads += 1
                return remote
            }
        )
        XCTAssertFalse(rejected)
        return (body ?? [:], currentReads, remoteReads)
    }
}

private func makeClientPass(_ identifier: String) -> IssuingPassRecord {
    IssuingPassRecord(
        primaryAccountIdentifier: identifier,
        passActivationState: .activated,
        isRemotePass: false
    )
}
