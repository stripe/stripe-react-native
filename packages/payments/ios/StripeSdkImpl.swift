import Foundation
import PassKit
import React
import StripeApplePay
@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripePayments
@_spi(LinkControllerPreview) @_spi(ReactNativeSDK) @_spi(CardFundingFilteringPrivatePreview) import StripePaymentSheet
import StripeReactNativeCore
import UIKit

// The root target still compiles ios/StripeSdkImpl.swift as StripeSdkImpl.
// This class uses a distinct ObjC name until that class leaves the root pod.
// The StripeSdkEmitter protocol lives in this pod. StripePaymentsModule in ios/StripeSdk.mm still conforms to it, and this class holds emitter.
// This class implements invalidateCustomPaymentMethodResults and invalidatePaymentSheetIntentCreationResults. Root StripeSdkImpl forwards those invalidates.
@objc(StripePaymentsSdkImpl)
public class StripeSdkImpl: NSObject, UIAdaptivePresentationControllerDelegate {

    @objc public static let shared = StripeSdkImpl()

    private let authenticationContext = StripePaymentsAuthenticationContext()

    public weak var cardFieldView: CardFieldView?
    public weak var cardFormView: CardFormView?
    public var embeddedInstance: EmbeddedPaymentElement?
    public var embeddedConfirmSurfaceId: String?
    public var embeddedUsesTypedEvents = false
    lazy var embeddedInstanceDelegate = StripeSdkEmbeddedPaymentElementDelegate(sdkImpl: self)

    @objc public weak var emitter: StripeSdkEmitter?
    @objc public weak var paymentsTypedEmitter: StripePaymentsTypedEmitter?

    @MainActor var checkoutControllers: [String: NativeCheckoutControllerInstance] = [:]
    @MainActor var pendingCheckoutCreations: [String: Task<Void, Never>] = [:]
    @MainActor var checkoutPresentingViewControllerProvider: () -> UIViewController? = {
        RCTPresentedViewController()
    }

    var merchantIdentifier: String? {
        StripeClientHolder.merchantIdentifier
    }

    let loadedPaymentSheet = LoadedPaymentSheet()
    var paymentSheetConfirmInFlight = false
    var flowControllerUpdateSettler: PromiseSettler?
    internal var paymentSheet: PaymentSheet? {
        loadedPaymentSheet.sheet
    }
    internal var paymentSheetFlowController: PaymentSheetFlowControlling? {
        loadedPaymentSheet.flowController
    }
    let intentCreationResults = CallbackRegistry<String>()
    let confirmationTokenCreationResults = CallbackRegistry<String>()
    let customPaymentMethodResults = CallbackRegistry<PaymentSheetResult>()
    let platformPayIntentCreationResults = CallbackRegistry<String>()
    let platformPaySheetUpdateResults = CallbackRegistry<NSDictionary>()
    var createPaymentSheetFlowController: (
        PaymentSheetFlowControllerCreateInput,
        @escaping (Result<PaymentSheetFlowControlling, Error>) -> Void
    ) -> Void = { input, completion in
        let finish: (Result<PaymentSheet.FlowController, Error>) -> Void = { result in
            completion(result.map { StripePaymentSheetFlowController($0) })
        }
        switch input {
        case .paymentIntent(let clientSecret, let configuration):
            PaymentSheet.FlowController.create(
                paymentIntentClientSecret: clientSecret,
                configuration: configuration,
                completion: finish
            )
        case .setupIntent(let clientSecret, let configuration):
            PaymentSheet.FlowController.create(
                setupIntentClientSecret: clientSecret,
                configuration: configuration,
                completion: finish
            )
        case .intentConfiguration(let intentConfiguration, let configuration):
            PaymentSheet.FlowController.create(
                intentConfiguration: intentConfiguration,
                configuration: configuration,
                completion: finish
            )
        }
    }
    var presentPaymentSheetView: (
        PaymentSheet,
        UIViewController,
        @escaping (PaymentSheetResult) -> Void
    ) -> Void = { sheet, viewController, completion in
        sheet.present(from: viewController, completion: completion)
    }
    public var orderTrackingHandler: (result: PKPaymentAuthorizationResult, handler: ((PKPaymentAuthorizationResult) -> Void))?

    var confirmApplePayResolver: RCTPromiseResolveBlock?
    var confirmApplePayPaymentClientSecret: String?
    var confirmApplePaySetupClientSecret: String?
    var confirmApplePayPaymentMethod: STPPaymentMethod?
    /// The one open Apple Pay sheet. Nil when none is open.
    var platformPaySheet: PlatformPaySheet?

    var applePaymentAuthorizationController: PKPaymentAuthorizationViewController?
    lazy var applePayContextHandler = ApplePayContextHandler(sdk: self)
    var createPlatformPayPaymentMethodResolver: RCTPromiseResolveBlock?
    var createPlatformPayPaymentMethodApiClient: STPAPIClient?
    var platformPayUsesDeprecatedTokenFlow = false
    var applePaymentMethodFlowCanBeCanceled = false

    var shippingMethodUpdateCompletion: ((PKPaymentRequestShippingMethodUpdate) -> Void)?
    var shippingContactUpdateCompletion: ((PKPaymentRequestShippingContactUpdate) -> Void)?
    @available(iOS 15.0, *)
    var couponCodeUpdateCompletion: ((PKPaymentRequestCouponCodeUpdate) -> Void)? {
        get { _couponCodeUpdateCompletion as? ((PKPaymentRequestCouponCodeUpdate) -> Void) }
        set { _couponCodeUpdateCompletion = newValue }
    }
    private var _couponCodeUpdateCompletion: Any?
    var shippingMethodUpdateJSCallback: RCTDirectEventBlock?
    var shippingContactUpdateJSCallback: RCTDirectEventBlock?
    var couponCodeEnteredJSCallback: RCTDirectEventBlock?
    var platformPayOrderTrackingJSCallback: RCTDirectEventBlock?
    var applePaySummaryItems: [PKPaymentSummaryItem] = []
    var applePayShippingMethods: [PKShippingMethod] = []
    var applePayShippingAddressErrors: [Error]?
    var applePayCouponCodeErrors: [Error]?

