@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripePayments
@_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class EmbeddedPaymentElementClientTests: XCTestCase {
    override func tearDown() {
        StripeSdkImpl.shared.embeddedInstance = nil
        StripeSdkImpl.shared.embeddedConfirmSurfaceId = nil
        StripeSdkImpl.shared.embeddedUsesTypedEvents = false
        StripeClientHolder.clear()
        LiveSheet.shared.reset()
        super.tearDown()
    }

    func test_passedClientSetsApiClientAndMerchantIdentifier() {
        let sdk = StripeSdkImpl()
        let built = sdk.buildEmbeddedPaymentElementConfiguration(params: [
            "merchantDisplayName": "Example",
            "applePay": ["merchantCountryCode": "US"],
            "client": [
                "publishableKey": "pk_test_passed_embedded",
                "stripeAccountId": "acct_passed_embedded",
                "merchantIdentifier": "merchant.com.passed.embedded",
            ],
        ])
        XCTAssertNil(built.error)
        XCTAssertEqual(
            sdk.merchantIdentifierForPlatformPayCreate([
                "publishableKey": "pk_test_passed_embedded",
                "merchantIdentifier": "merchant.com.passed.embedded",
            ]),
            "merchant.com.passed.embedded"
        )
        XCTAssertEqual(
            built.configuration?.applePay?.merchantId,
            "merchant.com.passed.embedded"
        )
        XCTAssertEqual(built.configuration?.apiClient.publishableKey, "pk_test_passed_embedded")
        XCTAssertEqual(built.configuration?.apiClient.stripeAccount, "acct_passed_embedded")
        XCTAssertFalse(built.configuration?.apiClient === STPAPIClient.shared)
    }

    func test_noClientKeepsTheInstalledMerchantIdentifier() {
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: "pk_test_embedded_process", stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: "merchant.com.installed.embedded"
        )
        let sdk = StripeSdkImpl()
        let built = sdk.buildEmbeddedPaymentElementConfiguration(params: [
            "merchantDisplayName": "Example",
            "applePay": ["merchantCountryCode": "US"],
        ])
        XCTAssertNil(built.error)
        XCTAssertEqual(built.configuration?.applePay?.merchantId, sdk.merchantIdentifier)
        XCTAssertEqual(
            built.configuration?.applePay?.merchantId,
            "merchant.com.installed.embedded"
        )
    }

    func test_typedCreateFailureGoesToTheTypedEmitter() {
        let sdk = StripeSdkImpl()
        let oldEmitter = SurfaceFailureEmitter()
        let typedEmitter = TypedFailureEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        sdk.createEmbeddedPaymentElement(
            intentConfig: [:],
            configuration: [
                "confirmSurfaceId": "embedded-1",
                "paymentsTypedEvents": true,
            ],
            resolve: { _ in },
            reject: { _, _, _ in
                XCTFail("create should resolve nil")
            }
        )
        XCTAssertEqual(typedEmitter.loadingFailed.first?["confirmSurfaceId"] as? String, "embedded-1")
        XCTAssertTrue(oldEmitter.loadingFailed.isEmpty)
    }

    func test_missingPublishableKeyReportsThatMessage() {
        let sdk = StripeSdkImpl()
        let typedEmitter = TypedFailureEmitter()
        sdk.paymentsTypedEmitter = typedEmitter
        sdk.createEmbeddedPaymentElement(
            intentConfig: [
                "mode": [
                    "type": "payment",
                    "amount": 1000,
                    "currencyCode": "USD",
                ],
                "confirmHandler": true,
            ],
            configuration: [
                "merchantDisplayName": "Example",
                "confirmSurfaceId": "embedded-1",
                "paymentsTypedEvents": true,
                "client": [:],
            ],
            resolve: { _ in },
            reject: { _, _, _ in
                XCTFail("create should resolve nil")
            }
        )
        XCTAssertEqual(
            typedEmitter.loadingFailed.first?["message"] as? String,
            "You must provide publishableKey"
        )
    }

    func test_paymentsViewSendsEveryEventOnlyToTheTypedEmitter() {
        let sdk = StripeSdkImpl()
        let oldEmitter = RecordingOldEmitter()
        let typedEmitter = RecordingTypedEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        sdk.embeddedUsesTypedEvents = true
        sdk.embeddedConfirmSurfaceId = "embedded-1"

        sdk.emitEmbeddedHeight(["height": 12, "confirmSurfaceId": "embedded-1"])
        sdk.emitEmbeddedPaymentOption(["paymentOption": NSNull(), "confirmSurfaceId": "embedded-1"])
        sdk.emitEmbeddedLoadingFailed(["message": "load failed", "confirmSurfaceId": "embedded-1"])
        sdk.emitEmbeddedConfirmComplete(["status": "completed", "confirmSurfaceId": "embedded-1"])
        sdk.emitEmbeddedRowSelection(["confirmSurfaceId": "embedded-1"])
        sdk.emitPaymentSheetConfirm(["requestId": "req-confirm"], sheetId: "embedded-1")
        sdk.emitPaymentSheetConfirmationToken(["requestId": "req-token"], sheetId: "embedded-1")
        sdk.emitPaymentSheetCustomPaymentMethod(["requestId": "req-custom"], sheetId: "embedded-1")
        sdk.emitEmbeddedWillPresent(["confirmSurfaceId": "embedded-1"])

        XCTAssertEqual(typedEmitter.height.count, 1)
        XCTAssertEqual(typedEmitter.paymentOption.count, 1)
        XCTAssertEqual(typedEmitter.loadingFailed.count, 1)
        XCTAssertEqual(typedEmitter.confirmComplete.count, 1)
        XCTAssertEqual(typedEmitter.rowSelection.count, 1)
        XCTAssertEqual(typedEmitter.confirmHandler.first?["sheetId"] as? String, "embedded-1")
        XCTAssertNil(typedEmitter.confirmHandler.first?["confirmSurfaceId"])
        XCTAssertEqual(typedEmitter.confirmationToken.first?["sheetId"] as? String, "embedded-1")
        XCTAssertNil(typedEmitter.confirmationToken.first?["confirmSurfaceId"])
        XCTAssertEqual(typedEmitter.customPayment.first?["sheetId"] as? String, "embedded-1")
        XCTAssertNil(typedEmitter.customPayment.first?["confirmSurfaceId"])
        XCTAssertTrue(oldEmitter.events.isEmpty)
    }

    func test_oldPackageViewSendsEveryEventOnlyToTheOldEmitter() {
        let sdk = StripeSdkImpl()
        let oldEmitter = RecordingOldEmitter()
        let typedEmitter = RecordingTypedEmitter()
        sdk.emitter = oldEmitter
        sdk.paymentsTypedEmitter = typedEmitter
        sdk.embeddedUsesTypedEvents = false
        sdk.embeddedConfirmSurfaceId = "embedded-old"

        sdk.emitEmbeddedHeight(["height": 12, "confirmSurfaceId": "embedded-old"])
        sdk.emitEmbeddedPaymentOption(["paymentOption": NSNull(), "confirmSurfaceId": "embedded-old"])
        sdk.emitEmbeddedLoadingFailed(["message": "load failed", "confirmSurfaceId": "embedded-old"])
        sdk.emitEmbeddedConfirmComplete(["status": "completed", "confirmSurfaceId": "embedded-old"])
        sdk.emitEmbeddedRowSelection(["confirmSurfaceId": "embedded-old"])
        sdk.emitPaymentSheetConfirm(["requestId": "req-confirm", "confirmSurfaceId": "embedded-old"], sheetId: nil)
        sdk.emitPaymentSheetConfirmationToken(["requestId": "req-token", "confirmSurfaceId": "embedded-old"], sheetId: nil)
        sdk.emitPaymentSheetCustomPaymentMethod(["requestId": "req-custom", "confirmSurfaceId": "embedded-old"], sheetId: nil)
        sdk.emitEmbeddedWillPresent(["confirmSurfaceId": "embedded-old"])

        XCTAssertEqual(oldEmitter.height.count, 1)
        XCTAssertEqual(oldEmitter.paymentOption.count, 1)
        XCTAssertEqual(oldEmitter.loadingFailed.count, 1)
        XCTAssertEqual(oldEmitter.confirmComplete.count, 1)
        XCTAssertEqual(oldEmitter.rowSelection.count, 1)
        XCTAssertEqual(oldEmitter.willPresent.count, 1)
        XCTAssertEqual(oldEmitter.confirmHandler.first?["confirmSurfaceId"] as? String, "embedded-old")
        XCTAssertNil(oldEmitter.confirmHandler.first?["sheetId"])
        XCTAssertEqual(oldEmitter.confirmationToken.first?["confirmSurfaceId"] as? String, "embedded-old")
        XCTAssertNil(oldEmitter.confirmationToken.first?["sheetId"])
        XCTAssertEqual(oldEmitter.customPayment.first?["confirmSurfaceId"] as? String, "embedded-old")
        XCTAssertNil(oldEmitter.customPayment.first?["sheetId"])
        XCTAssertTrue(typedEmitter.events.isEmpty)
    }
}

