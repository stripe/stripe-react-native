import Foundation
import React
import StripePayments
import StripePaymentsUI
@_spi(ReactNativeSDK) import StripeCore

@objc(StripeSdkModule)
public class StripeSdkModule: NSObject {
    @objc public static let shared = StripeSdkModule()

    @objc(initialise:resolver:rejecter:)
    public func initialise(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        let publishableKey = params["publishableKey"] as! String
        let appInfo = params["appInfo"] as! NSDictionary
        let stripeAccountId = params["stripeAccountId"] as? String
        let params3ds = params["threeDSecureParams"] as? NSDictionary
        let urlScheme = params["urlScheme"] as? String
        let merchantIdentifier = params["merchantIdentifier"] as? String

        if let advancedFraudSignalsEnabled = params["advancedFraudSignalsEnabled"] as? Bool {
            StripeAPI.advancedFraudSignalsEnabled = advancedFraudSignalsEnabled
        }

        if let params3ds = params3ds {
            configure3dSecure(params3ds)
        }

        StripeClientHolder.urlScheme = urlScheme
        StripeClientHolder.merchantIdentifier = merchantIdentifier
        STPAPIClient.shared.publishableKey = publishableKey
        StripeAPI.defaultPublishableKey = publishableKey
        STPAPIClient.shared.stripeAccount = stripeAccountId

        if STPAPIClient.shared.publishableKeyIsUserKey {
            STPAPIClient.shared.userKeyLiveMode = UserDefaults.standard.object(forKey: "stripe_userKeyLiveMode") as? Bool ?? true
        }

        let name = appInfo["name"] as? String ?? ""
        let partnerId = appInfo["partnerId"] as? String ?? ""
        let version = appInfo["version"] as? String ?? ""
        let url = appInfo["url"] as? String ?? ""

        STPAPIClient.shared.appInfo = STPAppInfo(name: name, partnerId: partnerId, version: version, url: url)
        ReactNativeAnalytics.isNewArchitecture = true
        let rnVersion = RCTGetReactNativeVersion()
        let major = rnVersion?["major"] ?? 0
        let minor = rnVersion?["minor"] ?? 0
        let patch = rnVersion?["patch"] ?? 0
        ReactNativeAnalytics.reactNativeVersion = "\(major).\(minor).\(patch)"
        resolve(NSNull())
    }

    @objc public func configure3dSecure(_ params: NSDictionary) {
        let threeDSCustomizationSettings = STPPaymentHandler.shared().threeDSCustomizationSettings
        threeDSCustomizationSettings.uiCustomization = ThreeDSecureMapper.mapUICustomization(params)
        if let timeout = params["timeout"] as? NSNumber {
            threeDSCustomizationSettings.authenticationTimeout = timeout.intValue
        }
    }

    @objc(createRadarSession:rejecter:)
    public func createRadarSession(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        STPAPIClient.shared.createRadarSession { session, error in
            if let error = error as NSError? {
                resolve(Self.failed(error))
                return
            }
            guard let session else {
                resolve(Self.messageError(code: "Unknown", message: "Radar session not available"))
                return
            }
            resolve(["id": session.id])
        }
    }

    private static func failed(_ error: NSError) -> NSDictionary {
        let root = underlying(error)
        let value: NSDictionary = [
            "code": "Failed",
            "message": root.userInfo[STPError.errorMessageKey] ?? root.localizedDescription,
            "localizedMessage": root.localizedDescription,
            "declineCode": root.userInfo[STPError.stripeDeclineCodeKey] ?? NSNull(),
            "stripeErrorCode": root.userInfo[STPError.stripeErrorCodeKey] ?? NSNull(),
            "type": root.userInfo[STPError.stripeErrorTypeKey] ?? NSNull(),
        ]
        return ["error": value]
    }

    private static func messageError(code: String, message: String) -> NSDictionary {
        let value: NSDictionary = [
            "code": code,
            "message": message,
            "localizedMessage": message,
            "declineCode": NSNull(),
            "stripeErrorCode": NSNull(),
            "type": NSNull(),
        ]
        return ["error": value]
    }

    private static func underlying(_ error: NSError) -> NSError {
        if let nested = error.userInfo[NSUnderlyingErrorKey] as? NSError {
            return underlying(nested)
        }
        return error
    }
}