    var customerSheetConfiguration = CustomerSheet.Configuration()
    var customerSheet: CustomerSheet?
    var customerAdapter: StripeCustomerAdapter?
    var customerSheetViewController: UIViewController?
    var presentCustomerSheetView: (
        CustomerSheet,
        UIViewController,
        @escaping (CustomerSheet.CustomerSheetResult) -> Void
    ) -> Void = { sheet, viewController, completion in
        sheet.present(from: viewController, completion: completion)
    }
    var scheduleOnMain: (TimeInterval, @escaping () -> Void) -> Void = { delay, work in
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }
    var customerSheetRequests = CustomerSheetJsRequests()
    var customerSheetUsesTypedEvents = false
    @MainActor var customerSessionRequests: CustomerSessionRequestRegistry?

    // LinkController - Private Preview
    var linkController: LinkControllerBridging?
    var linkControllerEmail: String?
    var linkControllerPhone: String?
    var cancelLinkControllerInit: (() -> Void)?
    var linkControllerPresentResolver: RCTPromiseResolveBlock?
    var linkControllerConfirmResolver: RCTPromiseResolveBlock?
    var createLinkController: (
        STPAPIClient,
        LinkAppearance?,
        LinkConfiguration,
        @escaping (Result<LinkControllerBridging, Error>) -> Void
    ) -> Void = { apiClient, appearance, configuration, completion in
        LinkController.create(
            apiClient: apiClient,
            appearance: appearance,
            configuration: configuration
        ) { result in
            completion(result.map { $0 as LinkControllerBridging })
        }
    }

    var confirmPaymentResolver: RCTPromiseResolveBlock?
    var confirmPaymentClientSecret: String?
    private let paymentHandlerLock = NSLock()
    var paymentHandlerInFlight = false

    var urlScheme: String? {
        StripeClientHolder.urlScheme
    }

    @objc public func invalidateCustomerSessionRequests() {
        DispatchQueue.main.async {
            self.customerSheetRequests.failAll("CustomerSheet was destroyed.")
            self.customerSessionRequests?.invalidate()
            self.customerSessionRequests = nil
        }
    }

    func askCustomerSheetJs(
        _ requests: CustomerSheetJsRequests,
        _ emit: @escaping (String) -> Void
    ) async throws -> NSDictionary {
        let requestId = UUID().uuidString
        let waiter = try requests.begin(requestId)
        emit(requestId)
        let response = try await waiter.value()
        if let error = response["error"] as? String {
            throw NSError(domain: "StripeReactNative", code: 0, userInfo: [NSLocalizedDescriptionKey: error])
        }
        return response
    }

    @objc public func invalidateCheckoutControllers() {
        let invalidate = { [weak self] in
            guard let self else { return }
            MainActor.assumeIsolated {
                self.performCheckoutInvalidation()
            }
        }
        if Thread.isMainThread {
            invalidate()
        } else {
            DispatchQueue.main.async(execute: invalidate)
        }
    }

    @MainActor
    private func performCheckoutInvalidation() {
        let pendingCreations = Array(pendingCheckoutCreations.values)
        pendingCheckoutCreations.removeAll()
        pendingCreations.forEach { $0.cancel() }
        let controllers = Array(checkoutControllers.values)
        checkoutControllers.removeAll()
        controllers.forEach { $0.destroy() }
    }

    @objc public func invalidateCustomPaymentMethodResults() {
        customPaymentMethodResults.failAll("Stripe SDK was invalidated.")
    }

    @objc public func invalidatePlatformPayResults() {
        platformPayIntentCreationResults.failAll("Stripe SDK was invalidated.")
        platformPaySheetUpdateResults.failAll("Stripe SDK was invalidated.")
    }

