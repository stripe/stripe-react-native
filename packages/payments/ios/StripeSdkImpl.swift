import AuthenticationServices
import Foundation
import PassKit
import React
import StripeApplePay
@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripePayments
@_spi(LinkControllerPreview) @_spi(ReactNativeSDK) @_spi(AppearanceAPIAdditionsPreview) import StripePaymentSheet
@_spi(ReactNativeSDK) import StripePaymentsUI
import StripeReactNativeCore
import UIKit

// Helper to get device type identifier
private func getDeviceType() -> String {
    var systemInfo = utsname()
    uname(&systemInfo)
    let machineMirror = Mirror(reflecting: systemInfo.machine)
    let identifier = machineMirror.children.reduce("") { identifier, element in
        guard let value = element.value as? Int8, value != 0 else { return identifier }
        return identifier + String(UnicodeScalar(UInt8(value)))
    }
    return identifier.isEmpty ? UIDevice.current.model : identifier
}

@objc(StripeSdkImpl)
public class StripeSdkImpl: NSObject, UIAdaptivePresentationControllerDelegate {

    @objc public static let shared = StripeSdkImpl()

    static let isNewArchitecture = true

    static var reactNativeVersion: String {
        let version = RCTGetReactNativeVersion()
        let major = version?["major"] ?? 0
        let minor = version?["minor"] ?? 0
        let patch = version?["patch"] ?? 0
        return "\(major).\(minor).\(patch)"
    }

    @objc public weak var emitter: StripeSdkEmitter?
    @objc public weak var unextractedEmitter: StripeSdkEmitter?
    @objc public weak var onrampEmitter: StripeOnrampSdkEmitter?
    weak var cardFieldView: CardFieldView?
    weak var cardFormView: CardFormView?

    @MainActor var checkoutControllers: [String: NativeCheckoutControllerInstance] = [:]
    @MainActor var pendingCheckoutCreations: [String: Task<Void, Never>] = [:]
    @MainActor var checkoutPresentingViewControllerProvider: () -> UIViewController? = {
        RCTPresentedViewController()
    }

    @objc public var merchantIdentifier: String? {
        get { StripeClientHolder.merchantIdentifier }
        set { StripeClientHolder.setMerchantIdentifier(newValue) }
    }

    internal var paymentSheet: PaymentSheet?
    internal var paymentSheetFlowController: PaymentSheet.FlowController?
    var paymentSheetGeneration: UInt = 0
    /// Highest generation reserved for an init that has not committed yet.
    var reservedPaymentSheetGeneration: UInt = 0
    var paymentSheetSession: PaymentSheetSession?
    var paymentSheetControllerId: String?
    var retiredPaymentSheetControllerIds = Set<String>()
    var paymentSheetIntentCreationCallback: ((Result<String, Error>) -> Void)?
    var paymentSheetConfirmationTokenIntentCreationCallback: ((Result<String, Error>) -> Void)?

    @objc public var urlScheme: String? {
        get { StripeClientHolder.urlScheme }
        set { StripeClientHolder.setUrlScheme(newValue) }
    }

