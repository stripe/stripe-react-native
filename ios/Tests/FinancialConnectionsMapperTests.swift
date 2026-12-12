@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripeCore
import StripeFinancialConnections
@testable import StripeReactNativePayments
import XCTest

final class FinancialConnectionsMapperTests: XCTestCase {
    func test_financialConnectionsEventToMap_preservesSessionIdWithoutMetadata() {
        let eventNames: [FinancialConnectionsEvent.Name] = [.open, .cancel, .flowLaunchedInBrowser]

        for name in eventNames {
            let event = FinancialConnectionsEvent(
                name: name,
                financialConnectionsSessionId: "fcsess_test"
            )

            let result = Mappers.financialConnectionsEventToMap(event)

            let expected: [String: Any] = [
                "name": name.rawValue,
                "financialConnectionsSessionId": "fcsess_test",
                "metadata": [String: Any](),
            ]
            XCTAssertEqual(result as NSDictionary, expected as NSDictionary)
        }
    }

    func test_financialConnectionsEventToMap_preservesSessionIdAndErrorMetadata() {
        let event = FinancialConnectionsEvent(
            name: .error,
            financialConnectionsSessionId: "fcsess_test",
            metadata: FinancialConnectionsEvent.Metadata(errorCode: .noEligibleAccounts)
        )

        let result = Mappers.financialConnectionsEventToMap(event)

        let expected: [String: Any] = [
            "name": "error",
            "financialConnectionsSessionId": "fcsess_test",
            "metadata": ["errorCode": "no_eligible_accounts"],
        ]
        XCTAssertEqual(result as NSDictionary, expected as NSDictionary)
    }

    func test_financialConnectionsEventToMap_preservesManualEntryAndInstitutionName() {
        let event = FinancialConnectionsEvent(
            name: .success,
            financialConnectionsSessionId: "fcsess_test",
            metadata: FinancialConnectionsEvent.Metadata(
                institutionName: "Test Bank",
                manualEntry: true
            )
        )

        let result = Mappers.financialConnectionsEventToMap(event)

        let expected: [String: Any] = [
            "name": "success",
            "financialConnectionsSessionId": "fcsess_test",
            "metadata": [
                "manualEntry": true,
                "institutionName": "Test Bank",
            ],
        ]
        XCTAssertEqual(result as NSDictionary, expected as NSDictionary)
    }

    func test_mapToPreCollectedConsent_mapsValues() throws {
        let result = try FinancialConnections.mapToPreCollectedConsent([
            "preCollectedConsent": [
                "consent": "fccons_test",
                "collectedAt": 1_725_000_123,
            ],
        ])

        XCTAssertEqual(result?.consent, "fccons_test")
        XCTAssertEqual(result?.collectedAt, 1_725_000_123)
    }

    func test_mapToPreCollectedConsent_returnsNilWhenAbsent() throws {
        XCTAssertNil(try FinancialConnections.mapToPreCollectedConsent([:]))
    }

    func test_mapToPreCollectedConsent_throwsWhenConsentMissing() {
        XCTAssertThrowsError(
            try FinancialConnections.mapToPreCollectedConsent([
                "preCollectedConsent": ["collectedAt": 1_725_000_123],
            ])
        )
    }

    func test_mapToPreCollectedConsent_throwsWhenCollectedAtIsNotNumeric() {
        XCTAssertThrowsError(
            try FinancialConnections.mapToPreCollectedConsent([
                "preCollectedConsent": [
                    "consent": "fccons_test",
                    "collectedAt": "not-a-number",
                ],
            ])
        )
    }

    func test_mapToFinancialConnectionsReturnURL_validScheme() {
        XCTAssertEqual(
            Mappers.mapToFinancialConnectionsReturnURL(urlScheme: "myapp"),
            "myapp://financial_connections_redirect"
        )
        XCTAssertEqual(
            Mappers.mapToFinancialConnectionsReturnURL(urlScheme: "com.example.app"),
            "com.example.app://financial_connections_redirect"
        )
    }

    func test_mapToFinancialConnectionsReturnURL_emptyScheme() {
        XCTAssertEqual(
            Mappers.mapToFinancialConnectionsReturnURL(urlScheme: ""),
            "://financial_connections_redirect"
        )
    }
}
