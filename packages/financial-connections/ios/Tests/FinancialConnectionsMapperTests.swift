@_spi(ReactNativeSDK) import StripeCore
import StripeFinancialConnections
import StripeReactNativeCore
@testable import StripeReactNativeFinancialConnections
import XCTest

final class FinancialConnectionsMapperTests: XCTestCase {
    func test_financialConnectionsEventToMap_preservesSessionIdWithoutMetadata() {
        let eventNames: [FinancialConnectionsEvent.Name] = [.open, .cancel, .flowLaunchedInBrowser]

        for name in eventNames {
            let event = FinancialConnectionsEvent(
                name: name,
                financialConnectionsSessionId: "fcsess_test"
            )

            let result = mapEvent(event)

            let expected: [String: Any] = [
                "name": name.rawValue,
                "financialConnectionsSessionId": "fcsess_test",
                "metadata": [String: Any](),
            ]
            XCTAssertEqual(result, expected as NSDictionary)
        }
    }

    func test_financialConnectionsEventToMap_preservesSessionIdAndErrorMetadata() {
        let event = FinancialConnectionsEvent(
            name: .error,
            financialConnectionsSessionId: "fcsess_test",
            metadata: FinancialConnectionsEvent.Metadata(errorCode: .noEligibleAccounts)
        )

        let result = mapEvent(event)

        let expected: [String: Any] = [
            "name": "error",
            "financialConnectionsSessionId": "fcsess_test",
            "metadata": ["errorCode": "no_eligible_accounts"],
        ]
        XCTAssertEqual(result, expected as NSDictionary)
    }

    func test_mapToPreCollectedConsent_mapsValues() throws {
        let result = try readConsent([
            "preCollectedConsent": [
                "consent": "fccons_test",
                "collectedAt": NSNumber(value: 1_725_000_123),
            ],
        ])

        XCTAssertEqual(result?.consent, "fccons_test")
        XCTAssertEqual(result?.collectedAt, 1_725_000_123)
    }

    func test_mapToPreCollectedConsent_returnsNilWhenAbsent() throws {
        XCTAssertNil(try readConsent([:]))
    }

    func test_mapToPreCollectedConsent_throwsWhenConsentMissing() {
        XCTAssertThrowsError(
            try readConsent([
                "preCollectedConsent": ["collectedAt": NSNumber(value: 1_725_000_123)],
            ])
        )
    }

    func test_mapToPreCollectedConsent_throwsWhenCollectedAtIsNotNumeric() {
        XCTAssertThrowsError(
            try readConsent([
                "preCollectedConsent": [
                    "consent": "fccons_test",
                    "collectedAt": "not-a-number",
                ],
            ])
        )
    }

    func test_mapToFinancialConnectionsReturnURL_validScheme() {
        XCTAssertEqual(
            financialConnectionsReturnURL(["urlScheme": "myapp"]),
            "myapp://financial_connections_redirect"
        )
        XCTAssertEqual(
            financialConnectionsReturnURL(["urlScheme": "com.example.app"]),
            "com.example.app://financial_connections_redirect"
        )
    }

    func test_mapToFinancialConnectionsReturnURL_emptyScheme() {
        let saved = StripeClientHolder.urlScheme
        StripeClientHolder.setUrlScheme(nil)
        defer { StripeClientHolder.setUrlScheme(saved) }

        XCTAssertNil(financialConnectionsReturnURL(["urlScheme": ""]))
        XCTAssertNil(financialConnectionsReturnURL(nil))
    }
}
