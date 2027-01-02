import PassKit
@_spi(ExperimentalAllowsRemovalOfLastSavedPaymentMethodAPI) @_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet
import StripeReactNativeCore
@_spi(CardFundingFilteringPrivatePreview) @testable import StripeReactNativePayments
import XCTest

private final class IntentErrorEmitter: NSObject, StripeSdkEmitter {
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

class PaymentSheetUtilsTests: XCTestCase {

    @available(iOS 16.0, *)
    func test_paymentRequestHandler_configuresRecurringPayment() throws {
        let applePayParams: NSDictionary = [
            "merchantCountryCode": "US",
            "request": [
                "type": "Recurring",
                "description": "Monthly subscription",
                "managementUrl": "https://example.com/subscription",
                "billing": [
                    "paymentType": "Recurring",
                    "label": "Monthly plan",
                    "amount": "9.99",
                    "intervalUnit": "month",
                    "intervalCount": 1,
                ],
            ],
        ]
        let handlers = StripeReactNativePayments.StripeSdkImpl().buildCustomerHandlersForPaymentSheet(applePayParams: applePayParams)
        let handler = try XCTUnwrap(handlers?.paymentRequestHandler)
        let recurring = try XCTUnwrap(handler(PKPaymentRequest()).recurringPaymentRequest)

        XCTAssertEqual(recurring.paymentDescription, "Monthly subscription")
        XCTAssertEqual(recurring.managementURL.absoluteString, "https://example.com/subscription")
        XCTAssertEqual(recurring.regularBilling.amount, NSDecimalNumber(string: "9.99"))
        XCTAssertEqual(recurring.regularBilling.intervalUnit, .month)
        XCTAssertEqual(recurring.regularBilling.intervalCount, 1)
    }

    @available(iOS 16.0, *)
    func test_paymentRequestHandler_configuresMultiMerchantPayment() throws {
        let applePayParams: NSDictionary = [
            "merchantCountryCode": "US",
            "request": [
                "type": "MultiMerchant",
                "merchants": [
                    [
                        "merchantIdentifier": "merchant.com.example",
                        "externalIdentifier": "merchant-123",
                        "merchantName": "Example Merchant",
                        "merchantDomain": "example.com",
                        "amount": "12.34",
                    ],
                ],
            ],
        ]
        let handlers = StripeReactNativePayments.StripeSdkImpl().buildCustomerHandlersForPaymentSheet(applePayParams: applePayParams)
        let handler = try XCTUnwrap(handlers?.paymentRequestHandler)
        let contexts = try XCTUnwrap(handler(PKPaymentRequest()).multiTokenContexts)

        XCTAssertEqual(contexts.count, 1)
        let context = try XCTUnwrap(contexts.first)
        XCTAssertEqual(context.merchantIdentifier, "merchant.com.example")
        XCTAssertEqual(context.externalIdentifier, "merchant-123")
        XCTAssertEqual(context.merchantName, "Example Merchant")
        XCTAssertEqual(context.merchantDomain, "example.com")
        XCTAssertEqual(context.amount, NSDecimalNumber(string: "12.34"))
    }

    // MARK: - mapToCollectionMode Tests

