@testable import stripe_react_native
import StripePaymentSheet
import XCTest

@MainActor
final class AddressSheetViewTests: XCTestCase {
    private let processKey = "pk_test_addresssheet_process"
    private let callKey = "pk_test_addresssheet_call"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        STPAPIClient.shared.publishableKey = processKey
    }

    override func tearDown() {
        saved.restore()
        super.tearDown()
    }

    func test_addressSheetConfiguration_setsApiClientFromADifferingClient() throws {
        let view = AddressSheetView(frame: .zero)
        view.client = [
            "publishableKey": callKey,
            "stripeAccountId": "acct_addresssheet",
        ]

        let apiClient = try view.addressSheetConfiguration().apiClient

        XCTAssertFalse(apiClient === STPAPIClient.shared)
        XCTAssertEqual(apiClient.publishableKey, callKey)
        XCTAssertEqual(apiClient.stripeAccount, "acct_addresssheet")
    }

    func test_addressSheetConfiguration_nilClientLeavesTheSharedClient() throws {
        let view = AddressSheetView(frame: .zero)
        view.client = nil

        let apiClient = try view.addressSheetConfiguration().apiClient

        XCTAssertTrue(apiClient === STPAPIClient.shared)
    }
}
