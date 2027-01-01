import Foundation
@_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import UIKit
import XCTest

final class PaymentSheetLoadTests: XCTestCase {
    func test_olderFlowControllerLoadGetsTheNewerLoadsPaymentOption() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(2)
        XCTAssertEqual(loads.answers.map(\.count), [0, 0])

        // The first load's own completion never arrives.
        let newer = FakeFlowController()
        newer.option = ["label": "Visa 4242", "image": ""]
        loads.completions[1](.success(newer))

        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        for answer in loads.answers {
            XCTAssertNil(errorMessage(answer.first))
            let option = ((answer.first) as? NSDictionary)?["paymentOption"] as? NSDictionary
            XCTAssertEqual(option?["label"] as? String, "Visa 4242")
        }
        XCTAssertTrue(sdk.paymentSheetFlowController === newer)
        XCTAssertNil(sdk.paymentSheet)
    }

    func test_olderFlowControllerLoadGetsTheNewerLoadsError() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(1)
        let loaded = FakeFlowController()
        loads.completions[0](.success(loaded))

        loads.start(2)
        loads.completions[2](.failure(loadFailed))

        XCTAssertEqual(loads.answers.map(\.count), [1, 1, 1])
        XCTAssertEqual(errorMessage(loads.answers[1].first), "load failed")
        XCTAssertEqual(errorMessage(loads.answers[2].first), "load failed")
        XCTAssertTrue(sdk.paymentSheetFlowController === loaded)
    }

    func test_everyOlderFlowControllerLoadGetsTheNewestLoadsAnswer() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(3)
        loads.completions[1](.failure(loadFailed))
        XCTAssertEqual(loads.answers.map(\.count), [0, 0, 0])

        let newest = FakeFlowController()
        loads.completions[2](.success(newest))

        XCTAssertEqual(loads.answers.map(\.count), [1, 1, 1])
        loads.answers.forEach { XCTAssertNil(errorMessage($0.first)) }
        XCTAssertTrue(sdk.paymentSheetFlowController === newest)
    }

    func test_olderFlowControllerCompletionNeverReplacesTheNewerLoad() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(2)
        loads.completions[0](.success(FakeFlowController()))
        XCTAssertEqual(loads.answers.map(\.count), [0, 0])
        XCTAssertNil(sdk.paymentSheetFlowController)

        let newer = FakeFlowController()
        loads.completions[1](.success(newer))
        loads.completions[0](.success(FakeFlowController()))

        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        XCTAssertTrue(sdk.paymentSheetFlowController === newer)
    }

    func test_paymentSheetLoadAnswersAWaitingFlowControllerLoad() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(1)
        var resolved: Any?
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890"),
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(resolved)
        XCTAssertNil(errorMessage(resolved))
        XCTAssertEqual(loads.answers.map(\.count), [1])
        XCTAssertNil(errorMessage(loads.answers[0].first))

        loads.completions[0](.success(FakeFlowController()))
        XCTAssertEqual(loads.answers.map(\.count), [1])
        XCTAssertNotNil(sdk.paymentSheet)
        XCTAssertNil(sdk.paymentSheetFlowController)
    }

    func test_invalidLoadLeavesAWaitingFlowControllerLoadAlone() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(1)
        loads.start(1, secret: "not-a-secret")
        XCTAssertEqual(loads.answers.map(\.count), [0, 1])
        XCTAssertEqual(
            errorMessage(loads.answers[1].first),
            "`secret` format does not match expected client secret formatting."
        )

        loads.completions[0](.success(FakeFlowController()))
        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        XCTAssertNil(errorMessage(loads.answers[0].first))
    }

    func test_invalidateSettlesEveryWaitingFlowControllerLoad() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(3)
        sdk.invalidatePaymentSheetIntentCreationResults()
        XCTAssertEqual(loads.answers.map(\.count), [1, 1, 1])
        loads.answers.forEach {
            XCTAssertEqual(errorMessage($0.first), "The Payment Sheet load was canceled. Load the sheet again.")
        }

        loads.completions.forEach { $0(.success(FakeFlowController())) }
        XCTAssertEqual(loads.answers.map(\.count), [1, 1, 1])
        XCTAssertNil(sdk.paymentSheetFlowController)
    }

    func test_releasedSdkSettlesEveryWaitingFlowControllerLoad() {
        var sdk: StripeSdkImpl? = StripeSdkImpl()
        weak var released = sdk
        let loads = FlowControllerLoads(sdk!)
        loads.start(2)
        sdk = nil
        XCTAssertNil(released)

        loads.completions[1](.success(FakeFlowController()))
        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        loads.answers.forEach {
            XCTAssertEqual(errorMessage($0.first), "The Payment Sheet load was canceled. Load the sheet again.")
        }
    }

    func test_failedLoadLeavesThePreviousSheet() {
        let sdk = StripeSdkImpl()
        var resolved: Any?
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_good_secret_1234567890"),
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(errorMessage(resolved))
        XCTAssertNotNil(sdk.paymentSheet)

        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.failure(NSError(domain: "test", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "load failed",
            ])))
        }
        var failed: Any?
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_next_secret_1234567890"),
            resolver: { failed = $0 },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(errorMessage(failed), "load failed")
        XCTAssertNotNil(sdk.paymentSheet)
        XCTAssertNil(sdk.paymentSheetFlowController)
    }

    func test_failedLoadLeavesThePreviousFlowController() {
        let sdk = StripeSdkImpl()
        let current = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(current))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(sdk.paymentSheetFlowController === current)

        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.failure(NSError(domain: "test", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "load failed",
            ])))
        }
        var failed: Any?
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_next_secret_1234567890"),
            resolver: { failed = $0 },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(errorMessage(failed), "load failed")
        XCTAssertTrue(sdk.paymentSheetFlowController === current)
        XCTAssertNil(sdk.paymentSheet)
    }

    func test_flowControllerLoadAfterANormalSheetClearsTheSheet() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.paymentSheet)

        let flowController = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(flowController))
        }
        var resolved: Any?
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )

        XCTAssertNil(errorMessage(resolved))
        XCTAssertNil(sdk.paymentSheet)
        XCTAssertTrue(sdk.paymentSheetFlowController === flowController)
    }

    func test_paymentSheetLoadAfterAFlowControllerClearsTheFlowController() {
        let sdk = StripeSdkImpl()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(FakeFlowController()))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.paymentSheetFlowController)

        var resolved: Any?
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890"),
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )

        XCTAssertNil(errorMessage(resolved))
        XCTAssertNotNil(sdk.paymentSheet)
        XCTAssertNil(sdk.paymentSheetFlowController)
    }

    func test_invalidSecretDoesNotClearTheFlowController() {
        let sdk = StripeSdkImpl()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(FakeFlowController()))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.paymentSheetFlowController)

        var resolved: Any?
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "not-a-secret"),
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(errorMessage(resolved), "`secret` format does not match expected client secret formatting.")
        XCTAssertNotNil(sdk.paymentSheetFlowController)
    }

    func test_presentSettlesOnceWhenTheResultArrivesTwice() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        var presentCompletion: ((PaymentSheetResult) -> Void)?
        sdk.presentPaymentSheetView = { _, _, completion in
            presentCompletion = completion
        }

        var results: [Any?] = []
        let presented = expectation(description: "present starts")
        sdk.presentPaymentSheet(
            options: [:],
            resolver: { value in
                results.append(value)
            },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            presented.fulfill()
        }
        wait(for: [presented], timeout: 1)
        presentCompletion?(.canceled)
        presentCompletion?(.completed)

        XCTAssertEqual(results.count, 1)
        let error = (results.first as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Canceled")
    }

    func test_completedPresentClearsThePaymentSheet() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.paymentSheet)
        var presentCompletion: ((PaymentSheetResult) -> Void)?
        sdk.presentPaymentSheetView = { _, _, completion in
            presentCompletion = completion
        }

        var resolved: Any?
        let presented = expectation(description: "present starts")
        sdk.presentPaymentSheet(
            options: [:],
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            presented.fulfill()
        }
        wait(for: [presented], timeout: 1)
        presentCompletion?(.completed)

        XCTAssertTrue(resolved is [Any] || (resolved as? NSArray)?.count == 0)
        XCTAssertNil(sdk.paymentSheet)
    }

    func test_timeoutSettlesPresentOnceAndALateCompletionDoesNotClearANewerSheet() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_first_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        let firstSheet = sdk.paymentSheet
        XCTAssertNotNil(firstSheet)

        var presentCompletion: ((PaymentSheetResult) -> Void)?
        sdk.presentPaymentSheetView = { _, _, completion in
            presentCompletion = completion
        }

        var results: [Any?] = []
        let timedOut = expectation(description: "present times out")
        sdk.presentPaymentSheet(
            options: ["timeout": 50],
            resolver: { value in
                results.append(value)
                timedOut.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [timedOut], timeout: 1)
        XCTAssertEqual(results.count, 1)
        let timeoutError = (results.first as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(timeoutError?["code"] as? String, "Timeout")

        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_second_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        let secondSheet = sdk.paymentSheet
        XCTAssertNotNil(secondSheet)
        XCTAssertFalse(secondSheet === firstSheet)

        presentCompletion?(.completed)
        XCTAssertEqual(results.count, 1)
        XCTAssertTrue(sdk.paymentSheet === secondSheet)
    }

    func test_completedPresentAfterTimeoutClearsThePaymentSheet() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.paymentSheet)
        var presentCompletion: ((PaymentSheetResult) -> Void)?
        sdk.presentPaymentSheetView = { _, _, completion in
            presentCompletion = completion
        }

        var results: [Any?] = []
        let timedOut = expectation(description: "present times out")
        sdk.presentPaymentSheet(
            options: ["timeout": 50],
            resolver: { value in
                results.append(value)
                timedOut.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [timedOut], timeout: 1)
        XCTAssertEqual(results.count, 1)
        let timeoutError = (results.first as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(timeoutError?["code"] as? String, "Timeout")
        XCTAssertNotNil(sdk.paymentSheet)

        presentCompletion?(.completed)
        XCTAssertEqual(results.count, 1)
        XCTAssertNil(sdk.paymentSheet)
    }

    func test_confirmSettlesOnceWhenTheResultArrivesTwice() {
        let sdk = StripeSdkImpl()
        let flowController = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(flowController))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        var results: [Any?] = []
        let started = expectation(description: "confirm starts")
        sdk.confirmPaymentSheetPayment(
            resolver: { value in
                results.append(value)
            },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            started.fulfill()
        }
        wait(for: [started], timeout: 1)
        flowController.confirmCompletion?(.canceled)
        flowController.confirmCompletion?(.completed)

        XCTAssertEqual(results.count, 1)
        let error = (results.first as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Canceled")
        XCTAssertNil(sdk.paymentSheetFlowController)
    }

    func test_secondConfirmWhileOneIsOpenFailsAlreadyInProgress() {
        let sdk = StripeSdkImpl()
        let flowController = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(flowController))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        var first: Any?
        let started = expectation(description: "confirm starts")
        sdk.confirmPaymentSheetPayment(
            resolver: { first = $0 },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            started.fulfill()
        }
        wait(for: [started], timeout: 1)

        var second: Any?
        let rejected = expectation(description: "second confirm settles")
        sdk.confirmPaymentSheetPayment(
            resolver: { value in
                second = value
                rejected.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [rejected], timeout: 1)
        let error = (second as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(error?["message"] as? String, "A payment confirmation is already in progress.")

        flowController.confirmCompletion?(.canceled)
        let firstError = (first as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(firstError?["code"] as? String, "Canceled")
        XCTAssertTrue(sdk.paymentSheetFlowController === flowController)

        var third: Any?
        let restarted = expectation(description: "confirm after cancel starts")
        sdk.confirmPaymentSheetPayment(
            resolver: { third = $0 },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            restarted.fulfill()
        }
        wait(for: [restarted], timeout: 1)
        XCTAssertNil((third as? NSDictionary)?["error"])
        flowController.confirmCompletion?(.canceled)
        let thirdError = (third as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(thirdError?["code"] as? String, "Canceled")
    }

    func test_invalidateLetsALaterConfirmStart() {
        let sdk = StripeSdkImpl()
        let flowController = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(flowController))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        let started = expectation(description: "confirm starts")
        sdk.confirmPaymentSheetPayment(
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            started.fulfill()
        }
        wait(for: [started], timeout: 1)
        let firstCompletion = flowController.confirmCompletion

        sdk.invalidatePaymentSheetIntentCreationResults()
        let cleared = expectation(description: "invalidate clears confirm")
        DispatchQueue.main.async {
            cleared.fulfill()
        }
        wait(for: [cleared], timeout: 1)

        var later: Any?
        let laterStarted = expectation(description: "confirm after invalidate starts")
        sdk.confirmPaymentSheetPayment(
            resolver: { later = $0 },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            laterStarted.fulfill()
        }
        wait(for: [laterStarted], timeout: 1)
        XCTAssertNotEqual(
            ((later as? NSDictionary)?["error"] as? NSDictionary)?["message"] as? String,
            "A payment confirmation is already in progress."
        )

        firstCompletion?(.canceled)

        var afterLate: Any?
        let afterLateStarted = expectation(description: "confirm after the late result starts")
        sdk.confirmPaymentSheetPayment(
            resolver: { value in
                afterLate = value
            },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            afterLateStarted.fulfill()
        }
        wait(for: [afterLateStarted], timeout: 1)
        XCTAssertNotEqual(
            ((afterLate as? NSDictionary)?["error"] as? NSDictionary)?["message"] as? String,
            "A payment confirmation is already in progress."
        )
        flowController.confirmCompletion?(.canceled)
    }

    func test_completedConfirmClearsTheFlowController() {
        let sdk = StripeSdkImpl()
        let flowController = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(flowController))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(sdk.paymentSheetFlowController === flowController)

        var resolved: Any?
        let started = expectation(description: "confirm starts")
        sdk.confirmPaymentSheetPayment(
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            started.fulfill()
        }
        wait(for: [started], timeout: 1)
        flowController.confirmCompletion?(.completed)

        XCTAssertTrue(resolved is [Any] || (resolved as? NSArray)?.count == 0)
        XCTAssertNil(sdk.paymentSheetFlowController)
    }

    func test_lateConfirmCompletionDoesNotClearANewerFlowController() {
        let sdk = StripeSdkImpl()
        let first = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(first))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_first_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        let started = expectation(description: "confirm starts")
        sdk.confirmPaymentSheetPayment(
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        DispatchQueue.main.async {
            started.fulfill()
        }
        wait(for: [started], timeout: 1)

        let second = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(second))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_second_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(sdk.paymentSheetFlowController === second)

        first.confirmCompletion?(.completed)
        XCTAssertTrue(sdk.paymentSheetFlowController === second)
    }

    private func paymentSheetParams(secret: String) -> NSDictionary {
        [
            "merchantDisplayName": "Example, Inc.",
            "paymentIntentClientSecret": secret,
        ]
    }

    private func flowControllerParams(secret: String) -> NSDictionary {
        [
            "merchantDisplayName": "Example, Inc.",
            "paymentIntentClientSecret": secret,
            "customFlow": true,
        ]
    }

    private var loadFailed: NSError {
        NSError(domain: "test", code: 1, userInfo: [NSLocalizedDescriptionKey: "load failed"])
    }

    private func errorMessage(_ resolved: Any?) -> String? {
        ((resolved as? NSDictionary)?["error"] as? NSDictionary)?["message"] as? String
    }
}

