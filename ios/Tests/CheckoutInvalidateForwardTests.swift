import Foundation
@testable import stripe_react_native
@_spi(ReactNativeSDK) import StripeCore
@testable @_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class CheckoutInvalidateForwardTests: XCTestCase {
    override func tearDown() async throws {
        try await super.tearDown()
        StripeReactNativePayments.StripeSdkImpl.shared.invalidateCheckoutControllers()
    }

    func test_rootInvalidateCheckoutControllersDestroysPaymentsController() async throws {
        let payments = StripeReactNativePayments.StripeSdkImpl.shared
        payments.invalidateCheckoutControllers()
        let instance = NativeCheckoutControllerInstance(checkout: try await makeCheckout(), emitEvent: { _ in })
        let controllerId = "root-invalidation"
        payments.checkoutControllers[controllerId] = instance

        var destroyed = false
        let observation = instance.observeDestruction { destroyed = true }
        stripe_react_native.StripeSdkImpl.shared.invalidateCheckoutControllers()

        XCTAssertNil(payments.checkoutControllers[controllerId])
        XCTAssertTrue(payments.checkoutControllers.isEmpty)
        XCTAssertTrue(destroyed)
        observation.cancel()
    }

    private func makeCheckout() async throws -> CheckoutElementsController {
        let sessionConfiguration = URLSessionConfiguration.ephemeral
        sessionConfiguration.protocolClasses = [CheckoutInvalidateFixtureURLProtocol.self]
        let apiClient = STPAPIClient(publishableKey: "pk_test_123")
        apiClient.apiURL = URL(string: "https://checkout.test")!
        apiClient.urlSession = URLSession(configuration: sessionConfiguration)
        var configuration = CheckoutElementsController.Configuration(
            clientSecret: "cs_test_secret_123",
            returnURL: "https://example.com/checkout"
        )
        configuration.apiClient = apiClient
        configuration.paymentElement = .init()
        return try await CheckoutElementsController(configuration: configuration)
    }
}

private final class CheckoutInvalidateFixtureURLProtocol: URLProtocol {
    override static func canInit(with request: URLRequest) -> Bool {
        request.url?.host == "checkout.test"
    }

    override static func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        do {
            let data = try JSONSerialization.data(withJSONObject: CheckoutTestFixtures.response())
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}