private final class SurfaceFailureEmitter: NSObject, StripeSdkEmitter {
    var loadingFailed: [[String: Any]] = []
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {
        loadingFailed.append(value)
    }
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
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
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}

private final class TypedFailureEmitter: NSObject, StripePaymentsTypedEmitter {
    var loadingFailed: [[String: Any]] = []
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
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
    func emitOnEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {
        loadingFailed.append(value)
    }
    func emitOnEmbeddedPaymentElementConfirmComplete(_ value: [String: Any]) {}
    func emitOnEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) {}
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingContactSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingMethodSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayCouponCodeEntered(_ value: [String: Any]) {}
    func emitOnPlatformPayOrderTracking(_ value: [String: Any]) {}
}

private final class RecordingOldEmitter: NSObject, StripeSdkEmitter {
    var height: [[String: Any]] = []
    var paymentOption: [[String: Any]] = []
    var loadingFailed: [[String: Any]] = []
    var confirmComplete: [[String: Any]] = []
    var rowSelection: [[String: Any]] = []
    var willPresent: [[String: Any]] = []
    var confirmHandler: [[String: Any]] = []
    var confirmationToken: [[String: Any]] = []
    var customPayment: [[String: Any]] = []
    var events: [String] {
        var names: [String] = []
        if !height.isEmpty { names.append("height") }
        if !paymentOption.isEmpty { names.append("paymentOption") }
        if !loadingFailed.isEmpty { names.append("loadingFailed") }
        if !confirmComplete.isEmpty { names.append("confirmComplete") }
        if !rowSelection.isEmpty { names.append("rowSelection") }
        if !willPresent.isEmpty { names.append("willPresent") }
        if !confirmHandler.isEmpty { names.append("confirmHandler") }
        if !confirmationToken.isEmpty { names.append("confirmationToken") }
        if !customPayment.isEmpty { names.append("customPayment") }
        return names
    }
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) { height.append(value) }
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) { paymentOption.append(value) }
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) { loadingFailed.append(value) }
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any]) { confirmComplete.append(value) }
    func emitEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) { rowSelection.append(value) }
    func emitEmbeddedPaymentElementWillPresent(_ value: [String: Any]) { willPresent.append(value) }
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) { confirmHandler.append(value) }
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) { confirmationToken.append(value) }
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) { customPayment.append(value) }
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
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
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}

