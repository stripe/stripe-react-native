import Foundation
@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripePayments
@_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativeCore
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

    func test_aLoadWithAnotherSheetIdAnswersTheWaitingLoadAtOnce() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(1, sheetId: "sheet-a")
        loads.start(1, sheetId: "sheet-b")

        XCTAssertEqual(loads.answers.map(\.count), [1, 0])
        XCTAssertEqual(
            errorMessage(loads.answers[0].first),
            "The Payment Sheet load was canceled. Load the sheet again."
        )

        let newer = FakeFlowController()
        loads.completions[1](.success(newer))
        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        XCTAssertNil(errorMessage(loads.answers[1].first))
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-b")
        XCTAssertTrue(sdk.paymentSheetFlowController === newer)

        loads.completions[0](.success(FakeFlowController()))
        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        XCTAssertTrue(sdk.paymentSheetFlowController === newer)
    }

    func test_aRootLoadAndALoadWithASheetIdAnswerEachOtherAtOnce() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(1)
        loads.start(1, sheetId: "sheet-a")

        XCTAssertEqual(loads.answers.map(\.count), [1, 0])
        XCTAssertEqual(
            errorMessage(loads.answers[0].first),
            "The Payment Sheet load was canceled. Load the sheet again."
        )

        loads.completions[1](.success(FakeFlowController()))
        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        XCTAssertNil(errorMessage(loads.answers[1].first))
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-a")

        let again = FlowControllerLoads(sdk)
        again.start(1, sheetId: "sheet-b")
        again.start(1)
        XCTAssertEqual(again.answers.map(\.count), [1, 0])
        XCTAssertEqual(
            errorMessage(again.answers[0].first),
            "The Payment Sheet load was canceled. Load the sheet again."
        )
        again.completions[1](.success(FakeFlowController()))
        XCTAssertEqual(again.answers.map(\.count), [1, 1])
        XCTAssertNil(sdk.loadedPaymentSheet.sheetId)
    }

    func test_theSameSheetIdTwiceWaitsForTheNewestAnswer() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(2, sheetId: "sheet-a")
        XCTAssertEqual(loads.answers.map(\.count), [0, 0])

        let newer = FakeFlowController()
        loads.completions[1](.success(newer))
        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        loads.answers.forEach { XCTAssertNil(errorMessage($0.first)) }
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-a")
        XCTAssertTrue(sdk.paymentSheetFlowController === newer)
    }

    func test_aNewerLoadThatFailsLeavesTheReplacedLoadWithTheCanceledError() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(1, sheetId: "sheet-a")
        loads.start(1, sheetId: "sheet-b")
        XCTAssertEqual(
            errorMessage(loads.answers[0].first),
            "The Payment Sheet load was canceled. Load the sheet again."
        )

        loads.completions[1](.failure(loadFailed))
        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        XCTAssertEqual(errorMessage(loads.answers[1].first), "load failed")
        XCTAssertNil(sdk.paymentSheetFlowController)
    }

    func test_aPaymentSheetLoadWithAnotherSheetIdAnswersAWaitingFlowControllerLoad() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(1, sheetId: "sheet-a")
        var resolved: Any?
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-b"),
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(loads.answers.map(\.count), [1])
        XCTAssertEqual(
            errorMessage(loads.answers[0].first),
            "The Payment Sheet load was canceled. Load the sheet again."
        )
        XCTAssertNil(errorMessage(resolved))
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-b")
        XCTAssertNotNil(sdk.paymentSheet)

        loads.completions[0](.success(FakeFlowController()))
        XCTAssertEqual(loads.answers.map(\.count), [1])
        XCTAssertNotNil(sdk.paymentSheet)
        XCTAssertNil(sdk.paymentSheetFlowController)
    }

    func test_invalidateStillSettlesAWaitingLoadAfterAnotherSheetIdReplacedOne() {
        let sdk = StripeSdkImpl()
        let loads = FlowControllerLoads(sdk)
        loads.start(1, sheetId: "sheet-a")
        loads.start(1, sheetId: "sheet-b")
        XCTAssertEqual(loads.answers.map(\.count), [1, 0])

        sdk.invalidatePaymentSheetIntentCreationResults()
        XCTAssertEqual(loads.answers.map(\.count), [1, 1])
        XCTAssertEqual(
            errorMessage(loads.answers[1].first),
            "The Payment Sheet load was canceled. Load the sheet again."
        )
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

    func test_presentWithAWrongSheetIdFailsBeforeTakingTheLiveSheet() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-a"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        var resolved: Any?
        let presented = expectation(description: "wrong id present settles")
        sdk.presentPaymentSheet(
            options: ["sheetId": "sheet-b"],
            resolver: { value in
                resolved = value
                presented.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [presented], timeout: 1)
        XCTAssertEqual(errorMessage(resolved), "The Payment Sheet load was canceled. Load the sheet again.")
    }

    func test_confirmWithAWrongSheetIdFailsAndKeepsTheLoadedId() {
        let sdk = StripeSdkImpl()
        let flowController = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(flowController))
        }
        var params = flowControllerParams(secret: "pi_flow_secret_1234567890") as! [String: Any]
        params["sheetId"] = "sheet-a"
        sdk.initPaymentSheet(
            params: params as NSDictionary,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        var wrong: Any?
        let wrongSettled = expectation(description: "wrong id confirm settles")
        sdk.confirmPaymentSheetPayment(
            sheetId: "sheet-b",
            resolver: { value in
                wrong = value
                wrongSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [wrongSettled], timeout: 1)
        XCTAssertEqual(errorMessage(wrong), "The Payment Sheet load was canceled. Load the sheet again.")

        var missing: Any?
        let missingSettled = expectation(description: "missing id confirm settles")
        sdk.confirmPaymentSheetPayment(
            sheetId: nil,
            resolver: { value in
                missing = value
                missingSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [missingSettled], timeout: 1)
        XCTAssertEqual(errorMessage(missing), "The Payment Sheet load was canceled. Load the sheet again.")
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-a")
        XCTAssertTrue(sdk.paymentSheetFlowController === flowController)
    }

    func test_overlappingFlowControllerUpdatesSettleTheFirstAndAFailedUpdateKeepsTheController() {
        let sdk = StripeSdkImpl()
        let flowController = FakeFlowController()
        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(flowController))
        }
        let intent: [String: Any] = [
            "merchantDisplayName": "Example, Inc.",
            "customFlow": true,
            "sheetId": "sheet-a",
            "intentConfiguration": [
                "mode": ["type": "payment", "amount": 1099, "currencyCode": "usd"],
                "confirmHandler": true,
            ],
        ]
        sdk.initPaymentSheet(
            params: intent as NSDictionary,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        var first: Any?
        var second: Any?
        var update = intent
        update["update"] = true
        sdk.initPaymentSheet(
            params: update as NSDictionary,
            resolver: { first = $0 },
            rejecter: { _, _, _ in }
        )
        update["intentConfiguration"] = [
            "mode": ["type": "payment", "amount": 2099, "currencyCode": "usd"],
            "confirmHandler": true,
        ]
        sdk.initPaymentSheet(
            params: update as NSDictionary,
            resolver: { second = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(errorMessage(first), "The Payment Sheet load was canceled. Load the sheet again.")
        flowController.updateCompletion?(nil)
        XCTAssertNil(errorMessage(second))

        sdk.initPaymentSheet(
            params: update as NSDictionary,
            resolver: { first = $0 },
            rejecter: { _, _, _ in }
        )
        flowController.updateCompletion?(loadFailed)
        XCTAssertEqual(errorMessage(first), "load failed")
        XCTAssertTrue(sdk.paymentSheetFlowController === flowController)

        var blocked: Any?
        let blockedSettled = expectation(description: "present after failed update settles")
        sdk.presentPaymentSheet(
            options: ["sheetId": "sheet-a"],
            resolver: { value in
                blocked = value
                blockedSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [blockedSettled], timeout: 1)
        XCTAssertEqual(
            errorMessage(blocked),
            "The Flow Controller update has not finished or failed. Update again."
        )

        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.failure(self.loadFailed))
        }
        var failedLoad: Any?
        let failedLoadSettled = expectation(description: "failed load after failed update settles")
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { value in
                failedLoad = value
                failedLoadSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [failedLoadSettled], timeout: 1)
        XCTAssertEqual(errorMessage(failedLoad), "load failed")
        XCTAssertTrue(sdk.paymentSheetFlowController === flowController)

        var stillBlocked: Any?
        let stillBlockedSettled = expectation(description: "present after failed load settles")
        sdk.presentPaymentSheet(
            options: ["sheetId": "sheet-a"],
            resolver: { value in
                stillBlocked = value
                stillBlockedSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [stillBlockedSettled], timeout: 1)
        XCTAssertEqual(
            errorMessage(stillBlocked),
            "The Flow Controller update has not finished or failed. Update again."
        )

        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(flowController))
        }
        sdk.initPaymentSheet(
            params: update as NSDictionary,
            resolver: { first = $0 },
            rejecter: { _, _, _ in }
        )
        flowController.updateCompletion?(nil)
        XCTAssertNil(errorMessage(first))
        XCTAssertTrue(sdk.paymentSheetFlowController === flowController)
    }

    func test_oldApiPresentFailsAfterANewApiLoadAndTheReverse() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-a"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        var oldPresent: Any?
        let oldSettled = expectation(description: "old present after new load")
        sdk.presentPaymentSheet(
            options: [:],
            resolver: { value in
                oldPresent = value
                oldSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [oldSettled], timeout: 1)
        XCTAssertEqual(errorMessage(oldPresent), "The Payment Sheet load was canceled. Load the sheet again.")

        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        var newPresent: Any?
        let newSettled = expectation(description: "new present after old load")
        sdk.presentPaymentSheet(
            options: ["sheetId": "sheet-a"],
            resolver: { value in
                newPresent = value
                newSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [newSettled], timeout: 1)
        XCTAssertEqual(errorMessage(newPresent), "The Payment Sheet load was canceled. Load the sheet again.")
    }

    func test_oldApiCustomFlowLoadClearsTheNewApiSheetId() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-a"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-a")

        sdk.createPaymentSheetFlowController = { _, completion in
            completion(.success(FakeFlowController()))
        }
        sdk.initPaymentSheet(
            params: flowControllerParams(secret: "pi_flow_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(sdk.loadedPaymentSheet.sheetId)

        var oldPresent: Any?
        let oldSettled = expectation(description: "old present after customFlow load")
        sdk.presentPaymentSheetView = { _, _, completion in
            completion(.canceled)
        }
        sdk.presentPaymentSheet(
            options: [:],
            resolver: { value in
                oldPresent = value
                oldSettled.fulfill()
            },
            rejecter: { _, _, _ in }
        )
        wait(for: [oldSettled], timeout: 1)
        XCTAssertNotEqual(errorMessage(oldPresent), "The Payment Sheet load was canceled. Load the sheet again.")
    }

    func test_passedClientKeyIsTheOneConfigured() {
        let sdk = StripeSdkImpl()
        var resolved: Any?
        sdk.initPaymentSheet(
            params: [
                "merchantDisplayName": "Example, Inc.",
                "paymentIntentClientSecret": "pi_sheet_secret_1234567890",
                "applePay": ["merchantCountryCode": "US"],
                "client": [
                    "publishableKey": "pk_test_passed_sheet",
                    "stripeAccountId": "acct_passed_sheet",
                    "merchantIdentifier": "merchant.com.passed.sheet",
                ],
            ],
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(errorMessage(resolved))
        XCTAssertEqual(sdk.paymentSheet?.configuration.apiClient.publishableKey, "pk_test_passed_sheet")
        XCTAssertEqual(sdk.paymentSheet?.configuration.apiClient.stripeAccount, "acct_passed_sheet")
        XCTAssertEqual(sdk.paymentSheet?.configuration.applePay?.merchantId, "merchant.com.passed.sheet")
        XCTAssertFalse(sdk.paymentSheet?.configuration.apiClient === STPAPIClient.shared)
    }

    @MainActor
    func test_embeddedConfirmUsesTheOldEmitterAfterANewApiLoad() async throws {
        let sdk = StripeSdkImpl()
        let oldEmitter = IntentCreationEmitter()
        let typedEmitter = TypedPaymentSheetEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-a"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )

        let built = sdk.buildIntentConfiguration(
            intentConfigurationParams: [
                "mode": ["type": "payment", "amount": 1099, "currencyCode": "usd"],
                "confirmHandler": true,
            ],
            source: "embedded"
        )
        let config = try XCTUnwrap(try built.get())
        let confirmHandler = try XCTUnwrap(config.confirmHandler)
        let paymentMethod = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: [
                "id": "pm_test123",
                "type": "card",
                "created": 1234567890,
                "livemode": false,
            ])
        )

        let confirmation = Task {
            try await confirmHandler(paymentMethod, false)
        }

        let deadline = Date().addingTimeInterval(2)
        while oldEmitter.confirmPayload == nil && Date() < deadline {
            await Task.yield()
        }
        XCTAssertEqual(oldEmitter.confirmPayload?["source"] as? String, "embedded")
        XCTAssertNil(typedEmitter.confirmPayload)
        let requestId = try XCTUnwrap(oldEmitter.confirmPayload?["requestId"] as? String)
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_embedded", "requestId": requestId],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        let secret = try await confirmation.value
        XCTAssertEqual(secret, "pi_embedded")
    }

    @MainActor
    func test_paymentSheetConfirmKeepsTheIdCapturedAtLoad() async throws {
        let sdk = StripeSdkImpl()
        let oldEmitter = IntentCreationEmitter()
        let typedEmitter = TypedPaymentSheetEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter

        let built = sdk.buildIntentConfiguration(
            intentConfigurationParams: [
                "mode": ["type": "payment", "amount": 1099, "currencyCode": "usd"],
                "confirmHandler": true,
            ],
            source: "paymentSheet",
            sheetId: "sheet-a"
        )
        let config = try XCTUnwrap(try built.get())
        let confirmHandler = try XCTUnwrap(config.confirmHandler)
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_updated123456", sheetId: "sheet-b"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-b")

        let paymentMethod = try XCTUnwrap(
            STPPaymentMethod.decodedObject(fromAPIResponse: [
                "id": "pm_test123",
                "type": "card",
                "created": 1234567890,
                "livemode": false,
            ])
        )
        let confirmation = Task {
            try await confirmHandler(paymentMethod, false)
        }
        let deadline = Date().addingTimeInterval(2)
        while typedEmitter.confirmPayload == nil && Date() < deadline {
            await Task.yield()
        }
        XCTAssertEqual(typedEmitter.confirmPayload?["sheetId"] as? String, "sheet-a")
        XCTAssertNil(oldEmitter.confirmPayload)
        let requestId = try XCTUnwrap(typedEmitter.confirmPayload?["requestId"] as? String)
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_sheet_a", "requestId": requestId],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        let secret = try await confirmation.value
        XCTAssertEqual(secret, "pi_sheet_a")
    }

    func test_updateReloadKeepsTheLoadedSheetId() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-a"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        var resolved: Any?
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_updated123456", sheetId: "sheet-a", update: true),
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(errorMessage(resolved))
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-a")
    }

    func test_updateWithADifferentSheetIdFailsAndKeepsTheLoadedId() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-a"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_updated123456", sheetId: "sheet-b"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-b")
        var resolved: Any?
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_stale12345678", sheetId: "sheet-a", update: true),
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(errorMessage(resolved), "The Payment Sheet load was canceled. Load the sheet again.")
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-b")
    }

    func test_aSheetWithAnIdUsesOnlyTypedEvents() {
        let sdk = StripeSdkImpl()
        let oldEmitter = IntentCreationEmitter()
        let typedEmitter = TypedPaymentSheetEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-a"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        sdk.emitPaymentSheetConfirm(["requestId": "req"], sheetId: "sheet-a")
        XCTAssertEqual(typedEmitter.confirmPayload?["sheetId"] as? String, "sheet-a")
        XCTAssertNil(oldEmitter.confirmPayload)
    }

    func test_aSheetWithoutAnIdUsesOnlyTheOldEmitter() {
        let sdk = StripeSdkImpl()
        let oldEmitter = IntentCreationEmitter()
        let typedEmitter = TypedPaymentSheetEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        sdk.emitPaymentSheetConfirm(["requestId": "req"])
        XCTAssertEqual(oldEmitter.confirmPayload?["requestId"] as? String, "req")
        XCTAssertNil(typedEmitter.confirmPayload)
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

    func test_failedSecondCreateLeavesTheFirstSheetUsable() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "pi_sheet_secret_1234567890", sheetId: "sheet-a"),
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-a")

        var failed: Any?
        sdk.initPaymentSheet(
            params: paymentSheetParams(secret: "not-a-secret", sheetId: "sheet-b"),
            resolver: { failed = $0 },
            rejecter: { _, _, _ in }
        )

        XCTAssertNotNil(errorMessage(failed))
        XCTAssertEqual(sdk.loadedPaymentSheet.sheetId, "sheet-a")
        XCTAssertNotNil(sdk.paymentSheet)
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
            sheetId: nil,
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
            sheetId: nil,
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
            sheetId: nil,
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
            sheetId: nil,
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
            sheetId: nil,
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
            sheetId: nil,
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
            sheetId: nil,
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
            sheetId: nil,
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
            sheetId: nil,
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

    private func paymentSheetParams(secret: String, sheetId: String? = nil, update: Bool = false) -> NSDictionary {
        var params: [String: Any] = [
            "merchantDisplayName": "Example, Inc.",
            "paymentIntentClientSecret": secret,
        ]
        if let sheetId {
            params["sheetId"] = sheetId
        }
        if update {
            params["update"] = true
        }
        return params as NSDictionary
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

    func start(_ count: Int, secret: String = "pi_flow_secret_1234567890", sheetId: String? = nil) {
        for _ in 0..<count {
            let index = answers.count
            answers.append([])
            var params: [String: Any] = [
                "merchantDisplayName": "Example, Inc.",
                "paymentIntentClientSecret": secret,
                "customFlow": true,
            ]
            if let sheetId {
                params["sheetId"] = sheetId
            }
            sdk?.initPaymentSheet(
                params: params as NSDictionary,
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

    var updateCompletion: ((Error?) -> Void)?

    func update(intentConfiguration: PaymentSheet.IntentConfiguration, completion: @escaping (Error?) -> Void) {
        updateCompletion = completion
    }
}

private final class IntentCreationEmitter: NSObject, StripeSdkEmitter {
    private(set) var confirmPayload: [String: Any]?
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) { confirmPayload = value }
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback() {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementWillPresent(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}

private final class TypedPaymentSheetEmitter: NSObject, StripePaymentsTypedEmitter {
    private(set) var confirmPayload: [String: Any]?
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) { confirmPayload = value }
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementConfirmComplete(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) {}
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingContactSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingMethodSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayCouponCodeEntered(_ value: [String: Any]) {}
    func emitOnPlatformPayOrderTracking(_ value: [String: Any]) {}
}
