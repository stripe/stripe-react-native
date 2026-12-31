import Foundation
import React
@_spi(ReactNativeSDK) import StripeCore
import StripePayments
import UIKit

@objc(StripeSdkModule)
public class StripeSdkModule: NSObject {
    @objc public static let shared = StripeSdkModule()

    /// Drops the process client when no live runtime owns it. `shared` outlives a JS reload,
    /// so a new `StripeCoreSdk` calls this from init.
    @objc public static func clearProcessClientForNewRuntime() {
        StripeClientHolder.clearForNewRuntime()
    }

    /// Marks `owner` invalidated and drops the process client only when `owner` still installed it.
    @objc(clearProcessClientOwnedBy:)
    public static func clearProcessClient(ownedBy owner: AnyObject) {
        StripeClientHolder.markRuntimeInvalidated(owner)
    }

    /// The live `StripeCoreSdk` runtime that process-client `initialise` installs for.
    /// `shared` is a singleton, so the bridge records the calling module here
    /// for the duration of that module's `initialise` call, then clears it.
    private static weak var processClientOwner: AnyObject?

    @objc(bindProcessClientOwner:)
    public static func bindProcessClientOwner(_ owner: AnyObject?) {
        processClientOwner = owner
    }

    private static let isNewArchitecture = true

    private static var reactNativeVersion: String {
        let version = RCTGetReactNativeVersion()
        let major = version?["major"] ?? 0
        let minor = version?["minor"] ?? 0
        let patch = version?["patch"] ?? 0
        return "\(major).\(minor).\(patch)"
    }

    @objc public func constantsToExport() -> [AnyHashable: Any] {
        getConstants()
    }

    @objc public func getConstants() -> [AnyHashable: Any] {
        [
            "API_VERSIONS": [
                "CORE": STPAPIClient.apiVersion,
                "ISSUING": STPAPIClient.apiVersion,
            ],
            "SYSTEM_INFO": [
                "sdkVersion": StripeAPIConfiguration.STPSDKVersion,
                "osVersion": UIDevice.current.systemVersion,
                "deviceType": Self.deviceType(),
                "appName": Bundle.stp_applicationName() ?? "",
                "appVersion": Bundle.stp_applicationVersion() ?? "",
                "isNewArchitecture": Self.isNewArchitecture,
                "reactNativeVersion": Self.reactNativeVersion,
            ],
        ]
    }

    @objc(initialise:resolver:rejecter:)
    public func initialise(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let publishableKey = params["publishableKey"] as? String,
              let appInfo = params["appInfo"] as? NSDictionary else {
            resolve(Self.messageError(code: "Failed", message: "publishableKey and appInfo are required."))
            return
        }
        let stripeAccountId = (params["stripeAccountId"] as? String).flatMap {
            $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0
        }
        let urlScheme = params["urlScheme"] as? String
        let merchantIdentifier = params["merchantIdentifier"] as? String

        let wrote = StripeClientHolder.installProcess(
            .init(publishableKey: publishableKey, stripeAccountId: stripeAccountId),
            urlScheme: urlScheme,
            merchantIdentifier: merchantIdentifier,
            owner: Self.processClientOwner
        )
        // A runtime already in `invalidatedOwners` must not touch the live shared client.
        if !wrote {
            resolve(Self.missingInitError())
            return
        }

        if STPAPIClient.shared.publishableKeyIsUserKey {
            STPAPIClient.shared.userKeyLiveMode = UserDefaults.standard.object(forKey: "stripe_userKeyLiveMode") as? Bool ?? true
        }

        let name = appInfo["name"] as? String ?? ""
        let partnerId = appInfo["partnerId"] as? String ?? ""
        let version = appInfo["version"] as? String ?? ""
        let url = appInfo["url"] as? String ?? ""

        STPAPIClient.shared.appInfo = STPAppInfo(name: name, partnerId: partnerId, version: version, url: url)
        ReactNativeAnalytics.isNewArchitecture = true
        ReactNativeAnalytics.reactNativeVersion = Self.reactNativeVersion
        resolve(NSNull())
    }

    @objc(configure:resolver:rejecter:)
    public func configure(
        params: NSDictionary,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        if let advancedFraudSignalsEnabled = params["advancedFraudSignalsEnabled"] as? Bool {
            StripeAPI.advancedFraudSignalsEnabled = advancedFraudSignalsEnabled
        }

        if let params3ds = params["threeDSecureParams"] as? NSDictionary {
            configure3dSecure(params3ds)
        }
        resolve(NSNull())
    }

    private func configure3dSecure(_ params: NSDictionary) {
        let threeDSCustomizationSettings = STPPaymentHandler.shared().threeDSCustomizationSettings
        threeDSCustomizationSettings.uiCustomization = ThreeDSecureMapper.mapUICustomization(params)
        if let timeout = params["timeout"] as? NSNumber {
            threeDSCustomizationSettings.authenticationTimeout = timeout.intValue
        }
    }

    @objc(createRadarSession:resolver:rejecter:)
    public func createRadarSession(
        client: NSDictionary?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let apiClient = Self.radarAPIClient(client) else {
            resolve(Self.missingInitError())
            return
        }
        apiClient.createRadarSession { session, error in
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

    @objc(handleURLCallback:resolver:rejecter:)
    public func handleURLCallback(
        url: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let url, let urlObj = URL(string: url) else {
            resolve(false)
            return
        }
        DispatchQueue.main.async {
            resolve(StripeAPI.handleURLCallback(with: urlObj))
        }
    }

    /// Uses `STPAPIClient.shared` when no client is passed or the passed client
    /// matches the process client. A different publishable key or account gets
    /// its own `STPAPIClient`. A missing process client still returns nil.
    private static func radarAPIClient(_ client: NSDictionary?) -> STPAPIClient? {
        guard let process = StripeClientHolder.process else {
            return nil
        }
        let shared = STPAPIClient.shared
        guard let publishableKey = client?["publishableKey"] as? String else {
            return shared
        }
        let stripeAccountId = (client?["stripeAccountId"] as? String).flatMap {
            $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0
        }
        if publishableKey == process.publishableKey
            && (stripeAccountId ?? "") == (process.stripeAccountId ?? "")
        {
            return shared
        }
        let apiClient = STPAPIClient(publishableKey: publishableKey)
        apiClient.stripeAccount = stripeAccountId
        apiClient.appInfo = shared.appInfo
        apiClient.userKeyLiveMode = shared.userKeyLiveMode
        return apiClient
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
            "nativeErrorCode": "\(root.domain):\(root.code)",
        ]
        return ["error": value]
    }

    private static func missingInitError() -> NSDictionary {
        messageError(
            code: "Failed",
            message: "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
        )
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

    private static func deviceType() -> String {
        var systemInfo = utsname()
        uname(&systemInfo)
        let machineMirror = Mirror(reflecting: systemInfo.machine)
        let identifier = machineMirror.children.reduce("") { identifier, element in
            guard let value = element.value as? Int8, value != 0 else { return identifier }
            return identifier + String(UnicodeScalar(UInt8(value)))
        }
        return identifier.isEmpty ? UIDevice.current.model : identifier
    }
}
