import StripeCore
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class AddressSheetViewTests: XCTestCase {
    private var savedProcess: StripeClientHolder.Process?
    private var savedSharedKey: String?
    private var savedSharedAccount: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedSharedKey = STPAPIClient.shared.publishableKey
        savedSharedAccount = STPAPIClient.shared.stripeAccount
    }

    override func tearDown() {
        if let savedProcess {
            _ = StripeClientHolder.installProcess(
                savedProcess,
                urlScheme: nil,
                merchantIdentifier: nil
            )
        } else {
            StripeClientHolder.clear()
        }
        STPAPIClient.shared.publishableKey = savedSharedKey
        STPAPIClient.shared.stripeAccount = savedSharedAccount
        super.tearDown()
    }

    func test_missingProcessClientAfterClear_reportsNotInitialized() {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_addresssheet_process", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_test_addresssheet_process")
        StripeClientHolder.clear()
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_test_addresssheet_process")

        let view = AddressSheetView(frame: .zero)
        var message: String?
        view.onErrorAction = { event in
            message = ((event?["error"] as? NSDictionary)?["message"] as? String)
        }
        view.visible = true
        view.didSetProps()

        XCTAssertEqual(
            message,
            "No publishable key set. Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }
}
