import PassKit
@testable import stripe_react_native
@_spi(ExperimentalAllowsRemovalOfLastSavedPaymentMethodAPI) @_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

class PaymentSheetUtilsTests: XCTestCase {

    // MARK: - mapToCollectionMode Tests

    func test_mapToCollectionMode_validValues() {
        XCTAssertEqual(
            StripeSdkImpl.mapToCollectionMode(str: "automatic"),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.automatic
        )
        XCTAssertEqual(
            StripeSdkImpl.mapToCollectionMode(str: "never"),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.never
        )
        XCTAssertEqual(
            StripeSdkImpl.mapToCollectionMode(str: "always"),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.always
        )
    }

    func test_mapToCollectionMode_invalidValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeSdkImpl.mapToCollectionMode(str: "invalid"),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.automatic
        )
        XCTAssertEqual(
            StripeSdkImpl.mapToCollectionMode(str: ""),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.automatic
        )
    }

    func test_mapToCollectionMode_nilValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeSdkImpl.mapToCollectionMode(str: nil),
            PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.automatic
        )
    }

    // MARK: - mapToAddressCollectionMode Tests

    func test_mapToAddressCollectionMode_validValues() {
        XCTAssertEqual(
            StripeSdkImpl.mapToAddressCollectionMode(str: "automatic"),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.automatic
        )
        XCTAssertEqual(
            StripeSdkImpl.mapToAddressCollectionMode(str: "never"),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.never
        )
        XCTAssertEqual(
            StripeSdkImpl.mapToAddressCollectionMode(str: "full"),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.full
        )
    }

    func test_mapToAddressCollectionMode_invalidValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeSdkImpl.mapToAddressCollectionMode(str: "invalid"),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.automatic
        )
        XCTAssertEqual(
            StripeSdkImpl.mapToAddressCollectionMode(str: ""),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.automatic
        )
    }

    func test_mapToAddressCollectionMode_nilValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeSdkImpl.mapToAddressCollectionMode(str: nil),
            PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.automatic
        )
    }

    // MARK: - mapCaptureMethod Tests

    func test_mapCaptureMethod_validValues() {
        XCTAssertEqual(
            StripeSdkImpl.mapCaptureMethod("Automatic"),
            PaymentSheet.IntentConfiguration.CaptureMethod.automatic
        )
        XCTAssertEqual(
            StripeSdkImpl.mapCaptureMethod("Manual"),
            PaymentSheet.IntentConfiguration.CaptureMethod.manual
        )
        XCTAssertEqual(
            StripeSdkImpl.mapCaptureMethod("AutomaticAsync"),
            PaymentSheet.IntentConfiguration.CaptureMethod.automaticAsync
        )
    }

    func test_mapCaptureMethod_invalidValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeSdkImpl.mapCaptureMethod("invalid"),
            PaymentSheet.IntentConfiguration.CaptureMethod.automatic
        )
        XCTAssertEqual(
            StripeSdkImpl.mapCaptureMethod(""),
            PaymentSheet.IntentConfiguration.CaptureMethod.automatic
        )
    }

    func test_mapCaptureMethod_nilValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeSdkImpl.mapCaptureMethod(nil),
            PaymentSheet.IntentConfiguration.CaptureMethod.automatic
        )
    }

    // MARK: - setupFutureUsageFromString Tests

    func test_setupFutureUsageFromString_validValues() {
        XCTAssertEqual(
            StripeSdkImpl.setupFutureUsageFromString(from: "OffSession"),
            PaymentSheet.IntentConfiguration.SetupFutureUsage.offSession
        )
        XCTAssertEqual(
            StripeSdkImpl.setupFutureUsageFromString(from: "OnSession"),
            PaymentSheet.IntentConfiguration.SetupFutureUsage.onSession
        )
        XCTAssertEqual(
            StripeSdkImpl.setupFutureUsageFromString(from: "None"),
            PaymentSheet.IntentConfiguration.SetupFutureUsage.none
        )
    }

    func test_setupFutureUsageFromString_invalidValue_returnsNil() {
        XCTAssertNil(StripeSdkImpl.setupFutureUsageFromString(from: "Unknown"))
        XCTAssertNil(StripeSdkImpl.setupFutureUsageFromString(from: "OneTime"))
        XCTAssertNil(StripeSdkImpl.setupFutureUsageFromString(from: "invalid"))
        XCTAssertNil(StripeSdkImpl.setupFutureUsageFromString(from: ""))
    }

    // MARK: - mapToLinkDisplay Tests

    func test_mapToLinkDisplay_validValues() {
        XCTAssertEqual(
            StripeSdkImpl.mapToLinkDisplay(value: "automatic"),
            PaymentSheet.LinkConfiguration.Display.automatic
        )
        XCTAssertEqual(
            StripeSdkImpl.mapToLinkDisplay(value: "never"),
            PaymentSheet.LinkConfiguration.Display.never
        )
    }

    func test_mapToLinkDisplay_invalidValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeSdkImpl.mapToLinkDisplay(value: "invalid_value"),
            PaymentSheet.LinkConfiguration.Display.automatic
        )
        XCTAssertEqual(
            StripeSdkImpl.mapToLinkDisplay(value: ""),
            PaymentSheet.LinkConfiguration.Display.automatic
        )
    }

    func test_mapToLinkDisplay_nilValue_defaultsToAutomatic() {
        XCTAssertEqual(
            StripeSdkImpl.mapToLinkDisplay(value: nil),
            PaymentSheet.LinkConfiguration.Display.automatic
        )
    }

    // MARK: - mapToTermsDisplay Tests

    func test_mapToTermsDisplay_noTermsDisplay_returnsNil() {
        let params: NSDictionary = [:]
        let result = StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNil(result)
    }

    func test_mapToTermsDisplay_cardNever_returnsSingleEntry() {
        let params: NSDictionary = [
            "termsDisplay": ["card": "never"]
        ]
        let result = StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNotNil(result)
        XCTAssertEqual(result?.count, 1)
        XCTAssertEqual(result?[.card], .never)
    }

    func test_mapToTermsDisplay_cardAutomatic_returnsSingleEntry() {
        let params: NSDictionary = [
            "termsDisplay": ["card": "automatic"]
        ]
        let result = StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNotNil(result)
        XCTAssertEqual(result?.count, 1)
        XCTAssertEqual(result?[.card], .automatic)
    }

    func test_mapToTermsDisplay_invalidValue_returnsNil() {
        let params: NSDictionary = [
            "termsDisplay": ["card": "invalid"]
        ]
        let result = StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNil(result)
    }

    func test_mapToTermsDisplay_invalidPaymentMethodType_returnsNil() {
        let params: NSDictionary = [
            "termsDisplay": ["foobar": "never"]
        ]
        let result = StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNil(result)
    }

    func test_mapToTermsDisplay_emptyMap_returnsNil() {
        let params: NSDictionary = [
            "termsDisplay": [String: String]()
        ]
        let result = StripeSdkImpl.mapToTermsDisplay(params: params)
        XCTAssertNil(result)
    }

    // MARK: - computeCardBrandAcceptance Tests

    func test_computeCardBrandAcceptance_nilParams_returnsAll() {
        let result = StripeSdkImpl.computeCardBrandAcceptance(params: [:])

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

        let result = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAllowed_withBrands() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["visa", "mastercard"],
            ],
        ]

        let result = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAllowed_emptyBrands_returnsAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "allowed",
                "brands": [],
            ],
        ]

        let result = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAllowed_invalidBrands_returnsAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["invalid", "unknown"],
            ],
        ]

        let result = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterAllowed_mixedValidInvalidBrands() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "allowed",
                "brands": ["visa", "invalid", "amex"],
            ],
        ]

        let result = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterDisallowed_withBrands() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "disallowed",
                "brands": ["amex", "discover"],
            ],
        ]

        let result = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_filterDisallowed_emptyBrands_returnsAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "disallowed",
                "brands": [],
            ],
        ]

        let result = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    func test_computeCardBrandAcceptance_invalidFilter_returnsAll() {
        let params: NSDictionary = [
            "cardBrandAcceptance": [
                "filter": "invalid",
                "brands": ["visa"],
            ],
        ]

        let result = StripeSdkImpl.computeCardBrandAcceptance(params: params)
        XCTAssertNotNil(result)
    }

    // MARK: - buildPaymentMethodOptions Tests

    func test_buildPaymentMethodOptions_nilOptions_returnsNil() {
        XCTAssertNil(StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: [:]))
    }

    func test_buildPaymentMethodOptions_validOptions() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [
                "card": "OffSession",
                "us_bank_account": "OnSession",
            ],
        ]

        let result = StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNotNil(result)
    }

    func test_buildPaymentMethodOptions_emptyMap_returnsNil() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [:]
        ]

        let result = StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNil(result)
    }

    func test_buildPaymentMethodOptions_invalidPaymentMethodCodes_returnsNil() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [
                "invalid_code": "OffSession",
                "another_invalid": "OnSession",
            ],
        ]

        let result = StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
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

        let result = StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNotNil(result)
    }

    func test_buildPaymentMethodOptions_invalidSetupFutureUsageValue_skipsEntry() {
        let options: NSDictionary = [
            "setupFutureUsageValues": [
                "card": "InvalidValue",
                "us_bank_account": "OnSession",
            ],
        ]

        let result = StripeSdkImpl.buildPaymentMethodOptions(paymentMethodOptionsParams: options)
        XCTAssertNotNil(result)
    }

    // MARK: - parseCustomPaymentMethods Tests

    func test_parseCustomPaymentMethods_nilConfig_returnsEmptyList() {
        let result = StripeSdkImpl.parseCustomPaymentMethods(from: [:] as NSDictionary)
        XCTAssertTrue(result.isEmpty)
    }

    func test_parseCustomPaymentMethods_emptyMap_returnsEmptyList() {
        let params: NSDictionary = [:]
        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertTrue(result.isEmpty)
    }

    func test_parseCustomPaymentMethods_noCustomPaymentMethodsKey_returnsEmptyList() {
        let params: NSDictionary = [
            "someOtherKey": "value"
        ]
        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertTrue(result.isEmpty)
    }

    func test_parseCustomPaymentMethods_emptyArray_returnsEmptyList() {
        let params: NSDictionary = [
            "customPaymentMethods": []
        ]
        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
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

        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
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

        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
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

        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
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

        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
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

        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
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

        let result = StripeSdkImpl.parseCustomPaymentMethods(from: params)
        XCTAssertEqual(result.count, 2)
        XCTAssertEqual(result[0].id, "cpmt_valid")
        XCTAssertEqual(result[1].id, "cpmt_valid2")
    }

    // MARK: - Custom payment method result routing

    @MainActor
    func test_customPaymentMethodResultCompletesOnlyTheMatchingSurface() {
        let sdk = StripeSdkImpl()
        var surfaceA: PaymentSheetResult?
        var surfaceB: PaymentSheetResult?
        var replaced: PaymentSheetResult?
        var untagged: PaymentSheetResult?

        func deliver(_ result: NSDictionary) -> Any? {
            var resolved: Any?
            sdk.customPaymentMethodResultCallback(
                result: result,
                resolver: { resolved = $0 },
                rejecter: { _, _, _ in
                    XCTFail("customPaymentMethodResultCallback should resolve")
                }
            )
            return resolved
        }

        func errorMessage(_ value: Any?) -> String? {
            ((value as? NSDictionary)?["error"] as? NSDictionary)?["message"] as? String
        }

        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: "surface-a") { replaced = $0 }
        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: "surface-b") { surfaceB = $0 }
        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: "surface-a") { surfaceA = $0 }

        if case .failed(let error) = replaced {
            XCTAssertEqual(error.localizedDescription, "This Payment Sheet is no longer active.")
        } else {
            XCTFail("replacing a surface should resume its previous continuation")
        }
        XCTAssertNil(surfaceA)
        XCTAssertNil(surfaceB)

        let missingSurface = deliver(["status": "completed"])
        XCTAssertEqual(errorMessage(missingSurface), "Internal error: no custom payment method callback")
        XCTAssertNil(surfaceA)
        XCTAssertNil(surfaceB)

        let retired = deliver([
            "status": "failed",
            "error": "This Payment Sheet is no longer active.",
            "confirmSurfaceId": "surface-retired",
        ])
        XCTAssertEqual(errorMessage(retired), "Internal error: no custom payment method callback")
        XCTAssertNil(surfaceA)
        XCTAssertNil(surfaceB)

        XCTAssertTrue(deliver(["status": "completed", "confirmSurfaceId": "surface-a"]) is NSNull)
        if case .completed = surfaceA {
        } else {
            XCTFail("surface-a should complete")
        }
        XCTAssertNil(surfaceB)

        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: nil) { untagged = $0 }
        XCTAssertTrue(deliver(["status": "canceled"]) is NSNull)
        if case .canceled = untagged {
        } else {
            XCTFail("the only untagged continuation should cancel")
        }
        XCTAssertNil(surfaceB)

        var displacedUntagged: PaymentSheetResult?
        var replacedUntagged: PaymentSheetResult?
        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: nil) { displacedUntagged = $0 }
        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: "") { replacedUntagged = $0 }
        if case .failed(let error) = displacedUntagged {
            XCTAssertEqual(error.localizedDescription, "This Payment Sheet is no longer active.")
        } else {
            XCTFail("a second untagged continuation should fail the previous one")
        }
        XCTAssertNil(replacedUntagged)
        XCTAssertNil(surfaceB)

        XCTAssertTrue(deliver(["status": "completed"]) is NSNull)
        if case .completed = replacedUntagged {
        } else {
            XCTFail("the waiting untagged continuation should complete")
        }
        XCTAssertNil(surfaceB)

        var laterUntagged: PaymentSheetResult?
        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: nil) { laterUntagged = $0 }
        XCTAssertTrue(deliver(["status": "canceled"]) is NSNull)
        if case .canceled = laterUntagged {
        } else {
            XCTFail("a later untagged continuation should cancel")
        }
        XCTAssertNil(surfaceB)

        XCTAssertTrue(deliver(["status": "canceled", "confirmSurfaceId": "surface-b"]) is NSNull)
        if case .canceled = surfaceB {
        } else {
            XCTFail("surface-b should still be waiting")
        }
        if case .completed = replacedUntagged {
        } else {
            XCTFail("a tagged result should not resume the untagged continuation")
        }
        if case .canceled = laterUntagged {
        } else {
            XCTFail("a tagged result should not resume the untagged continuation")
        }
    }

    @MainActor
    func test_supersedingPaymentSheetFailsThatSurfacesCustomPaymentContinuation() {
        let sdk = StripeSdkImpl()
        let retired = sdk.commitPaymentSheetSession(generation: 1)
        retired?.confirmSurfaceId = "surface-old"

        var retiredResult: PaymentSheetResult?
        var otherSurface: PaymentSheetResult?
        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: "surface-old") { retiredResult = $0 }
        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: "embedded-1") { otherSurface = $0 }

        let current = sdk.commitPaymentSheetSession(generation: 2)
        current?.confirmSurfaceId = "surface-new"

        if case .failed(let error) = retiredResult {
            XCTAssertEqual(error.localizedDescription, "This Payment Sheet is no longer active.")
        } else {
            XCTFail("superseding the sheet should fail its custom payment continuation")
        }
        XCTAssertNil(otherSurface)

        var currentResult: PaymentSheetResult?
        sdk.registerCustomPaymentMethodContinuation(confirmSurfaceId: "surface-new") { currentResult = $0 }

        var resolved: Any?
        sdk.customPaymentMethodResultCallback(
            result: [
                "status": "failed",
                "error": "This Payment Sheet is no longer active.",
                "confirmSurfaceId": "surface-old",
            ],
            resolver: { resolved = $0 },
            rejecter: { _, _, _ in
                XCTFail("customPaymentMethodResultCallback should resolve")
            }
        )
        let message = ((resolved as? NSDictionary)?["error"] as? NSDictionary)?["message"] as? String
        XCTAssertEqual(message, "Internal error: no custom payment method callback")
        XCTAssertNil(currentResult)
        XCTAssertNil(otherSurface)
    }

    // MARK: - validateModeType Tests

    func test_validateModeType_validValues() {
        XCTAssertNil(StripeSdkImpl.validateModeType(["type": "payment", "amount": 1099, "currencyCode": "usd"]))
        XCTAssertNil(StripeSdkImpl.validateModeType(["type": "setup"]))
    }

    func test_validateModeType_missingOrInvalid_returnsError() {
        XCTAssertNotNil(StripeSdkImpl.validateModeType(["amount": 1099]))
        XCTAssertNotNil(StripeSdkImpl.validateModeType(["type": "unknown"]))
        XCTAssertNotNil(StripeSdkImpl.validateModeType(["type": "payment"]))
        XCTAssertNotNil(StripeSdkImpl.validateModeType(["type": "payment", "amount": 1099]))
    }

    // MARK: - buildIntentConfiguration captureMethod Tests

    func test_buildIntentConfiguration_manualCaptureMethod() {
        let modeParams: NSDictionary = [
            "type": "payment",
            "amount": 1099,
            "currencyCode": "usd",
            "captureMethod": "Manual",
        ]

        let config = StripeSdkImpl.shared.buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: nil,
            onBehalfOf: nil,
            captureMethod: StripeSdkImpl.mapCaptureMethod(modeParams["captureMethod"] as? String),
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

        let config = StripeSdkImpl.shared.buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: nil,
            onBehalfOf: nil,
            captureMethod: StripeSdkImpl.mapCaptureMethod(modeParams["captureMethod"] as? String),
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

        let config = StripeSdkImpl.shared.buildIntentConfiguration(
            modeParams: modeParams,
            paymentMethodTypes: nil,
            onBehalfOf: nil,
            captureMethod: StripeSdkImpl.mapCaptureMethod(modeParams["captureMethod"] as? String),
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
        XCTAssertEqual(StripeSdkImpl.mapCaptureMethod(captureMethodString), .automatic)

        // Reading from top-level (old incorrect behavior) would have yielded "Manual"
        let topLevelCaptureMethod = topLevelIntentConfig["captureMethod"] as? String
        XCTAssertEqual(topLevelCaptureMethod, "Manual")
    }

    // MARK: - computeAllowedCardFundingTypes Tests

    func test_computeAllowedCardFundingTypes_nilParams_returnsNil() {
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: [:])
        XCTAssertNil(result)
    }

    func test_computeAllowedCardFundingTypes_noCardFundingFiltering_returnsNil() {
        let params: NSDictionary = [
            "someOtherKey": "value"
        ]
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNil(result)
    }

    func test_computeAllowedCardFundingTypes_debitOnly() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": ["debit"]
            ],
        ]
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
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
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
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
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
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
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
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
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNil(result)
    }

    func test_computeAllowedCardFundingTypes_invalidTypes_ignored() {
        let params: NSDictionary = [
            "cardFundingFiltering": [
                "allowedCardFundingTypes": ["invalid", "debit", "not_a_type"]
            ],
        ]
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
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
        let result = StripeSdkImpl.computeAllowedCardFundingTypes(params: params)
        XCTAssertNil(result)
    }

    // MARK: - buildIntentConfiguration allowed/excluded payment method types

    func test_buildIntentConfiguration_allowedAndExcludedPaymentMethodTypes() {
        let modeParams: NSDictionary = ["type": "payment", "amount": 1099, "currencyCode": "usd"]

        let config = StripeSdkImpl.shared.buildIntentConfiguration(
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

        let config = StripeSdkImpl.shared.buildIntentConfiguration(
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
}

class PaymentSheetCallClientTests: XCTestCase {
    private let processKey = "pk_test_sheet_process"
    private let callArgs: NSDictionary = ["publishableKey": "pk_test_sheet_call", "stripeAccountId": "acct_sheet_call"]
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
        RecordingAPI.stub(STPAPIClient.shared, host: "shared.test")
        RecordingAPI.stub(CallAPIClients.client(for: callArgs), host: "call.test")
        RecordingAPI.stub(CallAPIClients.client(for: processArgs), host: "process.test")
    }

    private var processArgs: NSDictionary { ["publishableKey": processKey] }

    override func tearDown() {
        saved.restore()
        RecordingAPI.reset()
        super.tearDown()
    }

    private func sheetAPIClient(_ client: NSDictionary?) -> STPAPIClient? {
        let sdk = StripeSdkImpl()
        sdk.initPaymentSheet(
            params: ["paymentIntentClientSecret": "pi_sheet_secret_call", "merchantDisplayName": "Call client"],
            client: client,
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        return sdk.paymentSheet?.configuration.apiClient
    }

    func test_initPaymentSheet_keepsTheSharedClientOnlyWhenNoClientIsPassed() {
        XCTAssertTrue(sheetAPIClient(nil) === STPAPIClient.shared)
        let equal = sheetAPIClient(processArgs)
        XCTAssertTrue(equal === CallAPIClients.client(for: processArgs))
        XCTAssertFalse(equal === STPAPIClient.shared)
    }

    func test_initPaymentSheet_setsTheCallClientWhenItDiffers() {
        let apiClient = sheetAPIClient(callArgs)
        XCTAssertTrue(apiClient === CallAPIClients.client(for: callArgs))
        XCTAssertEqual(apiClient?.publishableKey, "pk_test_sheet_call")
        XCTAssertEqual(apiClient?.stripeAccount, "acct_sheet_call")
    }

    private func flowControllerRequestHosts(_ client: NSDictionary?) -> Set<String> {
        let sdk = StripeSdkImpl()
        let requests = RecordingAPI.requests { done in
            sdk.initPaymentSheet(
                params: [
                    "paymentIntentClientSecret": "pi_sheet_secret_call",
                    "merchantDisplayName": "Call client",
                    "customFlow": true,
                ],
                client: client,
                resolver: { _ in done() },
                rejecter: { _, _, _ in done() }
            )
        }
        return Set(requests.map(\.host))
    }

    func test_initPaymentSheet_customFlow_loadsOnTheClientItPasses() {
        XCTAssertEqual(flowControllerRequestHosts(callArgs), ["call.test"])
        XCTAssertEqual(flowControllerRequestHosts(processArgs), ["process.test"])
        XCTAssertEqual(flowControllerRequestHosts(nil), ["shared.test"])
    }

    private func checkoutRequestHosts(_ client: NSDictionary?) -> Set<String> {
        let sdk = StripeSdkImpl()
        let controllerId = UUID().uuidString
        let requests = RecordingAPI.requests { done in
            sdk.createCheckout(
                params: ["clientSecret": "cs_test_sheet_call", "returnURL": "https://call-client.example/checkout"],
                controllerId: controllerId,
                client: client,
                resolver: { _ in done() },
                rejecter: { _, _, _ in done() }
            )
        }
        sdk.destroyCheckout(controllerId: controllerId, resolver: { _ in }, rejecter: { _, _, _ in })
        return Set(requests.map(\.host))
    }

    func test_createCheckout_loadsOnTheClientItPasses() {
        XCTAssertEqual(checkoutRequestHosts(callArgs), ["call.test"])
        XCTAssertEqual(checkoutRequestHosts(processArgs), ["process.test"])
        XCTAssertEqual(checkoutRequestHosts(nil), ["shared.test"])
    }

    private func embeddedRequestHosts(_ client: NSDictionary?) -> Set<String> {
        let sdk = StripeSdkImpl()
        let requests = RecordingAPI.requests { done in
            sdk.createEmbeddedPaymentElement(
                intentConfig: ["mode": ["type": "payment", "amount": 1000, "currencyCode": "USD"], "confirmHandler": true],
                configuration: ["merchantDisplayName": "Call client"],
                client: client,
                resolve: { _ in done() },
                reject: { _, _, _ in done() }
            )
        }
        return Set(requests.map(\.host))
    }

    func test_createEmbeddedPaymentElement_loadsOnTheClientItPasses() {
        XCTAssertEqual(embeddedRequestHosts(callArgs), ["call.test"])
        XCTAssertEqual(embeddedRequestHosts(processArgs), ["process.test"])
        XCTAssertEqual(embeddedRequestHosts(nil), ["shared.test"])
    }

    @MainActor
    func test_customPaymentConfirmPayloadRecordsSurfaceAndResult() async {
        let sdk = StripeSdkImpl()
        let emitter = CustomPaymentPayloadEmitter()
        sdk.emitter = emitter
        let method = PaymentSheet.CustomPaymentMethodConfiguration.CustomPaymentMethod(id: "cpmt_payload", subtitle: "Sub")
        let billing = STPPaymentMethodBillingDetails()

        func confirm(surface: String?, delivery: NSDictionary) async -> PaymentSheetResult {
            emitter.payloads.removeAll()
            let handler = StripeSdkImpl.createCustomPaymentMethodConfirmHandler(sdkImpl: sdk, confirmSurfaceId: surface)
            let pending = Task { @MainActor in
                await handler(method, billing)
            }
            while emitter.payloads.isEmpty {
                await Task.yield()
            }
            let payload = emitter.payloads[0]
            let customId = (payload["customPaymentMethod"] as? [String: Any])?["id"] as? String
                ?? (payload["customPaymentMethod"] as? NSDictionary)?["id"] as? String
            XCTAssertEqual(customId, "cpmt_payload")
            if let surface, !surface.isEmpty {
                XCTAssertEqual(payload["confirmSurfaceId"] as? String, surface)
            } else {
                XCTAssertNil(payload["confirmSurfaceId"])
            }
            sdk.customPaymentMethodResultCallback(
                result: delivery,
                resolver: { value in
                    XCTAssertTrue(value is NSNull)
                },
                rejecter: { _, _, _ in
                    XCTFail("custom payment delivery should resolve")
                }
            )
            return await pending.value
        }

        let failed = await confirm(
            surface: "surface-a",
            delivery: ["status": "failed", "error": "card declined", "confirmSurfaceId": "surface-a"]
        )
        if case .failed(let error) = failed {
            XCTAssertEqual(error.localizedDescription, "card declined")
        } else {
            XCTFail("failed status should fail the custom payment")
        }

        let unknown = await confirm(surface: nil, delivery: ["status": "unexpected"])
        if case .failed(let error) = unknown {
            XCTAssertEqual(error.localizedDescription, "Unknown custom payment method result status")
        } else {
            XCTFail("an unknown status should fail the custom payment")
        }

        let emptySurface = await confirm(surface: "", delivery: ["status": "failed", "confirmSurfaceId": ""])
        if case .failed(let error) = emptySurface {
            XCTAssertEqual(error.localizedDescription, "An unknown error occurred.")
        } else {
            XCTFail("failed status without a message should use the fallback")
        }
    }
}

final class ApplePayOrderTrackingTests: XCTestCase {
    private var savedMerchant: String?

    override func setUp() {
        super.setUp()
        savedMerchant = StripeClientHolder.merchantIdentifier
        StripeClientHolder.setMerchantIdentifier("merchant.com.order-tracking")
    }

    override func tearDown() {
        StripeClientHolder.setMerchantIdentifier(savedMerchant)
        super.tearDown()
    }

    private func applePayParams(setOrderTracking: Bool = true) -> NSMutableDictionary {
        let params: NSMutableDictionary = [
            "merchantCountryCode": "US",
            "request": ["type": "PaymentRequest"],
        ]
        if setOrderTracking {
            params["setOrderTracking"] = true
        }
        return params
    }

    func test_presenceMarkerControlsTheAuthorizationHandler() {
        let sdk = StripeSdkImpl()
        XCTAssertNotNil(
            sdk.buildCustomerHandlersForPaymentSheet(applePayParams: applePayParams(), confirmSurfaceId: "payment-sheet-1")?
                .authorizationResultHandler
        )
        let unmarked = sdk.buildCustomerHandlersForPaymentSheet(
            applePayParams: applePayParams(setOrderTracking: false),
            confirmSurfaceId: "payment-sheet-1"
        )
        XCTAssertNotNil(unmarked)
        XCTAssertNil(unmarked?.authorizationResultHandler)
        let withoutRequest = applePayParams()
        withoutRequest.removeObject(forKey: "request")
        XCTAssertNil(sdk.buildCustomerHandlersForPaymentSheet(applePayParams: withoutRequest, confirmSurfaceId: "payment-sheet-1"))
    }

    @MainActor
    private func waitForOrderTrackingEvent(_ sdk: StripeSdkImpl, _ emitter: OrderTrackingEmitter) async {
        let deadline = Date().addingTimeInterval(5)
        while emitter.eventCount == 0 || sdk.orderTrackingHandler == nil {
            if Date() > deadline {
                XCTFail("authorization handler did not emit onOrderTrackingCallback")
                return
            }
            await Task.yield()
        }
    }

    @MainActor
    private func authorize(
        _ handler: @escaping PaymentSheet.ApplePayConfiguration.Handlers.AuthorizationResultHandler,
        sdk: StripeSdkImpl,
        emitter: OrderTrackingEmitter,
        webServiceUrl: String
    ) async -> PKPaymentAuthorizationResult {
        let pending = Task {
            await handler(PKPaymentAuthorizationResult(status: .success, errors: nil))
        }
        await waitForOrderTrackingEvent(sdk, emitter)
        sdk.configureOrderTracking(
            orderTypeIdentifier: "com.example.order",
            orderIdentifier: "order_1",
            webServiceUrl: webServiceUrl,
            authenticationToken: "token_1",
            resolver: { _ in },
            rejecter: { _, _, _ in }
        )
        return await pending.value
    }

    @MainActor
    func test_authorizationHandlerEmitsTheSurfaceAndResumesWithOrderDetails() async throws {
        let sdk = StripeSdkImpl()
        let emitter = OrderTrackingEmitter()
        sdk.emitter = emitter
        let handler = try XCTUnwrap(
            sdk.buildCustomerHandlersForPaymentSheet(applePayParams: applePayParams(), confirmSurfaceId: "payment-sheet-1")?
                .authorizationResultHandler
        )

        let result = await authorize(handler, sdk: sdk, emitter: emitter, webServiceUrl: "https://example.com/orders")

        XCTAssertEqual(emitter.payloads.count, 1)
        XCTAssertEqual(emitter.payloads.first as NSDictionary?, ["confirmSurfaceId": "payment-sheet-1"])
        XCTAssertEqual(emitter.bareCount, 0)
        if #available(iOS 16.0, *) {
            XCTAssertEqual(result.orderDetails?.orderIdentifier, "order_1")
        }
        XCTAssertNil(sdk.orderTrackingHandler)
    }

    @MainActor
    func test_emptyWebServiceUrlResumesWithoutOrderDetails() async throws {
        let sdk = StripeSdkImpl()
        let emitter = OrderTrackingEmitter()
        sdk.emitter = emitter
        let handler = try XCTUnwrap(
            sdk.buildCustomerHandlersForPaymentSheet(applePayParams: applePayParams(), confirmSurfaceId: "payment-sheet-1")?
                .authorizationResultHandler
        )

        let result = await authorize(handler, sdk: sdk, emitter: emitter, webServiceUrl: "")

        if #available(iOS 16.0, *) {
            XCTAssertNil(result.orderDetails)
        }
        XCTAssertNil(sdk.orderTrackingHandler)
    }

    @MainActor
    func test_missingSurfaceUsesTheBareEvent() async throws {
        let sdk = StripeSdkImpl()
        let emitter = OrderTrackingEmitter()
        sdk.emitter = emitter
        let handler = try XCTUnwrap(
            sdk.buildCustomerHandlersForPaymentSheet(applePayParams: applePayParams(), confirmSurfaceId: nil)?
                .authorizationResultHandler
        )

        _ = await authorize(handler, sdk: sdk, emitter: emitter, webServiceUrl: "")

        XCTAssertEqual(emitter.bareCount, 1)
        XCTAssertTrue(emitter.payloads.isEmpty)
    }

    @MainActor
    func test_paymentSheetConfigurationPassesItsSurfaceToTheHandler() async throws {
        let sdk = StripeSdkImpl()
        let emitter = OrderTrackingEmitter()
        sdk.emitter = emitter
        let built = sdk.buildPaymentSheetConfiguration(params: [
            "merchantDisplayName": "Order tracking",
            "confirmSurfaceId": "payment-sheet-7",
            "applePay": applePayParams(),
        ])
        XCTAssertNil(built.error)
        let handler = try XCTUnwrap(built.configuration?.applePay?.customHandlers?.authorizationResultHandler)

        _ = await authorize(handler, sdk: sdk, emitter: emitter, webServiceUrl: "")

        XCTAssertEqual(emitter.payloads.first as NSDictionary?, ["confirmSurfaceId": "payment-sheet-7"])
    }

    @MainActor
    func test_embeddedConfigurationPassesItsSurfaceToTheHandler() async throws {
        let sdk = StripeSdkImpl()
        let emitter = OrderTrackingEmitter()
        sdk.emitter = emitter
        let built = sdk.buildEmbeddedPaymentElementConfiguration(params: [
            "merchantDisplayName": "Order tracking",
            "confirmSurfaceId": "embedded-3",
            "applePay": applePayParams(),
        ])
        XCTAssertNil(built.error)
        let handler = try XCTUnwrap(built.configuration?.applePay?.customHandlers?.authorizationResultHandler)

        _ = await authorize(handler, sdk: sdk, emitter: emitter, webServiceUrl: "")

        XCTAssertEqual(emitter.payloads.first as NSDictionary?, ["confirmSurfaceId": "embedded-3"])
    }
}

