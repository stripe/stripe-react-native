import Foundation
import PassKit
import React
@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripeIssuing

@objc(StripeIssuingClient)
public class StripeIssuingClient: NSObject {
    @objc public static let shared = StripeIssuingClient()

    @objc public static func issuingApiVersion() -> String {
        STPAPIClient.apiVersion
    }

    @objc(canAddCardToWallet:resolver:rejecter:)
    public func canAddCardToWallet(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        canAddCardToWallet(
            params: params,
            resolver: resolve,
            rejecter: reject,
            currentPasses: IssuingPassLibrary.devicePasses,
            remotePasses: IssuingPassLibrary.pairedPasses
        )
    }

    func canAddCardToWallet(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock,
        currentPasses: () -> [IssuingPassRecord],
        remotePasses: () -> [IssuingPassRecord]
    ) {
        let testEnv = params["testEnv"] as? Bool ?? false
        let hasPairedAppleWatch = params["hasPairedAppleWatch"] as? Bool ?? false
        let primaryAccountIdentifier = params["primaryAccountIdentifier"] as? String ?? ""
        let canAddPaymentPass = testEnv
            ? STPFakeAddPaymentPassViewController.canAddPaymentPass()
            : PKAddPaymentPassViewController.canAddPaymentPass()
        if !canAddPaymentPass {
            resolve([
                "canAddCard": false,
                "details": ["status": "UNSUPPORTED_DEVICE"],
            ])
            return
        }
        IssuingPassLibrary.locate(
            primaryAccountIdentifier: primaryAccountIdentifier,
            hasPairedAppleWatch: hasPairedAppleWatch,
            currentPasses: currentPasses,
            remotePasses: remotePasses
        ) { onCurrent, onPaired in
            let canAdd = IssuingWallet.canAdd(
                onCurrentDevice: onCurrent,
                onPairedDevice: onPaired,
                hasPairedAppleWatch: hasPairedAppleWatch
            )
            let probe = IssuingWallet.probeStatus(
                canAddPaymentPass: canAddPaymentPass,
                canAddCard: canAdd,
                onCurrentDevice: onCurrent,
                onPairedDevice: onPaired
            )
            var details: [String: Any] = [:]
            if let status = probe.status {
                details["status"] = status
            }
            resolve([
                "canAddCard": probe.canAddCard,
                "details": details,
            ])
        }
    }
}
