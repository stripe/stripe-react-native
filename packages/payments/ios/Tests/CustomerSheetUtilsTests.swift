//
//  CustomerSheetUtilsTests.swift
//  stripe-react-native-Unit-Tests
//

import React
@testable import stripe_react_native
@testable @_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

class CustomerSheetUtilsTests: XCTestCase {

    // MARK: - getModalPresentationStyle Tests

    func test_getModalPresentationStyle_allValues() {
        // Valid values
        XCTAssertEqual(CustomerSheetUtils.getModalPresentationStyle("fullscreen"), .fullScreen)
        XCTAssertEqual(CustomerSheetUtils.getModalPresentationStyle("pageSheet"), .pageSheet)
        XCTAssertEqual(CustomerSheetUtils.getModalPresentationStyle("formSheet"), .formSheet)
        XCTAssertEqual(CustomerSheetUtils.getModalPresentationStyle("automatic"), .automatic)
        XCTAssertEqual(CustomerSheetUtils.getModalPresentationStyle("overFullScreen"), .overFullScreen)
        XCTAssertEqual(CustomerSheetUtils.getModalPresentationStyle("popover"), .popover)
        // Invalid/nil values default to popover
        XCTAssertEqual(CustomerSheetUtils.getModalPresentationStyle("invalid"), .popover)
        XCTAssertEqual(CustomerSheetUtils.getModalPresentationStyle(nil), .popover)
    }

    // MARK: - getModalTransitionStyle Tests

    func test_getModalTransitionStyle_allValues() {
        // Valid values
        XCTAssertEqual(CustomerSheetUtils.getModalTransitionStyle("flip"), .flipHorizontal)
        XCTAssertEqual(CustomerSheetUtils.getModalTransitionStyle("curl"), .partialCurl)
        XCTAssertEqual(CustomerSheetUtils.getModalTransitionStyle("dissolve"), .crossDissolve)
        XCTAssertEqual(CustomerSheetUtils.getModalTransitionStyle("slide"), .coverVertical)
        // Invalid/nil values default to coverVertical
        XCTAssertEqual(CustomerSheetUtils.getModalTransitionStyle("invalid"), .coverVertical)
        XCTAssertEqual(CustomerSheetUtils.getModalTransitionStyle(nil), .coverVertical)
    }

    // MARK: - buildPaymentOptionResult Tests

    func test_buildPaymentOptionResult_minimalData() {
        let result = CustomerSheetUtils.buildPaymentOptionResult(
            label: "Test Label",
            imageData: nil,
            paymentMethod: nil
        )

        XCTAssertNotNil(result["paymentOption"])
        let paymentOption = result["paymentOption"] as? NSDictionary
        XCTAssertEqual(paymentOption?["label"] as? String, "Test Label")
        XCTAssertNil(paymentOption?["image"])
        XCTAssertNil(result["paymentMethod"])
    }

    func test_buildPaymentOptionResult_fullData() {
        let imageData = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

        // Create a mock payment method
        let card = STPPaymentMethodCard.decodedObject(fromAPIResponse: [
            "brand": "visa",
            "last4": "4242",
            "exp_month": 12,
            "exp_year": 2025,
        ])

        let paymentMethod = STPPaymentMethod.decodedObject(fromAPIResponse: [
            "id": "pm_test123",
            "type": "card",
            "card": card?.allResponseFields ?? [:],
            "created": 1234567890,
            "livemode": false,
        ])

        let result = CustomerSheetUtils.buildPaymentOptionResult(
            label: "Visa •••• 4242",
            imageData: imageData,
            paymentMethod: paymentMethod
        )

        XCTAssertNotNil(result["paymentOption"])
        let paymentOption = result["paymentOption"] as? NSDictionary
        XCTAssertEqual(paymentOption?["label"] as? String, "Visa •••• 4242")
        XCTAssertEqual(paymentOption?["image"] as? String, imageData)
        XCTAssertNotNil(result["paymentMethod"])
    }

    // MARK: - buildCustomerSheetConfiguration Tests

