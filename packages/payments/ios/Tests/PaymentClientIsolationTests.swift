import PassKit
import React
@testable import stripe_react_native
@testable @_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class PaymentClientIsolationTests: XCTestCase {
    private let processKey = "pk_test_isolation_process"
    private let otherKey = "pk_test_isolation_other"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
        StripeClientHolder.setMerchantIdentifier("merchant.isolation")
    }

    override func tearDown() {
        saved.restore()
        RecordingAPI.reset()
        super.tearDown()
    }

    func test_supersededPaymentSheet_presentAndConfirmDoNotUseTheReplacementClientOrIntent() {
        let sdk = StripeSdkImpl()
        let clientA = ["publishableKey": processKey] as NSDictionary
        let clientB = ["publishableKey": otherKey, "stripeAccountId": "acct_b"] as NSDictionary
        var firstInit: Any?
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_a_secret_a",
                "merchantDisplayName": "First",
                "confirmSurfaceId": "payment-sheet-a",
            ],
            client: clientA,
            resolver: { firstInit = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((firstInit as? NSArray)?.count, 0, "first init resolved \(String(describing: firstInit))")
        guard let first = sdk.paymentSheetSession, let firstSheet = sdk.paymentSheet else {
            return XCTFail("first init did not publish a sheet")
        }

        var secondInit: Any?
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_b_secret_b",
                "merchantDisplayName": "Second",
                "confirmSurfaceId": "payment-sheet-b",
            ],
            client: clientB,
            resolver: { secondInit = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((secondInit as? NSArray)?.count, 0, "second init resolved \(String(describing: secondInit))")
        guard let second = sdk.paymentSheetSession, second !== first, first.superseded, let secondSheet = sdk.paymentSheet else {
            return XCTFail("second init did not supersede the first sheet")
        }

        var present: NSDictionary?
        sdk.presentPaymentSheet(session: first, options: [:], resolver: { present = $0 as? NSDictionary }, rejecter: { _, _, _ in })
        var confirm: NSDictionary?
        sdk.confirmPaymentSheetPayment(session: first, resolver: { confirm = $0 as? NSDictionary }, rejecter: { _, _, _ in })

        let presentError = present?["error"] as? NSDictionary
        let confirmError = confirm?["error"] as? NSDictionary
        XCTAssertEqual(presentError?["code"] as? String, "Failed")
        XCTAssertEqual(presentError?["message"] as? String, "This Payment Sheet is no longer active.")
        XCTAssertEqual(confirmError?["code"] as? String, "Failed")
        XCTAssertEqual(confirmError?["message"] as? String, "This Payment Sheet is no longer active.")
        XCTAssertTrue(sdk.paymentSheetSession === second)
        XCTAssertTrue(sdk.paymentSheet === secondSheet)
        XCTAssertEqual(secondSheet.configuration.apiClient.publishableKey, otherKey)
        XCTAssertEqual(secondSheet.configuration.apiClient.stripeAccount, "acct_b")
        XCTAssertEqual(firstSheet.configuration.apiClient.publishableKey, processKey)
        XCTAssertNil(firstSheet.configuration.apiClient.stripeAccount)
        XCTAssertFalse(secondSheet.configuration.apiClient === firstSheet.configuration.apiClient)
        XCTAssertEqual(second.confirmSurfaceId, "payment-sheet-b")
        XCTAssertNil(sdk.claimPaymentSheetSession(generation: first.generation))
        XCTAssertTrue(sdk.claimPaymentSheetSession(generation: second.generation) === second)
    }

    @MainActor
    func test_stalePaymentSheetIntentCallbackDoesNotReplaceTheActiveOne() {
        let sdk = StripeSdkImpl()
        var firstInit: Any?
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_a_secret_a",
                "merchantDisplayName": "First",
                "confirmSurfaceId": "payment-sheet-a",
            ],
            client: ["publishableKey": processKey],
            resolver: { firstInit = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((firstInit as? NSArray)?.count, 0, "first init resolved \(String(describing: firstInit))")
        guard let first = sdk.paymentSheetSession else {
            return XCTFail("first init did not publish a sheet")
        }
        var staleFailures = 0
        sdk.paymentSheetIntentCreationCallback = { result in
            if case .failure(let error) = result,
               error.localizedDescription == "This Payment Sheet is no longer active." {
                staleFailures += 1
            }
        }
        var staleTokenFailures: [String] = []
        sdk.paymentSheetConfirmationTokenIntentCreationCallback = { result in
            switch result {
            case .failure(let error):
                staleTokenFailures.append(error.localizedDescription)
            case .success:
                staleTokenFailures.append("success")
            }
        }

        var secondInit: Any?
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_b_secret_b",
                "merchantDisplayName": "Second",
                "confirmSurfaceId": "payment-sheet-b",
            ],
            client: ["publishableKey": otherKey],
            resolver: { secondInit = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((secondInit as? NSArray)?.count, 0, "second init resolved \(String(describing: secondInit))")
        guard let second = sdk.paymentSheetSession, second !== first, first.superseded else {
            return XCTFail("second init did not supersede the first sheet")
        }
        XCTAssertEqual(staleFailures, 1)
        XCTAssertNil(sdk.paymentSheetIntentCreationCallback)
        XCTAssertEqual(staleTokenFailures, ["This Payment Sheet is no longer active."])
        XCTAssertNil(sdk.paymentSheetConfirmationTokenIntentCreationCallback)

        var staleDelivery: NSDictionary?
        sdk.intentCreationCallback(
            result: ["clientSecret": "pi_active_secret_x"],
            resolver: { staleDelivery = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(
            (staleDelivery?["error"] as? NSDictionary)?["message"] as? String,
            "No intent creation callback was set"
        )
        XCTAssertEqual(staleFailures, 1)

        var activeDeliveries = 0
        sdk.paymentSheetIntentCreationCallback = { _ in activeDeliveries += 1 }
        var present: NSDictionary?
        sdk.presentPaymentSheet(session: first, options: [:], resolver: { present = $0 as? NSDictionary }, rejecter: { _, _, _ in })
        var confirm: NSDictionary?
        sdk.confirmPaymentSheetPayment(session: first, resolver: { confirm = $0 as? NSDictionary }, rejecter: { _, _, _ in })

        XCTAssertEqual((present?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((present?["error"] as? NSDictionary)?["message"] as? String, "This Payment Sheet is no longer active.")
        XCTAssertEqual((confirm?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((confirm?["error"] as? NSDictionary)?["message"] as? String, "This Payment Sheet is no longer active.")
        XCTAssertEqual(activeDeliveries, 0)
        XCTAssertNotNil(sdk.paymentSheetIntentCreationCallback)
        XCTAssertEqual(staleFailures, 1)
        XCTAssertEqual(staleTokenFailures, ["This Payment Sheet is no longer active."])
        XCTAssertNil(sdk.paymentSheetConfirmationTokenIntentCreationCallback)
        XCTAssertTrue(sdk.paymentSheetSession === second)
        XCTAssertEqual(second.confirmSurfaceId, "payment-sheet-b")
        XCTAssertFalse(second.superseded)
        XCTAssertNil(sdk.claimPaymentSheetSession(generation: first.generation))
        XCTAssertTrue(sdk.claimPaymentSheetSession(generation: second.generation) === second)
    }

    func test_supersededEmbeddedController_doesNotConfirmUpdateOrClearTheReplacement() async {
        let sdk = StripeSdkImpl()
        let clientA = CallAPIClients.client(for: ["publishableKey": processKey])
        let clientB = CallAPIClients.client(for: ["publishableKey": otherKey])
        let first = sdk.adoptEmbeddedController(apiClient: clientA)
        let marker = NSObject()
        first.eventIdentity = ObjectIdentifier(marker)
        XCTAssertTrue(sdk.acceptsEmbeddedEvent(ObjectIdentifier(marker)))
        let second = sdk.adoptEmbeddedController(apiClient: clientB)
        let replacement = NSObject()
        second.eventIdentity = ObjectIdentifier(replacement)

        var confirmed: NSDictionary?
        sdk.confirmEmbedded(first) { confirmed = $0 as? NSDictionary }
        let built = sdk.buildIntentConfiguration(intentConfigurationParams: [
            "mode": ["type": "payment", "amount": 100, "currencyCode": "usd"],
            "confirmHandler": true,
        ])
        guard case .success(let intent) = built else {
            return XCTFail("intent configuration")
        }
        let updatedResult = await first.updateElement(intentConfiguration: intent)
        let cleared = sdk.clearEmbedded(first)

        XCTAssertEqual(confirmed?["status"] as? String, "failed")
        XCTAssertEqual(confirmed?["error"] as? String, "This Embedded Payment Element is no longer active.")
        XCTAssertNil(updatedResult)
        XCTAssertFalse(first.didAttemptUpdate)
        XCTAssertFalse(second.didAttemptUpdate)
        XCTAssertFalse(cleared)
        XCTAssertFalse(first.didClearLiveElement)
        XCTAssertFalse(second.didClearLiveElement)
        XCTAssertTrue(sdk.embeddedController === second)
        XCTAssertTrue(second.apiClient === clientB)
        XCTAssertFalse(second.apiClient === clientA)
        XCTAssertFalse(sdk.acceptsEmbeddedEvent(ObjectIdentifier(marker)))
        XCTAssertTrue(sdk.acceptsEmbeddedEvent(ObjectIdentifier(replacement)))
    }

    func test_slowerEmbeddedCreateDoesNotSupersedeANewerOne() {
        let sdk = StripeSdkImpl()
        let clientA = CallAPIClients.client(for: ["publishableKey": processKey])
        let clientB = CallAPIClients.client(for: ["publishableKey": otherKey])
        let older = sdk.reserveEmbeddedGeneration()
        let newer = sdk.reserveEmbeddedGeneration()

        XCTAssertNil(sdk.adoptEmbeddedController(apiClient: clientA, generation: older))
        XCTAssertNil(sdk.embeddedController)

        let live = sdk.adoptEmbeddedController(apiClient: clientB, generation: newer)
        XCTAssertNotNil(live)
        XCTAssertTrue(sdk.embeddedController === live)
        XCTAssertEqual(sdk.embeddedGeneration, newer)
        XCTAssertFalse(live?.superseded ?? true)
        XCTAssertTrue(live?.apiClient === clientB)
        XCTAssertFalse(live?.apiClient === clientA)

        XCTAssertNil(sdk.adoptEmbeddedController(apiClient: clientA, generation: older))
        XCTAssertTrue(sdk.embeddedController === live)
        XCTAssertFalse(live?.superseded ?? true)
        XCTAssertEqual(live?.confirmSurfaceId, nil)
        XCTAssertTrue(live?.apiClient === clientB)
    }

    func test_confirmOrUpdateWithAnotherSurfaceDoesNotTouchTheCurrentElement() {
        let sdk = StripeSdkImpl()
        let current = sdk.adoptEmbeddedController(
            apiClient: CallAPIClients.client(for: ["publishableKey": processKey])
        )
        current.confirmSurfaceId = "embedded-live"
        let marker = NSObject()
        current.eventIdentity = ObjectIdentifier(marker)

        var confirmed: NSDictionary?
        sdk.confirmEmbeddedPaymentElement(
            viewTag: -1,
            confirmSurfaceId: "embedded-old",
            resolve: { confirmed = $0 as? NSDictionary },
            reject: { _, _, _ in }
        )
        XCTAssertEqual(confirmed?["status"] as? String, "failed")
        XCTAssertEqual(
            confirmed?["error"] as? String,
            "This Embedded Payment Element is no longer active."
        )
        XCTAssertTrue(sdk.embeddedController === current)
        XCTAssertEqual(current.confirmSurfaceId, "embedded-live")
        XCTAssertFalse(current.superseded)
        XCTAssertFalse(current.didAttemptUpdate)
        XCTAssertTrue(sdk.acceptsEmbeddedEvent(ObjectIdentifier(marker)))

        var updated: NSDictionary?
        sdk.updateEmbeddedPaymentElement(
            intentConfig: [
                "confirmSurfaceId": "embedded-old",
                "mode": ["type": "payment", "amount": 999, "currencyCode": "usd"],
                "confirmHandler": true,
            ],
            resolve: { updated = $0 as? NSDictionary },
            reject: { _, _, _ in }
        )
        XCTAssertEqual(updated?["status"] as? String, "failed")
        XCTAssertEqual(
            updated?["error"] as? String,
            "This Embedded Payment Element is no longer active."
        )
        XCTAssertFalse(current.didAttemptUpdate)
        XCTAssertTrue(sdk.embeddedController === current)
        XCTAssertEqual(current.confirmSurfaceId, "embedded-live")
        XCTAssertFalse(current.superseded)
        XCTAssertTrue(sdk.acceptsEmbeddedEvent(ObjectIdentifier(marker)))
    }

    func test_clearEmbeddedPaymentOptionWithAnOlderSurfaceLeavesTheReplacement() {
        let sdk = StripeSdkImpl()
        let first = sdk.adoptEmbeddedController(
            apiClient: CallAPIClients.client(for: ["publishableKey": processKey])
        )
        first.confirmSurfaceId = "a"
        let second = sdk.adoptEmbeddedController(
            apiClient: CallAPIClients.client(for: ["publishableKey": otherKey])
        )
        second.confirmSurfaceId = "b"

        sdk.clearEmbeddedPaymentOption(confirmSurfaceId: "a")
        XCTAssertFalse(second.didClearLiveElement)

        sdk.clearEmbeddedPaymentOption(confirmSurfaceId: "b")
        XCTAssertTrue(second.didClearLiveElement)
    }

    func test_createPlatformPay_usesACallClientThatDiffersFromTheProcessClient() {
        let sdk = StripeSdkImpl()
        let params: NSDictionary = [
            "applePay": [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [["paymentType": "Immediate", "label": "Call client", "amount": "1.00"]],
            ],
        ]
        let call: NSDictionary = [
            "publishableKey": otherKey,
            "stripeAccountId": "acct_late",
            "merchantIdentifier": "merchant.isolation",
        ]
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: params,
            usesDeprecatedTokenFlow: false,
            client: call,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotEqual(
            (resolved?["error"] as? NSDictionary)?["stripeErrorCode"] as? String,
            "client_mismatch"
        )
        XCTAssertTrue(sdk.platformPayAPIClient === CallAPIClients.client(for: call))
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
    }

    func test_confirmPlatformPay_rejectsADifferentClientBeforePresenting() {
        let sdk = StripeSdkImpl()
        let params: NSDictionary = [
            "applePay": [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [["paymentType": "Immediate", "label": "Confirm", "amount": "1.00"]],
            ],
        ]
        var resolved: NSDictionary?
        sdk.confirmPlatformPay(
            clientSecret: "pi_isolation_secret_abc",
            params: params,
            isPaymentIntent: true,
            client: [
                "publishableKey": otherKey,
                "stripeAccountId": "acct_late",
                "merchantIdentifier": "merchant.isolation",
            ],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(
            (resolved?["error"] as? NSDictionary)?["stripeErrorCode"] as? String,
            "client_mismatch"
        )
        XCTAssertNil(sdk.confirmApplePayResolver)
    }

    func test_presentAndConfirmRejectASurfaceThatIsNotCurrent() {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_live_secret_abc",
                "merchantDisplayName": "Live",
                "confirmSurfaceId": "payment-sheet-live",
            ],
            client: ["publishableKey": processKey],
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        var present: NSDictionary?
        sdk.presentPaymentSheet(
            options: ["confirmSurfaceId": "payment-sheet-old"],
            resolver: { present = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        var confirm: NSDictionary?
        sdk.confirmPaymentSheetPayment(
            options: ["confirmSurfaceId": "payment-sheet-old"],
            resolver: { confirm = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(
            (present?["error"] as? NSDictionary)?["message"] as? String,
            "This Payment Sheet is no longer active."
        )
        XCTAssertEqual(
            (confirm?["error"] as? NSDictionary)?["message"] as? String,
            "This Payment Sheet is no longer active."
        )
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "payment-sheet-live")
    }

    func test_createPlatformPay_withoutAnInstallDoesNotPresent() {
        StripeClientHolder.installProcess(nil)
        let sdk = StripeSdkImpl()
        let params: NSDictionary = [
            "applePay": [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [["paymentType": "Immediate", "label": "Missing", "amount": "1.00"]],
            ],
        ]
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: params,
            usesDeprecatedTokenFlow: false,
            client: ["publishableKey": otherKey, "merchantIdentifier": "merchant.isolation"],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
        XCTAssertNil(sdk.applePaymentAuthorizationController)
    }

    func test_createTokenForCVCUpdate_resolvesMissingInitWhenNothingIsInstalled() {
        StripeClientHolder.installProcess(nil)
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.createTokenForCVCUpdate(
            cvc: "123",
            client: ["publishableKey": otherKey],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }

    func test_client_returnsAClientForAPassedKeyWhenNothingIsInstalled() {
        StripeClientHolder.installProcess(nil)
        let client = CallAPIClients.client(for: ["publishableKey": otherKey])
        XCTAssertEqual(client.publishableKey, otherKey)
        XCTAssertFalse(client === STPAPIClient.shared)
    }

    func test_secondConfirmDoesNotReplaceTheFirstResolver() {
        let sdk = StripeSdkImpl()
        var first: NSDictionary?
        sdk.confirmPaymentResolver = { first = $0 as? NSDictionary }
        var second: NSDictionary?
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_isolation_secret_abc",
            params: ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]],
            options: [:],
            client: ["publishableKey": processKey],
            resolver: { second = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let secondError = second?["error"] as? NSDictionary
        XCTAssertEqual(secondError?["message"] as? String, "A confirmation is already in progress")
        XCTAssertNil(first)
        sdk.onCompleteConfirmPayment(
            status: .failed,
            paymentIntent: nil,
            error: NSError(domain: "isolation", code: 1, userInfo: [NSLocalizedDescriptionKey: "first confirmation failed"])
        )
        XCTAssertEqual((first?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual(secondError?["message"] as? String, "A confirmation is already in progress")
        XCTAssertNil(sdk.confirmPaymentResolver)
    }

    func test_inFlightPaymentHandlerRejectsSetupNextActionAndConfirm() {
        let sdk = StripeSdkImpl()
        let client = ["publishableKey": processKey] as NSDictionary
        let params = ["paymentMethodType": "Card", "paymentMethodData": ["paymentMethodId": "pm_card_visa"]] as NSDictionary
        XCTAssertTrue(sdk.claimPaymentHandler { _ in })

        var setup: NSDictionary?
        sdk.confirmSetupIntent(
            setupIntentClientSecret: "seti_isolation_secret_abc",
            params: params,
            options: [:],
            client: client,
            resolver: { setup = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        var next: NSDictionary?
        sdk.handleNextAction(
            paymentIntentClientSecret: "pi_isolation_secret_abc",
            returnURL: nil,
            client: client,
            resolver: { next = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        var setupNext: NSDictionary?
        sdk.handleNextActionForSetup(
            setupIntentClientSecret: "seti_isolation_secret_abc",
            returnURL: nil,
            client: client,
            resolver: { setupNext = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        var confirm: NSDictionary?
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_isolation_secret_abc",
            params: params,
            options: [:],
            client: client,
            resolver: { confirm = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(
            (setup?["error"] as? NSDictionary)?["message"] as? String,
            "A confirmation is already in progress"
        )
        XCTAssertEqual(
            (next?["error"] as? NSDictionary)?["message"] as? String,
            "A confirmation is already in progress"
        )
        XCTAssertEqual(
            (setupNext?["error"] as? NSDictionary)?["message"] as? String,
            "A confirmation is already in progress"
        )
        XCTAssertEqual(
            (confirm?["error"] as? NSDictionary)?["message"] as? String,
            "A confirmation is already in progress"
        )
        XCTAssertNil(sdk.confirmPaymentResolver)

        sdk.releasePaymentHandler()
        XCTAssertTrue(sdk.claimPaymentHandler { _ in })
    }

    func test_customerAdapterAnswerDoesNotResumeTwiceOrTheNextSheet() {
        let sdk = StripeSdkImpl()
        var old = 0
        var cancelled = 0
        var next = 0
        sdk.attachPaymentMethodCallback = { old += 1 }
        sdk.attachPaymentMethodFailure = { error in
            XCTAssertTrue(error is CancellationError)
            cancelled += 1
        }
        sdk.invalidateCustomerAdapterContinuations()
        XCTAssertEqual(old, 0)
        XCTAssertEqual(cancelled, 1)
        XCTAssertNil(sdk.attachPaymentMethodCallback)
        XCTAssertNil(sdk.attachPaymentMethodFailure)
        XCTAssertFalse(sdk.installCustomerAdapterContinuation(epoch: 0) { sdk.attachPaymentMethodCallback = { next += 1 } })
        XCTAssertTrue(sdk.installCustomerAdapterContinuation(epoch: sdk.customerAdapterEpoch) {
            sdk.attachPaymentMethodCallback = { next += 1 }
        })
        sdk.customerAdapterAttachPaymentMethodCallback(unusedPaymentMethod: [:], resolver: { _ in }, rejecter: { _, _, _ in })
        sdk.customerAdapterAttachPaymentMethodCallback(unusedPaymentMethod: [:], resolver: { _ in }, rejecter: { _, _, _ in })
        XCTAssertEqual(old, 0)
        XCTAssertEqual(cancelled, 1)
        XCTAssertEqual(next, 1)

        var fetched = 0
        sdk.fetchPaymentMethodsCallback = { _ in fetched += 1 }
        sdk.customerAdapterFetchPaymentMethodsCallback(paymentMethods: [], resolver: { _ in }, rejecter: { _, _, _ in })
        var secondFetch: NSDictionary?
        sdk.customerAdapterFetchPaymentMethodsCallback(paymentMethods: [], resolver: { secondFetch = $0 as? NSDictionary }, rejecter: { _, _, _ in })
        XCTAssertEqual(fetched, 1)
        XCTAssertEqual(
            (secondFetch?["error"] as? NSDictionary)?["message"] as? String,
            "Internal error: no customer adapter fetch payment methods callback"
        )

        var setupResumes = 0
        sdk.setupIntentClientSecretForCustomerAttachCallback = { _ in setupResumes += 1 }
        sdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
            clientSecret: "seti_isolation_secret_abc",
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        sdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
            clientSecret: "seti_isolation_secret_again",
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(setupResumes, 1)
    }

    func test_invalidateCustomerAdapterContinuationsResumesByThrowing() {
        let sdk = StripeSdkImpl()
        var successes = 0
        var failures = 0
        func fail(_ error: Error) {
            XCTAssertTrue(error is CancellationError)
            failures += 1
        }
        sdk.fetchPaymentMethodsCallback = { _ in successes += 1 }
        sdk.fetchPaymentMethodsFailure = fail
        sdk.attachPaymentMethodCallback = { successes += 1 }
        sdk.attachPaymentMethodFailure = fail
        sdk.detachPaymentMethodCallback = { successes += 1 }
        sdk.detachPaymentMethodFailure = fail
        sdk.setSelectedPaymentOptionCallback = { successes += 1 }
        sdk.setSelectedPaymentOptionFailure = fail
        sdk.fetchSelectedPaymentOptionCallback = { _ in successes += 1 }
        sdk.fetchSelectedPaymentOptionFailure = fail
        sdk.setupIntentClientSecretForCustomerAttachCallback = { _ in successes += 1 }
        sdk.setupIntentClientSecretForCustomerAttachFailure = fail
        sdk.clientSecretProviderSetupIntentClientSecretCallback = { _ in successes += 1 }
        sdk.clientSecretProviderSetupIntentClientSecretFailure = fail

        sdk.invalidateCustomerAdapterContinuations()

        XCTAssertEqual(successes, 0)
        XCTAssertEqual(failures, 7)
        XCTAssertNil(sdk.fetchPaymentMethodsCallback)
        XCTAssertNil(sdk.fetchPaymentMethodsFailure)
        XCTAssertNil(sdk.attachPaymentMethodCallback)
        XCTAssertNil(sdk.attachPaymentMethodFailure)
        XCTAssertNil(sdk.detachPaymentMethodCallback)
        XCTAssertNil(sdk.detachPaymentMethodFailure)
        XCTAssertNil(sdk.setSelectedPaymentOptionCallback)
        XCTAssertNil(sdk.setSelectedPaymentOptionFailure)
        XCTAssertNil(sdk.fetchSelectedPaymentOptionCallback)
        XCTAssertNil(sdk.fetchSelectedPaymentOptionFailure)
        XCTAssertNil(sdk.setupIntentClientSecretForCustomerAttachCallback)
        XCTAssertNil(sdk.setupIntentClientSecretForCustomerAttachFailure)
        XCTAssertNil(sdk.clientSecretProviderSetupIntentClientSecretCallback)
        XCTAssertNil(sdk.clientSecretProviderSetupIntentClientSecretFailure)
    }

    @MainActor
    func test_staleCustomerAdapterEpochResumesByThrowing() async {
        let sdk = StripeSdkImpl()
        let adapter = ReactNativeCustomerAdapter(
            fetchPaymentMethods: true,
            attachPaymentMethod: true,
            detachPaymentMethod: true,
            setSelectedPaymentOption: true,
            fetchSelectedPaymentOption: true,
            setupIntentClientSecretForCustomerAttach: true,
            customerId: "cus_isolation",
            ephemeralKeySecret: "ek_test_isolation",
            setupIntentClientSecret: nil,
            apiClient: CallAPIClients.client(for: ["publishableKey": processKey]),
            stripeSdk: sdk
        )

        func cancelled<T>(_ start: (CheckedContinuation<T, Error>) -> Void) async {
            do {
                _ = try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<T, Error>) in
                    start(continuation)
                    sdk.customerAdapterEpoch += 1
                }
                XCTFail("stale customer adapter call resumed as success")
            } catch is CancellationError {
                return
            } catch {
                XCTFail("expected CancellationError, got \(error)")
            }
        }

        await cancelled { adapter.attachPaymentMethod("pm_stale", continuation: $0) }
        await cancelled { adapter.detachPaymentMethod("pm_stale", continuation: $0) }
        await cancelled { adapter.setSelectedPaymentOption(nil, continuation: $0) }
        await cancelled { adapter.fetchPaymentMethods(continuation: $0) }
        await cancelled { adapter.fetchSelectedPaymentOption(continuation: $0) }
        await cancelled { adapter.setupIntentClientSecretForCustomerAttach(continuation: $0) }

        XCTAssertNil(sdk.attachPaymentMethodCallback)
        XCTAssertNil(sdk.detachPaymentMethodCallback)
        XCTAssertNil(sdk.setSelectedPaymentOptionCallback)
        XCTAssertNil(sdk.fetchPaymentMethodsCallback)
        XCTAssertNil(sdk.fetchSelectedPaymentOptionCallback)
        XCTAssertNil(sdk.setupIntentClientSecretForCustomerAttachCallback)
    }

    @MainActor
    func test_fetchPaymentMethodsGateIgnoresASecondResume() async {
        let sdk = StripeSdkImpl()
        let adapter = ReactNativeCustomerAdapter(
            fetchPaymentMethods: true,
            attachPaymentMethod: false,
            detachPaymentMethod: false,
            setSelectedPaymentOption: false,
            fetchSelectedPaymentOption: false,
            setupIntentClientSecretForCustomerAttach: false,
            customerId: "cus_isolation",
            ephemeralKeySecret: "ek_test_isolation",
            setupIntentClientSecret: nil,
            apiClient: CallAPIClients.client(for: ["publishableKey": processKey]),
            stripeSdk: sdk
        )

        let finished = expectation(description: "fetch payment methods finished")
        var fetched: [STPPaymentMethod]?
        var thrown: Error?
        Task {
            do {
                fetched = try await adapter.fetchPaymentMethods()
            } catch {
                thrown = error
            }
            finished.fulfill()
        }

        let installed = expectation(description: "fetch payment methods callback installed")
        DispatchQueue.main.async {
            func check() {
                if sdk.fetchPaymentMethodsCallback != nil {
                    installed.fulfill()
                } else {
                    DispatchQueue.main.async(execute: check)
                }
            }
            check()
        }
        await fulfillment(of: [installed], timeout: 2)

        sdk.fetchPaymentMethodsCallback?([STPPaymentMethod]())
        sdk.fetchPaymentMethodsFailure?(NSError(domain: "test.fetchPaymentMethods", code: 1))

        await fulfillment(of: [finished], timeout: 2)
        XCTAssertNil(thrown)
        XCTAssertEqual(fetched?.count, 0)
    }

    @MainActor
    func test_customerAdapterAndSetupIntentProviderUseTheEpochCapturedAtCreation() async throws {
        let sdk = StripeSdkImpl()
        var pendingSuccess = 0
        var pendingCancel = 0
        sdk.attachPaymentMethodCallback = { pendingSuccess += 1 }
        sdk.attachPaymentMethodFailure = { error in
            XCTAssertTrue(error is CancellationError)
            pendingCancel += 1
        }
        sdk.clientSecretProviderSetupIntentClientSecretCallback = { _ in pendingSuccess += 1 }
        sdk.clientSecretProviderSetupIntentClientSecretFailure = { error in
            XCTAssertTrue(error is CancellationError)
            pendingCancel += 1
        }
        sdk.invalidateCustomerAdapterContinuations()
        XCTAssertEqual(pendingSuccess, 0)
        XCTAssertEqual(pendingCancel, 2)

        let adapter = ReactNativeCustomerAdapter(
            fetchPaymentMethods: true,
            attachPaymentMethod: true,
            detachPaymentMethod: true,
            setSelectedPaymentOption: true,
            fetchSelectedPaymentOption: true,
            setupIntentClientSecretForCustomerAttach: true,
            customerId: "cus_isolation",
            ephemeralKeySecret: "ek_test_isolation",
            setupIntentClientSecret: nil,
            apiClient: CallAPIClients.client(for: ["publishableKey": processKey]),
            stripeSdk: sdk
        )
        XCTAssertEqual(adapter.customerAdapterEpoch, sdk.customerAdapterEpoch)

        sdk.invalidateCustomerAdapterContinuations()
        XCTAssertNotEqual(adapter.customerAdapterEpoch, sdk.customerAdapterEpoch)

        var attach = 0
        var detach = 0
        var setSelected = 0
        var fetch = 0
        var fetchSelected = 0
        var setup = 0
        XCTAssertTrue(sdk.installCustomerAdapterContinuation(epoch: sdk.customerAdapterEpoch) {
            sdk.attachPaymentMethodCallback = { attach += 1 }
            sdk.detachPaymentMethodCallback = { detach += 1 }
            sdk.setSelectedPaymentOptionCallback = { setSelected += 1 }
            sdk.fetchPaymentMethodsCallback = { _ in fetch += 1 }
            sdk.fetchSelectedPaymentOptionCallback = { _ in fetchSelected += 1 }
            sdk.setupIntentClientSecretForCustomerAttachCallback = { _ in setup += 1 }
        })

        func stale(_ work: @MainActor @escaping () async throws -> Void) async -> String {
            let finished = expectation(description: "stale customer adapter call finished")
            var outcome = "missing"
            Task {
                do {
                    try await work()
                    outcome = "success"
                } catch is CancellationError {
                    outcome = "cancelled"
                } catch {
                    outcome = "failed \(error)"
                }
                finished.fulfill()
            }
            await fulfillment(of: [finished], timeout: 2)
            return outcome
        }

        let staleAttach = await stale { try await adapter.attachPaymentMethod("pm_old") }
        let staleDetach = await stale { try await adapter.detachPaymentMethod(paymentMethodId: "pm_old") }
        let staleSetSelected = await stale { try await adapter.setSelectedPaymentOption(paymentOption: nil) }
        let staleFetch = await stale { _ = try await adapter.fetchPaymentMethods() }
        let staleFetchSelected = await stale { _ = try await adapter.fetchSelectedPaymentOption() }
        let staleSetup = await stale { _ = try await adapter.setupIntentClientSecretForCustomerAttach() }
        XCTAssertEqual(staleAttach, "cancelled")
        XCTAssertEqual(staleDetach, "cancelled")
        XCTAssertEqual(staleSetSelected, "cancelled")
        XCTAssertEqual(staleFetch, "cancelled")
        XCTAssertEqual(staleFetchSelected, "cancelled")
        XCTAssertEqual(staleSetup, "cancelled")

        let resolve: RCTPromiseResolveBlock = { _ in }
        let reject: RCTPromiseRejectBlock = { _, _, _ in }
        sdk.customerAdapterAttachPaymentMethodCallback(unusedPaymentMethod: [:], resolver: resolve, rejecter: reject)
        sdk.customerAdapterDetachPaymentMethodCallback(unusedPaymentMethod: [:], resolver: resolve, rejecter: reject)
        sdk.customerAdapterSetSelectedPaymentOptionCallback(resolver: resolve, rejecter: reject)
        sdk.customerAdapterFetchPaymentMethodsCallback(paymentMethods: [], resolver: resolve, rejecter: reject)
        sdk.customerAdapterFetchSelectedPaymentOptionCallback(paymentOption: nil, resolver: resolve, rejecter: reject)
        sdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
            clientSecret: "seti_old_sheet",
            resolver: resolve,
            rejecter: reject
        )
        XCTAssertEqual(attach, 1)
        XCTAssertEqual(detach, 1)
        XCTAssertEqual(setSelected, 1)
        XCTAssertEqual(fetch, 1)
        XCTAssertEqual(fetchSelected, 1)
        XCTAssertEqual(setup, 1)

        let probe = SetupIntentEpochProbe()
        sdk.emitter = probe
        initializeCustomerSheet(sdk)
        let provider = try XCTUnwrap(
            sdk.customerSheet?.customerSheetIntentConfiguration?.setupIntentClientSecretProvider
        )
        let emitted = expectation(description: "provider captured at init installs on the current sheet")
        probe.onSetupIntent = { emitted.fulfill() }
        let finished = expectation(description: "current setup intent provider completed")
        var secret: String?
        var providerError: Error?
        Task {
            do {
                secret = try await provider()
            } catch {
                providerError = error
            }
            finished.fulfill()
        }
        await fulfillment(of: [emitted], timeout: 2)
        sdk.clientSecretProviderSetupIntentClientSecretCallback(
            setupIntentClientSecret: "seti_current_secret",
            resolver: resolve,
            rejecter: reject
        )
        await fulfillment(of: [finished], timeout: 2)
        XCTAssertNil(providerError)
        XCTAssertEqual(secret, "seti_current_secret")
        probe.onSetupIntent = nil

        initializeCustomerSheet(sdk)
        var nextSheet = 0
        XCTAssertTrue(sdk.installCustomerAdapterContinuation(epoch: sdk.customerAdapterEpoch) {
            sdk.clientSecretProviderSetupIntentClientSecretCallback = { _ in nextSheet += 1 }
        })
        let staleProvider = await stale { _ = try await provider() }
        XCTAssertEqual(staleProvider, "cancelled")
        sdk.clientSecretProviderSetupIntentClientSecretCallback(
            setupIntentClientSecret: "seti_next_sheet",
            resolver: resolve,
            rejecter: reject
        )
        XCTAssertEqual(nextSheet, 1)
    }

    @MainActor
    private func initializeCustomerSheet(_ sdk: StripeSdkImpl) {
        var result: Any?
        sdk.initCustomerSheet(
            params: ["intentConfiguration": [:]],
            customerAdapterOverrides: [:],
            client: ["publishableKey": processKey],
            resolver: { result = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((result as? NSArray)?.count, 0, "initCustomerSheet resolved \(String(describing: result))")
    }

    func test_failedIntentConfigurationBuildLeavesTheCurrentPaymentSheet() {
        let sdk = StripeSdkImpl()
        let clientA = ["publishableKey": processKey] as NSDictionary
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_live_secret_abc",
                "merchantDisplayName": "Live",
                "confirmSurfaceId": "payment-sheet-live",
            ],
            client: clientA,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        let session = sdk.paymentSheetSession
        let sheet = sdk.paymentSheet
        let generation = sdk.paymentSheetGeneration
        XCTAssertNotNil(session)
        XCTAssertNotNil(sheet)
        XCTAssertFalse(session?.superseded ?? true)

        var retired = false
        sdk.paymentSheetIntentCreationCallback = { _ in retired = true }
        sdk.paymentSheetConfirmationTokenIntentCreationCallback = { _ in retired = true }

        var failed: NSDictionary?
        sdk.initPaymentSheet(
            params: [
                "merchantDisplayName": "Replacement",
                "confirmSurfaceId": "payment-sheet-next",
                "intentConfiguration": [
                    "mode": ["type": "payment", "amount": 250, "currencyCode": "usd"],
                ],
            ],
            client: ["publishableKey": otherKey, "stripeAccountId": "acct_b"],
            resolver: { failed = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )

        XCTAssertEqual(
            (failed?["error"] as? NSDictionary)?["message"] as? String,
            "You must provide either `intentConfiguration.confirmHandler` or `intentConfiguration.confirmationTokenConfirmHandler` if you are not passing an intent client secret"
        )
        XCTAssertFalse(retired)
        XCTAssertFalse(session?.superseded ?? true)
        XCTAssertTrue(sdk.paymentSheetSession === session)
        XCTAssertTrue(sdk.paymentSheet === sheet)
        XCTAssertEqual(sdk.paymentSheetGeneration, generation)
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "payment-sheet-live")
        XCTAssertNotNil(sdk.paymentSheetIntentCreationCallback)
        XCTAssertNotNil(sdk.paymentSheetConfirmationTokenIntentCreationCallback)

        var replaced: NSDictionary?
        sdk.initPaymentSheet(
            params: [
                "merchantDisplayName": "Replacement",
                "confirmSurfaceId": "payment-sheet-next",
                "intentConfiguration": [
                    "mode": ["type": "payment", "amount": 250, "currencyCode": "usd"],
                    "confirmHandler": true,
                ],
            ],
            client: ["publishableKey": otherKey, "stripeAccountId": "acct_b"],
            resolver: { replaced = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(replaced?["error"])
        XCTAssertTrue(retired)
        XCTAssertTrue(session?.superseded ?? false)
        XCTAssertFalse(sdk.paymentSheetSession === session)
        XCTAssertFalse(sdk.paymentSheet === sheet)
        // The failed build reserved a generation and left that high-water mark in place.
        XCTAssertEqual(sdk.paymentSheetGeneration, generation &+ 2)
        XCTAssertEqual(sdk.paymentSheetSession?.generation, generation &+ 2)
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "payment-sheet-next")
        XCTAssertNotNil(sdk.paymentSheet)
    }

    @MainActor
    func test_linkCheckoutAndCustomerSheetFailClosedWhenNothingIsInstalled() {
        StripeClientHolder.installProcess(nil)
        let sdk = StripeSdkImpl()
        var linkCalled = false
        sdk.createLinkController = { _, _, _, _ in linkCalled = true }
        var link: NSDictionary?
        sdk.initLinkController([:], client: ["publishableKey": otherKey], resolver: { link = $0 as? NSDictionary }, rejecter: { _, _, _ in })
        XCTAssertFalse(linkCalled)
        XCTAssertEqual(
            (link?["error"] as? NSDictionary)?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )

        var checkoutCode: String?
        var checkoutMessage: String?
        let checkoutRejected = expectation(description: "checkout rejects a missing install")
        sdk.createCheckout(
            params: [
                "clientSecret": "cs_test_isolation_secret_abc",
                "returnURL": "https://example.com/return",
            ],
            controllerId: "missing-install",
            client: ["publishableKey": otherKey],
            resolver: { _ in XCTFail("checkout should reject") },
            rejecter: { code, message, _ in
                checkoutCode = code
                checkoutMessage = message
                checkoutRejected.fulfill()
            }
        )
        wait(for: [checkoutRejected], timeout: 2)
        XCTAssertEqual(checkoutCode, "Failed")
        XCTAssertEqual(
            checkoutMessage,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )

        var customer: NSDictionary?
        sdk.initCustomerSheet(
            params: ["customerEphemeralKeySecret": "ek_test_isolation", "customerId": "cus_isolation"],
            customerAdapterOverrides: [:],
            client: ["publishableKey": otherKey],
            resolver: { customer = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(sdk.customerSheet)
        XCTAssertEqual(
            (customer?["error"] as? NSDictionary)?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )

        var intentConfiguration: NSDictionary?
        sdk.initCustomerSheet(
            params: ["intentConfiguration": ["paymentMethodTypes": ["card"]]],
            customerAdapterOverrides: [:],
            client: ["publishableKey": otherKey],
            resolver: { intentConfiguration = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(sdk.customerSheet)
        XCTAssertEqual(
            (intentConfiguration?["error"] as? NSDictionary)?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )

        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
        initializeCustomerSheet(sdk)
        XCTAssertNotNil(sdk.customerSheet)
        StripeClientHolder.installProcess(nil)
        let presented = expectation(description: "present rejects a missing install")
        var presentResult: NSDictionary?
        sdk.presentCustomerSheet(
            params: [:],
            resolver: { value in
                presentResult = value as? NSDictionary
                presented.fulfill()
            },
            rejecter: { _, _, _ in XCTFail("present should resolve") }
        )
        wait(for: [presented], timeout: 2)
        XCTAssertNotNil(sdk.customerSheet)
        XCTAssertEqual(
            (presentResult?["error"] as? NSDictionary)?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }

    func test_paymentSheetAndEmbeddedFailClosedWhenNothingIsInstalled() {
        StripeClientHolder.installProcess(nil)
        let sdk = StripeSdkImpl()
        let missingInit = "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."

        var sheet: NSDictionary?
        sdk.initPaymentSheet(
            params: [
                "merchantDisplayName": "Missing",
                "paymentIntentClientSecret": "pi_isolation_secret_abc",
            ],
            client: ["publishableKey": otherKey],
            resolver: { sheet = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(sdk.paymentSheet)
        XCTAssertNil(sdk.paymentSheetFlowController)
        XCTAssertNil(sdk.paymentSheetSession)
        XCTAssertEqual((sheet?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((sheet?["error"] as? NSDictionary)?["message"] as? String, missingInit)

        var presented: NSDictionary?
        sdk.presentPaymentSheet(
            options: [:],
            resolver: { presented = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(
            (presented?["error"] as? NSDictionary)?["message"] as? String,
            "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`."
        )

        var embedded: NSDictionary?
        sdk.createEmbeddedPaymentElement(
            intentConfig: [
                "mode": ["type": "payment", "amount": 100, "currencyCode": "usd"],
                "confirmHandler": true,
            ],
            configuration: ["merchantDisplayName": "Missing"],
            client: ["publishableKey": otherKey],
            resolve: { embedded = $0 as? NSDictionary },
            reject: { _, _, _ in }
        )
        XCTAssertNil(sdk.embeddedController)
        XCTAssertNil(sdk.embeddedInstance)
        XCTAssertEqual((embedded?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((embedded?["error"] as? NSDictionary)?["message"] as? String, missingInit)

        var confirmed: NSDictionary?
        sdk.confirmEmbeddedPaymentElement(
            viewTag: -1,
            confirmSurfaceId: nil,
            resolve: { confirmed = $0 as? NSDictionary },
            reject: { _, _, _ in }
        )
        XCTAssertEqual(confirmed?["status"] as? String, "failed")
        XCTAssertEqual(
            confirmed?["error"] as? String,
            "No EmbeddedPaymentElement instance — did you call create first?"
        )
    }

    func test_applePayCreateFailureDoesNotReportAuthorizationSuccess() throws {
        let api = STPAPIClient(publishableKey: "pk_test_applepay_fail")
        RecordingAPI.stub(api, host: "applepay-fail.test")
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.isolation"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = .capability3DS
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Test", amount: NSDecimalNumber(string: "1.00"))]
        let controller = try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))

        for deprecated in [false, true] {
            let sdk = StripeSdkImpl()
            sdk.platformPayAPIClient = api
            sdk.platformPayUsesDeprecatedTokenFlow = deprecated
            sdk.applePaymentMethodFlowCanBeCanceled = true
            var statuses: [PKPaymentAuthorizationStatus] = []
            var resolved: NSDictionary?
            var calls = 0
            let completed = expectation(description: "authorization \(deprecated)")
            completed.expectedFulfillmentCount = 2
            sdk.createPlatformPayPaymentMethodResolver = { value in
                calls += 1
                resolved = value as? NSDictionary
            }
            let handler: (PKPaymentAuthorizationResult) -> Void = { result in
                statuses.append(result.status)
                completed.fulfill()
            }
            sdk.paymentAuthorizationViewController(controller, didAuthorizePayment: PKPayment(), handler: handler)
            sdk.paymentAuthorizationViewController(controller, didAuthorizePayment: PKPayment(), handler: handler)
            wait(for: [completed], timeout: 2)
            XCTAssertEqual(statuses, [.failure, .failure], "deprecated=\(deprecated)")
            XCTAssertNil(resolved)
            XCTAssertEqual(calls, 0)
            XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
            XCTAssertTrue(sdk.applePaymentMethodFlowCanBeCanceled)
        }
    }

    func test_applePayCreateFailureKeepsThePromiseForRetryAndCancel() throws {
        let api = STPAPIClient(publishableKey: "pk_test_applepay_retry")
        RecordingAPI.stub(api, host: "applepay-retry.test")
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.isolation"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = .capability3DS
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Test", amount: NSDecimalNumber(string: "1.00"))]
        let controller = try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))

        for deprecated in [false, true] {
            RecordingAPI.reset()
            RecordingAPI.stub(api, host: "applepay-retry.test")
            let sdk = StripeSdkImpl()
            sdk.platformPayAPIClient = api
            sdk.platformPayUsesDeprecatedTokenFlow = deprecated
            sdk.applePaymentMethodFlowCanBeCanceled = true
            var resolved: NSDictionary?
            var status: PKPaymentAuthorizationStatus?
            let failed = expectation(description: "create failed \(deprecated)")
            sdk.createPlatformPayPaymentMethodResolver = { resolved = $0 as? NSDictionary }
            sdk.paymentAuthorizationViewController(controller, didAuthorizePayment: PKPayment(), handler: { result in
                status = result.status
                failed.fulfill()
            })
            wait(for: [failed], timeout: 2)
            XCTAssertEqual(status, .failure, "deprecated=\(deprecated)")
            XCTAssertNil(resolved)
            XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
            XCTAssertTrue(sdk.applePaymentMethodFlowCanBeCanceled)

            sdk.applePaymentAuthorizationController = controller
            sdk.paymentAuthorizationViewControllerDidFinish(controller)
            XCTAssertEqual((resolved?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
            XCTAssertNil(sdk.applePaymentAuthorizationController)
            XCTAssertEqual((resolved?["error"] as? NSDictionary)?["message"] as? String, "The payment has been canceled")
            XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
            XCTAssertFalse(sdk.applePaymentMethodFlowCanBeCanceled)

            RecordingAPI.reset()
            RecordingAPI.stub(api, host: "applepay-retry.test")
            let retry = StripeSdkImpl()
            retry.platformPayAPIClient = api
            retry.platformPayUsesDeprecatedTokenFlow = deprecated
            retry.applePaymentMethodFlowCanBeCanceled = true
            var retryResolved: NSDictionary?
            var retryStatus: PKPaymentAuthorizationStatus?
            let retryFailed = expectation(description: "retry still failing \(deprecated)")
            retry.createPlatformPayPaymentMethodResolver = { retryResolved = $0 as? NSDictionary }
            retry.paymentAuthorizationViewController(controller, didAuthorizePayment: PKPayment(), handler: { result in
                retryStatus = result.status
                retryFailed.fulfill()
            })
            wait(for: [retryFailed], timeout: 2)
            XCTAssertEqual(retryStatus, .failure, "deprecated=\(deprecated)")
            XCTAssertNil(retryResolved)
            XCTAssertNotNil(retry.createPlatformPayPaymentMethodResolver)

            RecordingAPI.answer("/tokens", with: [
                "id": "tok_retry",
                "object": "token",
                "type": "card",
                "created": 1_700_000_000,
                "livemode": false,
                "used": false,
                "card": [
                    "id": "card_retry",
                    "object": "card",
                    "last4": "4242",
                    "brand": "Visa",
                    "exp_month": 12,
                    "exp_year": 2030,
                ],
            ])
            RecordingAPI.answer("/payment_methods", with: [
                "id": "pm_retry",
                "object": "payment_method",
                "type": "card",
                "livemode": false,
                "created": 1_700_000_000,
            ])
            let retried = expectation(description: "retry delivered \(deprecated)")
            retry.paymentAuthorizationViewController(controller, didAuthorizePayment: PKPayment(), handler: { result in
                retryStatus = result.status
                retried.fulfill()
            })
            wait(for: [retried], timeout: 2)
            XCTAssertEqual(retryStatus, .success, "deprecated=\(deprecated)")
            if deprecated {
                XCTAssertEqual((retryResolved?["token"] as? NSDictionary)?["id"] as? String, "tok_retry")
            } else {
                XCTAssertEqual((retryResolved?["paymentMethod"] as? NSDictionary)?["id"] as? String, "pm_retry")
            }
            XCTAssertNil(retry.createPlatformPayPaymentMethodResolver)
            XCTAssertFalse(retry.applePaymentMethodFlowCanBeCanceled)

            RecordingAPI.reset()
            RecordingAPI.stub(api, host: "applepay-retry.test")
            RecordingAPI.answer("/tokens", with: [
                "id": "tok_gone",
                "object": "token",
                "type": "card",
                "created": 1_700_000_000,
                "livemode": false,
            ])
            RecordingAPI.answer("/payment_methods", with: [
                "id": "pm_gone",
                "object": "payment_method",
                "type": "card",
                "livemode": false,
                "created": 1_700_000_000,
            ])
            let gone = StripeSdkImpl()
            gone.platformPayAPIClient = api
            gone.platformPayUsesDeprecatedTokenFlow = deprecated
            gone.applePaymentMethodFlowCanBeCanceled = true
            var goneCalls = 0
            gone.createPlatformPayPaymentMethodResolver = { _ in goneCalls += 1 }
            gone.createPlatformPayPaymentMethodResolver = nil
            var goneStatus: PKPaymentAuthorizationStatus?
            let goneDone = expectation(description: "resolver already gone \(deprecated)")
            gone.paymentAuthorizationViewController(controller, didAuthorizePayment: PKPayment(), handler: { result in
                goneStatus = result.status
                goneDone.fulfill()
            })
            wait(for: [goneDone], timeout: 2)
            XCTAssertEqual(goneStatus, .failure, "deprecated=\(deprecated)")
            XCTAssertEqual(goneCalls, 0)
            XCTAssertNil(gone.createPlatformPayPaymentMethodResolver)
            XCTAssertTrue(gone.applePaymentMethodFlowCanBeCanceled)
        }
    }

    func test_applePayDismissAndFailedPresentSettleTheCreatePromise() throws {
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.isolation"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = .capability3DS
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Test", amount: NSDecimalNumber(string: "1.00"))]
        let params: NSDictionary = [
            "applePay": [
                "merchantCountryCode": "US",
                "currencyCode": "USD",
                "cartItems": [["paymentType": "Immediate", "label": "Dismiss", "amount": "1.00"]],
            ],
        ]
        let mismatchedClient: NSDictionary = [
            "publishableKey": otherKey,
            "stripeAccountId": "acct_late",
            "merchantIdentifier": "merchant.isolation",
        ]

        let sdk = StripeSdkImpl()
        sdk.applePaymentMethodFlowCanBeCanceled = true
        sdk.applePaymentAuthorizationController = try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))
        var resolved: NSDictionary?
        var calls = 0
        sdk.createPlatformPayPaymentMethodResolver = { value in
            calls += 1
            resolved = value as? NSDictionary
        }
        var didDismiss: Any?
        sdk.dismissPlatformPay(resolver: { didDismiss = $0 }, rejecter: { _, _, _ in })
        XCTAssertEqual(didDismiss as? Bool, true)
        XCTAssertEqual(calls, 1)
        XCTAssertEqual((resolved?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
        XCTAssertEqual((resolved?["error"] as? NSDictionary)?["message"] as? String, "The payment has been canceled")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.applePaymentAuthorizationController)
        XCTAssertFalse(sdk.applePaymentMethodFlowCanBeCanceled)
        assertCreateIsNotLocked(sdk, params: params, client: mismatchedClient)

        let failedPresent = StripeSdkImpl()
        let failedController = try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))
        failedPresent.applePaymentMethodFlowCanBeCanceled = true
        failedPresent.applePaymentAuthorizationController = failedController
        var failed: NSDictionary?
        var failedCalls = 0
        failedPresent.createPlatformPayPaymentMethodResolver = { value in
            failedCalls += 1
            failed = value as? NSDictionary
        }
        failedPresent.settleCreatePlatformPayPaymentMethodIfPresentationFailed(failedController)
        failedPresent.settleCreatePlatformPayPaymentMethodIfPresentationFailed(failedController)
        XCTAssertEqual(failedCalls, 1)
        XCTAssertEqual((failed?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((failed?["error"] as? NSDictionary)?["message"] as? String, "Unable to present Apple Pay.")
        XCTAssertNil(failedPresent.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(failedPresent.applePaymentAuthorizationController)
        XCTAssertFalse(failedPresent.applePaymentMethodFlowCanBeCanceled)
        assertCreateIsNotLocked(failedPresent, params: params, client: mismatchedClient)

        let retry = StripeSdkImpl()
        let retryController = try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))
        retry.applePaymentMethodFlowCanBeCanceled = true
        retry.platformPayCreateDidAuthorize = true
        retry.applePaymentAuthorizationController = retryController
        var retryResolved: NSDictionary?
        retry.createPlatformPayPaymentMethodResolver = { retryResolved = $0 as? NSDictionary }
        retry.settleCreatePlatformPayPaymentMethodIfPresentationFailed(retryController)
        XCTAssertNil(retryResolved)
        XCTAssertNotNil(retry.createPlatformPayPaymentMethodResolver)
        XCTAssertTrue(retry.applePaymentAuthorizationController === retryController)
        var retryDismissed: Any?
        retry.dismissPlatformPay(resolver: { retryDismissed = $0 }, rejecter: { _, _, _ in })
        XCTAssertEqual(retryDismissed as? Bool, true)
        XCTAssertEqual((retryResolved?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
        XCTAssertEqual((retryResolved?["error"] as? NSDictionary)?["message"] as? String, "The payment has been canceled")
        XCTAssertNil(retry.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(retry.applePaymentAuthorizationController)
        assertCreateIsNotLocked(retry, params: params, client: mismatchedClient)
    }

    func test_staleApplePayDidFinishDoesNotCancelTheReplacementCreate() throws {
        let request = PKPaymentRequest()
        request.merchantIdentifier = "merchant.isolation"
        request.countryCode = "US"
        request.currencyCode = "USD"
        request.supportedNetworks = [.visa]
        request.merchantCapabilities = .capability3DS
        request.paymentSummaryItems = [PKPaymentSummaryItem(label: "Test", amount: NSDecimalNumber(string: "1.00"))]
        let dismissed = try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))
        let replacement = try XCTUnwrap(PKPaymentAuthorizationViewController(paymentRequest: request))

        let sdk = StripeSdkImpl()
        sdk.applePaymentMethodFlowCanBeCanceled = true
        sdk.applePaymentAuthorizationController = dismissed
        var dismissedResult: NSDictionary?
        sdk.createPlatformPayPaymentMethodResolver = { dismissedResult = $0 as? NSDictionary }
        var didDismiss: Any?
        sdk.dismissPlatformPay(resolver: { didDismiss = $0 }, rejecter: { _, _, _ in })
        XCTAssertEqual(didDismiss as? Bool, true)
        XCTAssertEqual((dismissedResult?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
        XCTAssertNil(sdk.applePaymentAuthorizationController)
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)

        sdk.applePaymentMethodFlowCanBeCanceled = true
        sdk.applePaymentAuthorizationController = replacement
        var replacementCalls = 0
        sdk.createPlatformPayPaymentMethodResolver = { _ in replacementCalls += 1 }
        sdk.paymentAuthorizationViewControllerDidFinish(dismissed)
        XCTAssertEqual(replacementCalls, 0)
        XCTAssertNotNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertTrue(sdk.applePaymentMethodFlowCanBeCanceled)
        XCTAssertTrue(sdk.applePaymentAuthorizationController === replacement)

        var replacementResult: NSDictionary?
        sdk.createPlatformPayPaymentMethodResolver = { replacementResult = $0 as? NSDictionary }
        sdk.paymentAuthorizationViewControllerDidFinish(replacement)
        XCTAssertEqual((replacementResult?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
        XCTAssertEqual((replacementResult?["error"] as? NSDictionary)?["message"] as? String, "The payment has been canceled")
        XCTAssertNil(sdk.createPlatformPayPaymentMethodResolver)
        XCTAssertNil(sdk.applePaymentAuthorizationController)
        XCTAssertFalse(sdk.applePaymentMethodFlowCanBeCanceled)
    }

    private func assertCreateIsNotLocked(_ sdk: StripeSdkImpl, params: NSDictionary, client: NSDictionary) {
        var resolved: NSDictionary?
        sdk.createPlatformPayPaymentMethod(
            params: params,
            usesDeprecatedTokenFlow: false,
            client: client,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNotEqual(
            (resolved?["error"] as? NSDictionary)?["stripeErrorCode"] as? String,
            "client_mismatch"
        )
        XCTAssertNotEqual(
            (resolved?["error"] as? NSDictionary)?["message"] as? String,
            "Apple Pay is already in progress"
        )
        XCTAssertTrue(sdk.platformPayAPIClient === CallAPIClients.client(for: client))
    }

    func test_initPaymentSheet_rejectsAbsentAndEmptyMerchantName() {
        let cases: [NSDictionary] = [
            ["paymentIntentClientSecret": "pi_live_secret_abc"],
            ["paymentIntentClientSecret": "pi_live_secret_abc", "merchantDisplayName": ""],
        ]
        for params in cases {
            let sdk = StripeSdkImpl()
            var resolved: NSDictionary?
            sdk.initPaymentSheet(
                params: params,
                client: ["publishableKey": processKey],
                resolver: { resolved = $0 as? NSDictionary },
                rejecter: { _, _, _ in }
            )
            XCTAssertEqual((resolved?["error"] as? NSDictionary)?["code"] as? String, "Failed")
            XCTAssertEqual(
                (resolved?["error"] as? NSDictionary)?["message"] as? String,
                "merchantDisplayName cannot be empty or null."
            )
            XCTAssertNil(sdk.paymentSheetSession)
        }
    }

    func test_createPaymentMethod_resolvesMissingInitWhenNothingIsInstalled() {
        assertMissingInit {
            $0.createPaymentMethod(params: [:], options: [:], client: ["publishableKey": otherKey], resolver: $1, rejecter: { _, _, _ in })
        }
    }

    func test_createToken_resolvesMissingInitWhenNothingIsInstalled() {
        assertMissingInit {
            $0.createToken(params: ["type": "Pii", "personalId": "000000000"], client: ["publishableKey": otherKey], resolver: $1, rejecter: { _, _, _ in })
        }
    }

    func test_retrievePaymentIntent_resolvesMissingInitWhenNothingIsInstalled() {
        assertMissingInit {
            $0.retrievePaymentIntent(clientSecret: "pi_missing_secret_abc", client: ["publishableKey": otherKey], resolver: $1, rejecter: { _, _, _ in })
        }
    }

    func test_retrieveSetupIntent_resolvesMissingInitWhenNothingIsInstalled() {
        assertMissingInit {
            $0.retrieveSetupIntent(clientSecret: "seti_missing_secret_abc", client: ["publishableKey": otherKey], resolver: $1, rejecter: { _, _, _ in })
        }
    }

    func test_verifyMicrodeposits_resolvesMissingInitWhenNothingIsInstalled() {
        assertMissingInit {
            $0.verifyMicrodeposits(
                isPaymentIntent: true,
                clientSecret: "pi_missing_secret_abc",
                params: ["descriptorCode": "SM11AA"],
                client: ["publishableKey": otherKey],
                resolver: $1,
                rejecter: { _, _, _ in }
            )
        }
    }

    func test_confirmClient_resolvesMissingInitWhenNothingIsInstalled() {
        let savedProcess = StripeClientHolder.process
        StripeClientHolder.installProcess(nil)
        defer { StripeClientHolder.installProcess(savedProcess) }
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        let rejected = sdk.rejectIfConfirmClientCannotRun(["publishableKey": otherKey], surface: "confirmPayment") {
            resolved = $0 as? NSDictionary
        }
        XCTAssertTrue(rejected)
        assertMissingInitPayload(resolved)
    }

    @MainActor
    func test_presentLinkController_resolvesMissingInitWhenNothingIsInstalled() {
        let savedProcess = StripeClientHolder.process
        StripeClientHolder.installProcess(nil)
        defer { StripeClientHolder.installProcess(savedProcess) }
        let sdk = StripeSdkImpl()
        sdk.linkController = RecordingLinkController()
        var resolved: NSDictionary?
        sdk.presentLinkController({ resolved = $0 as? NSDictionary }, rejecter: { _, _, _ in })
        assertMissingInitPayload(resolved)
    }

    func test_emptyProcessKey_resolvesMissingInit() {
        let savedProcess = StripeClientHolder.process
        StripeClientHolder.installProcess(.init(publishableKey: "", stripeAccountId: nil))
        defer { StripeClientHolder.installProcess(savedProcess) }
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.createPaymentMethod(
            params: ["paymentMethodType": "Card"],
            options: [:],
            client: nil,
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        assertMissingInitPayload(resolved)
        var confirmRejected = false
        let rejected = sdk.rejectIfConfirmClientCannotRun(nil, surface: "confirmPayment") { value in
            confirmRejected = true
            resolved = value as? NSDictionary
        }
        XCTAssertTrue(rejected)
        XCTAssertTrue(confirmRejected)
        assertMissingInitPayload(resolved)
    }

    @MainActor
    func test_presentationDismissClearsTheConfirmResolver() {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.confirmPaymentResolver = { resolved = $0 as? NSDictionary }
        sdk.confirmPaymentClientSecret = "pi_fpx_secret_abc"
        let presentation = UIPresentationController(presentedViewController: UIViewController(), presenting: nil)
        sdk.presentationControllerDidDismiss(presentation)
        XCTAssertEqual((resolved?["error"] as? NSDictionary)?["code"] as? String, "Canceled")
        XCTAssertEqual(
            (resolved?["error"] as? NSDictionary)?["message"] as? String,
            "FPX Payment has been canceled"
        )
        XCTAssertNil(sdk.confirmPaymentResolver)
        XCTAssertNil(sdk.confirmPaymentClientSecret)
    }

    func test_confirmPayment_missingPaymentMethodTypeLeavesTheResolverNil() {
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_missing_type_secret_abc",
            params: [:],
            options: [:],
            client: ["publishableKey": processKey],
            resolver: { resolved = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual(
            (resolved?["error"] as? NSDictionary)?["message"] as? String,
            "You must provide paymentMethodType"
        )
        XCTAssertNil(sdk.confirmPaymentResolver)
        XCTAssertNil(sdk.confirmPaymentClientSecret)
    }

    func test_succeededConfirmWithNoIntentClearsTheResolver() {
        let sdk = StripeSdkImpl()
        var called = false
        var resolved: Any? = "pending"
        sdk.confirmPaymentResolver = { value in
            called = true
            resolved = value
        }
        sdk.confirmPaymentClientSecret = "pi_success_secret_abc"
        sdk.onCompleteConfirmPayment(status: .succeeded, paymentIntent: nil, error: nil)
        XCTAssertTrue(called)
        XCTAssertNil(resolved)
        XCTAssertNil(sdk.confirmPaymentResolver)
        XCTAssertNil(sdk.confirmPaymentClientSecret)
    }

    @MainActor
    func test_currentCustomFlowCreateInstallsTheFlowController() {
        let sdk = StripeSdkImpl()
        var live: NSDictionary?
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_live_secret_abc",
                "merchantDisplayName": "Live",
                "confirmSurfaceId": "payment-sheet-live",
            ],
            client: ["publishableKey": processKey],
            resolver: { live = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        guard let earlier = sdk.paymentSheetSession else {
            return XCTFail("live init did not publish a sheet: \(String(describing: live))")
        }
        XCTAssertNil(live?["error"])
        XCTAssertFalse(earlier.superseded)

        let generation = sdk.reservePaymentSheetGeneration()
        let configuration = PaymentSheet.Configuration()
        let elementsSession = STPElementsSession(
            allResponseFields: [:],
            sessionID: UUID().uuidString,
            configID: nil,
            orderedPaymentMethodTypes: [],
            orderedPaymentMethodTypesAndWallets: [],
            unactivatedPaymentMethodTypes: [],
            countryCode: nil,
            merchantCountryCode: nil,
            merchantLogoUrl: nil,
            accountID: nil,
            linkSettings: nil,
            experimentsData: nil,
            flags: [:],
            cardBrandChoice: nil,
            isApplePayEnabled: true,
            externalPaymentMethods: [],
            customPaymentMethods: [],
            passiveCaptchaData: nil,
            customer: nil
        )
        let intentConfig = PaymentSheet.IntentConfiguration(
            mode: .payment(amount: 1000, currency: "USD", captureMethod: .automatic),
            confirmHandler: { _, _ in "" }
        )
        let loadResult = PaymentSheetLoader.LoadResult(
            intent: .deferredIntent(intentConfig: intentConfig),
            elementsSession: elementsSession,
            savedPaymentMethods: [STPPaymentMethod](),
            paymentMethodTypes: [PaymentSheet.PaymentMethodType](),
            paymentMethodMessagingPromotionsHelper: nil,
            stripeBalanceFinancialAccounts: nil,
            paymentMethodOrientation: .vertical,
            customerProvider: CustomerProvider(customer: nil),
            featuredInstitutionsLoader: nil
        )
        let controller = PaymentSheet.FlowController(
            configuration: configuration,
            loadResult: loadResult,
            analyticsHelper: PaymentSheetAnalyticsHelper(
                integrationShape: .flowController,
                configuration: configuration
            )
        )
        var resolved: NSDictionary?
        sdk.completePaymentSheetFlowControllerCreate(
            result: .success { controller },
            generation: generation,
            confirmSurfaceId: "payment-sheet-custom",
            resolve: { resolved = $0 as? NSDictionary }
        )

        XCTAssertNil(resolved?["error"])
        let paymentOption = resolved?["paymentOption"]
        XCTAssertTrue(paymentOption == nil || paymentOption is NSNull)
        guard let session = sdk.paymentSheetSession else {
            return XCTFail("custom flow create did not publish a session")
        }
        XCTAssertTrue(sdk.paymentSheetFlowController === controller)
        XCTAssertTrue(session.flowController === controller)
        XCTAssertNil(sdk.paymentSheet)
        XCTAssertNil(session.sheet)
        XCTAssertEqual(session.confirmSurfaceId, "payment-sheet-custom")
        XCTAssertEqual(sdk.paymentSheetGeneration, generation)
        XCTAssertTrue(earlier.superseded)
        XCTAssertFalse(session === earlier)
    }

    func test_staleCustomFlowCreateAndOlderConfirmHandlers() async throws {
        let sdk = StripeSdkImpl()
        var priorResult: NSDictionary?
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_live_secret_abc",
                "merchantDisplayName": "Live",
                "confirmSurfaceId": "payment-sheet-live",
            ],
            client: ["publishableKey": processKey],
            resolver: { priorResult = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        let prior = sdk.paymentSheetSession
        let priorSheet = sdk.paymentSheet
        XCTAssertNil(priorResult?["error"])
        XCTAssertNotNil(prior)

        let rejectStaleFlowController: () -> PaymentSheet.FlowController = {
            fatalError("a stale custom-flow success must not install a flow controller")
        }
        let olderGeneration = sdk.reservePaymentSheetGeneration()
        let failedGeneration = sdk.reservePaymentSheetGeneration()
        var failed: NSDictionary?
        sdk.completePaymentSheetFlowControllerCreate(
            result: .failure(NSError(domain: "sheet", code: 7, userInfo: [NSLocalizedDescriptionKey: "create failed"])),
            generation: failedGeneration,
            confirmSurfaceId: "payment-sheet-custom",
            resolve: { failed = $0 as? NSDictionary }
        )
        XCTAssertEqual((failed?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((failed?["error"] as? NSDictionary)?["message"] as? String, "create failed")
        XCTAssertTrue(sdk.paymentSheetSession === prior)
        XCTAssertTrue(sdk.paymentSheet === priorSheet)
        XCTAssertFalse(prior?.superseded ?? true)
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "payment-sheet-live")
        XCTAssertNil(sdk.paymentSheetFlowController)
        XCTAssertEqual(sdk.reservedPaymentSheetGeneration, failedGeneration)

        var olderCompletion: NSDictionary?
        sdk.completePaymentSheetFlowControllerCreate(
            result: .success(rejectStaleFlowController),
            generation: olderGeneration,
            confirmSurfaceId: "payment-sheet-custom",
            resolve: { olderCompletion = $0 as? NSDictionary }
        )
        XCTAssertEqual(
            (olderCompletion?["error"] as? NSDictionary)?["message"] as? String,
            "This Payment Sheet is no longer active."
        )
        XCTAssertTrue(sdk.paymentSheetSession === prior)
        XCTAssertTrue(sdk.paymentSheet === priorSheet)
        XCTAssertFalse(prior?.superseded ?? true)
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "payment-sheet-live")
        XCTAssertEqual(sdk.reservedPaymentSheetGeneration, failedGeneration)

        let staleGeneration = sdk.reservePaymentSheetGeneration()
        var replacement: NSDictionary?
        sdk.initPaymentSheet(
            params: [
                "paymentIntentClientSecret": "pi_next_secret_abc",
                "merchantDisplayName": "Next",
                "confirmSurfaceId": "payment-sheet-next",
            ],
            client: ["publishableKey": processKey],
            resolver: { replacement = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertNil(replacement?["error"])
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "payment-sheet-next")
        let committedGeneration = sdk.reservedPaymentSheetGeneration
        XCTAssertGreaterThan(committedGeneration, staleGeneration)
        var stale: NSDictionary?
        sdk.completePaymentSheetFlowControllerCreate(
            result: .success(rejectStaleFlowController),
            generation: staleGeneration,
            confirmSurfaceId: "payment-sheet-custom",
            resolve: { stale = $0 as? NSDictionary }
        )
        XCTAssertEqual(
            (stale?["error"] as? NSDictionary)?["message"] as? String,
            "This Payment Sheet is no longer active."
        )
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "payment-sheet-next")
        XCTAssertTrue(prior?.superseded ?? false)
        XCTAssertEqual(sdk.reservedPaymentSheetGeneration, committedGeneration)

        sdk.paymentSheetGeneration = 8
        let method = try XCTUnwrap(STPPaymentMethod.decodedObject(fromAPIResponse: [
            "id": "pm_sheet_old",
            "object": "payment_method",
            "type": "card",
            "livemode": false,
            "created": 1_700_000_000,
            "card": ["brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030],
        ]))
        let mode: NSDictionary = ["type": "payment", "amount": 100, "currencyCode": "usd"]
        let confirm = sdk.buildIntentConfiguration(
            modeParams: mode,
            paymentMethodTypes: ["card"],
            onBehalfOf: nil,
            captureMethod: .automatic,
            useConfirmationTokenCallback: false,
            sheetGeneration: 3,
            confirmSurfaceId: "sheet-old"
        )
        let confirmHandler = try XCTUnwrap(confirm.confirmHandler)
        do {
            _ = try await confirmHandler(method, false)
            XCTFail("an older sheet generation should fail")
        } catch {
            XCTAssertEqual(error.localizedDescription, "This Payment Sheet is no longer active.")
        }
        XCTAssertTrue(sdk.pendingIntentCreations.isEmpty)

        let tokenConfig = sdk.buildIntentConfiguration(
            modeParams: mode,
            paymentMethodTypes: ["card"],
            onBehalfOf: nil,
            captureMethod: .automatic,
            useConfirmationTokenCallback: true,
            sheetGeneration: 3,
            confirmSurfaceId: "sheet-old"
        )
        let token = try XCTUnwrap(STPConfirmationToken.decodedObject(fromAPIResponse: [
            "id": "ctoken_sheet_old",
            "object": "confirmation_token",
            "created": 1_694_025_025,
            "livemode": false,
        ]))
        let tokenHandler = try XCTUnwrap(tokenConfig.confirmationTokenConfirmHandler)
        do {
            _ = try await tokenHandler(token)
            XCTFail("an older confirmation token handler should cancel")
        } catch is CancellationError {
        } catch {
            XCTFail("expected CancellationError, got \(error)")
        }
        XCTAssertTrue(sdk.pendingConfirmationTokenCreations.isEmpty)
    }

    func test_paymentSheetSurfaceAndStaleCommit() {
        let sdk = StripeSdkImpl()
        guard let current = sdk.commitPaymentSheetSession(generation: sdk.reservePaymentSheetGeneration()) else {
            return XCTFail("commit did not publish a session")
        }
        current.confirmSurfaceId = "payment-sheet-live"
        XCTAssertNil(sdk.paymentSheetSurfaceError(requestedSurfaceId: nil))
        XCTAssertNil(sdk.paymentSheetSurfaceError(requestedSurfaceId: ""))
        XCTAssertNil(sdk.paymentSheetSurfaceError(requestedSurfaceId: "payment-sheet-live"))
        XCTAssertEqual(
            (sdk.paymentSheetSurfaceError(requestedSurfaceId: "payment-sheet-old")?["error"] as? NSDictionary)?["message"] as? String,
            "This Payment Sheet is no longer active."
        )
        XCTAssertNil(sdk.commitPaymentSheetSession(generation: current.generation))
        XCTAssertTrue(sdk.paymentSheetSession === current)
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "payment-sheet-live")
        XCTAssertFalse(current.superseded)
    }

    func test_retiredPaymentSheetControllerCannotReplaceOrPresentTheLiveSheet() {
        let sdk = StripeSdkImpl()
        XCTAssertEqual((initControllerSheet(sdk, controllerId: "controller-a", key: processKey, secret: "pi_a_secret_a", surface: "surface-a") as? NSArray)?.count, 0)
        XCTAssertEqual((initControllerSheet(sdk, controllerId: "controller-b", key: otherKey, secret: "pi_b_secret_b", surface: "surface-b") as? NSArray)?.count, 0)
        let liveSheet = sdk.paymentSheet
        let liveSession = sdk.paymentSheetSession
        let generation = sdk.paymentSheetGeneration
        let reserved = sdk.reservedPaymentSheetGeneration
        XCTAssertEqual(liveSheet?.configuration.apiClient.publishableKey, otherKey)

        let stale = initControllerSheet(sdk, controllerId: "controller-a", key: processKey, secret: "pi_a_secret_a", surface: "surface-a")
        let staleError = (stale as? NSDictionary)?["error"] as? NSDictionary
        XCTAssertEqual(staleError?["code"] as? String, "Failed")
        XCTAssertEqual(staleError?["message"] as? String, "This Payment Sheet is no longer active.")
        XCTAssertTrue(sdk.paymentSheet === liveSheet)
        XCTAssertTrue(sdk.paymentSheetSession === liveSession)
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "surface-b")
        XCTAssertEqual(sdk.paymentSheetGeneration, generation)
        XCTAssertEqual(sdk.reservedPaymentSheetGeneration, reserved)
        XCTAssertEqual(sdk.paymentSheet?.configuration.apiClient.publishableKey, otherKey)
        XCTAssertFalse(liveSession?.superseded ?? true)
        // A stale init that replaced the sheet would make the present below show real UI.
        guard staleError?["message"] as? String == "This Payment Sheet is no longer active." else { return }

        var present: NSDictionary?
        sdk.presentPaymentSheet(
            options: ["controllerId": "controller-a"],
            resolver: { present = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        var confirm: NSDictionary?
        sdk.confirmPaymentSheetPayment(
            options: ["controllerId": "controller-a"],
            resolver: { confirm = $0 as? NSDictionary },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((present?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((present?["error"] as? NSDictionary)?["message"] as? String, "This Payment Sheet is no longer active.")
        XCTAssertEqual((confirm?["error"] as? NSDictionary)?["code"] as? String, "Failed")
        XCTAssertEqual((confirm?["error"] as? NSDictionary)?["message"] as? String, "This Payment Sheet is no longer active.")
        XCTAssertTrue(sdk.paymentSheet === liveSheet)
        XCTAssertTrue(sdk.paymentSheetSession === liveSession)
        XCTAssertEqual(sdk.paymentSheetSession?.confirmSurfaceId, "surface-b")
        XCTAssertEqual(sdk.paymentSheet?.configuration.apiClient.publishableKey, otherKey)
        XCTAssertEqual(sdk.paymentSheetGeneration, generation)
        XCTAssertEqual(sdk.reservedPaymentSheetGeneration, reserved)
    }

    func test_paymentSheetControllerRetirementMatrix() {
        let inactive = "This Payment Sheet is no longer active."
        func message(_ resolved: Any?) -> String? {
            ((resolved as? NSDictionary)?["error"] as? NSDictionary)?["message"] as? String
        }
        let sdk = StripeSdkImpl()
        XCTAssertEqual((initControllerSheet(sdk, controllerId: "controller-a", key: processKey, secret: "pi_a_secret_a", surface: "surface-a") as? NSArray)?.count, 0)
        XCTAssertEqual(sdk.paymentSheetControllerId, "controller-a")
        XCTAssertTrue(sdk.retiredPaymentSheetControllerIds.isEmpty)
        XCTAssertEqual((initControllerSheet(sdk, controllerId: "controller-b", key: otherKey, secret: "pi_b_secret_b", surface: "surface-b") as? NSArray)?.count, 0)

        XCTAssertEqual(sdk.paymentSheetControllerId, "controller-b")
        XCTAssertEqual(sdk.retiredPaymentSheetControllerIds, ["controller-a"])
        XCTAssertEqual(message(sdk.rejectionForRetiredPaymentSheetController("controller-a")), inactive)
        XCTAssertNil(sdk.rejectionForRetiredPaymentSheetController("controller-b"))
        XCTAssertNil(sdk.rejectionForRetiredPaymentSheetController(nil))
        XCTAssertNil(sdk.rejectionForRetiredPaymentSheetController("controller-never"))
        XCTAssertNil(sdk.rejectionForPaymentSheetController(nil))
        XCTAssertNil(sdk.rejectionForPaymentSheetController("controller-b"))
        XCTAssertEqual(message(sdk.rejectionForPaymentSheetController("controller-a")), inactive)
        XCTAssertEqual(message(sdk.rejectionForPaymentSheetController("controller-never")), inactive)

        let beforeAnonymous = sdk.paymentSheetGeneration
        XCTAssertEqual((initControllerSheet(sdk, controllerId: nil, key: otherKey, secret: "pi_c_secret_c", surface: "surface-c") as? NSArray)?.count, 0)
        XCTAssertGreaterThan(sdk.paymentSheetGeneration, beforeAnonymous)
        XCTAssertEqual(sdk.paymentSheetControllerId, "controller-b")
        XCTAssertEqual(sdk.retiredPaymentSheetControllerIds, ["controller-a"])

        let beforeSameId = sdk.paymentSheetGeneration
        XCTAssertEqual((initControllerSheet(sdk, controllerId: "controller-b", key: otherKey, secret: "pi_d_secret_d", surface: "surface-b") as? NSArray)?.count, 0)
        XCTAssertGreaterThan(sdk.paymentSheetGeneration, beforeSameId)
        XCTAssertEqual(sdk.paymentSheetControllerId, "controller-b")
        XCTAssertEqual(sdk.retiredPaymentSheetControllerIds, ["controller-a"])

        let generation = sdk.paymentSheetGeneration
        let reserved = sdk.reservedPaymentSheetGeneration
        XCTAssertEqual(
            message(initControllerSheet(sdk, controllerId: "controller-a", key: processKey, secret: "pi_a_secret_a", surface: "surface-a", merchantDisplayName: "")),
            "merchantDisplayName cannot be empty or null."
        )
        XCTAssertEqual(
            message(initControllerSheet(sdk, controllerId: "controller-a", key: processKey, secret: "pi_bad", surface: "surface-a")),
            inactive
        )
        XCTAssertEqual(sdk.paymentSheetControllerId, "controller-b")
        XCTAssertEqual(sdk.paymentSheetGeneration, generation)
        XCTAssertEqual(sdk.reservedPaymentSheetGeneration, reserved)

        let savedProcess = StripeClientHolder.process
        StripeClientHolder.installProcess(nil)
        defer { StripeClientHolder.installProcess(savedProcess) }
        assertMissingInitPayload(
            initControllerSheet(sdk, controllerId: "controller-a", key: processKey, secret: "pi_a_secret_a", surface: "surface-a") as? NSDictionary
        )
        XCTAssertEqual(sdk.paymentSheetControllerId, "controller-b")
        XCTAssertEqual(sdk.retiredPaymentSheetControllerIds, ["controller-a"])
        XCTAssertEqual(sdk.paymentSheetGeneration, generation)
        XCTAssertEqual(sdk.reservedPaymentSheetGeneration, reserved)
    }

    private func initControllerSheet(
        _ sdk: StripeSdkImpl,
        controllerId: String?,
        key: String,
        secret: String,
        surface: String,
        merchantDisplayName: String = "Example, Inc."
    ) -> Any? {
        var params: [String: Any] = [
            "merchantDisplayName": merchantDisplayName,
            "paymentIntentClientSecret": secret,
            "confirmSurfaceId": surface,
        ]
        if let controllerId { params["controllerId"] = controllerId }
        var resolved: Any?
        sdk.initPaymentSheet(
            params: params as NSDictionary,
            client: ["publishableKey": key],
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in }
        )
        return resolved
    }

    private func assertMissingInit(_ call: (StripeSdkImpl, @escaping RCTPromiseResolveBlock) -> Void) {
        let savedProcess = StripeClientHolder.process
        StripeClientHolder.installProcess(nil)
        defer { StripeClientHolder.installProcess(savedProcess) }
        let sdk = StripeSdkImpl()
        var resolved: NSDictionary?
        call(sdk) { resolved = $0 as? NSDictionary }
        assertMissingInitPayload(resolved)
    }

    private func assertMissingInitPayload(_ resolved: NSDictionary?, file: StaticString = #filePath, line: UInt = #line) {
        let error = resolved?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed", file: file, line: line)
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
            file: file,
            line: line
        )
    }
}

private final class SetupIntentEpochProbe: NSObject, StripeSdkEmitter {
    var onSetupIntent: (() -> Void)?

    func emitOnCustomerSessionProviderSetupIntentClientSecret() { onSetupIntent?() }

    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback() {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback() {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback() {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback() {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementWillPresent() {}
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementRowSelectionImmediateAction() {}
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}
