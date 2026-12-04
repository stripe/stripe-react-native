import PassKit
import React
import Stripe
@testable import stripe_react_native
@_spi(STP) @_spi(ReactNativeSDK) import StripeCore
@_spi(STP) import StripePayments
import StripePaymentSheet
import XCTest

/// Covers the per-call client behavior of `presentAddressSheet`/`dismissAddressSheet`: the call's
/// client sets `configuration.apiClient`, falling back to `STPAPIClient.shared` only when no
/// process client is installed, and `dismissAddressSheet` resolves a pending `present` as
/// `Canceled` instead of leaving it hanging.
@MainActor
final class StripeSdkImplAddressSheetTests: XCTestCase {
    private let processKey = "pk_test_addresssheet_process"
    private let callKey = "pk_test_addresssheet_call"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
    }

    override func tearDown() {
        saved.restore()
        super.tearDown()
    }

    func test_presentAddressSheet_withoutAnInstalledClient_resolvesNotInitialized() {
        STPAPIClient.shared.publishableKey = nil
        let sdk = StripeSdkImpl()

        let expectation = expectation(description: "resolved")
        var resolved: Any?
        sdk.presentAddressSheet(
            params: ["sheetTitle": "Address"],
            client: ["publishableKey": callKey],
            resolver: { value in
                resolved = value
                expectation.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [expectation], timeout: 5)

        let error = (resolved as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertTrue((error?["message"] as? String)?.hasPrefix("No publishable key set.") ?? false)
        XCTAssertNil(sdk.addressSheetNavigationController)
    }

    func test_presentAddressSheet_setsApiClientFromTheCallClient() {
        STPAPIClient.shared.publishableKey = processKey
        let sdk = StripeSdkImpl()

        sdk.presentAddressSheet(
            params: ["sheetTitle": "Address"],
            client: ["publishableKey": callKey, "stripeAccountId": "acct_addresssheet"],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        let apiClient = sdk.addressViewController?.configuration.apiClient
        XCTAssertNotNil(apiClient)
        XCTAssertFalse(apiClient === STPAPIClient.shared)
        XCTAssertEqual(apiClient?.publishableKey, callKey)
        XCTAssertEqual(apiClient?.stripeAccount, "acct_addresssheet")
    }

    func test_presentAddressSheet_withoutACallClient_usesTheSharedClient() {
        STPAPIClient.shared.publishableKey = processKey
        let sdk = StripeSdkImpl()

        sdk.presentAddressSheet(
            params: ["sheetTitle": "Address"],
            client: nil,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        XCTAssertTrue(sdk.addressViewController?.configuration.apiClient === STPAPIClient.shared)
    }

    func test_dismissAddressSheet_withNothingPresented_resolvesImmediately() {
        let sdk = StripeSdkImpl()
        let expectation = expectation(description: "resolved")
        sdk.dismissAddressSheet(resolver: { _ in expectation.fulfill() }, rejecter: { _, _, _ in })
        wait(for: [expectation], timeout: 5)
    }

    func test_dismissAddressSheet_whilePresenting_resolvesThePendingPresentAsCanceled() {
        STPAPIClient.shared.publishableKey = processKey
        let sdk = StripeSdkImpl()

        let presentExpectation = expectation(description: "present resolved")
        var presentResult: Any?
        sdk.presentAddressSheet(
            params: ["sheetTitle": "Address"],
            client: nil,
            resolver: { value in
                presentResult = value
                presentExpectation.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.addressSheetNavigationController)

        let dismissExpectation = expectation(description: "dismiss resolved")
        sdk.dismissAddressSheet(resolver: { _ in dismissExpectation.fulfill() }, rejecter: { _, _, _ in })

        wait(for: [presentExpectation, dismissExpectation], timeout: 10)

        let error = (presentResult as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Canceled")
        XCTAssertNil(sdk.addressSheetNavigationController)
    }
}
