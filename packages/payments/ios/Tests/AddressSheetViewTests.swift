@testable import stripe_react_native
import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class AddressSheetViewTests: XCTestCase {
    private let processKey = "pk_test_addresssheet_process"
    private let callKey = "pk_test_addresssheet_call"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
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
        XCTAssertTrue(view.addressSheetHasUsableClient())
    }

    func test_clientPropWithoutAProcessClient_usesThatClientAndNotShared() throws {
        StripeClientHolder.installProcess(nil)
        STPAPIClient.shared.publishableKey = nil
        let view = AddressSheetView(frame: .zero)
        view.client = [
            "publishableKey": callKey,
            "stripeAccountId": "acct_addresssheet",
        ]

        XCTAssertTrue(view.addressSheetHasUsableClient())
        let apiClient = try view.addressSheetConfiguration().apiClient
        XCTAssertFalse(apiClient === STPAPIClient.shared)
        XCTAssertEqual(apiClient.publishableKey, callKey)
        XCTAssertEqual(apiClient.stripeAccount, "acct_addresssheet")
    }

    func test_emptyPublishableKeyFallsBackToTheProcessClient() throws {
        let view = AddressSheetView(frame: .zero)
        view.client = ["publishableKey": ""]

        XCTAssertTrue(view.addressSheetHasUsableClient())
        let apiClient = try view.addressSheetConfiguration().apiClient
        XCTAssertTrue(apiClient === STPAPIClient.shared)
        XCTAssertEqual(apiClient.publishableKey, processKey)

        StripeClientHolder.installProcess(.init(publishableKey: "", stripeAccountId: nil))
        XCTAssertFalse(view.addressSheetHasUsableClient())
    }

    func test_realPublishableKeyIsUsableWhenTheProcessKeyIsEmpty() throws {
        StripeClientHolder.installProcess(.init(publishableKey: "", stripeAccountId: nil))
        let view = AddressSheetView(frame: .zero)
        view.client = [
            "publishableKey": callKey,
            "stripeAccountId": "acct_addresssheet",
        ]

        XCTAssertTrue(view.addressSheetHasUsableClient())
        let apiClient = try view.addressSheetConfiguration().apiClient
        XCTAssertFalse(apiClient === STPAPIClient.shared)
        XCTAssertEqual(apiClient.publishableKey, callKey)
        XCTAssertEqual(apiClient.stripeAccount, "acct_addresssheet")
    }

    func test_missingPropAndProcessClient_reportsNotInitialized() {
        StripeClientHolder.installProcess(nil)
        STPAPIClient.shared.publishableKey = nil
        let view = AddressSheetView(frame: .zero)
        var message: String?
        view.onErrorAction = { event in
            message = ((event?["error"] as? NSDictionary)?["message"] as? String)
        }
        view.visible = true
        view.didSetProps()

        XCTAssertFalse(view.addressSheetHasUsableClient())
        XCTAssertEqual(
            message,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }
}
