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

extension BridgeRunners {
    /// The fixture records the params handed to StripeIssuing, including the call client.
    static let issuingRunners: [String: Runner] = [
        "StripeIssuing.canAddCardToWallet": { fixture in
            let params = try require(fixture.dictionary("params"), "params")
            let resolution = Resolution()
            StripeIssuingClient.shared.canAddCardToWallet(
                params: params,
                resolver: resolution.resolve,
                rejecter: resolution.reject
            )
            return BridgeObservation(roots: [
                "params": params,
                "result": resolution.result,
            ])
        },
        "component:StripeIssuingAddToWalletButton": addToWallet,
    ]

    /// Builds the pass request the button would present, then reports the name failure or the
    /// customer cancel PassKit sends when the sheet closes.
    private static func addToWallet(_ fixture: BridgeFixture) throws -> BridgeObservation {
        let view = StripeIssuingAddToWalletButtonView(frame: .zero)
        view.cardDetails = fixture.dictionary("cardDetails")
        view.client = fixture.dictionary("client")
        view.ephemeralKey = fixture.dictionary("ephemeralKey")
        view.token = fixture.dictionary("token")
        var key: [AnyHashable: Any]?
        view.createIssuingCardKey(withAPIVersion: "2020-08-27") { json, _ in key = json }
        let (message, configuration) = view.makeProvisioningRequest()
        var completed: [AnyHashable: Any]?
        view.onCompleteAction = { completed = $0 }
        if let message = message {
            view.finish(status: "failed", message: message)
        } else {
            let canceled = NSError(
                domain: PKPassKitErrorDomain,
                code: PKAddPaymentPassError.userCancelled.rawValue
            )
            view.finishAdding(error: canceled)
        }
        let passRequest: NSDictionary = [
            "cardholderName": configuration?.cardholderName ?? NSNull(),
            "localizedDescription": configuration?.localizedDescription ?? NSNull(),
            "primaryAccountSuffix": configuration?.primaryAccountSuffix ?? NSNull(),
            "paymentNetwork": configuration?.paymentNetwork?.rawValue ?? NSNull(),
            "primaryAccountIdentifier": configuration?.primaryAccountIdentifier ?? NSNull(),
        ]
        return BridgeObservation(
            roots: [
                "ephemeralKey": key as NSDictionary?,
                "passRequest": passRequest,
                "events": ["onCompleteAction": completed as Any] as NSDictionary,
            ],
            aliases: [
                "passRequest.name": "passRequest.cardholderName",
                "passRequest.description": "passRequest.localizedDescription",
                "passRequest.lastFour": "passRequest.primaryAccountSuffix",
                "passRequest.brand": "passRequest.paymentNetwork",
            ]
        )
    }
}

private func makeClientPass(_ identifier: String) -> IssuingPassRecord {
    IssuingPassRecord(
        primaryAccountIdentifier: identifier,
        passActivationState: .activated,
        isRemotePass: false
    )
}
