import Foundation
import StripeCore
import StripeReactNativeCore
@testable import StripeReactNativePayments
import UIKit
import XCTest

@MainActor
final class StripeSdkImplConfirmGuardTests: XCTestCase {
    private var savedProcess: StripeClientHolder.Process?
    private var savedUrlScheme: String?
    private var savedMerchantIdentifier: String?
    private var savedSharedKey: String?
    private var savedSharedAccount: String?
    private var savedDefaultPublishableKey: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedUrlScheme = StripeClientHolder.urlScheme
        savedMerchantIdentifier = StripeClientHolder.merchantIdentifier
        savedSharedKey = STPAPIClient.shared.publishableKey
        savedSharedAccount = STPAPIClient.shared.stripeAccount
        savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_confirm_guard", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
    }

    override func tearDown() {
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
        StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
        super.tearDown()
    }

    func test_secondConfirmWhileOneIsRunning_failsAlreadyInProgress() {
        let sdk = StripeSdkImpl()
        var firstResult: NSDictionary?
        sdk.confirmPaymentResolver = { value in
            firstResult = value as? NSDictionary
        }

        var secondResult: NSDictionary?
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_secret",
            params: [:],
            options: [:],
            resolver: { value in
                secondResult = value as? NSDictionary
            },
            rejecter: { _, _, _ in
                XCTFail("confirmPayment should resolve the in-progress error")
            }
        )

        let error = secondResult?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "A payment confirmation is already in progress."
        )
        XCTAssertNil(firstResult)
        XCTAssertNotNil(sdk.confirmPaymentResolver)
    }

    func test_inFlightFlagFailsAllFourConfirmMethods() {
        let sdk = StripeSdkImpl()
        XCTAssertTrue(sdk.claimPaymentHandler({ _ in }))
        XCTAssertTrue(sdk.paymentHandlerInFlight)

        assertAlreadyInProgress { resolve, reject in
            sdk.confirmPayment(
                paymentIntentClientSecret: "pi_secret",
                params: [:],
                options: [:],
                resolver: resolve,
                rejecter: reject
            )
        }
        assertAlreadyInProgress { resolve, reject in
            sdk.confirmSetupIntent(
                setupIntentClientSecret: "seti_secret",
                params: [:],
                options: [:],
                resolver: resolve,
                rejecter: reject
            )
        }
        assertAlreadyInProgress { resolve, reject in
            sdk.handleNextAction(
                paymentIntentClientSecret: "pi_secret",
                returnURL: nil,
                resolver: resolve,
                rejecter: reject
            )
        }
        assertAlreadyInProgress { resolve, reject in
            sdk.handleNextActionForSetup(
                setupIntentClientSecret: "seti_secret",
                returnURL: nil,
                resolver: resolve,
                rejecter: reject
            )
        }

        sdk.releasePaymentHandler()
        XCTAssertTrue(sdk.claimPaymentHandler({ _ in }))
        sdk.releasePaymentHandler()
    }

    func test_headlessMissingProcessClientAfterClear_reportsNotInitialized() {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_headless_process", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_test_headless_process")
        StripeClientHolder.clear()
        XCTAssertNil(StripeClientHolder.process)
        XCTAssertEqual(STPAPIClient.shared.publishableKey, "pk_test_headless_process")

        let sdk = StripeSdkImpl()
        assertMissingInit { resolve, reject in
            sdk.retrievePaymentIntent(
                clientSecret: "pi_secret",
                client: nil,
                resolver: resolve,
                rejecter: reject
            )
        }
        assertMissingInit { resolve, reject in
            sdk.confirmPayment(
                paymentIntentClientSecret: "pi_secret",
                params: ["paymentMethodType": "Card"],
                options: [:],
                resolver: resolve,
                rejecter: reject
            )
        }
        XCTAssertNil(sdk.confirmPaymentResolver)
        XCTAssertFalse(sdk.paymentHandlerInFlight)
    }

    func test_successWithoutAnIntent_saysToCheckTheStatus() {
        let sdk = StripeSdkImpl()
        var result: NSDictionary?
        sdk.confirmPaymentResolver = { value in
            result = value as? NSDictionary
        }

        sdk.onCompleteConfirmPayment(status: .succeeded, paymentIntent: nil, error: nil)

        let error = result?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, ErrorType.Failed)
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe reported success without returning the PaymentIntent. Check its status before retrying."
        )
        XCTAssertNil(sdk.confirmPaymentResolver)
    }

    func test_confirmPaymentCompletionClearsTheResolverSoAnotherConfirmCanStart() {
        let sdk = StripeSdkImpl()
        var firstResult: NSDictionary?
        sdk.confirmPaymentResolver = { value in
            firstResult = value as? NSDictionary
        }
        sdk.confirmPaymentClientSecret = "pi_secret"

        sdk.onCompleteConfirmPayment(status: .failed, paymentIntent: nil, error: nil)

        XCTAssertNotNil(firstResult?["error"])
        XCTAssertNil(sdk.confirmPaymentResolver)

        var secondResult: NSDictionary?
        sdk.confirmPayment(
            paymentIntentClientSecret: "pi_secret",
            params: [:],
            options: [:],
            resolver: { value in
                secondResult = value as? NSDictionary
            },
            rejecter: { _, _, _ in
                XCTFail("a later confirmPayment should not reject")
            }
        )
        let error = secondResult?["error"] as? NSDictionary
        XCTAssertEqual(error?["message"] as? String, "You must provide paymentMethodType")
        XCTAssertNil(sdk.confirmPaymentResolver)
    }

    func test_presentationControllerDidDismissClearsTheResolver() {
        let sdk = StripeSdkImpl()
        var result: NSDictionary?
        sdk.confirmPaymentResolver = { value in
            result = value as? NSDictionary
        }

        sdk.presentationControllerDidDismiss(
            UIPresentationController(
                presentedViewController: UIViewController(),
                presenting: nil
            )
        )

        let error = result?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Canceled")
        XCTAssertEqual(error?["message"] as? String, "FPX Payment has been canceled")
        XCTAssertNil(sdk.confirmPaymentResolver)
    }

    private func assertAlreadyInProgress(
        _ call: (@escaping (Any?) -> Void, @escaping (String?, String?, Error?) -> Void) -> Void
    ) {
        var result: NSDictionary?
        call(
            { value in
                result = value as? NSDictionary
            },
            { _, _, _ in
                XCTFail("an overlapping confirmation should resolve the in-progress error")
            }
        )
        let error = result?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "A payment confirmation is already in progress."
        )
    }

    private func assertMissingInit(
        _ call: (@escaping (Any?) -> Void, @escaping (String?, String?, Error?) -> Void) -> Void
    ) {
        var result: NSDictionary?
        call(
            { value in
                result = value as? NSDictionary
            },
            { _, _, _ in
                XCTFail("a missing process client should resolve the init error")
            }
        )
        let error = result?["error"] as? NSDictionary
        XCTAssertEqual(error?["code"] as? String, "Failed")
        XCTAssertEqual(
            error?["message"] as? String,
            "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
    }
}
