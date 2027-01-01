import Foundation
import PassKit
import React
import StripeApplePay
@testable @_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) import StripeCore
import StripeReactNativeCore
@testable import StripeReactNativePayments
import UIKit
import XCTest

@MainActor
class ApplePayContextHandlerTests: XCTestCase {
    private var savedProcess: StripeClientHolder.Process?
    private var savedUrlScheme: String?
    private var savedMerchantIdentifier: String?
    private var savedSharedKey: String?
    private var savedSharedAccount: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedUrlScheme = StripeClientHolder.urlScheme
        savedMerchantIdentifier = StripeClientHolder.merchantIdentifier
        savedSharedKey = STPAPIClient.shared.publishableKey
        savedSharedAccount = STPAPIClient.shared.stripeAccount
    }

    override func tearDown() {
        // Work the test queued can still open or close a sheet, and the next test must not find one.
        waitForMainQueue()
        waitUntil("no Apple Pay sheet is open") { !applePaySheetIsOpen() }
        if let savedProcess {
            _ = StripeClientHolder.installProcess(
                savedProcess,
                urlScheme: savedUrlScheme,
                merchantIdentifier: savedMerchantIdentifier
            )
        } else {
            StripeClientHolder.clear()
        }
        STPAPIClient.shared.publishableKey = savedSharedKey
        STPAPIClient.shared.stripeAccount = savedSharedAccount
        super.tearDown()
    }

    func test_createPlatformPayPaymentMethod_withoutApplePay_resolvesMissingParameter() throws {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: [:],
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["message"] as? String, "You must provide the `applePay` parameter.")
    }

    func test_secondCreatePlatformPayPaymentMethodWhileOneIsOpen_failsAlreadyInProgress() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        var firstResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { firstResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)

        var secondResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { secondResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in
                XCTFail("createPlatformPayPaymentMethod should resolve the in-progress error")
            }
        )

        let error = try XCTUnwrap(secondResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Failed")
        XCTAssertEqual(error["message"] as? String, "Apple Pay is already in progress")
        XCTAssertNil(firstResult)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)

        sdk.dismissPlatformPay(resolver: { _ in }, rejecter: { _, _, _ in })
    }

    func test_createAndDismissFromBackgroundQueue_settleOnceAndRefuseSecondCreate() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        var firstCalls = 0
        var firstResult: NSDictionary?
        var firstSettledOnMain = false
        let firstCalled = expectation(description: "first create called")
        let firstSettled = expectation(description: "first create settled")

        DispatchQueue.global().async {
            sdk.createPlatformPayPaymentMethod(
                params: self.applePayCreateParams(),
                usesDeprecatedTokenFlow: false,
                client: nil,
                resolver: { value in
                    firstCalls += 1
                    firstResult = value as? NSDictionary
                    firstSettledOnMain = Thread.isMainThread
                    firstSettled.fulfill()
                },
                rejecter: { _, _, _ in }
            )
            firstCalled.fulfill()
        }
        wait(for: [firstCalled], timeout: 2)
        waitForMainQueue()
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertEqual(firstCalls, 0)

        var secondCalls = 0
        var secondResult: NSDictionary?
        var secondSettledOnMain = false
        let secondSettled = expectation(description: "second create settled")
        var dismissCalls = 0
        var dismissed: Bool?
        var dismissSettledOnMain = false
        let dismissSettled = expectation(description: "dismiss settled")
        DispatchQueue.global().async {
            sdk.createPlatformPayPaymentMethod(
                params: self.applePayCreateParams(),
                usesDeprecatedTokenFlow: false,
                client: nil,
                resolver: { value in
                    secondCalls += 1
                    secondResult = value as? NSDictionary
                    secondSettledOnMain = Thread.isMainThread
                    secondSettled.fulfill()
                },
                rejecter: { _, _, _ in
                    XCTFail("createPlatformPayPaymentMethod should resolve the in-progress error")
                }
            )
            sdk.dismissPlatformPay(
                resolver: { value in
                    dismissCalls += 1
                    dismissed = value as? Bool
                    dismissSettledOnMain = Thread.isMainThread
                    dismissSettled.fulfill()
                },
                rejecter: { _, _, _ in }
            )
        }
        wait(for: [secondSettled, firstSettled, dismissSettled], timeout: 2)
        let busy = try XCTUnwrap(secondResult?["error"] as? NSDictionary)
        XCTAssertEqual(busy["code"] as? String, "Failed")
        XCTAssertEqual(busy["message"] as? String, "Apple Pay is already in progress")
        XCTAssertEqual(secondCalls, 1)
        XCTAssertTrue(secondSettledOnMain)
        XCTAssertEqual(firstCalls, 1)
        XCTAssertTrue(firstSettledOnMain)
        XCTAssertEqual(dismissCalls, 1)
        XCTAssertTrue(dismissSettledOnMain)
        XCTAssertEqual(dismissed, true)
        let error = try XCTUnwrap(firstResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        XCTAssertEqual(error["message"] as? String, "The payment has been canceled")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertEqual(secondCalls, 1)
    }

    func test_createWhileAnotherScreenIsOpening_opensASheetTheCustomerCanCancel() throws {
        installMerchantIdentifier()
        let screen = presentScreen()
        let sdk = StripeSdkImpl()
        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let controller = try XCTUnwrap(sdk.applePaymentAuthorizationController)
        let delegate = try XCTUnwrap(takeDelegate(of: controller))
        XCTAssertTrue(screen.isBeingPresented)

        waitUntil("the sheet is open") { controller.presentingViewController != nil && !controller.isBeingPresented }
        XCTAssertNil(createResult)
        XCTAssertTrue(sdk.applePaymentAuthorizationController === controller)

        delegate.paymentAuthorizationViewControllerDidFinish(controller)

        let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        waitUntil("the sheet is closed") { controller.presentingViewController == nil }
        dismissScreen(screen)
    }

    func test_createWhileAnotherScreenIsClosing_opensASheetTheCustomerCanCancel() throws {
        installMerchantIdentifier()
        let screen = presentScreen(animated: false)
        waitUntil("the other screen is open") { screen.presentingViewController != nil && !screen.isBeingPresented }
        screen.dismiss(animated: true)
        let sdk = StripeSdkImpl()
        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let controller = try XCTUnwrap(sdk.applePaymentAuthorizationController)
        let delegate = try XCTUnwrap(takeDelegate(of: controller))
        XCTAssertTrue(screen.isBeingDismissed)

        waitUntil("the sheet is open") { controller.presentingViewController != nil && !controller.isBeingPresented }
        XCTAssertNil(screen.presentingViewController)
        XCTAssertNil(createResult)
        XCTAssertTrue(sdk.applePaymentAuthorizationController === controller)

        delegate.paymentAuthorizationViewControllerDidFinish(controller)

        let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        waitUntil("the sheet is closed") { controller.presentingViewController == nil }
    }

    func test_dismissWhileAnotherScreenIsOpening_neverOpensTheSheet() throws {
        installMerchantIdentifier()
        let screen = presentScreen()
        let sdk = StripeSdkImpl()
        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        waitForMainQueue()
        XCTAssertTrue(screen.isBeingPresented)

        var dismissed: Bool?
        sdk.dismissPlatformPay(
            resolver: { dismissed = $0 as? Bool },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(dismissed, true)
        let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")

        waitUntil("the other screen is open") { !screen.isBeingPresented }
        waitForMainQueue()
        waitForMainQueue()
        XCTAssertNil(screen.presentedViewController)
        dismissScreen(screen)
    }

    func test_confirmPlatformPayWhileAnotherScreenIsOpening_waitsThenPresents() throws {
        let present = try XCTUnwrap(
            class_getInstanceMethod(
                PKPaymentAuthorizationController.self,
                #selector(PKPaymentAuthorizationController.present(completion:))
            )
        )
        var presentCalls = 0
        let countPresent: @convention(block) (PKPaymentAuthorizationController, Any?) -> Void = { _, _ in
            presentCalls += 1
        }
        let original = method_setImplementation(present, imp_implementationWithBlock(countPresent))
        defer { method_setImplementation(present, original) }

        installMerchantIdentifier()
        let screen = presentScreen()
        let sdk = StripeSdkImpl()
        sdk.confirmPlatformPay(
            clientSecret: "pi_test_secret",
            params: applePayParams(amount: "10.00"),
            isPaymentIntent: true,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(screen.isBeingPresented)
        waitForMainQueue()
        XCTAssertEqual(presentCalls, 0)

        waitUntil("the other screen is open") { !screen.isBeingPresented }
        waitUntil("Apple Pay present is called") { presentCalls == 1 }
        dismissScreen(screen)
        sdk.confirmApplePayResolver = nil
        sdk.platformPaySheet = nil
    }

    func test_presentPlatformPayWhileAnotherScreenIsOpening_waitsThenPresents() throws {
        let present = try XCTUnwrap(
            class_getInstanceMethod(
                PKPaymentAuthorizationController.self,
                #selector(PKPaymentAuthorizationController.present(completion:))
            )
        )
        var presentCalls = 0
        let countPresent: @convention(block) (PKPaymentAuthorizationController, Any?) -> Void = { _, _ in
            presentCalls += 1
        }
        let original = method_setImplementation(present, imp_implementationWithBlock(countPresent))
        defer { method_setImplementation(present, original) }

        installMerchantIdentifier()
        let screen = presentScreen()
        let sdk = StripeSdkImpl()
        sdk.presentPlatformPay(
            params: applePayParams(amount: "10.00"),
            client: nil,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertTrue(screen.isBeingPresented)
        waitForMainQueue()
        XCTAssertEqual(presentCalls, 0)

        waitUntil("the other screen is open") { !screen.isBeingPresented }
        waitUntil("Apple Pay present is called") { presentCalls == 1 }
        dismissScreen(screen)
        sdk.confirmApplePayResolver = nil
        sdk.platformPaySheet = nil
    }

    func test_animateAlongsideTransitionReturningFalse_presentsOnce() throws {
        try assertCreatePresentsOnceWhenTransitionCannotQueue(invokeLateCompletion: false)
    }

    func test_animateAlongsideTransitionReturningFalse_lateCompletionStillPresentsOnce() throws {
        try assertCreatePresentsOnceWhenTransitionCannotQueue(invokeLateCompletion: true)
    }

    func test_confirmPlatformPayWhenTransitionCannotQueue_lateCompletionStillPresentsOnce() throws {
        let present = try XCTUnwrap(
            class_getInstanceMethod(
                PKPaymentAuthorizationController.self,
                #selector(PKPaymentAuthorizationController.present(completion:))
            )
        )
        var presentCalls = 0
        let countPresent: @convention(block) (PKPaymentAuthorizationController, Any?) -> Void = { _, _ in
            presentCalls += 1
        }
        let original = method_setImplementation(present, imp_implementationWithBlock(countPresent))
        defer { method_setImplementation(present, original) }

        installMerchantIdentifier()
        let screen = presentScreen()
        XCTAssertTrue(screen.isBeingPresented)
        var lateCompletion: (() -> Void)?
        let restoreTransition = try swizzleAnimateAlongsideTransition(
            of: screen,
            returning: false,
            captureCompletion: { completion in
                lateCompletion = completion
            }
        )
        defer { restoreTransition() }

        let sdk = StripeSdkImpl()
        sdk.confirmPlatformPay(
            clientSecret: "pi_test_secret",
            params: applePayParams(amount: "10.00"),
            isPaymentIntent: true,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        waitUntil("Apple Pay present is called") { presentCalls == 1 }
        try XCTUnwrap(lateCompletion)()
        waitForMainQueue()
        waitForMainQueue()
        XCTAssertEqual(presentCalls, 1)

        restoreTransition()
        dismissScreen(screen)
        sdk.confirmApplePayResolver = nil
        sdk.platformPaySheet = nil
    }

    func test_createWhileConfirmPlatformPayIsOpen_failsAlreadyInProgress() throws {
        // PassKit opens this sheet outside the app's own screens, and the SDK has no call that closes it.
        let present = try XCTUnwrap(
            class_getInstanceMethod(
                PKPaymentAuthorizationController.self,
                #selector(PKPaymentAuthorizationController.present(completion:))
            )
        )
        var presentCalls = 0
        let countPresent: @convention(block) (PKPaymentAuthorizationController, Any?) -> Void = { _, _ in
            presentCalls += 1
        }
        let original = method_setImplementation(present, imp_implementationWithBlock(countPresent))
        defer { method_setImplementation(present, original) }

        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        sdk.confirmPlatformPay(
            clientSecret: "pi_test_secret",
            params: applePayParams(amount: "10.00"),
            isPaymentIntent: true,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.confirmApplePayResolver)
        let labels = sdk.applePaySummaryItems.map(\.label)
        let amounts = sdk.applePaySummaryItems.map(\.amount)

        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayParams(amount: "0.00"),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Failed")
        XCTAssertEqual(error["message"] as? String, "Apple Pay is already in progress")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNotNil(sdk.confirmApplePayResolver)
        XCTAssertEqual(sdk.applePaySummaryItems.map(\.label), labels)
        XCTAssertEqual(sdk.applePaySummaryItems.map(\.amount), amounts)

        waitForMainQueue()
        XCTAssertEqual(presentCalls, 1)
    }

    func test_confirmPlatformPayWhileCreateIsOpen_failsAlreadyInProgress() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayParams(amount: "0.00"),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        let labels = sdk.applePaySummaryItems.map(\.label)
        let amounts = sdk.applePaySummaryItems.map(\.amount)

        var confirmResult: NSDictionary?
        sdk.confirmPlatformPay(
            clientSecret: "pi_test_secret",
            params: applePayParams(amount: "10.00"),
            isPaymentIntent: true,
            resolver: { confirmResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(confirmResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Failed")
        XCTAssertEqual(error["message"] as? String, "Apple Pay is already in progress")
        XCTAssertNil(createResult)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.confirmApplePayResolver)
        XCTAssertEqual(sdk.applePaySummaryItems.map(\.label), labels)
        XCTAssertEqual(sdk.applePaySummaryItems.map(\.amount), amounts)

        sdk.dismissPlatformPay(resolver: { _ in }, rejecter: { _, _, _ in })
    }

    func test_confirmPlatformPayFromBackgroundQueue_resolvesOnMain() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        sdk.createPlatformPayPaymentMethodResolver = { _ in }
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)

        var confirmCalls = 0
        var confirmResult: NSDictionary?
        var confirmSettledOnMain = false
        let confirmSettled = expectation(description: "confirm settled")
        DispatchQueue.global().async {
            sdk.confirmPlatformPay(
                clientSecret: "pi_test_secret",
                params: self.applePayParams(amount: "10.00"),
                isPaymentIntent: true,
                resolver: { value in
                    confirmCalls += 1
                    confirmResult = value as? NSDictionary
                    confirmSettledOnMain = Thread.isMainThread
                    confirmSettled.fulfill()
                },
                rejecter: { _, _, _ in }
            )
        }
        wait(for: [confirmSettled], timeout: 2)
        let error = try XCTUnwrap(confirmResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["message"] as? String, "Apple Pay is already in progress")
        XCTAssertEqual(confirmCalls, 1)
        XCTAssertTrue(confirmSettledOnMain)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.confirmApplePayResolver)
    }

    func test_confirmPlatformPayWhenApplePayCannotStart_doesNotBlockLaterCreate() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        var confirmResult: NSDictionary?
        sdk.confirmPlatformPay(
            clientSecret: "pi_test_secret",
            params: applePayParams(amount: "10.00", supportedNetworks: []),
            isPaymentIntent: true,
            resolver: { confirmResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(confirmResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["message"] as? String, "Payment not completed")
        XCTAssertNil(sdk.confirmApplePayResolver)
        XCTAssertNil(sdk.confirmApplePayPaymentClientSecret)
        XCTAssertNil(sdk.confirmApplePaySetupClientSecret)

        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(createResult)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        sdk.dismissPlatformPay(resolver: { _ in }, rejecter: { _, _, _ in })
    }

    func test_dismissPlatformPay_settlesCreatePlatformPayPaymentMethod() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)

        var dismissed: Bool?
        sdk.dismissPlatformPay(
            resolver: { dismissed = $0 as? Bool },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(dismissed, true)
        let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        XCTAssertEqual(error["message"] as? String, "The payment has been canceled")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
    }

    func test_paymentAuthorizationViewControllerDidFinish_settlesCancelWhenFlowCanBeCanceled() throws {
        let controller = try makePaymentAuthorizationController()
        let sdk = StripeSdkImpl()
        sdk.applePaymentMethodFlowCanBeCanceled = true
        sdk.applePaymentAuthorizationController = controller
        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethodResolver = { createResult = $0 as? NSDictionary }

        sdk.paymentAuthorizationViewControllerDidFinish(controller)

        let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        XCTAssertEqual(error["message"] as? String, "The payment has been canceled")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.applePaymentAuthorizationController)
        XCTAssertFalse(sdk.applePaymentMethodFlowCanBeCanceled)
    }

    func test_settleCreatePlatformPayPaymentMethodIfPresentationFailed_settlesFailed() throws {
        let controller = try makePaymentAuthorizationController()
        let sdk = StripeSdkImpl()
        sdk.applePaymentMethodFlowCanBeCanceled = true
        sdk.applePaymentAuthorizationController = controller
        var createResult: NSDictionary?
        var calls = 0
        sdk.createPlatformPayPaymentMethodResolver = { value in
            calls += 1
            createResult = value as? NSDictionary
        }

        sdk.settleCreatePlatformPayPaymentMethodIfPresentationFailed(controller)
        sdk.settleCreatePlatformPayPaymentMethodIfPresentationFailed(controller)

        XCTAssertEqual(calls, 1)
        let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Failed")
        XCTAssertEqual(error["message"] as? String, "Unable to present Apple Pay.")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.applePaymentAuthorizationController)
        XCTAssertFalse(sdk.applePaymentMethodFlowCanBeCanceled)
    }

    func test_invalidateCreatePlatformPayPaymentMethod_settlesOpenCreate() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)

        sdk.invalidateCreatePlatformPayPaymentMethod()

        let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
        XCTAssertEqual(error["message"] as? String, "The payment has been canceled")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.applePaymentAuthorizationController)
        XCTAssertFalse(sdk.applePaymentMethodFlowCanBeCanceled)

        var laterResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { laterResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(laterResult)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        sdk.invalidateCreatePlatformPayPaymentMethod()
    }

    func test_invalidateAfterAuthorize_keepsResolverUntilStripeAnswers() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        var firstCalls = 0
        var firstResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { value in
                firstCalls += 1
                firstResult = value as? NSDictionary
            },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)

        sdk.applePaymentMethodFlowCanBeCanceled = false

        sdk.invalidateCreatePlatformPayPaymentMethod()

        XCTAssertEqual(firstCalls, 0)
        XCTAssertNil(firstResult)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.applePaymentAuthorizationController)

        var secondCalls = 0
        var secondResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { value in
                secondCalls += 1
                secondResult = value as? NSDictionary
            },
            rejecter: { _, _, _ in
                XCTFail("createPlatformPayPaymentMethod should resolve the in-progress error")
            }
        )
        let busy = try XCTUnwrap(secondResult?["error"] as? NSDictionary)
        XCTAssertEqual(busy["code"] as? String, "Failed")
        XCTAssertEqual(busy["message"] as? String, "Apple Pay is already in progress")
        XCTAssertEqual(secondCalls, 1)
        XCTAssertEqual(firstCalls, 0)

        sdk.settleCreatePlatformPayPaymentMethod([
            "paymentMethod": ["id": "pm_late_first"],
        ])

        XCTAssertEqual(firstCalls, 1)
        XCTAssertEqual((firstResult?["paymentMethod"] as? NSDictionary)?["id"] as? String, "pm_late_first")
        XCTAssertEqual(secondCalls, 1)
        XCTAssertEqual((secondResult?["error"] as? NSDictionary)?["message"] as? String, "Apple Pay is already in progress")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)

        var laterResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { laterResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(laterResult)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        sdk.invalidateCreatePlatformPayPaymentMethod()
    }

    func test_invalidateAfterAuthorize_lateStripeFailureSettlesOnlyTheFirstCall() throws {
        installMerchantIdentifier()
        let sdk = StripeSdkImpl()
        var firstCalls = 0
        var firstResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { value in
                firstCalls += 1
                firstResult = value as? NSDictionary
            },
            rejecter: { _, _, _ in }
        )
        sdk.applePaymentMethodFlowCanBeCanceled = false

        sdk.invalidateCreatePlatformPayPaymentMethod()

        var secondResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { secondResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((secondResult?["error"] as? NSDictionary)?["message"] as? String, "Apple Pay is already in progress")

        sdk.settleCreatePlatformPayPaymentMethod(
            Errors.createError(ErrorType.Failed, "The PaymentMethod could not be created")
        )

        XCTAssertEqual(firstCalls, 1)
        XCTAssertEqual((firstResult?["error"] as? NSDictionary)?["message"] as? String, "The PaymentMethod could not be created")
        XCTAssertEqual((secondResult?["error"] as? NSDictionary)?["message"] as? String, "Apple Pay is already in progress")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)

        var laterResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { laterResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(laterResult)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        sdk.invalidateCreatePlatformPayPaymentMethod()
    }

    func test_confirmPlatformPay_withoutApplePay_resolvesMissingParameter() throws {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.confirmPlatformPay(
            clientSecret: "pi_test_secret",
            params: [:],
            isPaymentIntent: true,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["message"] as? String, "You must provide the `applePay` parameter.")
    }

    func test_didCompleteWithApiError_fillsStripeErrorFieldsOnConfirmPromise() throws {
        let sdk = StripeSdkImpl()
        let handler = ApplePayContextHandler(sdk: sdk)
        let context = try makeApplePayContext(delegate: handler)
        attachConfirmSheet(sdk: sdk, context: context)
        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        sdk.confirmApplePayPaymentClientSecret = "pi_test_secret"

        let apiError = try StripeJSONDecoder().decode(
            StripeAPIError.self,
            from: JSONSerialization.data(withJSONObject: [
                "type": "card_error",
                "code": "card_declined",
                "decline_code": "insufficient_funds",
                "message": "Your card was declined.",
            ])
        )
        handler.applePayContext(
            context,
            didCompleteWith: .error,
            error: StripeError.apiError(apiError)
        )

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Failed")
        XCTAssertEqual(error["stripeErrorCode"] as? String, "card_declined")
        XCTAssertEqual(error["declineCode"] as? String, "insufficient_funds")
        XCTAssertEqual(error["type"] as? String, "card_error")
    }

    func test_didCompleteWithUserCancellation_resolvesCanceled() throws {
        let sdk = StripeSdkImpl()
        let handler = ApplePayContextHandler(sdk: sdk)
        let context = try makeApplePayContext(delegate: handler)
        attachConfirmSheet(sdk: sdk, context: context)
        var resolved: NSDictionary?
        sdk.confirmApplePayResolver = { resolved = $0 as? NSDictionary }
        sdk.confirmApplePayPaymentClientSecret = "pi_test_secret"

        handler.applePayContext(context, didCompleteWith: .userCancellation, error: nil)

        let error = try XCTUnwrap(resolved?["error"] as? NSDictionary)
        XCTAssertEqual(error["code"] as? String, "Canceled")
    }

    func test_didCreatePaymentMethod_returnsClientSecret() async throws {
        let sdk = StripeSdkImpl()
        let handler = ApplePayContextHandler(sdk: sdk)
        let context = try makeApplePayContext(delegate: handler)
        attachConfirmSheet(sdk: sdk, context: context)
        sdk.confirmApplePayPaymentClientSecret = "pi_test_secret"
        let paymentMethod = try StripeJSONDecoder().decode(
            StripeAPI.PaymentMethod.self,
            from: JSONSerialization.data(withJSONObject: [
                "id": "pm_test",
                "created": 0,
                "livemode": false,
                "type": "card",
            ])
        )

        let clientSecret = try await handler.applePayContext(
            context,
            didCreatePaymentMethod: paymentMethod,
            paymentInformation: PKPayment()
        )

        XCTAssertEqual(clientSecret, "pi_test_secret")
    }

    private func attachConfirmSheet(sdk: StripeSdkImpl, context: STPApplePayContext) {
        sdk.platformPaySheet = PlatformPaySheet(
            context: context,
            isPaymentIntent: true,
            deferredIntent: false,
            typedHandlers: false,
            hasShippingContactCallback: false,
            hasShippingMethodCallback: false,
            hasCouponCodeCallback: false,
            hasOrderTrackingCallback: false
        )
    }

    private func installMerchantIdentifier() {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_platform_pay", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: "merchant.com.stripe.test"
        )
    }

    private func waitForMainQueue() {
        let drained = expectation(description: "main queue")
        DispatchQueue.main.async {
            drained.fulfill()
        }
        wait(for: [drained], timeout: 2)
    }

    private func waitUntil(
        _ goal: String,
        file: StaticString = #filePath,
        line: UInt = #line,
        _ isReached: () -> Bool
    ) {
        let deadline = Date().addingTimeInterval(5)
        while !isReached() {
            guard Date() < deadline else {
                XCTFail("Timed out waiting until \(goal)", file: file, line: line)
                return
            }
            RunLoop.main.run(until: Date().addingTimeInterval(0.01))
        }
    }

    private func topScreen() -> UIViewController {
        findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
    }

    private func applePaySheetIsOpen() -> Bool {
        var screen = RCTKeyWindow()?.rootViewController
        while let current = screen {
            if current is PKPaymentAuthorizationViewController { return true }
            screen = current.presentedViewController
        }
        return false
    }

    private func assertCreatePresentsOnceWhenTransitionCannotQueue(invokeLateCompletion: Bool) throws {
        installMerchantIdentifier()
        let screen = presentScreen()
        XCTAssertTrue(screen.isBeingPresented)
        var lateCompletion: (() -> Void)?
        let restoreTransition = try swizzleAnimateAlongsideTransition(
            of: screen,
            returning: false,
            captureCompletion: { completion in
                lateCompletion = completion
            }
        )
        defer { restoreTransition() }

        var presentCalls = 0
        let presentMethod = try XCTUnwrap(
            class_getInstanceMethod(
                UIViewController.self,
                #selector(UIViewController.present(_:animated:completion:))
            )
        )
        let originalPresent = method_getImplementation(presentMethod)
        let countPresent: @convention(block) (UIViewController, UIViewController, Bool, (() -> Void)?) -> Void = {
            presenter, presented, animated, completion in
            if presented is PKPaymentAuthorizationViewController {
                presentCalls += 1
            }
            typealias PresentFn = @convention(c) (
                UIViewController, Selector, UIViewController, Bool, (() -> Void)?
            ) -> Void
            unsafeBitCast(originalPresent, to: PresentFn.self)(
                presenter,
                #selector(UIViewController.present(_:animated:completion:)),
                presented,
                animated,
                completion
            )
        }
        method_setImplementation(presentMethod, imp_implementationWithBlock(countPresent))
        defer { method_setImplementation(presentMethod, originalPresent) }

        let sdk = StripeSdkImpl()
        var createResult: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: applePayCreateParams(),
            usesDeprecatedTokenFlow: false,
            client: nil,
            resolver: { createResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let controller = try XCTUnwrap(sdk.applePaymentAuthorizationController)
        _ = takeDelegate(of: controller)

        waitUntil("Apple Pay present is attempted") {
            presentCalls >= 1 || createResult != nil
        }
        waitForMainQueue()
        if invokeLateCompletion {
            try XCTUnwrap(lateCompletion)()
            waitForMainQueue()
            waitForMainQueue()
        } else {
            waitForMainQueue()
        }
        XCTAssertEqual(presentCalls, 1)

        method_setImplementation(presentMethod, originalPresent)
        restoreTransition()

        if controller.presentingViewController != nil {
            waitUntil("the sheet is open") { !controller.isBeingPresented }
            controller.dismiss(animated: false)
            waitUntil("the sheet is closed") { controller.presentingViewController == nil }
            sdk.dismissPlatformPay(resolver: { _ in }, rejecter: { _, _, _ in })
        } else {
            let error = try XCTUnwrap(createResult?["error"] as? NSDictionary)
            XCTAssertEqual(error["code"] as? String, "Failed")
        }
        dismissScreen(screen)
    }

    private func swizzleAnimateAlongsideTransition(
        of screen: UIViewController,
        returning queued: Bool,
        captureCompletion: @escaping (@escaping () -> Void) -> Void
    ) throws -> () -> Void {
        let coordinator = try XCTUnwrap(screen.transitionCoordinator)
        let cls: AnyClass = try XCTUnwrap(object_getClass(coordinator))
        let selector = NSSelectorFromString("animateAlongsideTransition:completion:")
        let method = try XCTUnwrap(class_getInstanceMethod(cls, selector))
        let original = method_getImplementation(method)
        typealias TransitionCompletion = @convention(block) (UIViewControllerTransitionCoordinatorContext) -> Void
        let block: @convention(block) (AnyObject, Any?, TransitionCompletion?) -> Bool = { _, _, completion in
            if let completion {
                captureCompletion {
                    completion(coordinator)
                }
            }
            return queued
        }
        method_setImplementation(method, imp_implementationWithBlock(block))
        return {
            method_setImplementation(method, original)
        }
    }

    /// Starts to open a screen over the app. With animation, it is still opening when this returns.
    private func presentScreen(animated: Bool = true) -> UIViewController {
        waitUntil("the app's screen is still") { topScreen().transitionCoordinator == nil }
        let screen = UIViewController()
        topScreen().present(screen, animated: animated)
        return screen
    }

    /// PassKit shows one sheet at a time, and needs seconds to close the one an earlier test opened.
    /// Until then it finishes every new sheet by itself, so these tests finish the sheet themselves.
    private func takeDelegate(
        of controller: PKPaymentAuthorizationViewController
    ) -> PKPaymentAuthorizationViewControllerDelegate? {
        defer { controller.delegate = nil }
        return controller.delegate
    }

    private func dismissScreen(_ screen: UIViewController) {
        screen.presentingViewController?.dismiss(animated: false)
        waitUntil("the other screen is closed") { screen.presentingViewController == nil }
    }

    private func applePayCreateParams() -> NSDictionary {
        applePayParams(amount: "0.00")
    }

    private func applePayParams(amount: String, supportedNetworks: [String]? = nil) -> NSDictionary {
        var applePay: [String: Any] = [
            "merchantCountryCode": "US",
            "currencyCode": "USD",
            "cartItems": [
                [
                    "paymentType": "Immediate",
                    "label": "Example, Inc.",
                    "amount": amount,
                ],
            ],
        ]
        if let supportedNetworks {
            applePay["supportedNetworks"] = supportedNetworks
        }
        return ["applePay": applePay]
    }

    private func makePaymentAuthorizationController() throws -> PKPaymentAuthorizationViewController {
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.com.stripe.test"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = [.capability3DS]
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Total", amount: 10)]
        return try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))
    }

    private func makeApplePayContext(delegate: ApplePayContextDelegate) throws -> STPApplePayContext {
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.com.stripe.test"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = [.capability3DS]
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Total", amount: 10)]
        return try XCTUnwrap(STPApplePayContext(paymentRequest: request, delegate: delegate))
    }
}
