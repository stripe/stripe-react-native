import Foundation
@testable import stripe_react_native
import StripeCore
import StripeIssuing
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class AddToWalletButtonViewTests: XCTestCase {
    private let processKey = "pk_test_atw_process"
    private let callKey = "pk_test_atw_call"

    private func withProcessClientInstalled(_ body: () -> Void) {
        let savedProcess = StripeClientHolder.process
        let savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
        defer {
            StripeClientHolder.installProcess(savedProcess)
            StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
        }
        body()
    }

    func test_differingClient_setsPushProvisioningApiClient() {
        withProcessClientInstalled {
            let view = AddToWalletButtonView(frame: .zero)
            let client: NSDictionary = ["publishableKey": callKey]
            view.client = client

            let context = view.buildPushProvisioningContext()

            XCTAssertTrue(context.apiClient === CallAPIClients.client(for: client))
            XCTAssertEqual(context.apiClient.publishableKey, callKey)
            XCTAssertFalse(context.apiClient === STPAPIClient.shared)
        }
    }

    func test_equalClient_usesItsOwnPushProvisioningApiClient() {
        withProcessClientInstalled {
            let view = AddToWalletButtonView(frame: .zero)
            let client: NSDictionary = ["publishableKey": processKey]
            view.client = client

            let context = view.buildPushProvisioningContext()

            XCTAssertTrue(context.apiClient === CallAPIClients.client(for: client))
            XCTAssertFalse(context.apiClient === STPAPIClient.shared)
            XCTAssertEqual(context.apiClient.publishableKey, processKey)
        }
    }

    func test_absentClient_keepsSharedPushProvisioningApiClient() {
        withProcessClientInstalled {
            let view = AddToWalletButtonView(frame: .zero)
            view.client = nil

            let context = view.buildPushProvisioningContext()

            XCTAssertTrue(context.apiClient === STPAPIClient.shared)
        }
    }
}
