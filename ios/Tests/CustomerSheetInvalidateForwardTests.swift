import Foundation
@testable import stripe_react_native
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class CustomerSheetInvalidateForwardTests: XCTestCase {
    override func tearDown() async throws {
        try await super.tearDown()
        StripeReactNativePayments.StripeSdkImpl.shared.invalidateCustomerSessionRequests()
    }

    func test_rootInvalidateCustomerSessionRequestsClearsPaymentsRegistry() async {
        let payments = StripeReactNativePayments.StripeSdkImpl.shared
        let registry = CustomerSessionRequestRegistry()
        payments.customerSessionRequests = registry

        stripe_react_native.StripeSdkImpl.shared.invalidateCustomerSessionRequests()

        let cleared = expectation(description: "payments customer session requests cleared")
        DispatchQueue.main.async {
            XCTAssertNil(payments.customerSessionRequests)
            cleared.fulfill()
        }
        await fulfillment(of: [cleared], timeout: 2)
    }
}