    func test_buildCustomerSheetConfiguration_minimalParams() {
        let config = CustomerSheetUtils.buildCustomerSheetConfiguration(
            appearance: PaymentSheet.Appearance(),
            style: .automatic,
            removeSavedPaymentMethodMessage: nil,
            returnURL: nil,
            headerTextForSelectionScreen: nil,
            applePayEnabled: nil,
            merchantDisplayName: nil,
            billingDetailsCollectionConfiguration: nil,
            defaultBillingDetails: nil,
            preferredNetworks: nil,
            allowsRemovalOfLastSavedPaymentMethod: nil,
            opensCardScannerAutomatically: nil,
            cardBrandAcceptance: .all
        )

        XCTAssertEqual(config.style, .automatic)
        XCTAssertNil(config.removeSavedPaymentMethodMessage)
        XCTAssertNil(config.returnURL)
        XCTAssertNil(config.headerTextForSelectionScreen)
        XCTAssertFalse(config.applePayEnabled)
    }

    func test_buildCustomerSheetConfiguration_fullParams() {
        let billingConfig: NSDictionary = [
            "name": "always",
            "phone": "never",
            "email": "automatic",
            "address": "full",
            "attachDefaultsToPaymentMethod": true,
        ]

        let defaultBilling: NSDictionary = [
            "name": "John Doe",
            "email": "john@example.com",
            "phone": "+1234567890",
            "address": [
                "city": "San Francisco",
                "country": "US",
                "line1": "123 Main St",
                "line2": "Apt 4",
                "postalCode": "94102",
                "state": "CA",
            ],
        ]

        // Card brand integers: 0=JCB, 1=amex, 2=cartesBancaires, 3=dinersClub, 4=discover, 5=mastercard, 6=unionPay, 7=visa, 8=unknown
        let preferredNetworks = [7, 5] // visa, mastercard

        let config = CustomerSheetUtils.buildCustomerSheetConfiguration(
            appearance: PaymentSheet.Appearance(),
            style: .alwaysDark,
            removeSavedPaymentMethodMessage: "Remove this card?",
            returnURL: "myapp://stripe-redirect",
            headerTextForSelectionScreen: "Select a payment method",
            applePayEnabled: true,
            merchantDisplayName: "Test Merchant",
            billingDetailsCollectionConfiguration: billingConfig,
            defaultBillingDetails: defaultBilling,
            preferredNetworks: preferredNetworks,
            allowsRemovalOfLastSavedPaymentMethod: false,
            opensCardScannerAutomatically: true,
            cardBrandAcceptance: .all
        )

        // Basic config
        XCTAssertEqual(config.style, .alwaysDark)
        XCTAssertEqual(config.removeSavedPaymentMethodMessage, "Remove this card?")
        XCTAssertEqual(config.returnURL, "myapp://stripe-redirect")
        XCTAssertEqual(config.headerTextForSelectionScreen, "Select a payment method")
        XCTAssertTrue(config.applePayEnabled)
        XCTAssertEqual(config.merchantDisplayName, "Test Merchant")
        XCTAssertFalse(config.allowsRemovalOfLastSavedPaymentMethod)

        // Billing details collection config
        XCTAssertEqual(config.billingDetailsCollectionConfiguration.name, .always)
        XCTAssertEqual(config.billingDetailsCollectionConfiguration.phone, .never)
        XCTAssertEqual(config.billingDetailsCollectionConfiguration.email, .automatic)
        XCTAssertEqual(config.billingDetailsCollectionConfiguration.address, .full)
        XCTAssertTrue(config.billingDetailsCollectionConfiguration.attachDefaultsToPaymentMethod)

        // Default billing details
        XCTAssertEqual(config.defaultBillingDetails.name, "John Doe")
        XCTAssertEqual(config.defaultBillingDetails.email, "john@example.com")
        XCTAssertEqual(config.defaultBillingDetails.phone, "+1234567890")
        XCTAssertEqual(config.defaultBillingDetails.address.city, "San Francisco")
        XCTAssertEqual(config.defaultBillingDetails.address.country, "US")
        XCTAssertEqual(config.defaultBillingDetails.address.line1, "123 Main St")
        XCTAssertEqual(config.defaultBillingDetails.address.line2, "Apt 4")
        XCTAssertEqual(config.defaultBillingDetails.address.postalCode, "94102")
        XCTAssertEqual(config.defaultBillingDetails.address.state, "CA")

        // Preferred networks
        XCTAssertEqual(config.preferredNetworks?.count, 2)
        XCTAssertEqual(config.preferredNetworks?[0], .visa)
        XCTAssertEqual(config.preferredNetworks?[1], .mastercard)
    }

