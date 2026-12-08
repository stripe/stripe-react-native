import AuthenticationServices
import Foundation
import PassKit
import React
import Stripe
@_spi(ReactNativeSDK) import StripeCore
import StripeFinancialConnections
@_spi(ReactNativeSDK) import StripePayments
@_spi(ReactNativeSDK) import StripePaymentsUI
import StripeReactNativeCore
import UIKit
#if canImport(StripeCryptoOnramp)
@_spi(CryptoOnrampAlpha) import StripeCryptoOnramp
@_spi(LinkControllerPreview) @_spi(CryptoOnrampAlpha) @_spi(ReactNativeSDK) @_spi(AppearanceAPIAdditionsPreview) import StripePaymentSheet
#else
@_spi(LinkControllerPreview) @_spi(ReactNativeSDK) import StripePaymentSheet
#endif

@available(iOS 13.0, *)
class ASWebAuthenticationPresentationContextProvider: NSObject, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return RCTKeyWindow() ?? ASPresentationAnchor()
    }
}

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
    var paymentSheetIntentCreationCallback: ((Result<String, Error>) -> Void)?
    var paymentSheetConfirmationTokenIntentCreationCallback: ((Result<String, Error>) -> Void)?

    @objc public var urlScheme: String? {
        get { StripeClientHolder.urlScheme }
        set { StripeClientHolder.setUrlScheme(newValue) }
    }

    func urlScheme(for client: NSDictionary?) -> String? {
        guard let client, client["publishableKey"] is String else {
            return StripeClientHolder.urlScheme
        }
        return (client["urlScheme"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    func merchantIdentifier(for client: NSDictionary?) -> String? {
        guard let client, client["publishableKey"] is String else {
            return StripeClientHolder.merchantIdentifier
        }
        return (client["merchantIdentifier"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    var confirmPaymentResolver: RCTPromiseResolveBlock?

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

#if canImport(StripeCryptoOnramp)
    private let onrampLock = NSLock()
    private var onrampCoordinatorStorage: CryptoOnrampCoordinating?
    private var onrampClientStorage: NSDictionary?

    var cryptoOnrampCoordinator: CryptoOnrampCoordinating? {
        get { onrampLock.withLock { onrampCoordinatorStorage } }
        set { onrampLock.withLock { onrampCoordinatorStorage = newValue } }
    }

    var storedOnrampClient: NSDictionary? {
        get { onrampLock.withLock { onrampClientStorage } }
        set { onrampLock.withLock { onrampClientStorage = newValue } }
    }

    @MainActor private var onrampConfigureGeneration = 0
    var createOnrampCoordinator: (STPAPIClient, Mappers.OnrampConfiguration, [SDKVersion]) async throws -> CryptoOnrampCoordinating = {
        apiClient, configuration, additionalSDKVersions in
        try await CryptoOnrampCoordinator.create(
            apiClient: apiClient,
            appearance: configuration.appearance,
            cryptoCustomerID: configuration.cryptoCustomerId,
            additionalSDKVersions: additionalSDKVersions,
            countryHint: configuration.countryHint,
            linkCardBrandAcceptance: configuration.linkCardBrandAcceptance
        )
    }
    var cryptoOnrampCheckoutClientSecretContinuation: CheckedContinuation<String, Error>?

    private var onrampAdditionalSDKVersions: [SDKVersion] {
        guard let version = STPAPIClient.shared.appInfo?.version, !version.isEmpty else {
            return []
        }

        return [SDKVersion(name: "stripe-react-native", version: version)]
    }
#endif

    var embeddedInstance: EmbeddedPaymentElement?
    var embeddedController: EmbeddedController?
    lazy var embeddedInstanceDelegate = StripeSdkEmbeddedPaymentElementDelegate(sdkImpl: self)

    var authenticationSession: ASWebAuthenticationSession?
    var authenticationContextProvider: Any?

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

    static let authenticatedWebViewReturnURLScheme = "stripe-connect"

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
                        session.flowController = nil
                        if session === self.paymentSheetSession {
                            self.paymentSheetFlowController = nil
                        }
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
                        session.sheet = nil
                        if session === self.paymentSheetSession {
                            self.paymentSheet = nil
                        }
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
    func installedProcessSnapshot() -> StripeClientHolder.Process? {
        let process = StripeClientHolder.process
        guard let process, !process.publishableKey.isEmpty else { return nil }
        return process
    }

    func rejectIfNotInstalled(_ resolve: RCTPromiseResolveBlock) -> Bool {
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
    private func rejectNonProcessClient(_ client: NSDictionary?, surface: String, resolve: RCTPromiseResolveBlock) -> Bool {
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
        if rejectNonProcessClient(client, surface: "confirmSetupIntent", resolve: resolve) { return }
        let paymentMethodData = params["paymentMethodData"] as? NSDictionary
        let type = Mappers.mapToPaymentMethodType(type: params["paymentMethodType"] as? String)
        guard let paymentMethodType = type else {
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
            resolve(err)
            return
        }

        STPPaymentHandler.shared().confirmSetupIntent(setupIntentParams, with: self) { status, setupIntent, error in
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
        if rejectNonProcessClient(client, surface: "handleNextAction", resolve: resolve) { return }
        STPPaymentHandler.shared().handleNextAction(forPayment: paymentIntentClientSecret, with: self, returnURL: returnURL) { status, paymentIntent, handleActionError in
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
        if rejectNonProcessClient(client, surface: "handleNextActionForSetup", resolve: resolve) { return }
        STPPaymentHandler.shared().handleNextAction(forSetupIntent: setupIntentClientSecret, with: self, returnURL: returnURL) { status, setupIntent, handleActionError in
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
                }
            @unknown default:
                resolve(Errors.createError(ErrorType.Unknown, "Cannot complete setup"))
            }
        }
    }

    @objc(collectBankAccount:clientSecret:params:client:resolver:rejecter:)
    public func collectBankAccount(
        isPaymentIntent: Bool,
        clientSecret: NSString,
        params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if rejectNonProcessClient(client, surface: "collectBankAccount", resolve: resolve) { return }
        let paymentMethodData = params["paymentMethodData"] as? NSDictionary
        let type = Mappers.mapToPaymentMethodType(type: params["paymentMethodType"] as? String)
        if type != STPPaymentMethodType.USBankAccount {
            resolve(Errors.createError(ErrorType.Failed, "collectBankAccount currently only accepts the USBankAccount payment method type."))
            return
        }

        guard let billingDetails = paymentMethodData?["billingDetails"] as? [String: Any?], let name = billingDetails["name"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide a name when collecting US bank account details."))
            return
        }

        if name.isEmpty {
            resolve(Errors.createError(ErrorType.Failed, "You must provide a name when collecting US bank account details."))
            return
        }

        let collectParams = STPCollectBankAccountParams.collectUSBankAccountParams(
            with: name,
            email: billingDetails["email"] as? String
        )

        let connectionsReturnURL: String?
        if let urlScheme = urlScheme(for: client) {
            connectionsReturnURL = Mappers.mapToFinancialConnectionsReturnURL(urlScheme: urlScheme)
        } else {
            connectionsReturnURL = nil
        }

        let onEvent = { [weak self] (event: FinancialConnectionsEvent) in
            let mappedEvent = Mappers.financialConnectionsEventToMap(event)
            self?.emitter?.emitOnFinancialConnectionsEvent(mappedEvent)
        }

        let style = STPBankAccountCollectorUserInterfaceStyle(from: params)
        let preCollectedConsent: FinancialConnectionsPreCollectedConsent?
        do {
            preCollectedConsent = try FinancialConnections.mapToPreCollectedConsent(params)
        } catch {
            resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
            return
        }

        if isPaymentIntent {
            let completion: (STPPaymentIntent?, NSError?) -> Void = { intent, error in
                if let error = error {
                    resolve(Errors.createError(ErrorType.Failed, error as NSError))
                    return
                }

                if let intent = intent {
                    if intent.status == .requiresPaymentMethod {
                        resolve(Errors.createError(ErrorType.Canceled, "Bank account collection was canceled."))
                    } else {
                        resolve(
                            Mappers.createResult("paymentIntent", Mappers.mapFromPaymentIntent(paymentIntent: intent))
                        )
                    }
                } else {
                    resolve(Errors.createError(ErrorType.Unknown, "There was unexpected error while collecting bank account information."))
                }
            }
            DispatchQueue.main.async {
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                STPBankAccountCollector(style: style).collectBankAccountForPayment(
                    clientSecret: clientSecret as String,
                    returnURL: connectionsReturnURL,
                    params: collectParams,
                    preCollectedConsent: preCollectedConsent,
                    from: presenter,
                    onEvent: onEvent,
                    completion: completion
                )
            }
        } else {
            let completion: (STPSetupIntent?, NSError?) -> Void = { intent, error in
                if let error = error {
                    resolve(Errors.createError(ErrorType.Failed, error as NSError))
                    return
                }

                if let intent = intent {
                    if intent.status == .requiresPaymentMethod {
                        resolve(Errors.createError(ErrorType.Canceled, "Bank account collection was canceled."))
                    } else {
                        resolve(
                            Mappers.createResult("setupIntent", Mappers.mapFromSetupIntent(setupIntent: intent))
                        )
                    }
                } else {
                    resolve(Errors.createError(ErrorType.Unknown, "There was unexpected error while collecting bank account information."))
                }
            }
            DispatchQueue.main.async {
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                STPBankAccountCollector(style: style).collectBankAccountForSetup(
                    clientSecret: clientSecret as String,
                    returnURL: connectionsReturnURL,
                    params: collectParams,
                    preCollectedConsent: preCollectedConsent,
                    from: presenter,
                    onEvent: onEvent,
                    completion: completion
                )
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
        if rejectNonProcessClient(client, surface: "confirmPayment", resolve: resolve) { return }
        if confirmPaymentResolver != nil {
            resolve(Errors.createError(ErrorType.Failed, "A confirmation is already in progress"))
            return
        }

        let paymentMethodData = params?["paymentMethodData"] as? NSDictionary
        let (missingPaymentMethodError, paymentMethodType) = getPaymentMethodType(params: params)
        if missingPaymentMethodError != nil {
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

    @objc(verifyMicrodeposits:clientSecret:params:client:resolver:rejecter:)
    public func verifyMicrodeposits(
        isPaymentIntent: Bool,
        clientSecret: NSString,
        params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if rejectIfNotInstalled(resolve) {
            return
        }
        let amounts = params["amounts"] as? NSArray
        let descriptorCode = params["descriptorCode"] as? String

        if amounts != nil && descriptorCode != nil || amounts == nil && descriptorCode == nil {
            resolve(Errors.createError(ErrorType.Failed, "You must provide either amounts OR descriptorCode, not both."))
            return
        }

        let apiClient = CallAPIClients.client(for: client)
        if let amounts = amounts {
            if amounts.count != 2 {
                resolve(Errors.createError(ErrorType.Failed, "Expected 2 integers in the amounts array, but received " + String(amounts.count)))
                return
            }
            if isPaymentIntent {
                apiClient.verifyPaymentIntentWithMicrodeposits(
                    clientSecret: clientSecret as String,
                    firstAmount: amounts[0] as! Int,
                    secondAmount: amounts[1] as! Int,
                    completion: onCompletePaymentVerification
                )
            } else {
                apiClient.verifySetupIntentWithMicrodeposits(
                    clientSecret: clientSecret as String,
                    firstAmount: amounts[0] as! Int,
                    secondAmount: amounts[1] as! Int,
                    completion: onCompleteSetupVerification
                )
            }
        } else if let descriptorCode = descriptorCode {
            if isPaymentIntent {
                apiClient.verifyPaymentIntentWithMicrodeposits(
                    clientSecret: clientSecret as String,
                    descriptorCode: descriptorCode,
                    completion: onCompletePaymentVerification
                )
            } else {
                apiClient.verifySetupIntentWithMicrodeposits(
                    clientSecret: clientSecret as String,
                    descriptorCode: descriptorCode,
                    completion: onCompleteSetupVerification
                )
            }
        }

        func onCompletePaymentVerification(intent: STPPaymentIntent?, error: Error?) {
            if error != nil {
                resolve(Errors.createError(ErrorType.Failed, error as NSError?))
            } else {
                resolve(Mappers.createResult("paymentIntent", Mappers.mapFromPaymentIntent(paymentIntent: intent!)))
            }
        }
        func onCompleteSetupVerification(intent: STPSetupIntent?, error: Error?) {
            if error != nil {
                resolve(Errors.createError(ErrorType.Failed, error as NSError?))
            } else {
                resolve(Mappers.createResult("setupIntent", Mappers.mapFromSetupIntent(setupIntent: intent!)))
            }
        }
    }

    @objc(canAddCardToWallet:resolver:rejecter:)
    public func canAddCardToWallet(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        PushProvisioningUtils.canAddCardToWallet(
            primaryAccountIdentifier: params["primaryAccountIdentifier"] as? String ?? "",
            testEnv: params["testEnv"] as? Bool ?? false,
            hasPairedAppleWatch: params["hasPairedAppleWatch"]  as? Bool ?? false)
        { canAddCard, status in
            resolve([
                "canAddCard": canAddCard,
                "details": ["status": status?.rawValue],
            ])
        }
    }

    @objc(isCardInWallet:resolver:rejecter:)
    public func isCardInWallet(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let last4 = params["cardLastFour"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "You must provide `cardLastFour`"))
            return
        }
        resolve(["isInWallet": PushProvisioningUtils.getPassLocation(last4: last4) != nil])
    }

    @objc(collectBankAccountToken:params:client:resolver:rejecter:)
    public func collectBankAccountToken(
        clientSecret: String,
        params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if STPAPIClient.shared.publishableKey == nil {
            resolve(Errors.MISSING_INIT_ERROR)
            return
        }
        let returnURL: String?
        if let urlScheme = urlScheme(for: client) {
            returnURL = Mappers.mapToFinancialConnectionsReturnURL(urlScheme: urlScheme)
        } else {
            returnURL = nil
        }

        let configuration = FinancialConnectionsSheet.Configuration(from: params)

        let onEvent = { [weak self] (event: FinancialConnectionsEvent) in
            let mappedEvent = Mappers.financialConnectionsEventToMap(event)
            self?.emitter?.emitOnFinancialConnectionsEvent(mappedEvent)
        }

        let apiClient = FinancialConnections.apiClient(
            client: client,
            connectedAccountId: params["connectedAccountId"] as? String
        )

        let preCollectedConsent: FinancialConnectionsPreCollectedConsent?
        do {
            preCollectedConsent = try FinancialConnections.mapToPreCollectedConsent(params)
        } catch {
            resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
            return
        }

        FinancialConnections.presentForToken(
            withClientSecret: clientSecret,
            returnURL: returnURL,
            configuration: configuration,
            apiClient: apiClient,
            preCollectedConsent: preCollectedConsent,
            onEvent: onEvent,
            resolve: resolve
        )
    }

    @objc(collectFinancialConnectionsAccounts:params:client:resolver:rejecter:)
    public func collectFinancialConnectionsAccounts(
        clientSecret: String,
        params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if STPAPIClient.shared.publishableKey == nil {
            resolve(Errors.MISSING_INIT_ERROR)
            return
        }
        let returnURL: String?
        if let urlScheme = urlScheme(for: client) {
            returnURL = Mappers.mapToFinancialConnectionsReturnURL(urlScheme: urlScheme)
        } else {
            returnURL = nil
        }

        let configuration = FinancialConnectionsSheet.Configuration(from: params)

        let onEvent = { [weak self] (event: FinancialConnectionsEvent) in
            let mappedEvent = Mappers.financialConnectionsEventToMap(event)
            self?.emitter?.emitOnFinancialConnectionsEvent(mappedEvent)
        }

        let apiClient = FinancialConnections.apiClient(
            client: client,
            connectedAccountId: params["connectedAccountId"] as? String
        )

        let preCollectedConsent: FinancialConnectionsPreCollectedConsent?
        do {
            preCollectedConsent = try FinancialConnections.mapToPreCollectedConsent(params)
        } catch {
            resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
            return
        }

        FinancialConnections.present(
            withClientSecret: clientSecret,
            returnURL: returnURL,
            configuration: configuration,
            apiClient: apiClient,
            preCollectedConsent: preCollectedConsent,
            onEvent: onEvent,
            resolve: resolve
        )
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

#if canImport(StripeCryptoOnramp)
    @objc(configureOnramp:client:resolver:rejecter:)
    public func configureOnramp(
        config: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        let configuration = Mappers.mapToOnrampConfiguration(config)
        let apiClient = CallAPIClients.client(for: client)
        let additionalSDKVersions = onrampAdditionalSDKVersions

        Task { @MainActor in
            onrampConfigureGeneration += 1
            let generation = onrampConfigureGeneration
            do {
                let coordinator = try await createOnrampCoordinator(apiClient, configuration, additionalSDKVersions)
                // An earlier configure that finishes last must not replace the latest one's coordinator.
                if generation == onrampConfigureGeneration {
                    storeConfiguredOnramp(coordinator, client: client)
                }
                resolve([:])  // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(hasLinkAccount:resolver:rejecter:)
    public func hasLinkAccount(
        email: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let hasLinkAccount = try await coordinator.hasLinkAccount(with: email)
                resolve(["hasLinkAccount": hasLinkAccount])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(registerLinkUser:resolver:rejecter:)
    public func registerLinkUser(
        info: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        let email = info["email"] as? String ?? ""
        let phone = info["phone"] as? String ?? ""
        let country = info["country"] as? String ?? ""
        let fullName = info["fullName"] as? String

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let customerId = try await coordinator.registerLinkUser(email: email, fullName: fullName, phone: phone, country: country)
                resolve(["customerId": customerId])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(authenticateUserWithToken:resolver:rejecter:)
    public func authenticateUserWithToken(
        _ linkAuthTokenClientSecret: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            if rejectNonProcessClient(storedOnrampClient, surface: "authenticateUserWithToken", resolve: resolve) { return }
            do {
                try await coordinator.authenticateUserWithToken(linkAuthTokenClientSecret)
                resolve([:])  // Return empty object on success
            } catch {
                if let onrampError = error as? CryptoOnrampCoordinator.Error,
                   case let .seamlessSignInTokenInvalid(reason) = onrampError {
                    let errorResult = Errors.createError(ErrorType.Failed, reason ?? onrampError.localizedDescription)
                    resolve(["error": errorResult["error"]!])
                    return
                }

                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(registerWalletAddress:network:resolver:rejecter:)
    public func registerWalletAddress(
        address: String,
        network: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        guard let cryptoNetwork = CryptoNetwork(rawValue: network as String) else {
            let errorResult = Errors.createError(ErrorType.Unknown, "Invalid network: \(network)")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                try await coordinator.registerWalletAddress(walletAddress: address, network: cryptoNetwork)
                resolve([:])  // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(deleteWalletAddress:resolver:rejecter:)
    public func deleteWalletAddress(
        walletId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                try await coordinator.deleteWalletAddress(walletId: walletId)
                resolve([:])  // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(getWalletOwnershipChallenge:network:resolver:rejecter:)
    public func getWalletOwnershipChallenge(
        walletAddress: String,
        network: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        guard let cryptoNetwork = CryptoNetwork(rawValue: network) else {
            let errorResult = Errors.createError(ErrorType.Unknown, "Invalid network: \(network)")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let challenge = try await coordinator.getWalletOwnershipChallenge(
                    walletAddress: walletAddress,
                    network: cryptoNetwork
                )
                resolve(["challenge": Mappers.mapFromWalletOwnershipChallenge(challenge)])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(submitWalletOwnershipSignature:signature:resolver:rejecter:)
    public func submitWalletOwnershipSignature(
        challengeId: String,
        signature: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let consumerWallet = try await coordinator.submitWalletOwnershipSignature(
                    challengeId: challengeId,
                    signature: signature
                )
                resolve(["consumerWallet": Mappers.mapFromCryptoConsumerWallet(consumerWallet)])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(attachKycInfo:resolver:rejecter:)
    public func attachKycInfo(
        info: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        guard let kycInfoDictionary = info as? [String: Any] else {
            let errorResult = Errors.createError(ErrorType.Failed, "Unexpected format of KYC info dictionary. Expected String keys.")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let kycInfo = try Mappers.mapToKycInfo(kycInfoDictionary)
                try await coordinator.attachKYCInfo(info: kycInfo)
                resolve([:])  // Return empty object on success
            } catch {
                if let kycInfoError = error as? Mappers.KycInfoError, case let .invalidField(field) = kycInfoError {
                    let errorResult = Errors.createError(ErrorType.Unknown, "Invalid format for field: \(field)")
                    resolve(["error": errorResult["error"]!])
                } else {
                    let errorResult = OnrampErrors.createFailedError(error)
                    resolve(["error": errorResult["error"]!])
                }
            }
        }
    }

    @objc(retrieveMissingIdentifiers:rejecter:)
    public func retrieveMissingIdentifiers(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let requirements = try await coordinator.retrieveMissingIdentifiers()
                resolve(Mappers.mapFromComplianceIdentifierRequirements(requirements))
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(submitIdentifiers:resolver:rejecter:)
    public func submitIdentifiers(
        identifiers: NSArray,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        guard let identifierDictionaries = identifiers as? [[String: Any]] else {
            let errorResult = Errors.createError(ErrorType.Failed, "Unexpected format of identifiers array. Expected dictionaries with String keys.")
            resolve(["error": errorResult["error"]!])
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let complianceIdentifiers = try identifierDictionaries.map(Mappers.mapToComplianceIdentifier)
                let result = try await coordinator.submitIdentifiers(complianceIdentifiers)
                resolve(Mappers.mapFromSubmitIdentifiersResult(result))
            } catch {
                if let identifierError = error as? Mappers.ComplianceIdentifierError,
                   case let .invalidField(field) = identifierError {
                    let errorResult = Errors.createError(ErrorType.Unknown, "Invalid format for field: \(field)")
                    resolve(["error": errorResult["error"]!])
                } else {
                    let errorResult = OnrampErrors.createFailedError(error)
                    resolve(["error": errorResult["error"]!])
                }
            }
        }
    }

    @objc(presentUserAttestation:rejecter:)
    public func presentUserAttestation(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.presentUserAttestation(from: presentingViewController)
                switch result {
                case .confirmed:
                    resolve(["status": "Confirmed"])
                case .canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "User attestation was canceled")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(fulfillKycRequirements:rejecter:)
    public func fulfillKycRequirements(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.fulfillKYCRequirements(from: presenter)
                resolve(Mappers.mapFromFulfillKYCRequirementsResult(result))
            } catch {
                resolve(OnrampErrors.createFailedError(error))
            }
        }
    }

    @objc(presentTermsAndConditionsIfNeeded:rejecter:)
    public func presentTermsAndConditionsIfNeeded(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.presentTermsAndConditionsIfNeeded(from: presenter)
                resolve(Mappers.mapFromPartnerTermsResult(result))
            } catch {
                resolve(OnrampErrors.createFailedError(error))
            }
        }
    }

    @objc(presentTermsOfServiceIfNeeded:rejecter:)
    public func presentTermsOfServiceIfNeeded(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                let result = try await coordinator.presentTermsOfServiceIfNeeded(from: presenter)
                resolve(Mappers.mapFromPartnerTermsResult(result))
            } catch {
                resolve(OnrampErrors.createFailedError(error))
            }
        }
    }

    @objc(presentKycInfoVerification:resolver:rejecter:)
    public func presentKycInfoVerification(
        updatedAddressDictionary: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        let updatedAddress: Address?
        if let updatedAddressDictionary {
            guard let typedDictionary = updatedAddressDictionary as? [String: String] else {
                let errorResult = Errors.createError(ErrorType.Failed, "Unexpected format of address dictionary. Expected String keys and values.")
                resolve(["error": errorResult["error"]!])
                return
            }

            updatedAddress = Mappers.mapToKycAddress(typedDictionary)
        } else {
            updatedAddress = nil
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.verifyKYCInfo(updatedAddress: updatedAddress, from: presentingViewController)
                switch result {
                case .confirmed:
                    resolve(["status": "Confirmed"])
                case .updateAddress:
                    resolve(["status": "UpdateAddress"])
                case .canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "KYC info verification was cancelled")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(updatePhoneNumber:resolver:rejecter:)
    public func updatePhoneNumber(
        phone: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                try await coordinator.updatePhoneNumber(to: phone)
                resolve([:]) // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(logout:rejecter:)
    public func logout(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                try await coordinator.logOut()
                resolve([:]) // Return empty object on success
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(verifyIdentity:rejecter:)
    public func verifyIdentity(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.verifyIdentity(from: presentingViewController)
                switch result {
                case .completed:
                    resolve([:])  // Return empty object on success
                case .canceled:
                    resolve(["error": Errors.createError(ErrorType.Canceled, "Identity verification was cancelled")["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(collectPaymentMethod:platformPayParams:resolver:rejecter:)
    public func collectPaymentMethod(
        paymentMethod: String,
        platformPayParams: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }
        // Not-configured must win over the Apple Pay merchant-id check below.
        if rejectIfOnrampNotConfigured(resolve) {
            return
        }

        var paymentMethodType: PaymentMethodType?
        switch paymentMethod {
        case "Card":
            paymentMethodType = .card
        case "BankAccount":
            paymentMethodType = .bankAccount
        case "CardAndBankAccount":
            paymentMethodType = .cardAndBankAccount
        case "PlatformPay":
            guard let applePayParams = platformPayParams["applePay"] as? NSDictionary else {
                resolve(Errors.createError(ErrorType.Failed, "You must provide the `applePay` parameter."))
                return
            }
            let (error, paymentRequest) = ApplePayUtils.createPaymentRequest(merchantIdentifier: merchantIdentifier, params: applePayParams)
            guard let paymentRequest else {
                resolve(Errors.createError(ErrorType.Failed, "Unable to create Apple Pay payment request: \(String(describing: error))"))
                return
            }
            paymentMethodType = .applePay(paymentRequest: paymentRequest)
        default:
            resolve(Errors.createError(ErrorType.Failed, "Unsupported payment method: \(paymentMethod)"))
            return
        }

        guard let paymentMethodType else {
            // In all non-assignment branches above, we've already called `resolve` with error, so simply return.
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let result = try await coordinator.collectPaymentMethod(type: paymentMethodType, from: presentingViewController)
                switch result {
                case .canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "Payment collection was cancelled")
                    resolve(["error": errorResult["error"]!])
                case .completed(let displayData, let kycInfo):
                    var response: [String: Any] = ["displayData": Mappers.paymentMethodDisplayDataToMap(displayData)]

                    if let kycInfo {
                        response["kycInfo"] = Mappers.mapFromKycInfo(kycInfo)
                    }

                    resolve(response)
                @unknown default:
                    let errorResult = Errors.createError(ErrorType.Failed, "Received an unexpected payment collection result")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(createCryptoPaymentToken:rejecter:)
    public func createCryptoPaymentToken(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let token = try await coordinator.createCryptoPaymentToken()
                resolve(["cryptoPaymentToken": token])
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(performCheckout:resolver:rejecter:)
    public func performCheckout(
        onrampSessionId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let result = try await coordinator.performCheckout(onrampSessionId: onrampSessionId, authenticationContext: self) { [weak self] onrampSessionId in
                    self?.onrampEmitter?.emitOnCheckoutClientSecretRequested(["onrampSessionId": onrampSessionId])

                    let clientSecret = try await withCheckedThrowingContinuation { [weak self] continuation in
                        self?.cryptoOnrampCheckoutClientSecretContinuation = continuation
                    }

                    return clientSecret
                }
                switch result {
                case .completed:
                    resolve([:]) // Return empty object on success
                case .canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "Checkout was cancelled")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(provideCheckoutClientSecret:)
    public func provideCheckoutClientSecret(clientSecret: String?) {
        if let clientSecret {
            cryptoOnrampCheckoutClientSecretContinuation?.resume(returning: clientSecret)
        } else {
            let error = NSError(
                domain: ErrorType.Failed,
                code: -1,
                userInfo: [NSLocalizedDescriptionKey: "Failed to provide checkout client secret"]
            )
            cryptoOnrampCheckoutClientSecretContinuation?.resume(throwing: error)
        }
        cryptoOnrampCheckoutClientSecretContinuation = nil
    }

    @objc(onrampAuthorize:resolver:rejecter:)
    public func onrampAuthorize(
        linkAuthIntentId: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard isPublishableKeyAvailable(resolve) else {
            return
        }

        Task { @MainActor in
            guard let coordinator = requireOnrampCoordinator(resolve) else {
                return
            }
            do {
                let presentingViewController = await MainActor.run {
                    findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
                }
                let authorizationResult = try await coordinator.authorize(linkAuthIntentId: linkAuthIntentId, from: presentingViewController)
                switch authorizationResult {
                case let .consented(customerId):
                    resolve(["status": "Consented", "customerId": customerId])
                case .denied:
                    resolve(["status": "Denied"])
                case.canceled:
                    let errorResult = Errors.createError(ErrorType.Canceled, "Authorization was cancelled")
                    resolve(["error": errorResult["error"]!])
                }
            } catch {
                let errorResult = OnrampErrors.createFailedError(error)
                resolve(["error": errorResult["error"]!])
            }
        }
    }

    @objc(getCryptoTokenDisplayData:resolver:rejecter:)
    public func getCryptoTokenDisplayData(
        token: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        let label = STPPaymentMethodType.link.displayName

        if let cardDetails = token["card"] as? [String: Any] {
            let brand = cardDetails["brand"] as? String ?? ""
            let funding = cardDetails["funding"] as? String ?? ""
            let last4 = cardDetails["last4"] as? String ?? ""

            let cardBrand = STPCard.brand(from: brand)
            let icon = STPImageLibrary.cardBrandImage(for: cardBrand)
            let brandName = STPCardBrandUtilities.stringFrom(cardBrand)

            let mappedFunding = STPCardFundingType(funding)
            let formattedBrandName = String(format: mappedFunding.displayNameWithBrand, brandName ?? "")
            let sublabel = "\(formattedBrandName) •••• \(last4)"

            let result = PaymentMethodDisplayData(paymentMethodType: .card, icon: icon, label: label, sublabel: sublabel)
            let displayData = Mappers.paymentMethodDisplayDataToMap(result)

            resolve(["displayData": displayData])
        } else if let bankDetails = token["us_bank_account"] as? [String: Any] {
            let bankName = bankDetails["bank_name"] as? String ?? ""
            let last4 = bankDetails["last4"] as? String ?? ""

            let iconCode = PaymentSheetImageLibrary.bankIconCode(for: bankName)
            let icon = PaymentSheetImageLibrary.bankIcon(for: iconCode, iconStyle: .filled)
            let sublabel = "\(bankName) •••• \(last4)"

            let result = PaymentMethodDisplayData(paymentMethodType: .bankAccount, icon: icon, label: label, sublabel: sublabel)
            let displayData = Mappers.paymentMethodDisplayDataToMap(result)

            resolve(["displayData": displayData])
        } else {
            let errorResult = Errors.createError(ErrorType.Unknown, "'type' parameter not unknown.")
            resolve(["error": errorResult["error"]!])
        }
    }

    /// Checks for a `publishableKey`. Calls the resolve block with an error when one doesn’t exist.
    /// - Parameter resolve: The resolve block that is called with an error if no `publishableKey` is found.
    /// - Returns: `true` if a `publishableKey` was found. `false` otherwise.
    private func isPublishableKeyAvailable(_ resolve: @escaping RCTPromiseResolveBlock) -> Bool {
        if STPAPIClient.shared.publishableKey == nil {
            resolve(["error": Errors.MISSING_INIT_ERROR["error"]!])
            return false
        } else {
            return true
        }
    }

    /// Resolves the not-configured error before the method returns.
    /// Bridge fixtures read the promise as soon as the call returns, and `Task { @MainActor in }`
    /// runs only after that. The coordinator is stored behind a lock, so this check is safe on the
    /// React Native module queue. A configured call still loads the coordinator with `requireOnrampCoordinator` on the main actor.
    private func rejectIfOnrampNotConfigured(_ resolve: @escaping RCTPromiseResolveBlock) -> Bool {
        guard cryptoOnrampCoordinator == nil else {
            return false
        }
        let errorResult = OnrampErrors.createNotConfiguredError()
        resolve(["error": errorResult["error"]!])
        return true
    }

    private func storeConfiguredOnramp(_ coordinator: CryptoOnrampCoordinating, client: NSDictionary?) {
        onrampLock.withLock {
            onrampCoordinatorStorage = coordinator
            onrampClientStorage = client
        }
    }

    /// Returns the shared `CryptoOnrampCoordinator`, calling the resolve block with an error if CryptoOnramp has not yet been configured.
    /// - Parameter resolve: The resolve block that is called with an error if CryptoOnramp has not yet been configured.
    /// - Returns: The shared `CryptoOnrampCoordinator`, nor `nil` if CryptoOnramp has not yet been configured.
    @MainActor private func requireOnrampCoordinator(_ resolve: @escaping RCTPromiseResolveBlock) -> CryptoOnrampCoordinating? {
        guard let coordinator = cryptoOnrampCoordinator else {
            let errorResult = OnrampErrors.createNotConfiguredError()
            resolve(["error": errorResult["error"]!])
            return nil
        }

        return coordinator
    }
#endif

    @objc(setFinancialConnectionsForceNativeFlow:resolver:rejecter:)
    public func setFinancialConnectionsForceNativeFlow(
        enabled: Bool,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        UserDefaults.standard.set(enabled, forKey: "FINANCIAL_CONNECTIONS_EXAMPLE_APP_ENABLE_NATIVE")
        resolve(nil)
    }

    @objc(openAuthenticatedWebView:url:resolver:rejecter:)
    public func openAuthenticatedWebView(
        id: String,
        url: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let url = URL(string: url) else {
            resolve(Errors.createError(ErrorType.Failed, "Invalid URL"))
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                resolve(Errors.createError(ErrorType.Failed, "StripeSdkImpl instance deallocated"))
                return
            }

            // Create the authentication session with the configured URL scheme
            self.authenticationSession = ASWebAuthenticationSession(
                url: url,
                callbackURLScheme: StripeSdkImpl.authenticatedWebViewReturnURLScheme
            ) { callbackURL, error in
                if let error = error {
                    // User canceled or an error occurred
                    if (error as NSError).code == ASWebAuthenticationSessionError.canceledLogin.rawValue {
                        // User canceled - resolve successfully as this is expected behavior
                        resolve([])
                    } else {
                        resolve(Errors.createError(ErrorType.Failed, error as NSError))
                    }
                } else if let callbackURL = callbackURL {
                    // Return the callback URL
                    let result: [String: Any] = ["url": callbackURL.absoluteString]
                    resolve(result)
                } else {
                    // Session completed successfully without a callback URL
                    resolve([])
                }

                // Clean up the session and context provider
                self.authenticationSession = nil
                self.authenticationContextProvider = nil
            }

            // Configure the session for iOS 13+
            if #available(iOS 13.0, *) {
                let contextProvider = ASWebAuthenticationPresentationContextProvider()
                self.authenticationContextProvider = contextProvider
                self.authenticationSession?.presentationContextProvider = contextProvider
                self.authenticationSession?.prefersEphemeralWebBrowserSession = false
            }

            // Start the session
            guard self.authenticationSession?.start() == true else {
                resolve(Errors.createError(ErrorType.Failed, "Failed to start authentication session"))
                self.authenticationSession = nil
                self.authenticationContextProvider = nil
                return
            }
        }
    }

    @objc(downloadAndShareFile:filename:resolver:rejecter:)
    public func downloadAndShareFile(
        url: String,
        filename: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let url = URL(string: url) else {
            resolve(["success": false, "error": "InvalidURL"])
            return
        }

        let task = URLSession.shared.dataTask(with: url) { [weak self] data, _, error in
            if let error = error {
                resolve(["success": false, "error": "NetworkError", "message": error.localizedDescription])
                return
            }

            guard let data = data else {
                resolve(["success": false, "error": "NoData"])
                return
            }

            // Save to temp directory
            let tempDir = FileManager.default.temporaryDirectory
            let fileName = filename ?? "export.csv"
            let fileURL = tempDir
                .appendingPathComponent(fileName.replacingOccurrences(of: " ", with: "-"))
                .deletingPathExtension()
                .appendingPathExtension("csv")

            do {
                try data.write(to: fileURL)

                // Present share sheet on main thread
                DispatchQueue.main.async { [weak self] in
                    guard let self = self else {
                        // Avoid leaving temp files behind if module is gone
                        try? FileManager.default.removeItem(at: fileURL)
                        resolve(["success": false, "error": "ModuleDeallocated"])
                        return
                    }

                    self.presentShareSheet(fileURL: fileURL) { success in
                        resolve([
                            "success": success
                        ])
                    }
                }
            } catch {
                resolve(["success": false, "error": "FileSystemError", "message": error.localizedDescription])
            }
        }
        task.resume()
    }

    private func presentShareSheet(fileURL: URL, completion: @escaping (Bool) -> Void) {
        guard let rootViewController = RCTKeyWindow()?.rootViewController else {
            // Clean up temp file
            try? FileManager.default.removeItem(at: fileURL)
            completion(false)
            return
        }

        let activityVC = UIActivityViewController(
            activityItems: [fileURL],
            applicationActivities: nil
        )

        // iPad support
        if let popover = activityVC.popoverPresentationController {
            popover.sourceView = rootViewController.view
            popover.sourceRect = CGRect(
                x: rootViewController.view.bounds.midX,
                y: rootViewController.view.bounds.midY,
                width: 0,
                height: 0
            )
            popover.permittedArrowDirections = []
        }

        activityVC.completionWithItemsHandler = { _, completed, _, _ in
            // Clean up temp file after sharing is complete
            try? FileManager.default.removeItem(at: fileURL)
            completion(completed)
        }

        rootViewController.present(activityVC, animated: true)
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        settleConfirmPayment(Errors.createError(ErrorType.Canceled, "FPX Payment has been canceled"))
    }

    func settleConfirmPayment(_ value: Any?) {
        let resolve = confirmPaymentResolver
        confirmPaymentResolver = nil
        confirmPaymentClientSecret = nil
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

func findViewControllerPresenter(from uiViewController: UIViewController) -> UIViewController {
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

extension STPBankAccountCollectorUserInterfaceStyle {
    init(from params: NSDictionary) {
        guard let styleString = params["style"] as? String else {
            self = .automatic
            return
        }

        switch styleString {
        case "automatic":
            self = .automatic
        case "alwaysLight":
            self = .alwaysLight
        case "alwaysDark":
            self = .alwaysDark
        default:
            self = .automatic
        }
    }
}

extension FinancialConnectionsSheet.Configuration {
    init(from params: NSDictionary) {
        let style: FinancialConnectionsSheet.Configuration.UserInterfaceStyle = {
            guard let styleString = params["style"] as? String else {
                return .automatic
            }

            switch styleString {
            case "automatic":
                return .automatic
            case "alwaysLight":
                return .alwaysLight
            case "alwaysDark":
                return .alwaysDark
            default:
                return .automatic
            }
        }()
        self.init(style: style)
    }
}

private extension STPCardFundingType {
    var displayNameWithBrand: String {
        switch self {
        case .credit: String.Localized.Funding.credit
        case .debit: String.Localized.Funding.debit
        case .prepaid: String.Localized.Funding.prepaid
        case .other: String.Localized.Funding.default
        }
    }

    init(_ typeString: String) {
        self = switch typeString {
        case "debit": .debit
        case "credit": .credit
        case "prepaid": .prepaid
        default: .other
        }
    }
}

#if canImport(StripeCryptoOnramp)
protocol CryptoOnrampCoordinating: AnyObject {
    func hasLinkAccount(with email: String) async throws -> Bool
    func registerLinkUser(email: String, fullName: String?, phone: String, country: String) async throws -> String
    func updatePhoneNumber(to phoneNumber: String) async throws
    func authenticateUserWithToken(_ linkAuthTokenClientSecret: String) async throws
    func authorize(linkAuthIntentId: String, from viewController: UIViewController) async throws -> AuthorizationResult
    func attachKYCInfo(info: KycInfo) async throws
    func retrieveMissingIdentifiers() async throws -> ComplianceIdentifierRequirements
    func submitIdentifiers(_ identifiers: [ComplianceIdentifier]) async throws -> SubmitIdentifiersResult
    @MainActor func presentUserAttestation(from viewController: UIViewController) async throws -> UserAttestationResult
    @MainActor func fulfillKYCRequirements(from viewController: UIViewController) async throws -> FulfillKYCRequirementsResult
    @MainActor func presentTermsAndConditionsIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult
    @MainActor func presentTermsOfServiceIfNeeded(from viewController: UIViewController) async throws -> PartnerTermsResult
    func verifyKYCInfo(updatedAddress: Address?, from viewController: UIViewController) async throws -> VerifyKYCResult
    func verifyIdentity(from viewController: UIViewController) async throws -> IdentityVerificationResult
    func registerWalletAddress(walletAddress: String, network: CryptoNetwork) async throws
    func deleteWalletAddress(walletId: String) async throws
    func getWalletOwnershipChallenge(walletAddress: String, network: CryptoNetwork) async throws -> WalletOwnershipChallenge
    func submitWalletOwnershipSignature(challengeId: String, signature: String) async throws -> CryptoConsumerWallet
    @MainActor func collectPaymentMethod(type: PaymentMethodType, from viewController: UIViewController) async throws -> CollectPaymentMethodResult
    func createCryptoPaymentToken() async throws -> String
    func performCheckout(
        onrampSessionId: String,
        authenticationContext: STPAuthenticationContext,
        onrampSessionClientSecretProvider: @escaping (_ onrampSessionId: String) async throws -> String
    ) async throws -> CheckoutResult
    func logOut() async throws
}

extension CryptoOnrampCoordinator: CryptoOnrampCoordinating {}
#endif