private final class OrderTrackingEmitter: NSObject, StripeSdkEmitter {
    private let lock = NSLock()
    private var recordedPayloads: [[String: Any]] = []
    private var recordedBareCount = 0

    var payloads: [[String: Any]] { lock.withLock { recordedPayloads } }
    var bareCount: Int { lock.withLock { recordedBareCount } }
    var eventCount: Int { lock.withLock { recordedPayloads.count + recordedBareCount } }

    func emitOnOrderTrackingCallback() { lock.withLock { recordedBareCount += 1 } }
    func emitOnOrderTrackingCallbackPayload(_ payload: [String: Any]) { lock.withLock { recordedPayloads.append(payload) } }
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnPlatformPayConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchPaymentMethodsCallback() {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback() {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback() {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret() {}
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

private final class CustomPaymentPayloadEmitter: NSObject, StripeSdkEmitter {
    var payloads: [[String: Any]] = []

    func emitOnCustomPaymentMethodConfirmHandlerCallback(_ value: [String: Any]) { payloads.append(value) }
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
    func emitOnCustomerSessionProviderSetupIntentClientSecret() {}
    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementWillPresent() {}
    func emitEmbeddedPaymentElementDidUpdatePaymentOption(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementFormSheetConfirmComplete(_ value: [String: Any]) {}
    func emitEmbeddedPaymentElementRowSelectionImmediateAction() {}
    func emitEmbeddedPaymentElementLoadingFailed(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementDidUpdateHeight(_ value: [String: Any]) {}
    func emitPaymentMethodMessagingElementConfigureResult(_ value: [String: Any]) {}
    func emitCheckoutControllerDidUpdate(_ value: [String: Any]) {}
    func emitCheckoutControllerDidSelectPaymentOption(_ value: [String: Any]) {}
    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any]) {}
}
