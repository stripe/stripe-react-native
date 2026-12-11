@testable import stripe_react_native
import StripeCore
import StripePayments
@testable import StripePaymentSheet
import StripeReactNativeCore
@testable import StripeReactNativePayments
import XCTest

final class PaymentSheetLinkClientTests: XCTestCase {
    private let processKey = "pk_test_link_process"
    private let sheetKey = "pk_test_link_sheet"

    private var savedProcess: StripeClientHolder.Process?
    private var savedDefaultPublishableKey: String?

    override func setUp() {
        super.setUp()
        savedProcess = StripeClientHolder.process
        savedDefaultPublishableKey = StripeAPI.defaultPublishableKey
        StripeClientHolder.installProcess(.init(publishableKey: processKey, stripeAccountId: nil))
        RecordingAPI.reset()
    }

    override func tearDown() {
        StripeClientHolder.installProcess(savedProcess)
        StripeAPI.defaultPublishableKey = savedDefaultPublishableKey
        RecordingAPI.reset()
        super.tearDown()
    }

    func test_nonProcessClient_keepsMerchantLinkDisplay() {
        let sdk = StripeSdkImpl()
        var configuration = PaymentSheet.Configuration()
        configuration.link = PaymentSheet.LinkConfiguration(display: .automatic)
        sdk.applyCallClientSheetOverrides(
            &configuration,
            client: ["publishableKey": sheetKey] as NSDictionary
        )
        XCTAssertEqual(configuration.link.display, .automatic)
        XCTAssertNotEqual(configuration.apiClient, STPAPIClient.shared)
        XCTAssertEqual(configuration.apiClient.publishableKey, sheetKey)
    }

    func test_processClient_keepsTheDefaultLinkConfigurationOnItsOwnClient() {
        let sdk = StripeSdkImpl()
        var configuration = PaymentSheet.Configuration()
        let client = ["publishableKey": processKey] as NSDictionary
        sdk.applyCallClientSheetOverrides(&configuration, client: client)
        XCTAssertEqual(configuration.link.display, .automatic)
        XCTAssertTrue(configuration.apiClient === CallAPIClients.client(for: client))
        XCTAssertFalse(configuration.apiClient === STPAPIClient.shared)
    }

    func test_embeddedNonProcessClient_keepsMerchantLinkDisplay() {
        let sdk = StripeSdkImpl()
        var configuration = EmbeddedPaymentElement.Configuration()
        configuration.link = PaymentSheet.LinkConfiguration(display: .automatic)
        sdk.applyCallClientEmbeddedOverrides(
            &configuration,
            client: ["publishableKey": sheetKey] as NSDictionary
        )
        XCTAssertEqual(configuration.link.display, .automatic)
        XCTAssertNotEqual(configuration.apiClient, STPAPIClient.shared)
        XCTAssertEqual(configuration.apiClient.publishableKey, sheetKey)
    }

    func test_embeddedProcessClient_keepsTheDefaultLinkConfigurationOnItsOwnClient() {
        let sdk = StripeSdkImpl()
        var configuration = EmbeddedPaymentElement.Configuration()
        let client = ["publishableKey": processKey] as NSDictionary
        sdk.applyCallClientEmbeddedOverrides(&configuration, client: client)
        XCTAssertEqual(configuration.link.display, .automatic)
        XCTAssertTrue(configuration.apiClient === CallAPIClients.client(for: client))
        XCTAssertFalse(configuration.apiClient === STPAPIClient.shared)
    }

    func test_absentClient_keepsTheSharedClient() {
        let sdk = StripeSdkImpl()
        var sheet = PaymentSheet.Configuration()
        sdk.applyCallClientSheetOverrides(&sheet, client: nil)
        var embedded = EmbeddedPaymentElement.Configuration()
        sdk.applyCallClientEmbeddedOverrides(&embedded, client: nil)
        XCTAssertTrue(sheet.apiClient === STPAPIClient.shared)
        XCTAssertTrue(embedded.apiClient === STPAPIClient.shared)
    }

    func test_nonProcessSheetClient_linkHTTPUsesSheetAuthorizationKey() {
        let sdk = StripeSdkImpl()
        var configuration = PaymentSheet.Configuration()
        sdk.applyCallClientSheetOverrides(
            &configuration,
            client: ["publishableKey": sheetKey] as NSDictionary
        )

        let sheetClient = configuration.apiClient
        XCTAssertEqual(sheetClient.publishableKey, sheetKey)
        RecordingAPI.stub(sheetClient, host: "link-sheet.test")
        RecordingAPI.answer("/consumers/link_account_sessions", with: ["object": "link_account_session"])
        RecordingAPI.answer("/consumers/payment_details", with: ["redacted_payment_details": [] as [Any]])

        let consumerSecret = "client_secret"
        let expectedAuthorization = "Bearer \(sheetKey)"
        let sent = RecordingAPI.requests { done in
            let group = DispatchGroup()
            group.enter()
            sheetClient.createLinkAccountSession(for: consumerSecret) { _ in group.leave() }
            group.enter()
            sheetClient.createPaymentDetails(
                for: consumerSecret,
                linkedAccountId: "linked_acct_test",
                isDefault: false,
                clientAttributionMetadata: nil
            ) { _ in group.leave() }
            group.notify(queue: .main, execute: done)
        }

        let linkSessionRequests = sent.filter { $0.path == "/consumers/link_account_sessions" }
        let paymentDetailsRequests = sent.filter { $0.path == "/consumers/payment_details" }
        XCTAssertEqual(linkSessionRequests.count, 1)
        XCTAssertEqual(paymentDetailsRequests.count, 1)
        XCTAssertEqual(linkSessionRequests[0].authorization, expectedAuthorization)
        XCTAssertEqual(paymentDetailsRequests[0].authorization, expectedAuthorization)
        XCTAssertNotEqual(linkSessionRequests[0].authorization, "Bearer \(processKey)")
    }
}