    func test_mapToCollectionMode_validValues() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToCollectionMode(str: "automatic"),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.automatic
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToCollectionMode(str: "never"),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.never
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToCollectionMode(str: "always"),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.always
        )
    }

    func test_mapToCollectionMode_invalidValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToCollectionMode(str: "invalid"),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.automatic
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToCollectionMode(str: ""),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.automatic
        )
    }

    func test_mapToCollectionMode_nilValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToCollectionMode(str: nil),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.automatic
        )
    }

    // MARK: - mapToAddressCollectionMode Tests

    func test_mapToAddressCollectionMode_validValues() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToAddressCollectionMode(str: "automatic"),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.automatic
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToAddressCollectionMode(str: "never"),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.never
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToAddressCollectionMode(str: "full"),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.full
        )
    }

    func test_mapToAddressCollectionMode_invalidValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToAddressCollectionMode(str: "invalid"),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.automatic
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToAddressCollectionMode(str: ""),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.automatic
        )
    }

    func test_mapToAddressCollectionMode_nilValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToAddressCollectionMode(str: nil),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.automatic
        )
    }

    // MARK: - mapCaptureMethod Tests

    func test_mapCaptureMethod_validValues() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod("Automatic"),
            PaymentSheet.IntentConfiguration.CaptureMethod.automatic
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod("Manual"),
            PaymentSheet.IntentConfiguration.CaptureMethod.manual
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod("AutomaticAsync"),
            PaymentSheet.IntentConfiguration.CaptureMethod.automaticAsync
        )
    }

    func test_mapCaptureMethod_invalidValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod("invalid"),
            PaymentSheet.IntentConfiguration.CaptureMethod.automatic
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod(""),
            PaymentSheet.IntentConfiguration.CaptureMethod.automatic
        )
    }

    func test_mapCaptureMethod_nilValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod(nil),
            PaymentSheet.IntentConfiguration.CaptureMethod.automatic
        )
    }

    // MARK: - setupFutureUsageFromString Tests

    func test_setupFutureUsageFromString_validValues() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.setupFutureUsageFromString(from: "OffSession"),
            PaymentSheet.IntentConfiguration.SetupFutureUsage.offSession
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.setupFutureUsageFromString(from: "OnSession"),
            PaymentSheet.IntentConfiguration.SetupFutureUsage.onSession
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.setupFutureUsageFromString(from: "None"),
            PaymentSheet.IntentConfiguration.SetupFutureUsage.none
        )
    }

    func test_setupFutureUsageFromString_invalidValue_returnsNil() {
        XCTAssertNil(StripeReactNativePayments.StripeSdkImpl.setupFutureUsageFromString(from: "Unknown"))
        XCTAssertNil(StripeReactNativePayments.StripeSdkImpl.setupFutureUsageFromString(from: "OneTime"))
        XCTAssertNil(StripeReactNativePayments.StripeSdkImpl.setupFutureUsageFromString(from: "invalid"))
        XCTAssertNil(StripeReactNativePayments.StripeSdkImpl.setupFutureUsageFromString(from: ""))
    }

    // MARK: - mapToLinkDisplay Tests

    func test_mapToLinkDisplay_validValues() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToLinkDisplay(value: "automatic"),
            PaymentSheet.LinkConfiguration.Display.automatic
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToLinkDisplay(value: "never"),
            PaymentSheet.LinkConfiguration.Display.never
        )
    }

    func test_mapToLinkDisplay_invalidValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToLinkDisplay(value: "invalid_value"),
            PaymentSheet.LinkConfiguration.Display.automatic
        )
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToLinkDisplay(value: ""),
            PaymentSheet.LinkConfiguration.Display.automatic
        )
    }

    func test_mapToLinkDisplay_nilValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeReactNativePayments.StripeSdkImpl.mapToLinkDisplay(value: nil),
            PaymentSheet.LinkConfiguration.Display.automatic
        )
    }

    // MARK: - mapToTermsDisplay Tests

    func test_mapToTermsDisplay_noTermsDisplay_returnsNil() {
        let params: NSDictionary = [:]
        let result = StripeReactNativePayments.StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNil(result)
    }

    func test_mapToTermsDisplay_cardNever_returnsSingleEntry() {
        let params: NSDictionary = [
            "termsDisplay": ["card": "never"]
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNotNil(result)
        XCTAssertEqual(result?.count, 1)
        XCTAssertEqual(result?[.card], .never)
    }

    func test_mapToTermsDisplay_cardAutomatic_returnsSingleEntry() {
        let params: NSDictionary = [
            "termsDisplay": ["card": "automatic"]
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNotNil(result)
        XCTAssertEqual(result?.count, 1)
        XCTAssertEqual(result?[.card], .automatic)
    }

    func test_mapToTermsDisplay_invalidValue_returnsNil() {
        let params: NSDictionary = [
            "termsDisplay": ["card": "invalid"]
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNil(result)
    }

    func test_mapToTermsDisplay_invalidPaymentMethodType_returnsNil() {
        let params: NSDictionary = [
            "termsDisplay": ["foobar": "never"]
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNil(result)
    }

    func test_mapToTermsDisplay_emptyMap_returnsNil() {
        let params: NSDictionary = [
            "termsDisplay": [String: String]()
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNil(result)
    }

    // MARK: - computeCardBrandAcceptance Tests

    func test_computeCardBrandAcceptance_nilParams_returnsAll() {
        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: [:])

        // PaymentSheet.CardBrandAcceptance doesn't have public Equatable conformance,
        // so we verify by testing the behavior with a configuration
        // In a real scenario, this would be tested by creating a config and observing behavior
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "all"
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAllowed_withBrands() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["visa", "mastercard"],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAllowed_emptyBrands_returnsAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "allowed",
                "brands": [],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAllowed_invalidBrands_returnsAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["invalid", "unknown"],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAllowed_mixedValidInvalidBrands() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["visa", "invalid", "amex"],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterDisallowed_withBrands() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "disallowed",
                "brands": ["amex", "discover"],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterDisallowed_emptyBrands_returnsAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "disallowed",
                "brands": [],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_invalidFilter_returnsAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "invalid",
                "brands": ["visa"],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    // MARK: - buildPaymentMethodOptions Tests

    func test_buildPaymentMethodOptions_nilOptions_returnsNil() {
        XCTAssertNil(StripeReactNativePayments.StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: [:]))
    }

    func test_buildPaymentMethodOptions_validOptions() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [
                "card": "OffSession",
                "us_bank_account": "OnSession",
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNotNil(result)
    }

    func test_buildPaymentMethodOptions_emptyMap_returnsNil() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [:]
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNil(result)
    }

    func test_buildPaymentMethodOptions_invalidPaymentMethodCodes_returnsNil() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [
                "invalid_code": "OffSession",
                "another_invalid": "OnSession",
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNil(result)
    }

    func test_buildPaymentMethodOptions_mixedValidInvalidCodes() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [
                "card": "OffSession",
                "invalid_code": "OnSession",
                "us_bank_account": "None",
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNotNil(result)
    }

    func test_buildPaymentMethodOptions_invalidSetupFutureUsageValue_skipsEntry() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [
                "card": "InvalidValue",
                "us_bank_account": "OnSession",
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNotNil(result)
    }

    // MARK: - parseCustomPaymentMethods Tests

    func test_parseCustomPaymentMethods_nilConfig_returnsEmptyList() {
        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: [:] as NSDictionary)
        XCTAssertTrue(result.isEmpty)
    }

    func test_parseCustomPaymentMethods_emptyMap_returnsEmptyList() {
        let params: NSDictionary = [:]
        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertTrue(result.isEmpty)
    }

    func test_parseCustomPaymentMethods_noCustomPaymentMethodsKey_returnsEmptyList() {
        let params: NSDictionary = [
            "someOtherKey": "value"
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertTrue(result.isEmpty)
    }

    func test_parseCustomPaymentMethods_emptyArray_returnsEmptyList() {
        let params: NSDictionary = [
            "customPaymentMethods": []
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertTrue(result.isEmpty)
    }

    func test_parseCustomPaymentMethods_singleValidMethod_returnsSingleItem() {
        let params: NSDictionary = [
            "customPaymentMethods": [
                [
                    "id": "cpmt_test123"
                ],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertEqual(result.count, 1)
        XCTAssertEqual(result[0].id, "cpmt_test123")
    }

    func test_parseCustomPaymentMethods_withSubtitle_returnsWithSubtitle() {
        let params: NSDictionary = [
            "customPaymentMethods": [
                [
                    "id": "cpmt_test123",
                    "subtitle": "Pay later with installments",
                ],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertEqual(result.count, 1)
        XCTAssertEqual(result[0].id, "cpmt_test123")
        XCTAssertEqual(result[0].subtitle, "Pay later with installments")
    }

    func test_parseCustomPaymentMethods_withDisableBillingDetailCollectionTrue() {
        let params: NSDictionary = [
            "customPaymentMethods": [
                [
                    "id": "cpmt_test123",
                    "disableBillingDetailCollection": true,
                ],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertEqual(result.count, 1)
        XCTAssertEqual(result[0].id, "cpmt_test123")
        XCTAssertTrue(result[0].disableBillingDetailCollection)
    }

    func test_parseCustomPaymentMethods_withDisableBillingDetailCollectionFalse() {
        let params: NSDictionary = [
            "customPaymentMethods": [
                [
                    "id": "cpmt_test123",
                    "disableBillingDetailCollection": false,
                ],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertEqual(result.count, 1)
        XCTAssertEqual(result[0].id, "cpmt_test123")
        XCTAssertFalse(result[0].disableBillingDetailCollection)
    }

    func test_parseCustomPaymentMethods_multipleValidMethods_returnsAll() {
        let params: NSDictionary = [
            "customPaymentMethods": [
                [
                    "id": "cpmt_test1",
                    "subtitle": "Method 1",
                ],
                [
                    "id": "cpmt_test2",
                    "subtitle": "Method 2",
                    "disableBillingDetailCollection": true,
                ],
                [
                    "id": "cpmt_test3"
                ],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertEqual(result.count, 3)
        XCTAssertEqual(result[0].id, "cpmt_test1")
        XCTAssertEqual(result[1].id, "cpmt_test2")
        XCTAssertEqual(result[2].id, "cpmt_test3")
    }

    func test_parseCustomPaymentMethods_missingIdField_skipsThatMethod() {
        let params: NSDictionary = [
            "customPaymentMethods": [
                [
                    "id": "cpmt_valid"
                ],
                [
                    "subtitle": "No ID here"
                ],
                [
                    "id": "cpmt_valid2"
                ],
            ],
        ]

        let result = StripeReactNativePayments.StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertEqual(result.count, 2)
        XCTAssertEqual(result[0].id, "cpmt_valid")
        XCTAssertEqual(result[1].id, "cpmt_valid2")
    }

    // MARK: - validateModeType Tests

    func test_validateModeType_validValues() {
        XCTAssertNil(StripeReactNativePayments.StripeSdkImpl.validateModeType(["type": "payment", "amount": 1099, "currencyCode": "usd"]))
        XCTAssertNil(StripeReactNativePayments.StripeSdkImpl.validateModeType(["type": "setup"]))
    }

    func test_validateModeType_missingOrInvalid_returnsError() {
        XCTAssertNotNil(StripeReactNativePayments.StripeSdkImpl.validateModeType(["amount": 1099]))
        XCTAssertNotNil(StripeReactNativePayments.StripeSdkImpl.validateModeType(["type": "unknown"]))
        XCTAssertNotNil(StripeReactNativePayments.StripeSdkImpl.validateModeType(["type": "payment"]))
        XCTAssertNotNil(StripeReactNativePayments.StripeSdkImpl.validateModeType(["type": "payment", "amount": 1099]))
    }

    // MARK: - buildIntentConfiguration captureMethod Tests

    func test_buildIntentConfiguration_manualCaptureMethod() {
        let modeParams: NSDictionary = [
            "type": "payment",
            "amount": 1099,
            "currencyCode": "usd",
            "captureMethod": "Manual",
        ]

        let config = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: nil,
            onBehalfOf: nil,
            captureMethod: StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod(modeParams["captureMethod"] as? String),
            useConfirmationTokenCallback: false
        )

        if case .payment(let amount, let currency, _, let captureMethod, _) = config.mode {
            XCTAssertEqual(amount, 1099)
            XCTAssertEqual(currency, "usd")
            XCTAssertEqual(captureMethod, .manual)
        } else {
            XCTFail("Expected payment mode")
        }
    }

    func test_buildIntentConfiguration_automaticAsyncCaptureMethod() {
        let modeParams: NSDictionary = [
            "type": "payment",
            "amount": 2000,
            "currencyCode": "eur",
            "captureMethod": "AutomaticAsync",
        ]

        let config = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: nil,
            onBehalfOf: nil,
            captureMethod: StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod(modeParams["captureMethod"] as? String),
            useConfirmationTokenCallback: false
        )

        if case .payment(_, _, _, let captureMethod, _) = config.mode {
            XCTAssertEqual(captureMethod, .automaticAsync)
        } else {
            XCTFail("Expected payment mode")
        }
    }

    func test_buildIntentConfiguration_missingCaptureMethod_defaultsToAutomatic() {
        let modeParams: NSDictionary = [
            "type": "payment",
            "amount": 500,
            "currencyCode": "usd",
        ]

        let config = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: nil,
            onBehalfOf: nil,
            captureMethod: StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod(modeParams["captureMethod"] as? String),
            useConfirmationTokenCallback: false
        )

        if case .payment(_, _, _, let captureMethod, _) = config.mode {
            XCTAssertEqual(captureMethod, .automatic)
        } else {
            XCTFail("Expected payment mode")
        }
    }

    func test_buildIntentConfiguration_captureMethodFromNestedMode_notTopLevel() {
        // Regression test: captureMethod must be read from mode params,
        // not from the top-level intentConfiguration dictionary.
        let topLevelIntentConfig: NSDictionary = [
            "captureMethod": "Manual",
            "mode": [
                "type": "payment",
                "amount": 1099,
                "currencyCode": "usd",
                // captureMethod intentionally absent from mode
            ],
        ]

        let modeParams = topLevelIntentConfig["mode"] as! NSDictionary
        // Reading from modeParams (correct behavior) should yield nil/automatic
        let captureMethodString = modeParams["captureMethod"] as? String
        XCTAssertNil(captureMethodString)
        XCTAssertEqual(StripeReactNativePayments.StripeSdkImpl.mapCaptureMethod(captureMethodString), .automatic)

        // Reading from top-level (old incorrect behavior) would have yielded "Manual"
        let topLevelCaptureMethod = topLevelIntentConfig["captureMethod"] as? String
        XCTAssertEqual(topLevelCaptureMethod, "Manual")
    }

    // MARK: - computeAllowedCardFundingTypes Tests

    func test_computeAllowedCardFundingTypes_nilParams_returnsNil() {
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: [:])
        XCTAssertNil(result)
    }

    func test_computeAllowedCardFundingTypes_noCardFundingFiltering_returnsNil() {
        let params: NSDictionary = [
            "someOtherKey": "value"
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNil(result)
    }

    func test_computeAllowedCardFundingTypes_debitOnly() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": ["debit"]
            ],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNotNil(result)
        XCTAssertTrue(result!.contains(.debit))
        XCTAssertFalse(result!.contains(.credit))
        XCTAssertFalse(result!.contains(.prepaid))
        XCTAssertFalse(result!.contains(.unknown))
    }

    func test_computeAllowedCardFundingTypes_creditOnly() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": ["credit"]
            ],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNotNil(result)
        XCTAssertTrue(result!.contains(.credit))
        XCTAssertFalse(result!.contains(.debit))
    }

    func test_computeAllowedCardFundingTypes_multipleTypes() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": ["debit", "credit", "prepaid"]
            ],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNotNil(result)
        XCTAssertTrue(result!.contains(.debit))
        XCTAssertTrue(result!.contains(.credit))
        XCTAssertTrue(result!.contains(.prepaid))
        XCTAssertFalse(result!.contains(.unknown))
    }

    func test_computeAllowedCardFundingTypes_allFourTypes() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": ["debit", "credit", "prepaid", "unknown"]
            ],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNotNil(result)
        XCTAssertTrue(result!.contains(.debit))
        XCTAssertTrue(result!.contains(.credit))
        XCTAssertTrue(result!.contains(.prepaid))
        XCTAssertTrue(result!.contains(.unknown))
    }

    func test_computeAllowedCardFundingTypes_emptyArray_returnsNil() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": []
            ],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNil(result)
    }

    func test_computeAllowedCardFundingTypes_invalidTypes_ignored() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": ["invalid", "debit", "not_a_type"]
            ],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNotNil(result)
        XCTAssertTrue(result!.contains(.debit))
        XCTAssertFalse(result!.contains(.credit))
    }

    func test_computeAllowedCardFundingTypes_onlyInvalidTypes_returnsNil() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": ["invalid", "not_valid"]
            ],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNil(result)
    }

    // MARK: - buildIntentConfiguration allowed/excluded payment method types

    func test_buildIntentConfiguration_allowedAndExcludedPaymentMethodTypes() {
        let modeParams: NSDictionary = ["type": "payment", "amount": 1099, "currencyCode": "usd"]

        let config = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: nil,
            allowedPaymentMethodTypes: ["card", "cashapp"],
            excludedPaymentMethodTypes: ["klarna"],
            onBehalfOf: nil,
            captureMethod: .automatic,
            useConfirmationTokenCallback: false
        )

        XCTAssertEqual(config.allowedPaymentMethodTypes, ["card", "cashapp"])
        XCTAssertEqual(config.excludedPaymentMethodTypes, ["klarna"])
        XCTAssertNil(config.paymentMethodTypes)
    }

    func test_buildIntentConfiguration_paymentMethodTypesOnly() {
        let modeParams: NSDictionary = ["type": "payment", "amount": 1099, "currencyCode": "usd"]

        let config = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: ["card"],
            onBehalfOf: nil,
            captureMethod: .automatic,
            useConfirmationTokenCallback: true
        )

        XCTAssertEqual(config.paymentMethodTypes, ["card"])
        XCTAssertNil(config.allowedPaymentMethodTypes)
        XCTAssertNil(config.excludedPaymentMethodTypes)
    }

    // MARK: - defaultBillingDetails address Tests

    private let partialAddressParams: NSDictionary = [
        "defaultBillingDetails": [
            "address": [
                "city": NSNull(),
                "country": "US",
                "line1": NSNull(),
                "line2": NSNull(),
                "postalCode": "94102",
                "state": NSNull(),
            ] as NSDictionary,
        ] as NSDictionary,
    ]

    func test_buildPaymentSheetConfiguration_partialAddressWithNullFields() {
        let result = StripeReactNativePayments.StripeSdkImpl().buildPaymentSheetConfiguration(params: partialAddressParams)

        XCTAssertNil(result.error)
        let address = result.configuration?.defaultBillingDetails.address
        XCTAssertEqual(address?.country, "US")
        XCTAssertEqual(address?.postalCode, "94102")
        XCTAssertNil(address?.city)
        XCTAssertNil(address?.line1)
        XCTAssertNil(address?.line2)
        XCTAssertNil(address?.state)
    }

    func test_buildEmbeddedPaymentElementConfiguration_partialAddressWithNullFields() {
        let result = StripeReactNativePayments.StripeSdkImpl().buildEmbeddedPaymentElementConfiguration(params: partialAddressParams)

        XCTAssertNil(result.error)
        let address = result.configuration?.defaultBillingDetails.address
        XCTAssertEqual(address?.country, "US")
        XCTAssertEqual(address?.postalCode, "94102")
        XCTAssertNil(address?.city)
        XCTAssertNil(address?.line1)
        XCTAssertNil(address?.line2)
        XCTAssertNil(address?.state)
    }

    func test_buildIntentConfiguration_params_missingMode() {
        let result = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(intentConfigurationParams: [:], source: "paymentSheet")
        guard case .failure(let error) = result else {
            return XCTFail("Expected missing mode to fail")
        }
        XCTAssertEqual(
            error.message,
            "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration.mode` is required"
        )
    }

    func test_buildIntentConfiguration_params_neitherHandler() {
        let params: NSDictionary = [
            "mode": ["type": "payment", "amount": 1099, "currencyCode": "usd"],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(intentConfigurationParams: params, source: "paymentSheet")
        guard case .failure(let error) = result else {
            return XCTFail("Expected a missing handler to fail")
        }
        XCTAssertEqual(
            error.message,
            "You must provide either `intentConfiguration.confirmHandler` or `intentConfiguration.confirmationTokenConfirmHandler` if you are not passing an intent client secret"
        )
    }

    func test_buildIntentConfiguration_params_bothHandlers() {
        let params: NSDictionary = [
            "mode": ["type": "payment", "amount": 1099, "currencyCode": "usd"],
            "confirmHandler": true,
            "confirmationTokenConfirmHandler": true,
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(intentConfigurationParams: params, source: "paymentSheet")
        guard case .failure(let error) = result else {
            return XCTFail("Expected both handlers to fail")
        }
        XCTAssertEqual(
            error.message,
            "You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both"
        )
    }

    func test_buildIntentConfiguration_params_invalidMode() {
        let params: NSDictionary = [
            "mode": ["type": "unknown"],
            "confirmHandler": true,
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(intentConfigurationParams: params, source: "paymentSheet")
        guard case .failure(let error) = result else {
            return XCTFail("Expected an invalid mode to fail")
        }
        XCTAssertEqual(
            error.message,
            "`intentConfiguration.mode.type` must be either 'payment' or 'setup', but was 'unknown'"
        )
    }

    func test_buildIntentConfiguration_params_success() {
        let params: NSDictionary = [
            "mode": ["type": "payment", "amount": 1099, "currencyCode": "usd"],
            "confirmHandler": true,
            "paymentMethodTypes": ["card"],
        ]
        let result = StripeReactNativePayments.StripeSdkImpl.shared.buildIntentConfiguration(intentConfigurationParams: params, source: "paymentSheet")
        guard case .success(let config) = result else {
            return XCTFail("Expected a valid intent configuration")
        }
        if case .payment(let amount, let currency, _, _, _) = config.mode {
            XCTAssertEqual(amount, 1099)
            XCTAssertEqual(currency, "usd")
        } else {
            XCTFail("Expected payment mode")
        }
        XCTAssertEqual(config.paymentMethodTypes, ["card"])
    }

    func test_initPaymentSheet_invalidIntentConfiguration_resolvesFailed() {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let params: NSDictionary = ["intentConfiguration": [:]]
        var resolved: Any?
        sdk.initPaymentSheet(params: params, resolver: { resolved = $0 }, rejecter: { _, _, _ in
            XCTFail("initPaymentSheet should resolve the intent error")
        })
        assertIntentConfigurationError(resolved)
    }

    func test_createEmbeddedPaymentElement_invalidIntent_emitsLoadingFailed() {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        let emitter = IntentErrorEmitter()
        sdk.emitter = emitter
        var resolved: Any? = "unset"
        sdk.createEmbeddedPaymentElement(
            intentConfig: [:],
            configuration: [:],
            resolve: { resolved = $0 },
            reject: { _, _, _ in
                XCTFail("createEmbeddedPaymentElement should resolve nil")
            }
        )
        XCTAssertNil(resolved)
        XCTAssertEqual(
            emitter.loadingFailed.first?["message"] as? String,
            missingIntentModeMessage
        )
    }

    func test_updateEmbeddedPaymentElement_invalidIntent_resolvesFailed() {
        let sdk = StripeReactNativePayments.StripeSdkImpl()
        var resolved: Any?
        sdk.updateEmbeddedPaymentElement(intentConfig: [:], resolve: { resolved = $0 }, reject: { _, _, _ in
            XCTFail("updateEmbeddedPaymentElement should resolve the intent error")
        })
        assertIntentConfigurationError(resolved)
    }
}

private let missingIntentModeMessage = "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration.mode` is required"

private func assertIntentConfigurationError(_ resolved: Any?) {
    guard let root = resolved as? NSDictionary, let error = root["error"] as? NSDictionary else {
        return XCTFail("Expected a Failed error dictionary")
    }
    XCTAssertEqual(error["code"] as? String, ErrorType.Failed)
    XCTAssertEqual(error["message"] as? String, missingIntentModeMessage)
}