    func test_buildCustomerSheetConfiguration_partialBillingDetails() {
        let defaultBilling: NSDictionary = [
            "name": "Jane Doe"
            // No email, phone, or address
        ]

        let config = CustomerSheetUtils.buildCustomerSheetConfiguration(
            appearance: PaymentSheet.Appearance(),
            style: .automatic,
            removeSavedPaymentMethodMessage: nil,
            returnURL: nil,
            headerTextForSelectionScreen: nil,
            applePayEnabled: nil,
            merchantDisplayName: nil,
            billingDetailsCollectionConfiguration: nil,
            defaultBillingDetails: defaultBilling,
            preferredNetworks: nil,
            allowsRemovalOfLastSavedPaymentMethod: nil,
            opensCardScannerAutomatically: nil,
            cardBrandAcceptance: .all
        )

        XCTAssertEqual(config.defaultBillingDetails.name, "Jane Doe")
        XCTAssertNil(config.defaultBillingDetails.email)
        XCTAssertNil(config.defaultBillingDetails.phone)
    }
}

@MainActor
class CustomerSheetCallClientTests: XCTestCase {
    private let processKey = "pk_test_customer_process"
    private let callArgs: NSDictionary = ["publishableKey": "pk_test_customer_call", "stripeAccountId": "acct_customer_call"]
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
    }

    override func tearDown() {
        saved.restore()
        super.tearDown()
    }

    private func initSheet(_ params: NSDictionary, overrides: NSDictionary = [:], client: NSDictionary?) -> StripeSdkImpl {
        let sdk = StripeSdkImpl()
        var result: Any?
        sdk.initCustomerSheet(
            params: params,
            customerAdapterOverrides: overrides,
            client: client,
            resolver: { result = $0 },
            rejecter: { _, _, _ in }
        )
        XCTAssertEqual((result as? NSArray)?.count, 0, "initCustomerSheet resolved \(String(describing: result))")
        return sdk
    }

    private let legacyParams: NSDictionary = ["customerEphemeralKeySecret": "ek_test_customer", "customerId": "cus_customer"]

    func test_legacyPath_setsTheCallClientOnTheConfigurationAndAdapter() {
        let callClient = CallAPIClients.client(for: callArgs)
        let withSetupIntent = legacyParams.mutableCopy() as! NSMutableDictionary
        withSetupIntent["setupIntentClientSecret"] = "seti_customer_secret_abc"

        for params in [legacyParams, withSetupIntent] {
            let sdk = initSheet(params, client: callArgs)
            XCTAssertTrue(sdk.customerSheetConfiguration.apiClient === callClient)
            XCTAssertTrue(sdk.customerAdapter?.apiClient === callClient)
        }
    }

    func test_overrideAdapter_carriesTheCallClient() {
        let sdk = initSheet(legacyParams, overrides: ["fetchPaymentMethods": true], client: callArgs)
        XCTAssertTrue(sdk.customerAdapter is ReactNativeCustomerAdapter)
        XCTAssertTrue(sdk.customerAdapter?.apiClient === CallAPIClients.client(for: callArgs))
    }

    func test_customerSessionPath_setsTheCallClientOnTheConfiguration() {
        let sdk = initSheet(["intentConfiguration": ["paymentMethodTypes": ["card"]]], client: callArgs)
        XCTAssertTrue(sdk.customerSheetConfiguration.apiClient === CallAPIClients.client(for: callArgs))
    }

    func test_absentClient_keepsTheSharedClient() {
        let legacy = initSheet(legacyParams, overrides: ["fetchPaymentMethods": true], client: nil)
        XCTAssertTrue(legacy.customerSheetConfiguration.apiClient === STPAPIClient.shared)
        XCTAssertTrue(legacy.customerAdapter?.apiClient === STPAPIClient.shared)
        let session = initSheet(["intentConfiguration": [:]], client: nil)
        XCTAssertTrue(session.customerSheetConfiguration.apiClient === STPAPIClient.shared)
    }

    func test_equalClient_runsOnItsOwnClient() {
        let client = ["publishableKey": processKey] as NSDictionary
        let own = CallAPIClients.client(for: client)
        XCTAssertFalse(own === STPAPIClient.shared)
        let legacy = initSheet(legacyParams, overrides: ["fetchPaymentMethods": true], client: client)
        XCTAssertTrue(legacy.customerSheetConfiguration.apiClient === own)
        XCTAssertTrue(legacy.customerAdapter?.apiClient === own)
        let session = initSheet(["intentConfiguration": [:]], client: client)
        XCTAssertTrue(session.customerSheetConfiguration.apiClient === own)
    }

    func test_adapterCallbacks_resumeTheWaitingAdapter() {
        let sdk = StripeSdkImpl()
        var selected = 0
        var fetched: [CustomerPaymentOption?] = []
        var attachSecret: String?
        var providerSecret: String?
        sdk.setSelectedPaymentOptionCallback = { selected += 1 }
        sdk.fetchSelectedPaymentOptionCallback = { fetched.append($0) }
        sdk.setupIntentClientSecretForCustomerAttachCallback = { attachSecret = $0 }
        sdk.clientSecretProviderSetupIntentClientSecretCallback = { providerSecret = $0 }

        var results: [Any?] = []
        let resolve: RCTPromiseResolveBlock = { results.append($0) }
        let reject: RCTPromiseRejectBlock = { _, _, _ in }
        sdk.customerAdapterSetSelectedPaymentOptionCallback(resolver: resolve, rejecter: reject)
        sdk.customerAdapterFetchSelectedPaymentOptionCallback(
            paymentOption: "pm_customer",
            resolver: resolve,
            rejecter: reject
        )
        sdk.fetchSelectedPaymentOptionCallback = { fetched.append($0) }
        sdk.customerAdapterFetchSelectedPaymentOptionCallback(
            paymentOption: nil,
            resolver: resolve,
            rejecter: reject
        )
        sdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
            clientSecret: "seti_customer_secret",
            resolver: resolve,
            rejecter: reject
        )
        sdk.clientSecretProviderSetupIntentClientSecretCallback(
            setupIntentClientSecret: "seti_provider_secret",
            resolver: resolve,
            rejecter: reject
        )

        XCTAssertEqual(selected, 1)
        XCTAssertEqual(fetched.count, 2)
        XCTAssertEqual(fetched[0]?.value, "pm_customer")
        XCTAssertNil(fetched[1])
        XCTAssertEqual(attachSecret, "seti_customer_secret")
        XCTAssertEqual(providerSecret, "seti_provider_secret")
        XCTAssertEqual(results.compactMap { $0 as? NSArray }.count, 5)
    }

    func test_adapterSuccessClearsTheFailureSlot() {
        let sdk = StripeSdkImpl()
        var successes = 0
        var failures = 0
        sdk.attachPaymentMethodCallback = { successes += 1 }
        sdk.attachPaymentMethodFailure = { _ in failures += 1 }
        sdk.detachPaymentMethodCallback = { successes += 1 }
        sdk.detachPaymentMethodFailure = { _ in failures += 1 }
        sdk.setSelectedPaymentOptionCallback = { successes += 1 }
        sdk.setSelectedPaymentOptionFailure = { _ in failures += 1 }
        var selected: CustomerPaymentOption?
        sdk.fetchSelectedPaymentOptionCallback = { selected = $0 }
        sdk.fetchSelectedPaymentOptionFailure = { _ in failures += 1 }
        var attachSecret: String?
        sdk.setupIntentClientSecretForCustomerAttachCallback = { attachSecret = $0 }
        sdk.setupIntentClientSecretForCustomerAttachFailure = { _ in failures += 1 }
        var providerSecret: String?
        sdk.clientSecretProviderSetupIntentClientSecretCallback = { providerSecret = $0 }
        sdk.clientSecretProviderSetupIntentClientSecretFailure = { _ in failures += 1 }

        let resolve: RCTPromiseResolveBlock = { value in
            XCTAssertTrue(value is NSArray)
        }
        let reject: RCTPromiseRejectBlock = { _, _, _ in XCTFail("adapter callback should resolve") }
        sdk.customerAdapterAttachPaymentMethodCallback(unusedPaymentMethod: [:], resolver: resolve, rejecter: reject)
        sdk.customerAdapterDetachPaymentMethodCallback(unusedPaymentMethod: [:], resolver: resolve, rejecter: reject)
        sdk.customerAdapterSetSelectedPaymentOptionCallback(resolver: resolve, rejecter: reject)
        sdk.customerAdapterFetchSelectedPaymentOptionCallback(paymentOption: "pm_saved", resolver: resolve, rejecter: reject)
        sdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback(clientSecret: "seti_attach_secret", resolver: resolve, rejecter: reject)
        sdk.clientSecretProviderSetupIntentClientSecretCallback(setupIntentClientSecret: "seti_provider_secret", resolver: resolve, rejecter: reject)

        XCTAssertEqual(successes, 3)
        XCTAssertEqual(failures, 0)
        XCTAssertEqual(selected?.value, "pm_saved")
        XCTAssertEqual(attachSecret, "seti_attach_secret")
        XCTAssertEqual(providerSecret, "seti_provider_secret")
        XCTAssertNil(sdk.attachPaymentMethodFailure)
        XCTAssertNil(sdk.detachPaymentMethodFailure)
        XCTAssertNil(sdk.setSelectedPaymentOptionFailure)
        XCTAssertNil(sdk.fetchSelectedPaymentOptionFailure)
        XCTAssertNil(sdk.setupIntentClientSecretForCustomerAttachFailure)
        XCTAssertNil(sdk.clientSecretProviderSetupIntentClientSecretFailure)

        for name in [
            "attachPaymentMethod",
            "detachPaymentMethod",
            "setSelectedPaymentOption",
            "fetchSelectedPaymentOption",
            "setupIntentClientSecretForCustomerAttach",
            "setupIntentClientSecret",
        ] {
            var resolved: NSDictionary?
            sdk.customerAdapterCallbackFailed(
                callback: name,
                message: "late",
                resolver: { resolved = $0 as? NSDictionary },
                rejecter: reject
            )
            XCTAssertEqual(
                (resolved?["error"] as? NSDictionary)?["message"] as? String,
                "Internal error: customer adapter callback is no longer active",
                name
            )
        }
        XCTAssertEqual(failures, 0)
    }

    func test_adapterFailureResumesEachNamedSlot() {
        let names = [
            "attachPaymentMethod",
            "detachPaymentMethod",
            "setSelectedPaymentOption",
            "fetchSelectedPaymentOption",
            "setupIntentClientSecretForCustomerAttach",
            "setupIntentClientSecret",
        ]
        for name in names {
            let sdk = StripeSdkImpl()
            var resumed: String?
            switch name {
            case "attachPaymentMethod":
                sdk.attachPaymentMethodCallback = { XCTFail("success should stay pending") }
                sdk.attachPaymentMethodFailure = { resumed = $0.localizedDescription }
                sdk.detachPaymentMethodFailure = { _ in XCTFail("detach should stay pending") }
            case "detachPaymentMethod":
                sdk.detachPaymentMethodFailure = { resumed = $0.localizedDescription }
                sdk.attachPaymentMethodFailure = { _ in XCTFail("attach should stay pending") }
            case "setSelectedPaymentOption":
                sdk.setSelectedPaymentOptionFailure = { resumed = $0.localizedDescription }
                sdk.attachPaymentMethodFailure = { _ in XCTFail("attach should stay pending") }
            case "fetchSelectedPaymentOption":
                sdk.fetchSelectedPaymentOptionFailure = { resumed = $0.localizedDescription }
                sdk.attachPaymentMethodFailure = { _ in XCTFail("attach should stay pending") }
            case "setupIntentClientSecretForCustomerAttach":
                sdk.setupIntentClientSecretForCustomerAttachFailure = { resumed = $0.localizedDescription }
                sdk.attachPaymentMethodFailure = { _ in XCTFail("attach should stay pending") }
            default:
                sdk.clientSecretProviderSetupIntentClientSecretFailure = { resumed = $0.localizedDescription }
                sdk.attachPaymentMethodFailure = { _ in XCTFail("attach should stay pending") }
            }
            var resolved: Any?
            sdk.customerAdapterCallbackFailed(
                callback: name,
                message: "\(name) failed",
                resolver: { resolved = $0 },
                rejecter: { _, _, _ in XCTFail("should resolve") }
            )
            XCTAssertEqual(resumed, "\(name) failed")
            XCTAssertTrue(resolved is NSArray)
            if name != "attachPaymentMethod" {
                XCTAssertNotNil(sdk.attachPaymentMethodFailure)
            } else {
                XCTAssertNil(sdk.attachPaymentMethodCallback)
                XCTAssertNil(sdk.attachPaymentMethodFailure)
            }
        }
    }
}
