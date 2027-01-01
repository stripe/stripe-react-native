//
//  StripeSdkImpl+LinkController.swift
//  stripe-react-native
//
//  @PrivatePreview This implementation is in private preview and may change without notice.
//

import Foundation
import React
@_spi(LinkControllerPreview) import StripePaymentSheet
import UIKit

@MainActor protocol LinkControllerBridging: AnyObject {
    var paymentMethodPreview: LinkController.PaymentMethodPreview? { get }
    func present(
        email: String,
        phoneNumber: String?,
        from presentingViewController: UIViewController,
        completion: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    )
    func confirmSetupIntent(
        clientSecret: String,
        from presentingViewController: UIViewController,
        completion: @escaping (Result<LinkController.PaymentMethodResult, Error>) -> Void
    )
}

extension LinkController: LinkControllerBridging {}

extension StripeSdkImpl {
    @objc(initLinkController:client:resolver:rejecter:)
    public func initLinkController(
        _ params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        runOnMain { [weak self] in
            self?.startInitLinkController(params, client: client, resolver: resolve, rejecter: reject)
        }
    }

    private func startInitLinkController(
        _ params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let apiClient = apiClientForCall(client, resolve: resolve) else {
            return
        }
        let email = params["email"] as? String
        let phoneNumber = params["phoneNumber"] as? String
        let (configuration, appearance) = Self.buildLinkConfiguration(params)

        // LinkController.create uses a completion handler. Start it now, and
        // cancel this init if a newer one starts or the module is invalidated.
        cancelLinkControllerInit?()
        var cancelled = false
        cancelLinkControllerInit = { cancelled = true }
        createLinkController(apiClient, appearance, configuration) { [weak self] result in
            self?.runOnMain {
                // A newer init owns the controller. Publishing this result would
                // replace it, including email and phone captured for that newer init.
                guard let self, !cancelled else {
                    resolve(Errors.createError(ErrorType.Failed, "This Link controller was replaced before initialization finished."))
                    return
                }
                switch result {
                case .success(let controller):
                    // A new controller replaces the current one. Answer any open
                    // present or confirm now so those promises cannot hang, and
                    // so a late result cannot settle the next call.
                    self.settleOpenLinkCalls()
                    self.linkController = controller
                    self.linkControllerEmail = email
                    self.linkControllerPhone = phoneNumber
                    resolve([:])
                case .failure(let error):
                    resolve(Errors.createError(ErrorType.Failed, error))
                }
            }
        }
    }

    private func runOnMain(_ work: @escaping () -> Void) {
        if Thread.isMainThread {
            work()
        } else {
            DispatchQueue.main.async(execute: work)
        }
    }

    @objc public func destroyLinkController(
        _ resolve: @escaping RCTPromiseResolveBlock,
        rejecter _: @escaping RCTPromiseRejectBlock
    ) {
        let destroy = { [weak self] in
            guard let self else { return }
            // Release only the published controller. A newer load may still be
            // in flight, and invalidate is what clears that load.
            self.settleOpenLinkCalls()
            self.linkController = nil
            self.linkControllerEmail = nil
            self.linkControllerPhone = nil
        }
        if Thread.isMainThread {
            destroy()
        } else {
            DispatchQueue.main.async(execute: destroy)
        }
        resolve(nil)
    }

    @objc public func invalidateLinkController() {
        let invalidate = { [weak self] in
            guard let self else { return }
            self.cancelLinkControllerInit?()
            self.cancelLinkControllerInit = nil
            self.settleOpenLinkCalls()
            self.linkController = nil
            self.linkControllerEmail = nil
            self.linkControllerPhone = nil
        }
        if Thread.isMainThread {
            invalidate()
        } else {
            DispatchQueue.main.async(execute: invalidate)
        }
    }

