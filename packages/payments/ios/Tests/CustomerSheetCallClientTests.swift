import React
@_spi(STP) @_spi(ReactNativeSDK) import StripeCore
@_spi(STP) import StripePayments
@_spi(ReactNativeSDK) import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class CustomerSheetCallClientTests: XCTestCase {
    private let processKey = "pk_test_customersheet_process"
    private let callKey = "pk_test_customersheet_call"
    private var saved: ProcessAPIClientState!

    override func setUp() {
        super.setUp()
        saved = ProcessAPIClientState()
        _ = StripeClientHolder.installProcess(
            .init(publishableKey: processKey, stripeAccountId: nil),
            urlScheme: nil,
            merchantIdentifier: nil
        )
        STPAPIClient.shared.publishableKey = processKey
        STPAPIClient.shared.stripeAccount = nil
        RecordingAPI.stub(STPAPIClient.shared, host: "shared.test")
    }

    override func tearDown() {
        saved.restore()
        RecordingAPI.reset()
        super.tearDown()
    }

    func test_configuration_usesTheCallClientOnTheCustomerSessionRequest() {
        let account = "acct_cs_config"
        let call = stubCallClient(account)
        let sdk = initializedSdk(
            params: ["intentConfiguration": [:]],
            overrides: [:],
            client: call
        )
        let emitter = SessionRequestEmitter()
        sdk.emitter = emitter

        let sent = sessionRequests(sdk: sdk, emitter: emitter)
        XCTAssertEqual(sent.map(\.host), ["call-\(account).test"])
        XCTAssertEqual(sent.first?.authorization, "Bearer \(callKey)")
        XCTAssertEqual(sent.first?.account, account)
        XCTAssertFalse(sdk.customerSheetConfiguration.apiClient === STPAPIClient.shared)
    }

    func test_stripeCustomerAdapterWithoutSetupIntent_usesTheCallClient() {
        assertAdapterUsesCallClient(
            account: "acct_cs_adapter_plain",
            setupIntentClientSecret: nil,
            overrides: [:]
        )
    }

    func test_stripeCustomerAdapterWithSetupIntent_usesTheCallClient() {
        assertAdapterUsesCallClient(
            account: "acct_cs_adapter_si",
            setupIntentClientSecret: "seti_cs_adapter_si",
            overrides: [:]
        )
    }

    func test_reactNativeCustomerAdapterWithoutSetupIntent_usesTheCallClient() {
        assertAdapterUsesCallClient(
            account: "acct_cs_rn_plain",
            setupIntentClientSecret: nil,
            overrides: ["fetchPaymentMethods": false]
        )
    }

    func test_reactNativeCustomerAdapterWithSetupIntent_usesTheCallClient() {
        assertAdapterUsesCallClient(
            account: "acct_cs_rn_si",
            setupIntentClientSecret: "seti_cs_rn_si",
            overrides: ["fetchPaymentMethods": false]
        )
    }

    func test_noClient_usesSharedOnTheAdapterRequest() {
        let sdk = initializedSdk(
            params: [
                "customerId": "cus_cs_shared",
                "customerEphemeralKeySecret": "ek_cs_shared",
            ],
            overrides: [:],
            client: nil
        )
        let sent = adapterRequests(sdk)
        XCTAssertFalse(sent.isEmpty)
        XCTAssertEqual(Set(sent.map(\.host)), ["shared.test"])
        XCTAssertEqual(sent.first?.authorization, "Bearer ek_cs_shared")
        XCTAssertNil(sent.first?.account)
        XCTAssertTrue(sdk.customerSheetConfiguration.apiClient === STPAPIClient.shared)
    }

    func test_present_usesTheLoadedConfigurationClientWhenNothingIsInstalled() {
        StripeClientHolder.clear()
        STPAPIClient.shared.publishableKey = nil
        let call = stubCallClient("acct_cs_present")
        let sdk = initializedSdk(
            params: [
                "customerId": "cus_cs_present",
                "customerEphemeralKeySecret": "ek_cs_present",
            ],
            overrides: [:],
            client: call
        )

        var presented = false
        var result: NSDictionary?
        let started = expectation(description: "present started")
        DispatchQueue.main.async {
            sdk.presentCustomerSheetView = { _, _, _ in
                presented = true
                started.fulfill()
            }
            sdk.presentCustomerSheet(
                params: [:],
                resolver: { result = $0 as? NSDictionary },
                rejecter: { _, _, _ in }
            )
        }
        wait(for: [started], timeout: 2)
        XCTAssertTrue(presented)
        XCTAssertNil(result?["error"])
    }

    func test_failedCallClientInitKeepsThePreviousSheet() {
        let sdk = initializedSdk(
            params: [
                "customerId": "cus_cs_keep",
                "customerEphemeralKeySecret": "ek_cs_keep",
            ],
            overrides: [:],
            client: nil
        )
        let sheet = sdk.customerSheet
        var initError: NSDictionary?
        let finished = expectation(description: "failed init")
        DispatchQueue.main.async {
            sdk.initCustomerSheet(
                params: [
                    "customerId": "cus_cs_keep",
                    "customerEphemeralKeySecret": "ek_cs_keep",
                ],
                customerAdapterOverrides: [:],
                client: ["publishableKey": ""],
                resolver: { initError = ($0 as? NSDictionary)?["error"] as? NSDictionary },
                rejecter: { _, _, _ in }
            )
            finished.fulfill()
        }
        wait(for: [finished], timeout: 2)
        XCTAssertEqual(initError?["code"] as? String, "Failed")
        XCTAssertEqual(initError?["message"] as? String, "You must provide publishableKey")
        XCTAssertTrue(sdk.customerSheet === sheet)
    }

    private func assertAdapterUsesCallClient(
        account: String,
        setupIntentClientSecret: String?,
        overrides: NSDictionary
    ) {
        let call = stubCallClient(account)
        var params: [String: Any] = [
            "customerId": "cus_cs_adapter",
            "customerEphemeralKeySecret": "ek_cs_adapter",
        ]
        if let setupIntentClientSecret {
            params["setupIntentClientSecret"] = setupIntentClientSecret
        }
        let sdk = initializedSdk(params: params as NSDictionary, overrides: overrides, client: call)
        let sent = adapterRequests(sdk)
        XCTAssertFalse(sent.isEmpty)
        XCTAssertEqual(Set(sent.map(\.host)), ["call-\(account).test"])
        XCTAssertEqual(sent.first?.authorization, "Bearer ek_cs_adapter")
        XCTAssertEqual(sent.first?.account, account)
        XCTAssertNotNil(sdk.customerAdapter)
    }

    private func stubCallClient(_ account: String) -> NSDictionary {
        let args: NSDictionary = ["publishableKey": callKey, "stripeAccountId": account]
        RecordingAPI.stub(
            CallAPIClients.client(publishableKey: callKey, stripeAccountId: account),
            host: "call-\(account).test"
        )
        return args
    }

    private func initializedSdk(
        params: NSDictionary,
        overrides: NSDictionary,
        client: NSDictionary?
    ) -> StripeSdkImpl {
        var sdk: StripeSdkImpl!
        var initError: NSDictionary?
        let ready = expectation(description: "customer sheet init")
        DispatchQueue.main.async {
            sdk = StripeSdkImpl()
            sdk.initCustomerSheet(
                params: params,
                customerAdapterOverrides: overrides,
                client: client,
                resolver: { initError = ($0 as? NSDictionary)?["error"] as? NSDictionary },
                rejecter: { _, _, _ in }
            )
            ready.fulfill()
        }
        wait(for: [ready], timeout: 2)
        XCTAssertNil(initError)
        XCTAssertNotNil(sdk.customerSheet)
        return sdk
    }

    private func adapterRequests(_ sdk: StripeSdkImpl) -> [RecordingAPI.Request] {
        let adapter = sdk.customerAdapter
        XCTAssertNotNil(adapter)
        return RecordingAPI.requests { done in
            Task {
                _ = try? await adapter?.fetchPaymentMethods()
                done()
            }
        }
    }

    private func sessionRequests(
        sdk: StripeSdkImpl,
        emitter: SessionRequestEmitter
    ) -> [RecordingAPI.Request] {
        RecordingAPI.requests { done in
            Task {
                let retrieve = Task { try? await sdk.customerSheet?.retrievePaymentOptionSelection() }
                let requestId = await emitter.waitForRequestId()
                await MainActor.run {
                    sdk.clientSecretProviderCustomerSessionClientSecretCallback(
                        customerSessionClientSecretDict: [
                            "requestId": requestId,
                            "customerId": "cus_cs_config",
                            "clientSecret": "cuss_cs_config",
                        ],
                        resolver: { _ in },
                        rejecter: { _, _, _ in }
                    )
                }
                _ = await retrieve.value
                done()
            }
        }
    }
}

private final class SessionRequestEmitter: NSObject, StripeSdkEmitter {
    var requestId: String?
    private let received = XCTestExpectation(description: "customer session request")

    func waitForRequestId() async -> String {
        await XCTWaiter.fulfillment(of: [received], timeout: 2)
        return requestId ?? ""
    }

    func emitOnCustomerSessionProviderCustomerSessionClientSecret(_ value: [String: Any]) {
        requestId = value["requestId"] as? String
        received.fulfill()
    }

    func emitOnCustomerAdapterFetchPaymentMethodsCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterAttachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterDetachPaymentMethodCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(_ value: [String: Any]) {}
    func emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(_ value: [String: Any]) {}
    func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any]) {}
    func emitCheckoutServerUpdateRequested(_ value: [String: Any]) {}
    func emitOnConfirmHandlerCallback(_ value: [String: Any]) {}
    func emitOnConfirmationTokenHandlerCallback(_ value: [String: Any]) {}
    func emitOnFinancialConnectionsEvent(_ value: [String: Any]) {}
    func emitOnOrderTrackingCallback() {}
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