    @objc public func invalidatePaymentSheetIntentCreationResults() {
        let reason = StripeSdkImpl.unknownPaymentSheetOutcomeMessage
        intentCreationResults.failAll(reason)
        confirmationTokenCreationResults.failAll(reason)
        let loadError = Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage)
        loadedPaymentSheet.cancelLoads().forEach { $0(loadError) }
        let clearConfirm = { [weak self] in
            guard let self else { return }
            self.paymentSheetConfirmInFlight = false
        }
        if Thread.isMainThread {
            clearConfirm()
        } else {
            DispatchQueue.main.async(execute: clearConfirm)
        }
    }

    @objc(initPaymentSheet:resolver:rejecter:)
    public func initPaymentSheet(params: NSDictionary,
                                 resolver resolve: @escaping RCTPromiseResolveBlock,
                                 rejecter reject: @escaping RCTPromiseRejectBlock) {
        if params["update"] as? Bool == true,
           !loadedPaymentSheet.matchesSheetId(params["sheetId"] as? String) {
            resolve(Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage))
            return
        }
        if params["update"] as? Bool == true,
           params["customFlow"] as? Bool == true {
            updateLoadedFlowController(params: params, resolve: resolve)
            return
        }
        let (error, built) = buildPaymentSheetConfiguration(params: params)
        guard var configuration = built else {
            resolve(error)
            return
        }
        if let client = params["client"] as? NSDictionary {
            guard let apiClient = apiClientForCall(client, resolve: resolve) else {
                return
            }
            configuration.apiClient = apiClient
        }

        preparePaymentSheetInstance(params: params, configuration: configuration, resolve: resolve)
    }

    @objc(intentCreationCallback:resolver:rejecter:)
    @MainActor public func intentCreationCallback(result: NSDictionary,
                                                  resolver resolve: @escaping RCTPromiseResolveBlock,
                                                  rejecter reject: @escaping RCTPromiseRejectBlock) {
        completeIntentCreationAnswer(
            result: result,
            registry: intentCreationResults,
            missingMessage: "No intent creation callback was set",
            resolve: resolve
        )
    }

    @objc(confirmationTokenCreationCallback:resolver:rejecter:)
    @MainActor public func confirmationTokenCreationCallback(result: NSDictionary,
                                                             resolver resolve: @escaping RCTPromiseResolveBlock,
                                                             rejecter reject: @escaping RCTPromiseRejectBlock) {
        completeIntentCreationAnswer(
            result: result,
            registry: confirmationTokenCreationResults,
            missingMessage: "No confirmation token intent creation callback was set",
            resolve: resolve
        )
    }

    private func completeIntentCreationAnswer(
        result: NSDictionary,
        registry: CallbackRegistry<String>,
        missingMessage: String,
        resolve: @escaping RCTPromiseResolveBlock
    ) {
        guard let requestId = result["requestId"] as? String, !requestId.isEmpty else {
            resolve(Errors.createError(ErrorType.Failed, missingMessage))
            return
        }
        if let clientSecret = result["clientSecret"] as? String {
            guard registry.resolve(requestId, clientSecret) else {
                resolve(Errors.createError(ErrorType.Failed, missingMessage))
                return
            }
        } else {
            let errorParams = result["error"] as? NSDictionary
            let message = errorParams?["localizedMessage"] as? String ?? "An unknown error occurred."
            guard registry.fail(requestId, message) else {
                resolve(Errors.createError(ErrorType.Failed, missingMessage))
                return
            }
        }
        resolve(nil)
    }

    @objc(customPaymentMethodResultCallback:resolver:rejecter:)
    @MainActor public func customPaymentMethodResultCallback(result: NSDictionary,
                                                             resolver resolve: @escaping RCTPromiseResolveBlock,
                                                             rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let requestId = result["requestId"] as? String, !requestId.isEmpty else {
            resolve(Errors.createError(ErrorType.Failed, "Internal error: no custom payment method callback"))
            return
        }

        let status = result["status"] as? String ?? ""
        let errorMessage = result["error"] as? String
        let paymentResult: PaymentSheetResult
        switch status {
        case "completed":
            paymentResult = .completed
        case "canceled":
            paymentResult = .canceled
        case "failed":
            let error = ConfirmationError.init(errorMessage: errorMessage ?? "An unknown error occurred.")
            paymentResult = .failed(error: error)
        default:
            let error = ConfirmationError.init(errorMessage: "Unknown custom payment method result status")
            paymentResult = .failed(error: error)
        }

        guard customPaymentMethodResults.resolve(requestId, paymentResult) else {
            resolve(Errors.createError(ErrorType.Failed, "Internal error: no custom payment method callback"))
            return
        }

        resolve(NSNull())
    }

    @objc(confirmPaymentSheetPayment:resolver:rejecter:)
    public func confirmPaymentSheetPayment(sheetId: String?,
                                           resolver resolve: @escaping RCTPromiseResolveBlock,
                                           rejecter reject: @escaping RCTPromiseRejectBlock) {
        let settler = PromiseSettler(resolve)
        DispatchQueue.main.async {
            if self.paymentSheet == nil && self.paymentSheetFlowController == nil {
                settler.settle(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet"))
                return
            }
            if !self.loadedPaymentSheet.matchesSheetId(sheetId) {
                settler.settle(Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage))
                return
            }
            if self.flowControllerUpdateSettler != nil {
                settler.settle(Errors.createError(ErrorType.Failed, StripeSdkImpl.flowControllerUpdateMessage))
                return
            }
            if self.paymentSheetConfirmInFlight {
                settler.settle(Errors.createError(ErrorType.Failed, "A payment confirmation is already in progress."))
                return
            }
            guard let paymentSheetFlowController = self.paymentSheetFlowController else {
                settler.settle(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet"))
                return
            }
            let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
            LiveSheet.shared.takeSheetOrWait(owner: paymentSheetFlowController, presenter: presenter) { taken in
                if self.paymentSheetConfirmInFlight {
                    settler.settle(Errors.createError(ErrorType.Failed, "A payment confirmation is already in progress."))
                    return
                }
                if !taken {
                    settler.settle(Errors.createError(ErrorType.Failed, LiveSheet.message))
                    return
                }
                self.paymentSheetConfirmInFlight = true
                paymentSheetFlowController.confirm(
                    from: RCTKeyWindow()?.rootViewController ?? UIViewController()
                ) { paymentResult in
                    self.paymentSheetConfirmInFlight = false
                    LiveSheet.shared.releaseIfOwner(paymentSheetFlowController)
                    switch paymentResult {
                    case .completed:
                        settler.settle([])
                        self.loadedPaymentSheet.clearFlowController(ifCurrent: paymentSheetFlowController)
                    case .canceled:
                        settler.settle(Errors.createError(ErrorType.Canceled, "The payment flow has been canceled"))
                    case .failed(let error):
                        settler.settle(Errors.createError(ErrorType.Failed, error))
                    }
                }
            }
        }
    }

    @objc(resetPaymentSheetCustomer:rejecter:)
    public func resetPaymentSheetCustomer(resolver resolve: @escaping RCTPromiseResolveBlock,
                                          rejecter reject: @escaping RCTPromiseRejectBlock) {
        PaymentSheet.resetCustomer()
        resolve(nil)
    }

    @objc(configureOrderTracking:orderIdentifier:webServiceUrl:authenticationToken:resolver:rejecter:)
    public func configureOrderTracking(
        orderTypeIdentifier: String,
        orderIdentifier: String,
        webServiceUrl: String,
        authenticationToken: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if let orderTrackingHandler = self.orderTrackingHandler {
            #if compiler(>=5.7)
            if #available(iOS 16.0, *) {
                if let url = URL(string: webServiceUrl) {
                    orderTrackingHandler.result.orderDetails = PKPaymentOrderDetails(
                        orderTypeIdentifier: orderTypeIdentifier,
                        orderIdentifier: orderIdentifier,
                        webServiceURL: url,
                        authenticationToken: authenticationToken)
                }
            }
            #endif
            orderTrackingHandler.handler(orderTrackingHandler.result)
            self.orderTrackingHandler = nil
        }
        resolve(nil)
    }

    func emitPaymentSheetConfirm(_ payload: [String: Any], sheetId: String? = nil) {
        if let sheetId {
            var next = payload
            next["sheetId"] = sheetId
            paymentsTypedEmitter?.emitOnConfirmHandlerCallback(next)
        } else {
            emitter?.emitOnConfirmHandlerCallback(payload)
        }
    }

    func emitPaymentSheetConfirmationToken(_ payload: [String: Any], sheetId: String? = nil) {
        if let sheetId {
            var next = payload
            next["sheetId"] = sheetId
            paymentsTypedEmitter?.emitOnConfirmationTokenHandlerCallback(next)
        } else {
            emitter?.emitOnConfirmationTokenHandlerCallback(payload)
        }
    }

    func emitPaymentSheetCustomPaymentMethod(_ payload: [String: Any], sheetId: String? = nil) {
        if let sheetId {
            var next = payload
            next["sheetId"] = sheetId
            paymentsTypedEmitter?.emitOnCustomPaymentMethodConfirmHandlerCallback(next)
        } else {
            emitter?.emitOnCustomPaymentMethodConfirmHandlerCallback(payload)
        }
    }

    func emitPaymentSheetOrderTracking(sheetId: String? = nil) {
        if let sheetId {
            paymentsTypedEmitter?.emitOnOrderTrackingCallback(["sheetId": sheetId])
        } else {
            emitter?.emitOnOrderTrackingCallback()
        }
    }

    func emitCheckoutControllerDidUpdate(_ value: [String: Any], usesTypedEvents: Bool) {
        if usesTypedEvents {
            paymentsTypedEmitter?.emitCheckoutControllerDidUpdate(value)
        } else {
            emitter?.emitCheckoutControllerDidUpdate(value)
        }
    }

    func emitCheckoutServerUpdateRequested(_ value: [String: Any], usesTypedEvents: Bool) {
        if usesTypedEvents {
            paymentsTypedEmitter?.emitCheckoutServerUpdateRequested(value)
        } else {
            emitter?.emitCheckoutServerUpdateRequested(value)
        }
    }

    func emitCheckoutExpressCheckoutDidComplete(_ value: [String: Any], usesTypedEvents: Bool) {
        if usesTypedEvents {
            paymentsTypedEmitter?.emitCheckoutExpressCheckoutDidComplete(value)
        } else {
            emitter?.emitCheckoutExpressCheckoutDidComplete(value)
        }
    }

    func emitCustomerSheetFetchPaymentMethods(_ value: [String: Any]) {
        if customerSheetUsesTypedEvents {
            paymentsTypedEmitter?.emitOnCustomerAdapterFetchPaymentMethodsCallback(value)
        } else {
            emitter?.emitOnCustomerAdapterFetchPaymentMethodsCallback(value)
        }
    }

    func emitCustomerSheetAttachPaymentMethod(_ value: [String: Any]) {
        if customerSheetUsesTypedEvents {
            paymentsTypedEmitter?.emitOnCustomerAdapterAttachPaymentMethodCallback(value)
        } else {
            emitter?.emitOnCustomerAdapterAttachPaymentMethodCallback(value)
        }
    }

    func emitCustomerSheetDetachPaymentMethod(_ value: [String: Any]) {
        if customerSheetUsesTypedEvents {
            paymentsTypedEmitter?.emitOnCustomerAdapterDetachPaymentMethodCallback(value)
        } else {
            emitter?.emitOnCustomerAdapterDetachPaymentMethodCallback(value)
        }
    }

    func emitCustomerSheetSetSelectedPaymentOption(_ value: [String: Any]) {
        if customerSheetUsesTypedEvents {
            paymentsTypedEmitter?.emitOnCustomerAdapterSetSelectedPaymentOptionCallback(value)
        } else {
            emitter?.emitOnCustomerAdapterSetSelectedPaymentOptionCallback(value)
        }
    }

    func emitCustomerSheetFetchSelectedPaymentOption(_ value: [String: Any]) {
        if customerSheetUsesTypedEvents {
            paymentsTypedEmitter?.emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(value)
        } else {
            emitter?.emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(value)
        }
    }

    func emitCustomerSheetSetupIntentClientSecretForCustomerAttach(_ value: [String: Any]) {
        if customerSheetUsesTypedEvents {
            paymentsTypedEmitter?.emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(value)
        } else {
            emitter?.emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(value)
        }
    }

    func emitCustomerSheetSetupIntentClientSecret(_ value: [String: Any]) {
        if customerSheetUsesTypedEvents {
            paymentsTypedEmitter?.emitOnCustomerSessionProviderSetupIntentClientSecret(value)
        } else {
            emitter?.emitOnCustomerSessionProviderSetupIntentClientSecret(value)
        }
    }

    func emitCustomerSheetCustomerSessionClientSecret(_ value: [String: Any]) {
        if customerSheetUsesTypedEvents {
            paymentsTypedEmitter?.emitOnCustomerSessionProviderCustomerSessionClientSecret(value)
        } else {
            emitter?.emitOnCustomerSessionProviderCustomerSessionClientSecret(value)
        }
    }

    func customerSheetHasEmitter() -> Bool {
        customerSheetUsesTypedEvents ? paymentsTypedEmitter != nil : emitter != nil
    }

    @objc(presentPaymentSheet:resolver:rejecter:)
    public func presentPaymentSheet(options: NSDictionary,
                                    resolver resolve: @escaping RCTPromiseResolveBlock,
                                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        let settler = PromiseSettler(resolve)
        var paymentSheetViewController: UIViewController?

        DispatchQueue.main.async {
            if self.paymentSheet == nil && self.paymentSheetFlowController == nil {
                settler.settle(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`."))
                return
            }
            if !self.loadedPaymentSheet.matchesSheetId(options["sheetId"] as? String) {
                settler.settle(Errors.createError(ErrorType.Failed, StripeSdkImpl.canceledPaymentSheetLoadMessage))
                return
            }
            if self.flowControllerUpdateSettler != nil {
                settler.settle(Errors.createError(ErrorType.Failed, StripeSdkImpl.flowControllerUpdateMessage))
                return
            }
            let owner: AnyObject
            if let flowController = self.paymentSheetFlowController {
                owner = flowController
            } else if let paymentSheet = self.paymentSheet {
                owner = paymentSheet
            } else {
                settler.settle(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`."))
                return
            }
            let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
            LiveSheet.shared.takeSheetOrWait(owner: owner, presenter: presenter) { taken in
                if !taken {
                    settler.settle(Errors.createError(ErrorType.Failed, LiveSheet.message))
                    return
                }
                if let timeout = options["timeout"] as? Double {
                    DispatchQueue.main.asyncAfter(deadline: .now() + timeout/1000) {
                        if let paymentSheetViewController = paymentSheetViewController {
                            paymentSheetViewController.dismiss(animated: true)
                            LiveSheet.shared.releaseIfOwner(owner)
                            settler.settle(Errors.createError(ErrorType.Timeout, "The payment has timed out."))
                        }
                    }
                }
                paymentSheetViewController = RCTKeyWindow()?.rootViewController ?? UIViewController()
                if let paymentSheetFlowController = self.paymentSheetFlowController {
                    paymentSheetFlowController.presentPaymentOptions(
                        from: findViewControllerPresenter(from: paymentSheetViewController!)
                    ) { didCancel in
                        paymentSheetViewController = nil
                        LiveSheet.shared.releaseIfOwner(paymentSheetFlowController)
                        if let option = paymentSheetFlowController.paymentOptionResult() {
                            settler.settle(Mappers.createResult("paymentOption", option, additionalFields: ["didCancel": didCancel]))
                        } else {
                            settler.settle(Errors.createError(ErrorType.Canceled, "The payment option selection flow has been canceled"))
                        }
                    }
                } else if let paymentSheet = self.paymentSheet {
                    self.presentPaymentSheetView(
                        paymentSheet,
                        findViewControllerPresenter(from: paymentSheetViewController!)
                    ) { paymentResult in
                        paymentSheetViewController = nil
                        LiveSheet.shared.releaseIfOwner(paymentSheet)
                        switch paymentResult {
                        case .completed:
                            settler.settle([])
                            self.loadedPaymentSheet.clearSheet(ifCurrent: paymentSheet)
                        case .canceled:
                            settler.settle(Errors.createError(ErrorType.Canceled, "The payment has been canceled"))
                        case .failed(let error):
                            settler.settle(Errors.createError(ErrorType.Failed, error as NSError))
                        }
                    }
                } else {
                    LiveSheet.shared.releaseIfOwner(owner)
                    settler.settle(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`."))
                }
            }
        }
    }

    @objc(createTokenForCVCUpdate:client:resolver:rejecter:)
    public func createTokenForCVCUpdate(cvc: String?, client: NSDictionary?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let apiClient = apiClientForCall(client, resolve: resolve) else {
            return
        }
        guard let cvc = cvc else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide CVC"))
            return
        }

        apiClient.createToken(forCVCUpdate: cvc) { (token, error) in
            if error != nil || token == nil {
                resolve(Errors.createError(ErrorType.Failed, error as? NSError))
            } else {
                let tokenId = token?.tokenId
                resolve(["tokenId": tokenId])
            }
        }
    }

    @objc(confirmSetupIntent:data:options:client:resolver:rejecter:)
    public func confirmSetupIntent (setupIntentClientSecret: String,
                                    params: NSDictionary,
                                    options: NSDictionary,
                                    client: NSDictionary? = nil,
                                    resolver resolve: @escaping RCTPromiseResolveBlock,
                                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        if rejectIfConfirmClientCannotRun(client, surface: "confirmSetupIntent", resolve: resolve) {
            return
        }
        if !claimPaymentHandler(resolve) { return }
        let paymentMethodData = params["paymentMethodData"] as? NSDictionary
        let type = Mappers.mapToPaymentMethodType(type: params["paymentMethodType"] as? String)
        guard let paymentMethodType = type else {
            releasePaymentHandler()
            resolve(Errors.createError(ErrorType.Failed, "You must provide paymentMethodType."))
            return
        }

        let (err, setupIntentParams) = createSetupIntentParams(
            setupIntentClientSecret: setupIntentClientSecret,
            paymentMethodType: paymentMethodType,
            paymentMethodData: paymentMethodData,
            options: options
        )
        if err != nil {
            releasePaymentHandler()
            resolve(err)
            return
        }

        let paymentHandler = STPPaymentHandler.shared()
        paymentHandler.confirmSetupIntent(setupIntentParams, with: authenticationContext) { status, setupIntent, error in
            self.releasePaymentHandler()
            switch status {
            case .failed:
                resolve(Errors.createError(ErrorType.Failed, error))
            case .canceled:
                if let lastError = setupIntent?.lastSetupError {
                    resolve(Errors.createError(ErrorType.Canceled, lastError))
                } else {
                    resolve(Errors.createError(ErrorType.Canceled, "The payment has been canceled"))
                }
            case .succeeded:
                if let setupIntent = setupIntent {
                    resolve(Mappers.createResult("setupIntent", Mappers.mapFromSetupIntent(setupIntent: setupIntent)))
                } else {
                    resolve(Errors.createError(ErrorType.Failed, "Stripe reported success without returning the SetupIntent. Check its status before retrying."))
                }
            @unknown default:
                resolve(Errors.createError(ErrorType.Unknown, error))
            }
        }
    }

    @objc(createPaymentMethod:options:client:resolver:rejecter:)
    public func createPaymentMethod(
        params: NSDictionary,
        options: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let apiClient = apiClientForCall(client, resolve: resolve) else {
            return
        }
        let type = Mappers.mapToPaymentMethodType(type: params["paymentMethodType"] as? String)
        guard let paymentMethodType = type else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide paymentMethodType"))
            return
        }

        var paymentMethodParams: STPPaymentMethodParams?
        let factory = PaymentMethodFactory.init(
            paymentMethodData: params["paymentMethodData"] as? NSDictionary,
            options: options,
            cardFieldView: cardFieldView,
            cardFormView: cardFormView
        )
        do {
            paymentMethodParams = try factory.createParams(paymentMethodType: paymentMethodType)
        } catch  {
            resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
            return
        }

        if let paymentMethodParams = paymentMethodParams {
            apiClient.createPaymentMethod(with: paymentMethodParams) { paymentMethod, error in
                if let createError = error {
                    resolve(Errors.createError(ErrorType.Failed, createError as NSError))
                } else {
                    resolve(
                        Mappers.createResult("paymentMethod", Mappers.mapFromPaymentMethod(paymentMethod))
                    )
                }
            }
        } else {
            resolve(Errors.createError(ErrorType.Unknown, "Unhandled error occured"))
        }
    }

    @objc(createToken:resolver:rejecter:)
    public func createToken(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let type = params["type"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "type parameter is required"))
            return
        }

        switch type {
        case "BankAccount":
            createTokenFromBankAccount(params: params, resolver: resolve, rejecter: reject)
        case "Card":
            createTokenFromCard(params: params, resolver: resolve, rejecter: reject)
        case "Pii":
            createTokenFromPii(params: params, resolver: resolve, rejecter: reject)
        default:
            resolve(Errors.createError(ErrorType.Failed, type + " type is not supported yet"))
        }
    }

    func createTokenFromBankAccount(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        let accountHolderName = params["accountHolderName"] as? String
        let accountHolderType = params["accountHolderType"] as? String
        let accountNumber = params["accountNumber"] as? String
        let country = params["country"] as? String
        let currency = params["currency"] as? String
        let routingNumber = params["routingNumber"] as? String

        let bankAccountParams = STPBankAccountParams()
        bankAccountParams.accountHolderName = accountHolderName
        bankAccountParams.accountNumber = accountNumber
        bankAccountParams.country = country
        bankAccountParams.currency = currency
        bankAccountParams.routingNumber = routingNumber
        bankAccountParams.accountHolderType = Mappers.mapToBankAccountHolderType(accountHolderType)

        STPAPIClient.shared.createToken(withBankAccount: bankAccountParams) { token, error in
            if let token = token {
                resolve(Mappers.createResult("token", Mappers.mapFromToken(token: token)))
            } else {
                resolve(Errors.createError(ErrorType.Failed, error as NSError?))
            }
        }
    }

    func createTokenFromPii(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let personalId = params["personalId"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "personalId parameter is required"))
            return
        }

        STPAPIClient.shared.createToken(withPersonalIDNumber: personalId) { token, error in
            if let token = token {
                resolve(Mappers.createResult("token", Mappers.mapFromToken(token: token)))
            } else {
                resolve(Errors.createError(ErrorType.Failed, error as NSError?))
            }
        }
    }

    func createTokenFromCard(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        let address = params["address"] as? NSDictionary
        let cardSourceParams = STPCardParams()
        if let params = cardFieldView?.cardParams as? STPPaymentMethodParams {
            cardSourceParams.number = params.card!.number
            cardSourceParams.cvc = params.card!.cvc
            cardSourceParams.expMonth = UInt(truncating: params.card!.expMonth ?? 0)
            cardSourceParams.expYear = UInt(truncating: params.card!.expYear ?? 0)
        } else if let params = cardFormView?.cardParams as? STPPaymentMethodCardParams {
            cardSourceParams.number = params.number
            cardSourceParams.cvc = params.cvc
            cardSourceParams.expMonth = UInt(truncating: params.expMonth ?? 0)
            cardSourceParams.expYear = UInt(truncating: params.expYear ?? 0)
        } else {
            resolve(Errors.createError(ErrorType.Failed, "Card details not complete"))
            return
        }
        cardSourceParams.address = Mappers.mapToAddress(address: address)
        cardSourceParams.name = params["name"] as? String
        cardSourceParams.currency = params["currency"] as? String

        STPAPIClient.shared.createToken(withCard: cardSourceParams) { token, error in
            if let token = token {
                resolve(Mappers.createResult("token", Mappers.mapFromToken(token: token)))
            } else {
                resolve(Errors.createError(ErrorType.Failed, error as NSError?))
            }
        }
    }

    @objc(handleNextAction:returnURL:client:resolver:rejecter:)
    public func handleNextAction(
        paymentIntentClientSecret: String,
        returnURL: String?,
        client: NSDictionary? = nil,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ){
        if rejectIfConfirmClientCannotRun(client, surface: "handleNextAction", resolve: resolve) {
            return
        }
        if !claimPaymentHandler(resolve) { return }
        let paymentHandler = STPPaymentHandler.shared()
        paymentHandler.handleNextAction(forPayment: paymentIntentClientSecret, with: authenticationContext, returnURL: returnURL) { status, paymentIntent, handleActionError in
            self.releasePaymentHandler()
            switch status {
            case .failed:
                resolve(Errors.createError(ErrorType.Failed, handleActionError))
            case .canceled:
                if let lastError = paymentIntent?.lastPaymentError {
                    resolve(Errors.createError(ErrorType.Canceled, lastError))
                } else {
                    resolve(Errors.createError(ErrorType.Canceled, "The payment has been canceled"))
                }
            case .succeeded:
                if let paymentIntent = paymentIntent {
                    resolve(Mappers.createResult("paymentIntent", Mappers.mapFromPaymentIntent(paymentIntent: paymentIntent)))
                } else {
                    resolve(Errors.createError(ErrorType.Failed, "Stripe reported success without returning the PaymentIntent. Check its status before retrying."))
                }
            @unknown default:
                resolve(Errors.createError(ErrorType.Unknown, "Cannot complete payment"))
            }
        }
    }

    @objc(handleNextActionForSetup:returnURL:client:resolver:rejecter:)
    public func handleNextActionForSetup(
        setupIntentClientSecret: String,
        returnURL: String?,
        client: NSDictionary? = nil,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ){
        if rejectIfConfirmClientCannotRun(client, surface: "handleNextActionForSetup", resolve: resolve) {
            return
        }
        if !claimPaymentHandler(resolve) { return }
        let paymentHandler = STPPaymentHandler.shared()
        paymentHandler.handleNextAction(forSetupIntent: setupIntentClientSecret, with: authenticationContext, returnURL: returnURL) { status, setupIntent, handleActionError in
            self.releasePaymentHandler()
            switch status {
            case .failed:
                resolve(Errors.createError(ErrorType.Failed, handleActionError))
            case .canceled:
                if let lastError = setupIntent?.lastSetupError {
                    resolve(Errors.createError(ErrorType.Canceled, lastError))
                } else {
                    resolve(Errors.createError(ErrorType.Canceled, "The setup intent has been canceled"))
                }
            case .succeeded:
                if let setupIntent = setupIntent {
                    resolve(Mappers.createResult("setupIntent", Mappers.mapFromSetupIntent(setupIntent: setupIntent)))
                } else {
                    resolve(Errors.createError(ErrorType.Failed, "Stripe reported success without returning the SetupIntent. Check its status before retrying."))
                }
            @unknown default:
                resolve(Errors.createError(ErrorType.Unknown, "Cannot complete setup"))
            }
        }
    }

    @objc(confirmPayment:data:options:client:resolver:rejecter:)
    public func confirmPayment(
        paymentIntentClientSecret: String,
        params: NSDictionary?,
        options: NSDictionary,
        client: NSDictionary? = nil,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if rejectIfConfirmClientCannotRun(client, surface: "confirmPayment", resolve: resolve) {
            return
        }
        if !claimPaymentHandler(resolve) { return }

        let paymentMethodData = params?["paymentMethodData"] as? NSDictionary
        let (missingPaymentMethodError, paymentMethodType) = getPaymentMethodType(params: params)
        if missingPaymentMethodError != nil {
            releasePaymentHandler()
            resolve(missingPaymentMethodError)
            return
        }

        let (error, paymentIntentParams) = createPaymentIntentParams(paymentIntentClientSecret: paymentIntentClientSecret, paymentMethodType: paymentMethodType, paymentMethodData: paymentMethodData, options: options)

        if error != nil {
            releasePaymentHandler()
            resolve(error)
        } else {
            self.confirmPaymentResolver = resolve
            self.confirmPaymentClientSecret = paymentIntentClientSecret
            STPPaymentHandler.shared().confirmPayment(paymentIntentParams, with: authenticationContext, completion: onCompleteConfirmPayment)
        }
    }

    func getPaymentMethodType(
        params: NSDictionary?
    ) -> (NSDictionary?, STPPaymentMethodType?) {
        if let params = params {
            guard let paymentMethodType = Mappers.mapToPaymentMethodType(type: params["paymentMethodType"] as? String) else {
                return (Errors.createError(ErrorType.Failed, "You must provide paymentMethodType"), nil)
            }
            return (nil, paymentMethodType)
        } else {
            // If params aren't provided, it means we expect that the payment method was attached on the server side
            return (nil, nil)
        }
    }

    func createPaymentIntentParams(
        paymentIntentClientSecret: String,
        paymentMethodType: STPPaymentMethodType?,
        paymentMethodData: NSDictionary?,
        options: NSDictionary
    ) -> (NSDictionary?, STPPaymentIntentParams) {
        var err: NSDictionary?

        let paymentIntentParams: STPPaymentIntentParams = {
            // If payment method data is not supplied, assume payment method was attached through via collectBankAccount
            if paymentMethodType == .USBankAccount && paymentMethodData == nil {
                return STPPaymentIntentParams(clientSecret: paymentIntentClientSecret, paymentMethodType: .USBankAccount)
            } else {
                guard let paymentMethodType = paymentMethodType else { return STPPaymentIntentParams(clientSecret: paymentIntentClientSecret) }
                let factory = PaymentMethodFactory.init(paymentMethodData: paymentMethodData, options: options, cardFieldView: cardFieldView, cardFormView: cardFormView)
                let paymentMethodId = paymentMethodData?["paymentMethodId"] as? String
                let parameters = STPPaymentIntentParams(clientSecret: paymentIntentClientSecret)

                if paymentMethodId != nil {
                    parameters.paymentMethodId = paymentMethodId
                } else {
                    do {
                        parameters.paymentMethodParams = try factory.createParams(paymentMethodType: paymentMethodType)
                    } catch  {
                        err = Errors.createError(ErrorType.Failed, error as NSError?)
                    }
                }

                do {
                    parameters.paymentMethodOptions = try factory.createOptions(paymentMethodType: paymentMethodType)
                    parameters.mandateData = factory.createMandateData()
                } catch  {
                    err = Errors.createError(ErrorType.Failed, error as NSError?)
                }

                return parameters
            }
        }()

        if let setupFutureUsage = options["setupFutureUsage"] as? String {
            paymentIntentParams.setupFutureUsage = Mappers.mapToPaymentIntentFutureUsage(usage: setupFutureUsage)
        }
        if let returnURL = options["returnURL"] as? String, !returnURL.isEmpty {
            paymentIntentParams.returnURL = returnURL
        } else if let urlScheme = urlScheme {
            paymentIntentParams.returnURL = Mappers.mapToReturnURL(urlScheme: urlScheme)
        }
        paymentIntentParams.shipping = Mappers.mapToShippingDetails(shippingDetails: paymentMethodData?["shippingDetails"] as? NSDictionary)

        return (err, paymentIntentParams)
    }

    func createSetupIntentParams(
        setupIntentClientSecret: String,
        paymentMethodType: STPPaymentMethodType,
        paymentMethodData: NSDictionary?,
        options: NSDictionary
    ) -> (NSDictionary?, STPSetupIntentConfirmParams) {
        var err: NSDictionary?
        let setupIntentParams: STPSetupIntentConfirmParams = {
            // If payment method data is not supplied, assume payment method was attached through via collectBankAccount
            if paymentMethodType == .USBankAccount && paymentMethodData == nil {
                return STPSetupIntentConfirmParams(clientSecret: setupIntentClientSecret, paymentMethodType: .USBankAccount)
            } else {
                let factory = PaymentMethodFactory.init(paymentMethodData: paymentMethodData, options: options, cardFieldView: cardFieldView, cardFormView: cardFormView)
                let parameters = STPSetupIntentConfirmParams(clientSecret: setupIntentClientSecret)

                if let paymentMethodId = paymentMethodData?["paymentMethodId"] as? String {
                    parameters.paymentMethodID = paymentMethodId
                } else {
                    do {
                        parameters.paymentMethodParams = try factory.createParams(paymentMethodType: paymentMethodType)
                    } catch  {
                        err = Errors.createError(ErrorType.Failed, error as NSError?)
                    }
                }

                parameters.mandateData = factory.createMandateData()

                return parameters
            }
        }()

        if let returnURL = options["returnURL"] as? String, !returnURL.isEmpty {
            setupIntentParams.returnURL = returnURL
        } else if let urlScheme = urlScheme {
            setupIntentParams.returnURL = Mappers.mapToReturnURL(urlScheme: urlScheme)
        }

        return (err, setupIntentParams)
    }

    @objc(retrievePaymentIntent:client:resolver:rejecter:)
    public func retrievePaymentIntent(
        clientSecret: String,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let apiClient = apiClientForCall(client, resolve: resolve) else {
            return
        }
        apiClient.retrievePaymentIntent(withClientSecret: clientSecret) { (paymentIntent, error) in
            guard error == nil else {
                if let lastPaymentError = paymentIntent?.lastPaymentError {
                    resolve(Errors.createError(ErrorType.Unknown, lastPaymentError))
                } else {
                    resolve(Errors.createError(ErrorType.Unknown, error as? NSError))
                }
                return
            }

            if let paymentIntent = paymentIntent {
                resolve(Mappers.createResult("paymentIntent", Mappers.mapFromPaymentIntent(paymentIntent: paymentIntent)))
            } else {
                resolve(Errors.createError(ErrorType.Unknown, "Failed to retrieve the PaymentIntent"))
            }
        }
    }

    @objc(retrieveSetupIntent:client:resolver:rejecter:)
    public func retrieveSetupIntent(
        clientSecret: String,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let apiClient = apiClientForCall(client, resolve: resolve) else {
            return
        }
        apiClient.retrieveSetupIntent(withClientSecret: clientSecret) { (setupIntent, error) in
            guard error == nil else {
                if let lastSetupError = setupIntent?.lastSetupError {
                    resolve(Errors.createError(ErrorType.Unknown, lastSetupError))
                } else {
                    resolve(Errors.createError(ErrorType.Unknown, error as? NSError))
                }
                return
            }

            if let setupIntent = setupIntent {
                resolve(Mappers.createResult("setupIntent", Mappers.mapFromSetupIntent(setupIntent: setupIntent)))
            } else {
                resolve(Errors.createError(ErrorType.Unknown, "Failed to retrieve the SetupIntent"))
            }
        }
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        settleConfirmPayment(Errors.createError(ErrorType.Canceled, "FPX Payment has been canceled"))
    }

    func rejectIfNotInstalled(_ resolve: RCTPromiseResolveBlock) -> Bool {
        guard let process = StripeClientHolder.process, !process.publishableKey.isEmpty else {
            resolve(Errors.MISSING_INIT_ERROR)
            return true
        }
        return false
    }

    /// iOS confirm and next action still run on `STPPaymentHandler.shared()`.
    /// A missing process client reports missing-init. A passed client fails with
    /// `client_mismatch` when `STPAPIClient.shared` drifted or the client differs
    /// from the installed one. A call with no client confirms on the installed handler.
    func rejectIfConfirmClientCannotRun(
        _ client: NSDictionary?,
        surface: String,
        resolve: RCTPromiseResolveBlock
    ) -> Bool {
        let process = StripeClientHolder.process
        guard let process, !process.publishableKey.isEmpty else {
            resolve(Errors.MISSING_INIT_ERROR)
            return true
        }
        guard let client else {
            return false
        }
        guard let publishableKey = client["publishableKey"] as? String, !publishableKey.isEmpty else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide publishableKey"))
            return true
        }
        let shared = STPAPIClient.shared
        if let mismatch = ProcessClientGuard.sharedDriftMismatch(
            surface: surface,
            sharedPublishableKey: shared.publishableKey,
            sharedStripeAccountId: shared.stripeAccount,
            against: process
        ) {
            resolve(Errors.createClientMismatchError(mismatch))
            return true
        }
        guard let call = ProcessClientGuard.callClientOrNull(client, against: process),
              let mismatch = ProcessClientGuard.mismatch(surface: surface, call: call, against: process) else {
            return false
        }
        resolve(Errors.createClientMismatchError(mismatch))
        return true
    }

    /// A passed client gets its own `STPAPIClient`, even when nothing is installed.
    /// A passed client with no publishable key resolves Failed.
    /// No client uses `STPAPIClient.shared` after the missing-init check.
    func apiClientForCall(_ client: NSDictionary?, resolve: RCTPromiseResolveBlock) -> STPAPIClient? {
        if let client {
            guard let publishableKey = client["publishableKey"] as? String, !publishableKey.isEmpty else {
                resolve(Errors.createError(ErrorType.Failed, "You must provide publishableKey"))
                return nil
            }
            let stripeAccountId = (client["stripeAccountId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            return CallAPIClients.client(publishableKey: publishableKey, stripeAccountId: stripeAccountId)
        }
        if rejectIfNotInstalled(resolve) {
            return nil
        }
        return .shared
    }

    func claimPaymentHandler(_ resolve: @escaping RCTPromiseResolveBlock) -> Bool {
        paymentHandlerLock.lock()
        let busy = paymentHandlerInFlight || confirmPaymentResolver != nil
        if !busy {
            paymentHandlerInFlight = true
        }
        paymentHandlerLock.unlock()
        if busy {
            resolve(Errors.createError(ErrorType.Failed, "A payment confirmation is already in progress."))
            return false
        }
        return true
    }

    func releasePaymentHandler() {
        paymentHandlerLock.lock()
        paymentHandlerInFlight = false
        paymentHandlerLock.unlock()
    }

    func settleConfirmPayment(_ value: Any?) {
        let resolve = confirmPaymentResolver
        confirmPaymentResolver = nil
        confirmPaymentClientSecret = nil
        if resolve != nil {
            releasePaymentHandler()
        }
        resolve?(value)
    }

    static let unknownPaymentSheetOutcomeMessage =
        "Check the PaymentIntent or SetupIntent status before retrying."
    static let canceledPaymentSheetLoadMessage =
        "The Payment Sheet load was canceled. Load the sheet again."
    static let flowControllerUpdateMessage =
        "The Flow Controller update has not finished or failed. Update again."

    struct ConfirmationError: Error, LocalizedError {
        private var errorMessage: String
        init(errorMessage: String) {
            self.errorMessage = errorMessage
        }
        public var errorDescription: String? {
            return errorMessage
        }
    }

    func onCompleteConfirmPayment(status: STPPaymentHandlerActionStatus, paymentIntent: STPPaymentIntent?, error: NSError?) {
        let value: Any?
        switch status {
        case .failed:
            value = Errors.createError(ErrorType.Failed, error)
        case .canceled:
            let statusCode: String
            if paymentIntent?.status == STPPaymentIntentStatus.requiresPaymentMethod {
                statusCode = ErrorType.Failed
            } else {
                statusCode = ErrorType.Canceled
            }
            if let lastPaymentError = paymentIntent?.lastPaymentError {
                value = Errors.createError(statusCode, lastPaymentError)
            } else {
                value = Errors.createError(statusCode, "The payment has been canceled")
            }
        case .succeeded:
            if let paymentIntent = paymentIntent {
                let intent = Mappers.mapFromPaymentIntent(paymentIntent: paymentIntent)
                value = Mappers.createResult("paymentIntent", intent)
            } else {
                value = Errors.createError(ErrorType.Failed, "Stripe reported success without returning the PaymentIntent. Check its status before retrying.")
            }
        @unknown default:
            value = Errors.createError(ErrorType.Unknown, "Cannot complete the payment")
        }
        settleConfirmPayment(value)
    }
}

/// Fields for the one open Apple Pay sheet.
struct PlatformPaySheet {
    var context: STPApplePayContext?
    var isPaymentIntent: Bool
    var deferredIntent: Bool
    var typedHandlers: Bool
    var hasShippingContactCallback: Bool
    var hasShippingMethodCallback: Bool
    var hasCouponCodeCallback: Bool
    var hasOrderTrackingCallback: Bool
}

private final class StripePaymentsAuthenticationContext: NSObject, STPAuthenticationContext {
    func authenticationPresentingViewController() -> UIViewController {
        return findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
    }
}