    static func buildLinkConfiguration(
        _ params: NSDictionary
    ) -> (configuration: LinkConfiguration, appearance: LinkAppearance?) {
        let merchantDisplayName = params["merchantDisplayName"] as? String
        let allowLogout = params["allowLogout"] as? Bool ?? true

        var supportedPaymentMethodTypes: [LinkPaymentMethodType]?
        if let rawTypes = params["supportedPaymentMethodTypes"] as? [String] {
            supportedPaymentMethodTypes = rawTypes.compactMap { rawValue in
                switch rawValue {
                case "card": return .card
                case "bankAccount": return .bankAccount
                default: return nil
                }
            }
        }

        let paymentMethodTypes = params["paymentMethodTypes"] as? [String]

        var billingConfig: PaymentSheet.BillingDetailsCollectionConfiguration?
        if let billingParams = params["billingDetailsCollectionConfiguration"] as? [String: Any?] {
            billingConfig = .init(
                name: Self.mapToCollectionMode(str: billingParams["name"] as? String),
                phone: Self.mapToCollectionMode(str: billingParams["phone"] as? String),
                email: Self.mapToCollectionMode(str: billingParams["email"] as? String),
                address: Self.mapToAddressCollectionMode(str: billingParams["address"] as? String),
                attachDefaultsToPaymentMethod: billingParams["attachDefaultsToPaymentMethod"] as? Bool ?? false
            )
        }

        var appearance: LinkAppearance?
        if let appearanceParams = params["appearance"] as? [String: Any?] {
            appearance = Self.mapToLinkControllerAppearance(appearanceParams)
        }

        let configuration = LinkConfiguration(
            supportedPaymentMethodTypes: supportedPaymentMethodTypes,
            paymentMethodTypes: paymentMethodTypes,
            allowLogout: allowLogout,
            merchantDisplayName: merchantDisplayName,
            billingDetailsCollectionConfiguration: billingConfig
        )
        return (configuration, appearance)
    }

    @objc(presentLinkController:rejecter:)
    public func presentLinkController(
        _ resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        runOnMain { [weak self] in
            self?.startPresentLinkController(resolve, rejecter: reject)
        }
    }

    private func startPresentLinkController(
        _ resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let controller = linkController else {
            resolve(Errors.createError(ErrorType.Failed, "LinkController has not been initialized. Call initLinkController or createLinkController first."))
            return
        }
        if linkControllerPresentResolver != nil {
            resolve(Errors.createError(ErrorType.Failed, "A Link presentation is already in progress."))
            return
        }
        linkControllerPresentResolver = resolve

        Task { @MainActor in
            let presentingViewController = findViewControllerPresenter(
                from: RCTKeyWindow()?.rootViewController ?? UIViewController()
            )

            controller.present(
                email: linkControllerEmail ?? "",
                phoneNumber: linkControllerPhone,
                from: presentingViewController
            ) { [weak self] result in
                self?.runOnMain {
                    // A late result counts only for the controller that is still current.
                    guard let self, self.linkController === controller, let resolve = self.linkControllerPresentResolver else {
                        return
                    }
                    self.linkControllerPresentResolver = nil
                    switch result {
                    case .success(.completed(let paymentMethod)):
                        var response: [String: Any] = [:]
                        if let paymentMethodDict = Mappers.mapFromPaymentMethod(paymentMethod) {
                            response["paymentMethod"] = paymentMethodDict
                        }
                        if let preview = controller.paymentMethodPreview {
                            response["paymentMethodPreview"] = Self.mapLinkPaymentMethodPreview(preview)
                        }
                        resolve(response)
                    case .success(.canceled):
                        resolve(Errors.createError(ErrorType.Canceled, "The customer canceled the Link flow."))
                    case .failure(let error):
                        resolve(Errors.createError(ErrorType.Failed, error))
                    }
                }
            }
        }
    }

    @objc(confirmLinkControllerSetupIntent:client:resolver:rejecter:)
    public func confirmLinkControllerSetupIntent(
        _ params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        runOnMain { [weak self] in
            self?.startConfirmLinkControllerSetupIntent(params, client: client, resolver: resolve, rejecter: reject)
        }
    }

