//
//  StripeSdkImpl+AddressSheet.swift
//  stripe-react-native
//

import Foundation
import React
import StripePaymentSheet

extension StripeSdkImpl {
    @MainActor
    @objc(presentAddressSheet:client:resolver:rejecter:)
    public func presentAddressSheet(
        params: NSDictionary,
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        // `CallAPIClients` only honors a call client once a process client is installed; until
        // then every surface falls back to `STPAPIClient.shared`, which has no publishable key.
        if STPAPIClient.shared.publishableKey == nil {
            resolve(
                Errors.createError(
                    ErrorType.Failed,
                    "No publishable key set. Stripe has not been initialized. Initialize Stripe in your app with the StripeProvider component or the initStripe method."
                )
            )
            return
        }
        var config: AddressViewController.Configuration
        do {
            config = try AddressSheetUtils.buildConfiguration(
                appearance: params["appearance"] as? NSDictionary,
                defaultValues: params["defaultValues"] as? NSDictionary,
                additionalFields: params["additionalFields"] as? NSDictionary,
                allowedCountries: params["allowedCountries"] as? [String] ?? [],
                autocompleteCountries: params["autocompleteCountries"] as? [String] ?? [],
                buttonTitle: params["primaryButtonTitle"] as? String,
                sheetTitle: params["sheetTitle"] as? String
            )
        } catch {
            resolve(Errors.createError(ErrorType.Failed, error.localizedDescription))
            return
        }
        config.apiClient = CallAPIClients.client(for: client)

        dismissAddressSheet(resolved: nil)
        addressSheetResolver = resolve

        let newAddressViewController = AddressViewController(configuration: config, delegate: self)
        addressViewController = newAddressViewController

        let navigationController = UINavigationController(rootViewController: newAddressViewController)
        navigationController.modalPresentationStyle = StripeSdkImpl.addressSheetPresentationStyle(
            params["presentationStyle"] as? String
        )
        navigationController.modalTransitionStyle = StripeSdkImpl.addressSheetTransitionStyle(
            params["animationStyle"] as? String
        )
        addressSheetNavigationController = navigationController

        let presenter = findViewControllerPresenter(from: RCTKeyWindow()?.rootViewController ?? UIViewController())
        presenter.present(navigationController, animated: true)
    }

    @MainActor
    @objc(dismissAddressSheet:rejecter:)
    public func dismissAddressSheet(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        dismissAddressSheet(resolved: { resolve([]) })
    }

    /// Dismisses any address sheet currently presented, completing its pending `present` call
    /// (if any) with `Canceled`, then runs `completion` once the dismiss animation finishes.
    private func dismissAddressSheet(resolved completion: (() -> Void)?) {
        guard let navigationController = addressSheetNavigationController else {
            completion?()
            return
        }
        addressSheetNavigationController = nil
        addressViewController = nil
        navigationController.dismiss(animated: true) {
            self.completeAddressSheetPromise(address: nil)
            completion?()
        }
    }

    fileprivate func completeAddressSheetPromise(address: AddressViewController.AddressDetails?) {
        guard let pendingResolve = addressSheetResolver else { return }
        addressSheetResolver = nil
        if let address = address {
            pendingResolve(AddressSheetUtils.buildResult(address: address))
        } else {
            pendingResolve(Errors.createError(ErrorType.Canceled, "The flow has been canceled."))
        }
    }

    private static func addressSheetPresentationStyle(_ value: String?) -> UIModalPresentationStyle {
        switch value {
        case "fullscreen":
            return .fullScreen
        case "pageSheet":
            return .pageSheet
        case "formSheet":
            return .formSheet
        case "automatic":
            return .automatic
        case "overFullScreen":
            return .overFullScreen
        default:
            return .popover
        }
    }

    private static func addressSheetTransitionStyle(_ value: String?) -> UIModalTransitionStyle {
        switch value {
        case "flip":
            return .flipHorizontal
        case "curl":
            return .partialCurl
        case "dissolve":
            return .crossDissolve
        default:
            return .coverVertical
        }
    }
}

extension StripeSdkImpl: AddressViewControllerDelegate {
    public func addressViewControllerDidFinish(
        _ addressViewController: AddressViewController,
        with address: AddressViewController.AddressDetails?
    ) {
        self.addressSheetNavigationController = nil
        self.addressViewController = nil
        completeAddressSheetPromise(address: address)
    }
}
