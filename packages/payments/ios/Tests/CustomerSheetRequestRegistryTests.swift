import Foundation
@testable import StripeReactNativePayments
import XCTest

@MainActor
final class CustomerSheetRequestRegistryTests: XCTestCase {
    func test_customerSheetOverlappingResponsesCompleteInEitherOrder() async throws {
        for order in [[0, 1], [1, 0]] {
            let sdk = StripeSdkImpl()
            let first = await startRequest(sdk)
            let second = await startRequest(sdk)
            let requests = [first, second]
            XCTAssertNotEqual(first.id, second.id)

            for index in order {
                let request = requests[index]
                XCTAssertNil(bridgeError(sdk, response: success(request.id, secret: "secret_\(index)")))
                await fulfillment(of: [request.completed], timeout: 2)
                XCTAssertEqual(request.result, "secret_\(index)")
            }
            for request in requests {
                XCTAssertFalse(sdk.customerSheetRequests.resolve(request.id, success(request.id, secret: "duplicate")))
            }
        }
    }

    func test_customerSheetDuplicateUnknownAndMissingIDsDoNotConsumeAnotherRequest() async throws {
        let sdk = StripeSdkImpl()
        let first = await startRequest(sdk)
        let second = await startRequest(sdk)
        XCTAssertNil(bridgeError(sdk, response: success(second.id, secret: "B")))
        await fulfillment(of: [second.completed], timeout: 2)
        XCTAssertEqual(second.result, "B")

        for response in [success(second.id, secret: "duplicate"), success("unknown", secret: "unknown"), [:]] {
            XCTAssertEqual(bridgeError(sdk, response: response)?["code"] as? String, "Failed")
            XCTAssertNil(first.result)
        }
        XCTAssertNil(bridgeError(sdk, response: success(first.id, secret: "A")))
        await fulfillment(of: [first.completed], timeout: 2)
        XCTAssertEqual(first.result, "A")
    }

    func test_appErrorsFailOnlyTheMatchingRequest() async throws {
        let sdk = StripeSdkImpl()
        let first = await startRequest(sdk)
        let second = await startRequest(sdk)
        XCTAssertNil(bridgeError(sdk, response: ["requestId": first.id, "error": "Adapter failed"]))
        await fulfillment(of: [first.completed], timeout: 2)
        XCTAssertEqual(first.failureMessage, "Adapter failed")
        XCTAssertNil(second.result)
        XCTAssertNil(bridgeError(sdk, response: success(second.id, secret: "B")))
        await fulfillment(of: [second.completed], timeout: 2)
        XCTAssertEqual(second.result, "B")
    }

    func test_replacementAndInvalidateFailOpenRequests() async throws {
        for reinitialize in [true, false] {
            let sdk = StripeSdkImpl()
            let first = await startRequest(sdk)
            let second = await startRequest(sdk)
            let retired = sdk.customerSheetRequests
            if reinitialize {
                sdk.initCustomerSheet(
                    params: [
                        "customerId": "cus_test",
                        "customerEphemeralKeySecret": "ek_test",
                    ],
                    customerAdapterOverrides: [:],
                    client: nil,
                    resolver: { _ in },
                    rejecter: { _, _, _ in }
                )
            } else {
                sdk.invalidateCustomerSessionRequests()
                let cleared = expectation(description: "invalidate finished")
                DispatchQueue.main.async { cleared.fulfill() }
                await fulfillment(of: [cleared], timeout: 2)
            }
            await fulfillment(of: [first.completed, second.completed], timeout: 2)
            XCTAssertNotNil(first.failureMessage)
            XCTAssertNotNil(second.failureMessage)
            XCTAssertThrowsError(try retired.begin("after-close"))
            if !reinitialize {
                sdk.initCustomerSheet(
                    params: [
                        "customerId": "cus_test",
                        "customerEphemeralKeySecret": "ek_test",
                    ],
                    customerAdapterOverrides: [:],
                    client: nil,
                    resolver: { _ in },
                    rejecter: { _, _, _ in }
                )
            }

            let current = await startRequest(sdk)
            for request in [first, second] {
                XCTAssertEqual(bridgeError(sdk, response: success(request.id, secret: "stale"))?["code"] as? String, "Failed")
            }
            XCTAssertNil(bridgeError(sdk, response: success(current.id, secret: "new")))
            await fulfillment(of: [current.completed], timeout: 2)
            XCTAssertEqual(current.result, "new")
        }
    }

    func test_failedInitKeepsOpenRequests() async throws {
        let sdk = StripeSdkImpl()
        sdk.initCustomerSheet(
            params: [
                "customerId": "cus_test",
                "customerEphemeralKeySecret": "ek_test",
            ],
            customerAdapterOverrides: [:],
            client: nil,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        let first = await startRequest(sdk)
        var initError: NSDictionary?
        sdk.initCustomerSheet(
            params: [:],
            customerAdapterOverrides: [:],
            client: nil,
            resolver: { initError = ($0 as? NSDictionary)?["error"] as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(initError?["code"] as? String, "Failed")
        XCTAssertNil(first.failureMessage)
        XCTAssertNil(bridgeError(sdk, response: success(first.id, secret: "kept")))
        await fulfillment(of: [first.completed], timeout: 2)
        XCTAssertEqual(first.result, "kept")
    }

    private func startRequest(_ sdk: StripeSdkImpl) async -> Pending {
        let pending = Pending()
        Task {
            do {
                let response = try await sdk.askCustomerSheetJs(sdk.customerSheetRequests) { requestId in
                    pending.id = requestId
                    pending.started.fulfill()
                }
                pending.result = response["clientSecret"] as? String
            } catch {
                pending.failureMessage = error.localizedDescription
            }
            pending.completed.fulfill()
        }
        await fulfillment(of: [pending.started], timeout: 2)
        return pending
    }

    private func bridgeError(_ sdk: StripeSdkImpl, response: NSDictionary) -> NSDictionary? {
        var result: Any?
        sdk.customerSheetRequestCallback(response: response, resolver: { result = $0 }, rejecter: { _, _, _ in })
        return (result as? NSDictionary)?["error"] as? NSDictionary ?? {
            if let array = result as? [Any], array.isEmpty { return nil }
            return result as? NSDictionary
        }()
    }

    private func success(_ requestId: String, secret: String) -> NSDictionary {
        ["requestId": requestId, "clientSecret": secret]
    }

    private final class Pending {
        var id = ""
        var result: String?
        var failureMessage: String?
        let started = XCTestExpectation(description: "request started")
        let completed = XCTestExpectation(description: "request completed")
    }
}