    private func startConfirmLinkControllerSetupIntent(
        _ params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if client != nil, rejectIfConfirmClientCannotRun(client, surface: "confirmLinkControllerSetupIntent", resolve: resolve) {
            return
        }
        guard let clientSecret = params["clientSecret"] as? String else {
            resolve(Errors.createError(ErrorType.Failed, "clientSecret is required."))
            return
        }

        guard let controller = linkController else {
            resolve(Errors.createError(ErrorType.Failed, "LinkController has not been initialized. Call initLinkController or createLinkController first."))
            return
        }
        if linkControllerConfirmResolver != nil {
            resolve(Errors.createError(ErrorType.Failed, "A Link SetupIntent confirmation is already in progress."))
            return
        }
        linkControllerConfirmResolver = resolve

        Task { @MainActor in
            let presentingViewController = findViewControllerPresenter(
                from: RCTKeyWindow()?.rootViewController ?? UIViewController()
            )

            controller.confirmSetupIntent(
                clientSecret: clientSecret,
                from: presentingViewController
            ) { [weak self] result in
                self?.runOnMain {
                    guard let self, self.linkController === controller, let resolve = self.linkControllerConfirmResolver else {
                        return
                    }
                    self.linkControllerConfirmResolver = nil
                    switch result {
                    case .success(.completed):
                        resolve([:])
                    case .success(.canceled):
                        resolve(Errors.createError(ErrorType.Canceled, "The customer canceled SetupIntent confirmation."))
                    case .failure(let error):
                        resolve(Errors.createError(ErrorType.Failed, error))
                    }
                }
            }
        }
    }

    private func settleOpenLinkCalls() {
        let present = linkControllerPresentResolver
        let confirm = linkControllerConfirmResolver
        linkControllerPresentResolver = nil
        linkControllerConfirmResolver = nil
        present?(Errors.createError(ErrorType.Failed, "LinkController was destroyed."))
        confirm?(Errors.createError(ErrorType.Failed, "The Link SetupIntent confirmation ended before its result was known. Check the SetupIntent status before retrying."))
    }

    private static func mapToLinkControllerAppearance(_ params: [String: Any?]) -> LinkAppearance {
        let lightColorsParams = params["lightColors"] as? [String: Any?]
        let darkColorsParams = params["darkColors"] as? [String: Any?]

        func parseColor(_ hex: Any??) -> UIColor? {
            guard let str = hex as? String else { return nil }
            return StripeHexColor.make(str)
        }

        func traitColor(light: Any??, dark: Any??) -> UIColor? {
            let l = parseColor(light)
            let d = parseColor(dark)
            switch (l, d) {
            case let (l?, d?): return UIColor { $0.userInterfaceStyle == .dark ? d : l }
            case (nil, let d?): return d
            case (let l?, nil): return l
            default: return nil
            }
        }

        let primary = traitColor(light: lightColorsParams?["primary"], dark: darkColorsParams?["primary"])
        let contentOnPrimary = traitColor(light: lightColorsParams?["contentOnPrimary"], dark: darkColorsParams?["contentOnPrimary"])
        let selectedBorder = traitColor(light: lightColorsParams?["borderSelected"], dark: darkColorsParams?["borderSelected"])

        var colors: LinkAppearance.Colors?
        if primary != nil || contentOnPrimary != nil || selectedBorder != nil {
            colors = LinkAppearance.Colors(primary: primary, contentOnPrimary: contentOnPrimary, selectedBorder: selectedBorder)
        }

        var primaryButtonConfiguration: LinkAppearance.PrimaryButtonConfiguration?
        if let pbParams = params["primaryButton"] as? [String: Any] {
            let cornerRadius = pbParams["cornerRadius"] as? CGFloat
            let height = pbParams["height"] as? CGFloat
            primaryButtonConfiguration = LinkAppearance.PrimaryButtonConfiguration(cornerRadius: cornerRadius, height: height)
        }

        let style: PaymentSheet.UserInterfaceStyle
        switch params["style"] as? String ?? "" {
        case "ALWAYS_LIGHT": style = .alwaysLight
        case "ALWAYS_DARK": style = .alwaysDark
        default: style = .automatic
        }

        let reduceLinkBranding = params["reduceLinkBranding"] as? Bool ?? false

        return LinkAppearance(colors: colors, primaryButton: primaryButtonConfiguration, style: style, reduceLinkBranding: reduceLinkBranding)
    }

    private static func mapLinkPaymentMethodPreview(_ preview: LinkController.PaymentMethodPreview) -> [String: Any] {
        let iconBase64 = "data:image/png;base64," + (preview.icon.pngData()?.base64EncodedString(options: []) ?? "")
        var result: [String: Any] = [
            "icon": iconBase64,
            "label": preview.label,
        ]
        if let sublabel = preview.sublabel {
            result["sublabel"] = sublabel
        }
        return result
    }
}