private final class RecordingTypedEmitter: NSObject, StripePaymentsTypedEmitter {
    var height: [[String: Any]] = []
    var paymentOption: [[String: Any]] = []
    var loadingFailed: [[String: Any]] = []
    var confirmComplete: [[String: Any]] = []
    var rowSelection: [[String: Any]] = []
    var confirmHandler: [[String: Any]] = []
    var confirmationToken: [[String: Any]] = []
    var customPayment: [[String: Any]] = []
    var events: [String] {
        var names: [String] = []
        if !height.isEmpty { names.append("height") }
        if !paymentOption.isEmpty { names.append("paymentOption") }
        if !loadingFailed.isEmpty { names.append("loadingFailed") }
        if !confirmComplete.isEmpty { names.append("confirmComplete") }
        if !rowSelection.isEmpty { names.append("rowSelection") }
        if !confirmHandler.isEmpty { names.append("confirmHandler") }
        if !confirmationToken.isEmpty { names.append("confirmationToken") }
        if !customPayment.isEmpty { names.append("customPayment") }
        return names
    }
    func emitOnEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) { height.append(value) }
    func emitOnEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) { paymentOption.append(value) }
    func emitOnEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) { loadingFailed.append(value) }
    func emitOnEmbeddedPaymentElementConfirmComplete(_ value: [String: Any]) { confirmComplete.append(value) }
    func emitOnEmbeddedPaymentElementRowSelectionImmediateAction(_ value: [String: Any]) { rowSelection.append(value) }
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) { confirmHandler.append(value) }
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) { confirmationToken.append(value) }
    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) { customPayment.append(value) }
    func emitOnOrderTrackingCallback(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingContactSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayShippingMethodSelected(_ value: [String: Any]) {}
    func emitOnPlatformPayCouponCodeEntered(_ value: [String: Any]) {}
    func emitOnPlatformPayOrderTracking(_ value: [String: Any]) {}
}
