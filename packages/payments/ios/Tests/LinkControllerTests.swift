import StripeCore
@_spi(LinkControllerPreview) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import UIKit
import XCTest

@MainActor
final class LinkControllerTests: XCTestCase {
    override func setUp() {
        super.setUp()
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_link", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
    }

    override func tearDown() {
        StripeClientHolder.clear()
        super.tearDown()
    }

    func test_passedClientCreatesTheControllerWithThatApiClient() {
        let sdk = StripeSdkImpl()
        var usedClient: STPAPIClient?
        sdk.createLinkController = { apiClient, _, _, completion in
            usedClient = apiClient
            completion(.success(RecordingLinkController()))
        }
        var result: NSDictionary?
        sdk.initLinkController(
            ["merchantDisplayName": "Example"],
            client: ["publishableKey": "pk_call_link", "stripeAccountId": "acct_call"],
            resolver: { result = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        waitUntil { result != nil }
        XCTAssertNil(result?["error"])
        XCTAssertEqual(usedClient?.publishableKey, "pk_call_link")
        XCTAssertEqual(usedClient?.stripeAccount, "acct_call")
    }

    func test_confirmWithADifferentClientResolvesClientMismatch() {
        let sdk = StripeSdkImpl()
        sdk.linkController = HangingLinkController()
        var result: NSDictionary?
        sdk.confirmLinkControllerSetupIntent(
            ["clientSecret": "seti_123_secret_456"],
            client: ["publishableKey": "pk_other_link"],
            resolver: { result = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        waitUntil { result != nil }
        XCTAssertEqual((result?["error"] as? NSDictionary)?["stripeErrorCode"] as? String, "client_mismatch")
        XCTAssertNil(sdk.linkControllerConfirmResolver)
    }

    func test_destroyLeavesAPendingInitAlone() {
        let sdk = StripeSdkImpl()
        sdk.linkController = RecordingLinkController()
        var completion: ((Result<LinkControllerBridging, Error>) -> Void)?
        sdk.createLinkController = { _, _, _, done in
            completion = done
        }
        var initResult: NSDictionary?
        sdk.initLinkController(
            ["merchantDisplayName": "Next"],
            client: ["publishableKey": "pk_test_link"],
            resolver: { initResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        waitUntil { completion != nil }

        var destroyed = false
        sdk.destroyLinkController({ _ in destroyed = true }, rejecter: { _, _, _ in })
        XCTAssertTrue(destroyed)
        XCTAssertNil(sdk.linkController)

        let next = RecordingLinkController()
        completion?(.success(next))
        waitUntil { initResult != nil }
        XCTAssertNil(initResult?["error"])
        XCTAssertTrue(sdk.linkController === next)
    }

    func test_destroySettlesAnOpenPresentAndClearsTheController() {
        let sdk = StripeSdkImpl()
        let controller = HangingLinkController()
        sdk.linkController = controller
        var presentResult: NSDictionary?
        sdk.presentLinkController {
            presentResult = $0 as? NSDictionary
        } rejecter: { _, _, _ in }
        let started = expectation(description: "present started")
        DispatchQueue.main.async {
            if controller.presentCompletion != nil {
                started.fulfill()
            }
        }
        wait(for: [started], timeout: 1)

        var destroyed = false
        sdk.destroyLinkController({ _ in destroyed = true }, rejecter: { _, _, _ in })
        XCTAssertTrue(destroyed)
        XCTAssertEqual((presentResult?["error"] as? NSDictionary)?["message"] as? String, "LinkController was destroyed.")
        XCTAssertNil(sdk.linkController)
    }

    func test_olderInitDoesNotReplaceANewerController() {
        let sdk = StripeSdkImpl()
        var completions: [(Result<LinkControllerBridging, Error>) -> Void] = []
        sdk.createLinkController = { _, _, _, completion in
            completions.append(completion)
        }

        var firstResult: NSDictionary?
        var secondResult: NSDictionary?
        sdk.initLinkController(
            ["merchantDisplayName": "First"],
            client: ["publishableKey": "pk_test_link"],
            resolver: { firstResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        sdk.initLinkController(
            ["merchantDisplayName": "Second"],
            client: ["publishableKey": "pk_test_link"],
            resolver: { secondResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        waitUntil { completions.count == 2 }

        let first = RecordingLinkController()
        let second = RecordingLinkController()
        completions[1](.success(second))
        completions[0](.success(first))
        waitUntil { firstResult != nil && secondResult != nil }

        XCTAssertNil(secondResult?["error"])
        XCTAssertEqual((firstResult?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual(
            (firstResult?["error"] as? NSDictionary)?["message"] as? String,
            "This Link controller was replaced before initialization finished."
        )
        XCTAssertTrue(sdk.linkController === second)
    }

    func test_invalidateDropsALateInitResult() {
        let sdk = StripeSdkImpl()
        var completion: ((Result<LinkControllerBridging, Error>) -> Void)?
        sdk.createLinkController = { _, _, _, done in
            completion = done
        }

        var result: NSDictionary?
        sdk.initLinkController(
            ["merchantDisplayName": "Example"],
            client: ["publishableKey": "pk_test_link"],
            resolver: { result = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        waitUntil { completion != nil }

        sdk.invalidateLinkController()
        completion?(.success(RecordingLinkController()))
        waitUntil { result != nil }

        XCTAssertEqual((result?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertNil(sdk.linkController)
    }

    func test_invalidateSettlesAPendingPresentAndConfirm() {
        let sdk = StripeSdkImpl()
        let controller = HangingLinkController()
        sdk.linkController = controller

        var presentResult: NSDictionary?
        var confirmResult: NSDictionary?
        sdk.presentLinkController {
            presentResult = $0 as? NSDictionary
        } rejecter: {
            _, _, _ in
        }
        sdk.confirmLinkControllerSetupIntent(
            ["clientSecret": "seti_123_secret_456"],
            client: nil,
            resolver: { confirmResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let presentStarted = expectation(description: "present started")
        let confirmStarted = expectation(description: "confirm started")
        DispatchQueue.main.async {
            if controller.presentCompletion != nil {
                presentStarted.fulfill()
            }
            if controller.confirmCompletion != nil {
                confirmStarted.fulfill()
            }
        }
        wait(for: [presentStarted, confirmStarted], timeout: 1)

        sdk.invalidateLinkController()

        XCTAssertEqual((presentResult?["error"] as? NSDictionary)?["message"] as? String, "LinkController was destroyed.")
        XCTAssertEqual(
            (confirmResult?["error"] as? NSDictionary)?["message"] as? String,
            "The Link SetupIntent confirmation ended before its result was known. Check the SetupIntent status before retrying."
        )
        XCTAssertNil(sdk.linkController)
    }

    func test_secondPresentWhileOneIsOpenFailsAlreadyInProgress() {
        let sdk = StripeSdkImpl()
        sdk.linkController = HangingLinkController()

        sdk.presentLinkController {
            _ in
        } rejecter: {
            _, _, _ in
        }
        var second: NSDictionary?
        sdk.presentLinkController {
            second = $0 as? NSDictionary
        } rejecter: {
            _, _, _ in
        }

        XCTAssertEqual((second?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual(
            (second?["error"] as? NSDictionary)?["message"] as? String,
            "A Link presentation is already in progress."
        )
    }

    func test_secondConfirmWhileOneIsOpenFailsAlreadyInProgress() {
        let sdk = StripeSdkImpl()
        sdk.linkController = HangingLinkController()

        sdk.confirmLinkControllerSetupIntent(
            ["clientSecret": "seti_123_secret_456"],
            client: nil,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        var second: NSDictionary?
        sdk.confirmLinkControllerSetupIntent(
            ["clientSecret": "seti_123_secret_456"],
            client: nil,
            resolver: { second = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual((second?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual(
            (second?["error"] as? NSDictionary)?["message"] as? String,
            "A Link SetupIntent confirmation is already in progress."
        )
    }

    func test_replacingTheControllerSettlesAnOpenPresentAndConfirm() {
        let sdk = StripeSdkImpl()
        let first = HangingLinkController()
        sdk.linkController = first

        var presentResult: NSDictionary?
        var confirmResult: NSDictionary?
        sdk.presentLinkController {
            presentResult = $0 as? NSDictionary
        } rejecter: { _, _, _ in }
        sdk.confirmLinkControllerSetupIntent(
            ["clientSecret": "seti_123_secret_456"],
            client: nil,
            resolver: { confirmResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let started = expectation(description: "calls started")
        DispatchQueue.main.async {
            if first.presentCompletion != nil && first.confirmCompletion != nil {
                started.fulfill()
            }
        }
        wait(for: [started], timeout: 1)

        var completions: [(Result<LinkControllerBridging, Error>) -> Void] = []
        sdk.createLinkController = { _, _, _, completion in
            completions.append(completion)
        }
        var initResult: NSDictionary?
        sdk.initLinkController(
            ["merchantDisplayName": "Next"],
            client: ["publishableKey": "pk_test_link"],
            resolver: { initResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        waitUntil { completions.count == 1 }
        let second = HangingLinkController()
        completions[0](.success(second))
        waitUntil { initResult != nil && presentResult != nil && confirmResult != nil }

        XCTAssertEqual((presentResult?["error"] as? NSDictionary)?["message"] as? String, "LinkController was destroyed.")
        XCTAssertEqual(
            (confirmResult?["error"] as? NSDictionary)?["message"] as? String,
            "The Link SetupIntent confirmation ended before its result was known. Check the SetupIntent status before retrying."
        )
        XCTAssertTrue(sdk.linkController === second)

        var nextPresent: NSDictionary?
        sdk.presentLinkController {
            nextPresent = $0 as? NSDictionary
        } rejecter: { _, _, _ in }
        let nextStarted = expectation(description: "next present started")
        DispatchQueue.main.async {
            if second.presentCompletion != nil {
                nextStarted.fulfill()
            }
        }
        wait(for: [nextStarted], timeout: 1)

        first.presentCompletion?(.success(.canceled))
        first.confirmCompletion?(.success(.canceled))
        XCTAssertNil(nextPresent)

        second.presentCompletion?(.success(.canceled))
        XCTAssertEqual((nextPresent?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
    }

    func test_latePresentResultDoesNotClearTheNextPresent() {
        let sdk = StripeSdkImpl()
        let firstController = HangingLinkController()
        sdk.linkController = firstController

        var firstCount = 0
        var firstResult: NSDictionary?
        sdk.presentLinkController {
            firstCount += 1
            firstResult = $0 as? NSDictionary
        } rejecter: { _, _, _ in }

        let firstStarted = expectation(description: "first present started")
        DispatchQueue.main.async {
            if firstController.presentCompletion != nil {
                firstStarted.fulfill()
            }
        }
        wait(for: [firstStarted], timeout: 1)

        sdk.invalidateLinkController()
        XCTAssertEqual(firstCount, 1)
        XCTAssertEqual((firstResult?["error"] as? NSDictionary)?["message"] as? String, "LinkController was destroyed.")

        let secondController = HangingLinkController()
        sdk.linkController = secondController
        var secondResult: NSDictionary?
        sdk.presentLinkController {
            secondResult = $0 as? NSDictionary
        } rejecter: { _, _, _ in }

        let secondStarted = expectation(description: "second present started")
        DispatchQueue.main.async {
            if secondController.presentCompletion != nil {
                secondStarted.fulfill()
            }
        }
        wait(for: [secondStarted], timeout: 1)

        firstController.presentCompletion?(.success(.canceled))
        XCTAssertEqual(firstCount, 1)
        XCTAssertNil(secondResult)

        secondController.presentCompletion?(.success(.canceled))
        XCTAssertEqual((secondResult?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
    }

    func test_lateConfirmResultDoesNotClearTheNextConfirm() {
        let sdk = StripeSdkImpl()
        let firstController = HangingLinkController()
        sdk.linkController = firstController

        var firstCount = 0
        var firstResult: NSDictionary?
        sdk.confirmLinkControllerSetupIntent(
            ["clientSecret": "seti_123_secret_456"],
            client: nil,
            resolver: {
                firstCount += 1
                firstResult = $0 as? NSDictionary
            },
            rejecter: { _, _, _ in }
        )

        let firstStarted = expectation(description: "first confirm started")
        DispatchQueue.main.async {
            if firstController.confirmCompletion != nil {
                firstStarted.fulfill()
            }
        }
        wait(for: [firstStarted], timeout: 1)

        sdk.invalidateLinkController()
        XCTAssertEqual(firstCount, 1)
        XCTAssertEqual(
            (firstResult?["error"] as? NSDictionary)?["message"] as? String,
            "The Link SetupIntent confirmation ended before its result was known. Check the SetupIntent status before retrying."
        )

        let secondController = HangingLinkController()
        sdk.linkController = secondController
        var secondResult: NSDictionary?
        sdk.confirmLinkControllerSetupIntent(
            ["clientSecret": "seti_789_secret_012"],
            client: nil,
            resolver: { secondResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let secondStarted = expectation(description: "second confirm started")
        DispatchQueue.main.async {
            if secondController.confirmCompletion != nil {
                secondStarted.fulfill()
            }
        }
        wait(for: [secondStarted], timeout: 1)

        firstController.confirmCompletion?(.success(.canceled))
        XCTAssertEqual(firstCount, 1)
        XCTAssertNil(secondResult)

        secondController.confirmCompletion?(.success(.canceled))
        XCTAssertEqual((secondResult?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
    }

    private func waitUntil(_ condition: @escaping () -> Bool) {
        let ready = expectation(description: "condition")
        func poll() {
            if condition() {
                ready.fulfill()
            } else {
                DispatchQueue.main.async(execute: poll)
            }
        }
        poll()
        wait(for: [ready], timeout: 1)
    }
}

private final class RecordingLinkController: LinkControllerBridging {
    var paymentMethodPreview: LinkController.PaymentMethodPreview? { nil }

    func present(
        email _: String,
        phoneNumber _: String?,
        from _: UIViewController,
        completion _: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    ) {}

    func confirmSetupIntent(
        clientSecret _: String,
        from _: UIViewController,
        completion _: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    ) {}
}

private final class HangingLinkController: LinkControllerBridging {
    var paymentMethodPreview: LinkController.PaymentMethodPreview? { nil }
    var presentCompletion: ((Result<LinkController.PaymentMethodResult, Error>) -> Void)?
    var confirmCompletion: ((Result<LinkController.PaymentMethodResult, Error>) -> Void)?

    func present(
        email _: String,
        phoneNumber _: String?,
        from _: UIViewController,
        completion: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    ) {
        presentCompletion = completion
    }

    func confirmSetupIntent(
        clientSecret _: String,
        from _: UIViewController,
        completion: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    ) {
        confirmCompletion = completion
    }
}