    public func urlScheme(for client: NSDictionary?) -> String? {
        guard let client, client["publishableKey"] is String else {
            return StripeClientHolder.urlScheme
        }
        return (client["urlScheme"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    public func merchantIdentifier(for client: NSDictionary?) -> String? {
        guard let client, client["publishableKey"] is String else {
            return StripeClientHolder.merchantIdentifier
        }
        return (client["merchantIdentifier"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    var confirmPaymentResolver: RCTPromiseResolveBlock?
    /// Confirm and next-action share one payment handler. A second call settles
    /// on its own and leaves the first call's client result in place.
    private var paymentHandlerInFlight = false
    private let paymentHandlerLock = NSLock()

    var confirmApplePayResolver: RCTPromiseResolveBlock?
    var confirmApplePayPaymentClientSecret: String?
    var confirmApplePaySetupClientSecret: String?
    var confirmApplePayPaymentMethod: STPPaymentMethod?
    var confirmApplePayUsesDeferredIntent = false
    var confirmApplePayIsPaymentIntent = true
    var confirmApplePayRetrieveApiClient: STPAPIClient?
    var platformPayIntentCreationCallback: ((Result<String, Error>) -> Void)?

    var applePaymentAuthorizationController: PKPaymentAuthorizationViewController?
    var createPlatformPayPaymentMethodResolver: RCTPromiseResolveBlock?
    var platformPayUsesDeprecatedTokenFlow = false
    var platformPayAPIClient = STPAPIClient.shared
    var applePaymentMethodFlowCanBeCanceled = false
    /// True after the shopper authorizes. A later nil presenter is not a failed present.
    var platformPayCreateDidAuthorize = false

    var confirmPaymentClientSecret: String?
    var shippingMethodUpdateCompletion: ((PKPaymentRequestShippingMethodUpdate) -> Void)?
    var shippingContactUpdateCompletion: ((PKPaymentRequestShippingContactUpdate) -> Void)?
    @available(iOS 15.0, *)
    var couponCodeUpdateCompletion: ((PKPaymentRequestCouponCodeUpdate) -> Void)? {
        get { _couponCodeUpdateCompletion as? ((PKPaymentRequestCouponCodeUpdate) -> Void) }
        set { _couponCodeUpdateCompletion = newValue }
    }
    private var _couponCodeUpdateCompletion: Any?
    var orderTrackingHandler: (result: PKPaymentAuthorizationResult, handler: ((PKPaymentAuthorizationResult) -> Void))?
    var shippingMethodUpdateJSCallback: RCTDirectEventBlock?
    var shippingContactUpdateJSCallback: RCTDirectEventBlock?
    var couponCodeEnteredJSCallback: RCTDirectEventBlock?
    var platformPayOrderTrackingJSCallback: RCTDirectEventBlock?
    var applePaySummaryItems: [PKPaymentSummaryItem] = []
    var applePayShippingMethods: [PKShippingMethod] = []
    var applePayShippingAddressErrors: [Error]?
    var applePayCouponCodeErrors: [Error]?

    // LinkController - Private Preview
    var linkController: LinkControllerBridging?
    var linkControllerEmail: String?
    var linkControllerPhone: String?
    /// Incremented at the start of each init. A completion from an older init must not publish.
    var linkControllerGeneration: UInt = 0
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

    var customerSheetConfiguration = CustomerSheet.Configuration()
    var customerSheet: CustomerSheet?
    var customerAdapter: StripeCustomerAdapter?
    var customerSheetViewController: UIViewController?
    var scheduleOnMain: (TimeInterval, @escaping () -> Void) -> Void = { delay, work in
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }
    var customerAdapterEpoch = 0
    var fetchPaymentMethodsCallback: (([STPPaymentMethod]) -> Void)?
    var attachPaymentMethodCallback: (() -> Void)?
    var detachPaymentMethodCallback: (() -> Void)?
    var setSelectedPaymentOptionCallback: (() -> Void)?
    var fetchSelectedPaymentOptionCallback: ((CustomerPaymentOption?) -> Void)?
    var setupIntentClientSecretForCustomerAttachCallback: ((String) -> Void)?
    var fetchPaymentMethodsFailure: ((Error) -> Void)?
    var attachPaymentMethodFailure: ((Error) -> Void)?
    var detachPaymentMethodFailure: ((Error) -> Void)?
    var setSelectedPaymentOptionFailure: ((Error) -> Void)?
    var fetchSelectedPaymentOptionFailure: ((Error) -> Void)?
    var setupIntentClientSecretForCustomerAttachFailure: ((Error) -> Void)?
    var clientSecretProviderSetupIntentClientSecretFailure: ((Error) -> Void)?
    var customPaymentMethodResultCallback: ((PaymentSheetResult) -> Void)?
    var clientSecretProviderSetupIntentClientSecretCallback: ((String) -> Void)?
    struct PendingConfirmRequest {
        let surfaceId: String
        let callback: (Result<String, Error>) -> Void
    }
    var pendingIntentCreations: [String: PendingConfirmRequest] = [:]
    var pendingConfirmationTokenCreations: [String: PendingConfirmRequest] = [:]
    @MainActor var customerSessionRequests: CustomerSessionRequestRegistry?

    var embeddedInstance: EmbeddedPaymentElement?
    var embeddedController: EmbeddedController?
    lazy var embeddedInstanceDelegate = StripeSdkEmbeddedPaymentElementDelegate(sdkImpl: self)

    public var authenticationSession: ASWebAuthenticationSession?
    public var authenticationContextProvider: Any?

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

    public static let authenticatedWebViewReturnURLScheme = "stripe-connect"

    @objc public func getConstants() -> [AnyHashable: Any] {
        return [
            "API_VERSIONS": [
                "CORE": STPAPIClient.apiVersion,
                "ISSUING": STPAPIClient.apiVersion,
            ],
            "SYSTEM_INFO": [
                "sdkVersion": StripeAPIConfiguration.STPSDKVersion,
                "osVersion": UIDevice.current.systemVersion,
                "deviceType": getDeviceType(),
                "appName": Bundle.stp_applicationName() ?? "",
                "appVersion": Bundle.stp_applicationVersion() ?? "",
                "isNewArchitecture": Self.isNewArchitecture,
                "reactNativeVersion": Self.reactNativeVersion,
            ],
        ]
    }

    @objc(initPaymentSheet:client:resolver:rejecter:)
    public func initPaymentSheet(params: NSDictionary,
                                 client: NSDictionary?,
                                 resolver resolve: @escaping RCTPromiseResolveBlock,
                                 rejecter reject: @escaping RCTPromiseRejectBlock) {
        let merchantDisplayName = params["merchantDisplayName"] as? String
        if merchantDisplayName == nil || merchantDisplayName?.isEmpty == true {
            resolve(
                Errors.createError(
                    ErrorType.Failed,
                    "merchantDisplayName cannot be empty or null."
                )
            )
            return
        }
        if rejectIfNotInstalled(resolve) {
            return
        }
        if let retired = rejectionForRetiredPaymentSheetController(params["controllerId"] as? String) {
            resolve(retired)
            return
        }

        let (error, configuration) = buildPaymentSheetConfiguration(params: params, client: client)
        guard var configuration = configuration else {
            resolve(error)
            return
        }
        applyCallClientSheetOverrides(&configuration, client: client)
        preparePaymentSheetInstance(params: params, configuration: configuration, resolve: resolve)
    }

    @objc(platformPayIntentCreationCallback:resolver:rejecter:)
    @MainActor public func platformPayIntentCreationCallback(result: NSDictionary,
                                                             resolver resolve: @escaping RCTPromiseResolveBlock,
                                                             rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let platformPayIntentCreationCallback = self.platformPayIntentCreationCallback else {
            resolve(Errors.createError(ErrorType.Failed, "No Platform Pay intent creation callback was set"))
            return
        }
        if let clientSecret = result["clientSecret"] as? String {
            platformPayIntentCreationCallback(.success(clientSecret))
        } else {
            let errorParams = result["error"] as? NSDictionary
            let error = ConfirmationError.init(errorMessage: errorParams?["localizedMessage"] as? String ?? "An unknown error occurred.")
            platformPayIntentCreationCallback(.failure(error))
        }
        self.platformPayIntentCreationCallback = nil
        resolve(nil)
    }

    func emitOwnedConfirmHandler(
        surfaceId: String?,
        payload: [String: Any],
        callback: @escaping (Result<String, Error>) -> Void
    ) {
        let requestId = UUID().uuidString
        pendingIntentCreations[requestId] = PendingConfirmRequest(surfaceId: surfaceId ?? "", callback: callback)
        var body = payload
        body["confirmRequestId"] = requestId
        if let surfaceId, !surfaceId.isEmpty {
            body["confirmSurfaceId"] = surfaceId
        }
        emitter?.emitOnConfirmHandlerCallback(body)
    }

    func emitOwnedConfirmationToken(
        surfaceId: String?,
        payload: [String: Any],
        callback: @escaping (Result<String, Error>) -> Void
    ) {
        let requestId = UUID().uuidString
        pendingConfirmationTokenCreations[requestId] = PendingConfirmRequest(surfaceId: surfaceId ?? "", callback: callback)
        var body = payload
        body["confirmRequestId"] = requestId
        if let surfaceId, !surfaceId.isEmpty {
            body["confirmSurfaceId"] = surfaceId
        }
        emitter?.emitOnConfirmationTokenHandlerCallback(body)
    }

    func failPendingConfirms(surfaceId: String?, message: String) {
        let error = ConfirmationError(errorMessage: message)
        func fail(_ pending: inout [String: PendingConfirmRequest]) {
            let ids = pending.compactMap { entry -> String? in
                if let surfaceId, entry.value.surfaceId != surfaceId {
                    return nil
                }
                return entry.key
            }
            for id in ids {
                pending.removeValue(forKey: id)?.callback(.failure(error))
            }
        }
        fail(&pendingIntentCreations)
        fail(&pendingConfirmationTokenCreations)
        failCustomPaymentMethodContinuations(surfaceId: surfaceId, message: message)
    }

    private enum OwnedConfirmMatch {
        case completed((Result<String, Error>) -> Void)
        case unmatchedRequest
        case notOwned
    }

    /// A request id completes only that waiter. An untagged callback completes the only pending waiter when its surface id is empty.
    private func takeOwnedConfirm(
        _ result: NSDictionary,
        pending: inout [String: PendingConfirmRequest]
    ) -> OwnedConfirmMatch {
        let requestId = (result["confirmRequestId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        if let requestId {
            guard let waiter = pending.removeValue(forKey: requestId) else { return .unmatchedRequest }
            return .completed(waiter.callback)
        }
        guard pending.count == 1,
              let only = pending.first,
              only.value.surfaceId.isEmpty else { return .notOwned }
        pending.removeValue(forKey: only.key)
        return .completed(only.value.callback)
    }

    private func applyIntentResult(_ result: NSDictionary, to callback: (Result<String, Error>) -> Void) {
        if let clientSecret = result["clientSecret"] as? String {
            callback(.success(clientSecret))
        } else {
            let errorParams = result["error"] as? NSDictionary
            let error = ConfirmationError(errorMessage: errorParams?["localizedMessage"] as? String ?? "An unknown error occurred.")
            callback(.failure(error))
        }
    }

    @objc(intentCreationCallback:resolver:rejecter:)
    @MainActor public func intentCreationCallback(result: NSDictionary,
                                                  resolver resolve: @escaping RCTPromiseResolveBlock,
                                                  rejecter reject: @escaping RCTPromiseRejectBlock) {
        switch takeOwnedConfirm(result, pending: &pendingIntentCreations) {
        case .completed(let callback):
            applyIntentResult(result, to: callback)
            resolve(nil)
        case .unmatchedRequest:
            resolve(Errors.createError(ErrorType.Failed, "No intent creation callback was set"))
        case .notOwned:
            guard pendingIntentCreations.isEmpty,
                  let paymentSheetIntentCreationCallback = self.paymentSheetIntentCreationCallback else {
                resolve(Errors.createError(ErrorType.Failed, "No intent creation callback was set"))
                return
            }
            self.paymentSheetIntentCreationCallback = nil
            applyIntentResult(result, to: paymentSheetIntentCreationCallback)
            resolve(nil)
        }
    }

    @objc(confirmationTokenCreationCallback:resolver:rejecter:)
    @MainActor public func confirmationTokenCreationCallback(result: NSDictionary,
                                                             resolver resolve: @escaping RCTPromiseResolveBlock,
                                                             rejecter reject: @escaping RCTPromiseRejectBlock) {
        switch takeOwnedConfirm(result, pending: &pendingConfirmationTokenCreations) {
        case .completed(let callback):
            applyIntentResult(result, to: callback)
            resolve(nil)
            return
        case .unmatchedRequest:
            resolve(Errors.createError(ErrorType.Failed, "No confirmation token intent creation callback was set"))
            return
        case .notOwned:
            break
        }
        guard pendingConfirmationTokenCreations.isEmpty,
              let paymentSheetConfirmationTokenIntentCreationCallback = self.paymentSheetConfirmationTokenIntentCreationCallback else {
            resolve(Errors.createError(ErrorType.Failed, "No confirmation token intent creation callback was set"))
            return
        }
        self.paymentSheetConfirmationTokenIntentCreationCallback = nil
        applyIntentResult(result, to: paymentSheetConfirmationTokenIntentCreationCallback)
        resolve(nil)
    }

    @objc(customPaymentMethodResultCallback:resolver:rejecter:)
    @MainActor public func customPaymentMethodResultCallback(result: NSDictionary,
                                                             resolver resolve: @escaping RCTPromiseResolveBlock,
                                                             rejecter reject: @escaping RCTPromiseRejectBlock) {
        if deliverCustomPaymentMethodResult(result, resolve: resolve) {
            return
        }
        guard let customPaymentMethodResultCallback = self.customPaymentMethodResultCallback else {
            resolve(Errors.createError(ErrorType.Failed, "Internal error: no custom payment method callback"))
            return
        }

        let status = result["status"] as? String ?? ""
        let errorMessage = result["error"] as? String

        switch status {
        case "completed":
            customPaymentMethodResultCallback(.completed)
        case "canceled":
            customPaymentMethodResultCallback(.canceled)
        case "failed":
            let error = ConfirmationError.init(errorMessage: errorMessage ?? "An unknown error occurred.")
            customPaymentMethodResultCallback(.failed(error: error))
        default:
            let error = ConfirmationError.init(errorMessage: "Unknown custom payment method result status")
            customPaymentMethodResultCallback(.failed(error: error))
        }

        resolve(NSNull())
    }

    @objc(confirmPaymentSheetPayment:resolver:rejecter:)
    public func confirmPaymentSheetPayment(options: NSDictionary?,
                                           resolver resolve: @escaping RCTPromiseResolveBlock,
                                           rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let session = paymentSheetSession else {
            resolve(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet"))
            return
        }
        if let controllerError = rejectionForPaymentSheetController(options?["controllerId"] as? String) {
            resolve(controllerError)
            return
        }
        if let surfaceError = paymentSheetSurfaceError(requestedSurfaceId: options?["confirmSurfaceId"] as? String) {
            resolve(surfaceError)
            return
        }
        confirmPaymentSheetPayment(session: session, resolver: resolve, rejecter: reject)
    }

    func confirmPaymentSheetPayment(session: PaymentSheetSession,
                                    resolver resolve: @escaping RCTPromiseResolveBlock,
                                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        if let inactive = paymentSheetInactiveError(for: session) {
            resolve(inactive)
            return
        }
        DispatchQueue.main.async {
            guard session === self.paymentSheetSession, !session.superseded else {
                resolve(Errors.createError(ErrorType.Failed, "This Payment Sheet is no longer active."))
                return
            }
            if let flowController = session.flowController {
                flowController.confirm(from: RCTKeyWindow()?.rootViewController ?? UIViewController()) { paymentResult in
                    switch paymentResult {
                    case .completed:
                        resolve([])
                        self.clearCompletedPaymentSheet(session, flowController: true)
                    case .canceled:
                        resolve(Errors.createError(ErrorType.Canceled, "The payment flow has been canceled"))
                    case .failed(let error):
                        resolve(Errors.createError(ErrorType.Failed, error))
                    }
                }
            } else {
                resolve(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet"))
            }
        }
    }

    @objc(resetPaymentSheetCustomer:rejecter:)
    public func resetPaymentSheetCustomer(resolver resolve: @escaping RCTPromiseResolveBlock,
                                          rejecter reject: @escaping RCTPromiseRejectBlock) {
        PaymentSheet.resetCustomer()
        resolve(nil)
    }

    @objc(presentPaymentSheet:resolver:rejecter:)
    public func presentPaymentSheet(options: NSDictionary,
                                    resolver resolve: @escaping RCTPromiseResolveBlock,
                                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let session = paymentSheetSession else {
            resolve(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`."))
            return
        }
        if let controllerError = rejectionForPaymentSheetController(options["controllerId"] as? String) {
            resolve(controllerError)
            return
        }
        if let surfaceError = paymentSheetSurfaceError(requestedSurfaceId: options["confirmSurfaceId"] as? String) {
            resolve(surfaceError)
            return
        }
        presentPaymentSheet(session: session, options: options, resolver: resolve, rejecter: reject)
    }

    func presentPaymentSheet(session: PaymentSheetSession,
                             options: NSDictionary,
                             resolver resolve: @escaping RCTPromiseResolveBlock,
                             rejecter reject: @escaping RCTPromiseRejectBlock) {
        if let inactive = paymentSheetInactiveError(for: session) {
            resolve(inactive)
            return
        }
        var paymentSheetViewController: UIViewController?

        if let timeout = options["timeout"] as? Double {
            DispatchQueue.main.asyncAfter(deadline: .now() + timeout/1000) {
                if let paymentSheetViewController = paymentSheetViewController {
                    paymentSheetViewController.dismiss(animated: true)
                    resolve(Errors.createError(ErrorType.Timeout, "The payment has timed out."))
                }
            }
        }
        DispatchQueue.main.async {
            guard session === self.paymentSheetSession, !session.superseded else {
                resolve(Errors.createError(ErrorType.Failed, "This Payment Sheet is no longer active."))
                return
            }
            paymentSheetViewController = RCTKeyWindow()?.rootViewController ?? UIViewController()
            if let paymentSheetFlowController = session.flowController {
                paymentSheetFlowController.presentPaymentOptions(from: findViewControllerPresenter(from: paymentSheetViewController!)
                ) { didCancel in
                    paymentSheetViewController = nil
                    if let paymentOption = session.flowController?.paymentOption {
                        let option: NSDictionary = [
                            "label": paymentOption.label,
                            "image": paymentOption.image.pngData()?.base64EncodedString() ?? "",
                        ]
                        resolve(Mappers.createResult("paymentOption", option, additionalFields: ["didCancel": didCancel]))
                    } else {
                        resolve(Errors.createError(ErrorType.Canceled, "The payment option selection flow has been canceled"))
                    }
                }
            } else if let paymentSheet = session.sheet {
                paymentSheet.present(from: findViewControllerPresenter(from: paymentSheetViewController!)
                ) { paymentResult in
                    paymentSheetViewController = nil
                    switch paymentResult {
                    case .completed:
                        resolve([])
                        self.clearCompletedPaymentSheet(session, flowController: false)
                    case .canceled:
                        resolve(Errors.createError(ErrorType.Canceled, "The payment has been canceled"))
                    case .failed(let error):
                        resolve(Errors.createError(ErrorType.Failed, error as NSError))
                    }
                }
            } else {
                resolve(Errors.createError(ErrorType.Failed, "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`."))
            }
        }
    }

    /// Drops the sheet that just finished. A replacement session keeps the sheet it installed.
    func clearCompletedPaymentSheet(_ session: PaymentSheetSession, flowController: Bool) {
        if flowController {
            session.flowController = nil
            guard session === paymentSheetSession else { return }
            paymentSheetFlowController = nil
        } else {
            session.sheet = nil
            guard session === paymentSheetSession else { return }
            paymentSheet = nil
        }
    }

    @objc(createTokenForCVCUpdate:client:resolver:rejecter:)
    public func createTokenForCVCUpdate(cvc: String?, client: NSDictionary?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        if rejectIfNotInstalled(resolve) {
            return
        }
        guard let cvc = cvc else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide CVC"))
            return
        }

        CallAPIClients.client(for: client).createToken(forCVCUpdate: cvc) { (token, error) in
            if error != nil || token == nil {
                resolve(Errors.createError(ErrorType.Failed, error as? NSError))
            } else {
                let tokenId = token?.tokenId
                resolve(["tokenId": tokenId])
            }
        }
    }

    /// One snapshot of the installed client. Nil when nothing is installed.
    public func installedProcessSnapshot() -> StripeClientHolder.Process? {
        let process = StripeClientHolder.process
        guard let process, !process.publishableKey.isEmpty else { return nil }
        return process
    }

    public func rejectIfNotInstalled(_ resolve: RCTPromiseResolveBlock) -> Bool {
        guard installedProcessSnapshot() != nil else {
            resolve(Errors.MISSING_INIT_ERROR)
            return true
        }
        return false
    }

    /// Fails before Apple Pay is shown when confirmPayment cannot take this client.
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
        guard let call = ProcessClientGuard.callClientOrNull(client, against: process),
              let mismatch = ProcessClientGuard.mismatch(surface: surface, call: call, against: process) else {
            return false
        }
        resolve(Errors.createClientMismatchError(mismatch))
        return true
    }

    /// Remove when stripe-ios exposes <API> under _spi(ReactNativeSDK) in the pinned version.
    public func rejectNonProcessClient(_ client: NSDictionary?, surface: String, resolve: RCTPromiseResolveBlock) -> Bool {
        guard let process = StripeClientHolder.process else {
            resolve(Errors.MISSING_INIT_ERROR)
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
              let mismatch = ProcessClientGuard.mismatch(surface: surface, call: call, against: process) else { return false }
        resolve(Errors.createClientMismatchError(mismatch))
        return true
    }

    func applyCallClientSheetOverrides(
        _ configuration: inout PaymentSheet.Configuration,
        client: NSDictionary?
    ) {
        configuration.apiClient = CallAPIClients.client(for: client)
    }

    func applyCallClientEmbeddedOverrides(
        _ configuration: inout EmbeddedPaymentElement.Configuration,
        client: NSDictionary?
    ) {
        configuration.apiClient = CallAPIClients.client(for: client)
    }

    @objc(confirmSetupIntent:data:options:client:resolver:rejecter:)
    public func confirmSetupIntent (setupIntentClientSecret: String,
                                    params: NSDictionary,
                                    options: NSDictionary,
                                    client: NSDictionary?,
                                    resolver resolve: @escaping RCTPromiseResolveBlock,
                                    rejecter reject: @escaping RCTPromiseRejectBlock) {
        if !claimPaymentHandler(resolve) { return }
        if rejectNonProcessClient(client, surface: "confirmSetupIntent", resolve: resolve) {
            releasePaymentHandler()
            return
        }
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
            options: options,
            client: client
        )
        if err != nil {
            releasePaymentHandler()
            resolve(err)
            return
        }

        STPPaymentHandler.shared().confirmSetupIntent(setupIntentParams, with: self) { status, setupIntent, error in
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
                let intent = Mappers.mapFromSetupIntent(setupIntent: setupIntent!)
                resolve(Mappers.createResult("setupIntent", intent))
            @unknown default:
                resolve(Errors.createError(ErrorType.Unknown, error))
            }
        }
    }

    @objc(updatePlatformPaySheet:shippingMethods:errors:resolver:rejecter:)
    public func updatePlatformPaySheet(summaryItems: NSArray,
                                       shippingMethods: NSArray,
                                       errors: [NSDictionary],
                                       resolver resolve: @escaping RCTPromiseResolveBlock,
                                       rejecter reject: @escaping RCTPromiseRejectBlock)
    {
        // A waiting shipping or coupon completion is how PassKit applies this update
        // immediately. The payments sheet never registers those callbacks, so PassKit
        // has already finished them. Store the cart, shipping methods, and errors for
        // the presented sheet instead of rejecting.
        do {
            applePaySummaryItems = try ApplePayUtils.buildPaymentSummaryItems(items: summaryItems as? [[String: Any]])
        } catch {
            resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
            return
        }

        applePayShippingMethods = ApplePayUtils.buildShippingMethods(items: shippingMethods as? [[String: Any]])

        do {
            (applePayShippingAddressErrors, applePayCouponCodeErrors) = try ApplePayUtils.buildApplePayErrors(errorItems: errors)
        } catch {
            resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
            return
        }

        shippingMethodUpdateCompletion?(PKPaymentRequestShippingMethodUpdate.init(paymentSummaryItems: applePaySummaryItems))
        shippingContactUpdateCompletion?(PKPaymentRequestShippingContactUpdate.init(errors: applePayShippingAddressErrors, paymentSummaryItems: applePaySummaryItems, shippingMethods: applePayShippingMethods))
        if #available(iOS 15.0, *) {
            couponCodeUpdateCompletion?(PKPaymentRequestCouponCodeUpdate.init(errors: applePayCouponCodeErrors, paymentSummaryItems: applePaySummaryItems, shippingMethods: applePayShippingMethods))
            self.couponCodeUpdateCompletion = nil
        }
        self.shippingMethodUpdateCompletion = nil
        self.shippingContactUpdateCompletion = nil
        resolve([])
    }

    @objc(openApplePaySetup:rejecter:)
    public func openApplePaySetup(resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        PKPassLibrary.init().openPaymentSetup()
        resolve([])
    }

    @objc(handleURLCallback:resolver:rejecter:)
    public func handleURLCallback(url: String?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let url = url else {
            resolve(false)
            return
        }
        let urlObj = URL(string: url)
        if urlObj == nil {
            resolve(false)
        } else {
            DispatchQueue.main.async {
                let stripeHandled = StripeAPI.handleURLCallback(with: urlObj!)
                resolve(stripeHandled)
            }
        }
    }

    @objc(isPlatformPaySupported:resolver:rejecter:)
    public func isPlatformPaySupported(params: NSDictionary,
                                       resolver resolve: @escaping RCTPromiseResolveBlock,
                                       rejecter reject: @escaping RCTPromiseRejectBlock) {
        resolve(StripeAPI.deviceSupportsApplePay())
    }

    @objc(createPlatformPayPaymentMethod:usesDeprecatedTokenFlow:client:resolver:rejecter:)
    public func createPlatformPayPaymentMethod(params: NSDictionary,
                                               usesDeprecatedTokenFlow: Bool,
                                               client: NSDictionary?,
                                               resolver resolve: @escaping RCTPromiseResolveBlock,
                                               rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard let applePayPatams = params["applePay"] as? NSDictionary else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide the `applePay` parameter."))
            return
        }
        if createPlatformPayPaymentMethodResolver != nil || applePaymentAuthorizationController != nil {
            resolve(Errors.createError(ErrorType.Failed, "Apple Pay is already in progress"))
            return
        }
        // The payments intent path sets this so confirmPayment's client check runs
        // before Apple Pay is shown. Standalone creation omits it and keeps the call client.
        // JS booleans arrive as NSNumber, including Swift dictionary literals.
        if (params["rejectClientMismatch"] as? NSNumber)?.boolValue == true {
            if rejectNonProcessClient(client, surface: "confirmPayment", resolve: resolve) {
                return
            }
        }
        let (error, paymentRequest) = ApplePayUtils.createPaymentRequest(
            merchantIdentifier: merchantIdentifier(for: client),
            params: applePayPatams
        )
        guard let paymentRequest = paymentRequest else {
            resolve(error)
            return
        }
        if rejectIfNotInstalled(resolve) {
            return
        }

        self.applePaySummaryItems = paymentRequest.paymentSummaryItems
        self.applePayShippingMethods = paymentRequest.shippingMethods ?? []
        self.applePayShippingAddressErrors = nil
        self.applePayCouponCodeErrors = nil
        platformPayUsesDeprecatedTokenFlow = usesDeprecatedTokenFlow
        platformPayAPIClient = CallAPIClients.client(for: client)
        applePaymentMethodFlowCanBeCanceled = true
        platformPayCreateDidAuthorize = false
        createPlatformPayPaymentMethodResolver = resolve
        self.applePaymentAuthorizationController = PKPaymentAuthorizationViewController(paymentRequest: paymentRequest)
        if let applePaymentAuthorizationController = self.applePaymentAuthorizationController {
            applePaymentAuthorizationController.delegate = self
            DispatchQueue.main.async { [weak self] in
                guard let self = self,
                      self.applePaymentAuthorizationController === applePaymentAuthorizationController else {
                    return
                }
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                presenter.present(applePaymentAuthorizationController, animated: true) { [weak self] in
                    self?.settleCreatePlatformPayPaymentMethodIfPresentationFailed(applePaymentAuthorizationController)
                }
                // A rejected present often skips this completion and the authorization delegate.
                DispatchQueue.main.async { [weak self] in
                    self?.settleCreatePlatformPayPaymentMethodIfPresentationFailed(applePaymentAuthorizationController)
                }
            }
        } else {
            createPlatformPayPaymentMethodResolver = nil
            applePaymentMethodFlowCanBeCanceled = false
            platformPayCreateDidAuthorize = false
            resolve(Errors.createError(ErrorType.Failed, "Invalid in-app payment request. Search the iOS logs for `NSUnderlyingError` to get more information."))
        }
    }

    @objc(dismissPlatformPay:rejecter:)
    public func dismissPlatformPay(resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        let didDismiss = maybeDismissApplePay()
        resolve(didDismiss)
    }

    @objc(confirmPlatformPay:params:isPaymentIntent:client:resolver:rejecter:)
    public func confirmPlatformPay(
        clientSecret: String?,
        params: NSDictionary,
        isPaymentIntent: Bool,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let applePayPatams = params["applePay"] as? NSDictionary else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide the `applePay` parameter."))
            return
        }
        let (error, paymentRequest) = ApplePayUtils.createPaymentRequest(
            merchantIdentifier: merchantIdentifier(for: client),
            params: applePayPatams
        )
        guard let paymentRequest = paymentRequest else {
            resolve(error)
            return
        }

        // Prevent multiple simultaneous Apple Pay presentations
        if self.confirmApplePayResolver != nil {
            resolve(Errors.createError(ErrorType.Failed, "Apple Pay is already in progress"))
            return
        }
        if rejectIfConfirmClientCannotRun(client, surface: "confirmPayment", resolve: resolve) {
            return
        }

        self.applePaySummaryItems = paymentRequest.paymentSummaryItems
        self.applePayShippingMethods = paymentRequest.shippingMethods ?? []
        self.applePayShippingAddressErrors = nil
        self.applePayCouponCodeErrors = nil
        self.orderTrackingHandler = nil
        self.confirmApplePayResolver = resolve
        self.confirmApplePayIsPaymentIntent = isPaymentIntent
        self.confirmApplePayUsesDeferredIntent = false
        if isPaymentIntent {
            self.confirmApplePayPaymentClientSecret = clientSecret
        } else {
            self.confirmApplePaySetupClientSecret = clientSecret
        }
        if let applePayContext = applePayContext(for: paymentRequest, client: client) {
            confirmApplePayRetrieveApiClient = applePayContext.apiClient
            DispatchQueue.main.async {
                applePayContext.presentApplePay(completion: nil)
            }
        } else {
            resetConfirmApplePayState()
            resolve(Errors.createError(ErrorType.Failed, "Payment not completed"))
        }
    }

    @objc(confirmPlatformPayDeferred:isPaymentIntent:client:resolver:rejecter:)
    public func confirmPlatformPayDeferred(
        params: NSDictionary,
        isPaymentIntent: Bool,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let applePayPatams = params["applePay"] as? NSDictionary else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide the `applePay` parameter."))
            return
        }
        let (error, paymentRequest) = ApplePayUtils.createPaymentRequest(
            merchantIdentifier: merchantIdentifier(for: client),
            params: applePayPatams
        )
        guard let paymentRequest = paymentRequest else {
            resolve(error)
            return
        }

        if self.confirmApplePayResolver != nil {
            resolve(Errors.createError(ErrorType.Failed, "Apple Pay is already in progress"))
            return
        }

        self.applePaySummaryItems = paymentRequest.paymentSummaryItems
        self.applePayShippingMethods = paymentRequest.shippingMethods ?? []
        self.applePayShippingAddressErrors = nil
        self.applePayCouponCodeErrors = nil
        self.orderTrackingHandler = nil
        self.confirmApplePayResolver = resolve
        self.confirmApplePayUsesDeferredIntent = true
        self.confirmApplePayIsPaymentIntent = isPaymentIntent
        self.confirmApplePayPaymentClientSecret = nil
        self.confirmApplePaySetupClientSecret = nil

        if let applePayContext = applePayContext(for: paymentRequest, client: client) {
            confirmApplePayRetrieveApiClient = applePayContext.apiClient
            DispatchQueue.main.async {
                applePayContext.presentApplePay(completion: nil)
            }
        } else {
            resetConfirmApplePayState()
            resolve(Errors.createError(ErrorType.Failed, "Payment not completed"))
        }
    }

    func resetConfirmApplePayState() {
        confirmApplePayResolver = nil
        confirmApplePayPaymentClientSecret = nil
        confirmApplePaySetupClientSecret = nil
        confirmApplePayUsesDeferredIntent = false
        confirmApplePayIsPaymentIntent = true
        confirmApplePayRetrieveApiClient = nil
        platformPayIntentCreationCallback = nil
        confirmApplePayPaymentMethod = nil
    }

    /// An Apple Pay context that confirms on the call's own client whenever it passes one.
    func applePayContext(for paymentRequest: PKPaymentRequest, client: NSDictionary?) -> STPApplePayContext? {
        let applePayContext = STPApplePayContext(paymentRequest: paymentRequest, delegate: self)
        applePayContext?.apiClient = CallAPIClients.client(for: client)
        return applePayContext
    }

    @objc(createPaymentMethod:options:client:resolver:rejecter:)
    public func createPaymentMethod(
        params: NSDictionary,
        options: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if rejectIfNotInstalled(resolve) {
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
            CallAPIClients.client(for: client).createPaymentMethod(with: paymentMethodParams) { paymentMethod, error in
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

    @objc(createToken:client:resolver:rejecter:)
    public func createToken(
        params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if rejectIfNotInstalled(resolve) {
            return
        }
        guard let type = params["type"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "type parameter is required"))
            return
        }

        let apiClient = CallAPIClients.client(for: client)
        // TODO: Consider moving this to its own class when more types are supported.
        switch type {
        case "BankAccount":
            createTokenFromBankAccount(params: params, apiClient: apiClient, resolver: resolve, rejecter: reject)
        case "Card":
            createTokenFromCard(params: params, apiClient: apiClient, resolver: resolve, rejecter: reject)
        case "Pii":
            createTokenFromPii(params: params, apiClient: apiClient, resolver: resolve, rejecter: reject)
        default:
            resolve(Errors.createError(ErrorType.Failed, type + " type is not supported yet"))
        }
    }

    func createTokenFromBankAccount(
        params: NSDictionary,
        apiClient: STPAPIClient,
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

        apiClient.createToken(withBankAccount: bankAccountParams) { token, error in
            if let token = token {
                resolve(Mappers.createResult("token", Mappers.mapFromToken(token: token)))
            } else {
                resolve(Errors.createError(ErrorType.Failed, error as NSError?))
            }
        }
    }

    func createTokenFromPii(
        params: NSDictionary,
        apiClient: STPAPIClient,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let personalId = params["personalId"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "personalId parameter is required"))
            return
        }

        apiClient.createToken(withPersonalIDNumber: personalId) { token, error in
            if let token = token {
                resolve(Mappers.createResult("token", Mappers.mapFromToken(token: token)))
            } else {
                resolve(Errors.createError(ErrorType.Failed, error as NSError?))
            }
        }
    }

    func createTokenFromCard(
        params: NSDictionary,
        apiClient: STPAPIClient,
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

        apiClient.createToken(withCard: cardSourceParams) { token, error in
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
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ){
        if !claimPaymentHandler(resolve) { return }
        if rejectNonProcessClient(client, surface: "handleNextAction", resolve: resolve) {
            releasePaymentHandler()
            return
        }
        STPPaymentHandler.shared().handleNextAction(forPayment: paymentIntentClientSecret, with: self, returnURL: returnURL) { status, paymentIntent, handleActionError in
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
                    resolve(Errors.createError(ErrorType.Unknown, "Cannot complete payment"))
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
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ){
        if !claimPaymentHandler(resolve) { return }
        if rejectNonProcessClient(client, surface: "handleNextActionForSetup", resolve: resolve) {
            releasePaymentHandler()
            return
        }
        STPPaymentHandler.shared().handleNextAction(forSetupIntent: setupIntentClientSecret, with: self, returnURL: returnURL) { status, setupIntent, handleActionError in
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
                    resolve(Errors.createError(ErrorType.Unknown, "Cannot complete setup"))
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
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if !claimPaymentHandler(resolve) { return }
        if rejectNonProcessClient(client, surface: "confirmPayment", resolve: resolve) {
            releasePaymentHandler()
            return
        }

        let paymentMethodData = params?["paymentMethodData"] as? NSDictionary
        let (missingPaymentMethodError, paymentMethodType) = getPaymentMethodType(params: params)
        if missingPaymentMethodError != nil {
            releasePaymentHandler()
            resolve(missingPaymentMethodError)
            return
        }

        let (error, paymentIntentParams) = createPaymentIntentParams(
            paymentIntentClientSecret: paymentIntentClientSecret,
            paymentMethodType: paymentMethodType,
            paymentMethodData: paymentMethodData,
            options: options,
            client: client
        )

        if error != nil {
            releasePaymentHandler()
            resolve(error)
            return
        }
        self.confirmPaymentResolver = resolve
        self.confirmPaymentClientSecret = paymentIntentClientSecret
        STPPaymentHandler.shared().confirmPayment(paymentIntentParams, with: self) { status, paymentIntent, error in
            self.onCompleteConfirmPayment(status: status, paymentIntent: paymentIntent, error: error)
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
        options: NSDictionary,
        client: NSDictionary? = nil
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
        } else if let urlScheme = urlScheme(for: client) {
            paymentIntentParams.returnURL = Mappers.mapToReturnURL(urlScheme: urlScheme)
        }
        paymentIntentParams.shipping = Mappers.mapToShippingDetails(shippingDetails: paymentMethodData?["shippingDetails"] as? NSDictionary)

        return (err, paymentIntentParams)
    }

    func createSetupIntentParams(
        setupIntentClientSecret: String,
        paymentMethodType: STPPaymentMethodType,
        paymentMethodData: NSDictionary?,
        options: NSDictionary,
        client: NSDictionary? = nil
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
        } else if let urlScheme = urlScheme(for: client) {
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
        if rejectIfNotInstalled(resolve) {
            return
        }
        CallAPIClients.client(for: client).retrievePaymentIntent(withClientSecret: clientSecret) { (paymentIntent, error) in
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
        if rejectIfNotInstalled(resolve) {
            return
        }
        CallAPIClients.client(for: client).retrieveSetupIntent(withClientSecret: clientSecret) { (setupIntent, error) in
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

    @objc(configureOrderTracking:orderIdentifier:webServiceUrl:authenticationToken:resolver:rejecter:)
    public func configureOrderTracking(
        orderTypeIdentifier: String,
        orderIdentifier: String,
        webServiceUrl: String,
        authenticationToken: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        #if compiler(>=5.7)
        if #available(iOS 16.0, *) {
            if let orderTrackingHandler = self.orderTrackingHandler {
                if let url = URL(string: webServiceUrl) {
                    orderTrackingHandler.result.orderDetails = PKPaymentOrderDetails(
                        orderTypeIdentifier: orderTypeIdentifier,
                        orderIdentifier: orderIdentifier,
                        webServiceURL: url,
                        authenticationToken: authenticationToken)
                }
                orderTrackingHandler.handler(orderTrackingHandler.result)
                self.orderTrackingHandler = nil
            }
        }
        #endif
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        settleConfirmPayment(Errors.createError(ErrorType.Canceled, "FPX Payment has been canceled"))
    }

    func claimPaymentHandler(_ resolve: @escaping RCTPromiseResolveBlock) -> Bool {
        paymentHandlerLock.lock()
        let busy = paymentHandlerInFlight || confirmPaymentResolver != nil
        if !busy {
            paymentHandlerInFlight = true
        }
        paymentHandlerLock.unlock()
        if busy {
            resolve(Errors.createError(ErrorType.Failed, "A confirmation is already in progress"))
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
                value = nil
            }
        @unknown default:
            value = Errors.createError(ErrorType.Unknown, "Cannot complete the payment")
        }
        settleConfirmPayment(value)
    }

    struct ConfirmationError: Error, LocalizedError {
        private var errorMessage: String
        init(errorMessage: String) {
            self.errorMessage = errorMessage
        }
        public var errorDescription: String? {
            return errorMessage
        }
    }
}

public func findViewControllerPresenter(from uiViewController: UIViewController) -> UIViewController {
    // Note: creating a UIViewController inside here results in a nil window
    // This is a bit of a hack: We traverse the view hierarchy looking for the most reasonable VC to present from.
    // A VC hosted within a SwiftUI cell, for example, doesn't have a parent, so we need to find the UIWindow.
    var presentingViewController: UIViewController =
        uiViewController.view.window?.rootViewController ?? uiViewController

    // Find the most-presented UIViewController
    while let presented = presentingViewController.presentedViewController {
        presentingViewController = presented
    }

    return presentingViewController
}

extension StripeSdkImpl: STPAuthenticationContext {
    public func authenticationPresentingViewController() -> UIViewController {
        return findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
    }
}
