import Foundation
@testable import StripeReactNativePayments
import XCTest

final class CallbackRegistryTests: XCTestCase {
    func test_resolveCompletesTheMatchingWaiter() async throws {
        let registry = CallbackRegistry<String>()
        let pending = registry.begin("a")

        XCTAssertTrue(registry.resolve("a", "ok"))
        let value = try await pending.value()
        XCTAssertEqual(value, "ok")
    }

    func test_twoRequestsCompleteInReverseOrder() async throws {
        let registry = CallbackRegistry<String>()
        let first = registry.begin("first")
        let second = registry.begin("second")

        XCTAssertTrue(registry.resolve("second", "B"))
        XCTAssertTrue(registry.resolve("first", "A"))
        let secondValue = try await second.value()
        let firstValue = try await first.value()
        XCTAssertEqual(secondValue, "B")
        XCTAssertEqual(firstValue, "A")
    }

    func test_unknownIdCompletesNothing() async throws {
        let registry = CallbackRegistry<String>()
        let pending = registry.begin("known")

        XCTAssertFalse(registry.resolve("unknown", "nope"))
        XCTAssertTrue(registry.resolve("known", "ok"))
        let value = try await pending.value()
        XCTAssertEqual(value, "ok")
    }

    func test_finishedIdCompletesNothing() async throws {
        let registry = CallbackRegistry<String>()
        let pending = registry.begin("a")
        XCTAssertTrue(registry.resolve("a", "ok"))
        let value = try await pending.value()
        XCTAssertEqual(value, "ok")

        XCTAssertFalse(registry.resolve("a", "again"))
    }

    func test_failFailsOnlyTheMatchingWaiter() async throws {
        let registry = CallbackRegistry<String>()
        let first = registry.begin("first")
        let second = registry.begin("second")

        XCTAssertTrue(registry.fail("first", "gone"))
        do {
            _ = try await first.value()
            XCTFail("fail must fail the matching waiter")
        } catch let error as CallbackRegistryFailure {
            XCTAssertEqual(error.reason, "gone")
        }
        XCTAssertTrue(registry.resolve("second", "ok"))
        let secondValue = try await second.value()
        XCTAssertEqual(secondValue, "ok")
        XCTAssertFalse(registry.fail("first", "again"))
        XCTAssertFalse(registry.fail("unknown", "gone"))
    }

    func test_failAllFailsEveryWaiter() async throws {
        let registry = CallbackRegistry<String>()
        let first = registry.begin("first")
        let second = registry.begin("second")

        registry.failAll("Stripe SDK was invalidated.")

        do {
            _ = try await first.value()
            XCTFail("failAll must fail the first waiter")
        } catch let error as CallbackRegistryFailure {
            XCTAssertEqual(error.reason, "Stripe SDK was invalidated.")
        }
        do {
            _ = try await second.value()
            XCTFail("failAll must fail the second waiter")
        } catch let error as CallbackRegistryFailure {
            XCTAssertEqual(error.reason, "Stripe SDK was invalidated.")
        }
        XCTAssertFalse(registry.resolve("first", "late"))
    }
}