/// Starts Flow Controller loads and keeps each one's completion and answers.
private final class FlowControllerLoads {
    private weak var sdk: StripeSdkImpl?
    var completions: [(Result<PaymentSheetFlowControlling, Error>) -> Void] = []
    var answers: [[Any?]] = []

    init(_ sdk: StripeSdkImpl) {
        self.sdk = sdk
        sdk.createPaymentSheetFlowController = { [unowned self] _, completion in
            self.completions.append(completion)
        }
    }

    func start(_ count: Int, secret: String = "pi_flow_secret_1234567890") {
        for _ in 0..<count {
            let index = answers.count
            answers.append([])
            sdk?.initPaymentSheet(
                params: [
                    "merchantDisplayName": "Example, Inc.",
                    "paymentIntentClientSecret": secret,
                    "customFlow": true,
                ],
                resolver: { self.answers[index].append($0) },
                rejecter: { _, _, _ in }
            )
        }
    }
}

private final class FakeFlowController: PaymentSheetFlowControlling {
    var option: NSDictionary?
    var confirmCompletion: ((PaymentSheetResult) -> Void)?

    func paymentOptionResult() -> NSDictionary? { option }

    func presentPaymentOptions(from viewController: UIViewController, completion: @escaping (Bool) -> Void) {
        completion(true)
    }

    func confirm(from viewController: UIViewController, completion: @escaping (PaymentSheetResult) -> Void) {
        confirmCompletion = completion
    }
}
