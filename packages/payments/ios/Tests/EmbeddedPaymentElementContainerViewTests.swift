@_spi(InternalOnlyAPI) import StripePayments
@testable @_spi(InternalOnlyAPI) @_spi(ReactNativeSDK) import StripePaymentSheet
@testable import StripeReactNativePayments
import UIKit
import XCTest

final class EmbeddedPaymentElementContainerViewTests: XCTestCase {
    func test_movingToAndFromAWindowAttachesAndRemoves() {
        let sdk = StripeSdkImpl.shared
        let previous = sdk.embeddedInstance
        sdk.embeddedInstance = nil
        defer { sdk.embeddedInstance = previous }

        let view = EmbeddedContainer(frame: CGRect(x: 0, y: 0, width: 200, height: 80))
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 200, height: 80))
        window.addSubview(view)
        XCTAssertTrue(view.window === window)
        XCTAssertTrue(view.subviews.isEmpty)

        view.removeFromSuperview()
        XCTAssertNil(view.window)
        XCTAssertTrue(view.subviews.isEmpty)
        window.isHidden = true
    }

    @MainActor
    func test_installedInstanceAttachesOnWindowAndDetachesWhenRemoved() {
        let sdk = StripeSdkImpl.shared
        let previous = sdk.embeddedInstance
        defer { sdk.embeddedInstance = previous }

        let element = makeEmbeddedElement()
        sdk.embeddedInstance = element
        let paymentView = element.view
        let view = EmbeddedContainer(frame: CGRect(x: 0, y: 0, width: 200, height: 80))
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 200, height: 80))

        window.addSubview(view)
        XCTAssertTrue(view.window === window)
        XCTAssertTrue(paymentView.superview === view)
        XCTAssertEqual(view.subviews.count, 1)

        view.removeFromSuperview()
        XCTAssertNil(view.window)
        XCTAssertNil(paymentView.superview)
        XCTAssertTrue(view.subviews.isEmpty)
        window.isHidden = true
    }

    @MainActor
    private func makeEmbeddedElement() -> EmbeddedPaymentElement {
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
        let configuration = EmbeddedPaymentElement.Configuration()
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
        return EmbeddedPaymentElement(
            configuration: configuration,
            loadResult: loadResult,
            analyticsHelper: PaymentSheetAnalyticsHelper(
                integrationShape: .embedded,
                configuration: configuration
            )
        )
    }
}

/// The React Native host. StripePaymentSheet has an internal view with the same name.
private typealias EmbeddedContainer = StripeReactNativePayments.EmbeddedPaymentElementContainerView
