// Authenticated Connect verification and CSV share.
// Standalone connect module. It does not extend the payments StripeSdkImpl.

import AuthenticationServices
import Foundation
import React
import UIKit

@available(iOS 13.0, *)
class ASWebAuthenticationPresentationContextProvider: NSObject, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return RCTKeyWindow() ?? ASPresentationAnchor()
    }
}

@objc(StripeConnectAuthSession)
public class StripeConnectAuthSession: NSObject {
    @objc public static let returnURLScheme = "stripe-connect"

    private static let shared = StripeConnectAuthSession()
    private var authenticationSession: ASWebAuthenticationSession?
    private var authenticationContextProvider: Any?

    @objc(openAuthenticatedWebView:url:resolver:rejecter:)
    public class func openAuthenticatedWebView(
        _ authId: String,
        url: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        _ = authId
        shared.open(url: url, resolver: resolve, rejecter: reject)
    }

    @objc(downloadAndShareFile:filename:resolver:rejecter:)
    public class func downloadAndShareFile(
        _ url: String,
        filename: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        shared.download(url: url, filename: filename, resolver: resolve, rejecter: reject)
    }

    private func open(
        url: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        _ = reject
        guard let url = URL(string: url) else {
            resolve(connectFailure("Invalid URL"))
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                resolve(connectFailure("Connect auth session deallocated"))
                return
            }

            self.authenticationSession = ASWebAuthenticationSession(
                url: url,
                callbackURLScheme: StripeConnectAuthSession.returnURLScheme
            ) { callbackURL, error in
                resolve(StripeConnectAuthSession.authenticationResult(callbackURL: callbackURL, error: error))

                self.authenticationSession = nil
                self.authenticationContextProvider = nil
            }

            if #available(iOS 13.0, *) {
                let contextProvider = ASWebAuthenticationPresentationContextProvider()
                self.authenticationContextProvider = contextProvider
                self.authenticationSession?.presentationContextProvider = contextProvider
                self.authenticationSession?.prefersEphemeralWebBrowserSession = false
            }

            guard self.authenticationSession?.start() == true else {
                resolve(connectFailure("Failed to start authentication session"))
                self.authenticationSession = nil
                self.authenticationContextProvider = nil
                return
            }
        }
    }

    // Cancellation and an empty callback resolve nil so JS treats them as a cancel.
    static func authenticationResult(callbackURL: URL?, error: Error?) -> Any? {
        if let error = error {
            if (error as NSError).code == ASWebAuthenticationSessionError.canceledLogin.rawValue {
                return nil
            }
            return connectFailure(error as NSError)
        }
        if let callbackURL = callbackURL {
            let result: [String: Any] = ["url": callbackURL.absoluteString]
            return result
        }
        return nil
    }

    private func download(
        url: String,
        filename: String?,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        _ = reject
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

            let tempDir = FileManager.default.temporaryDirectory
            let fileName = filename ?? "export.csv"
            let fileURL = tempDir
                .appendingPathComponent(fileName.replacingOccurrences(of: " ", with: "-"))
                .deletingPathExtension()
                .appendingPathExtension("csv")

            do {
                try data.write(to: fileURL)

                DispatchQueue.main.async { [weak self] in
                    guard let self = self else {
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
            try? FileManager.default.removeItem(at: fileURL)
            completion(false)
            return
        }

        let activityVC = UIActivityViewController(
            activityItems: [fileURL],
            applicationActivities: nil
        )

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
            try? FileManager.default.removeItem(at: fileURL)
            completion(completed)
        }

        rootViewController.present(activityVC, animated: true)
    }
}

private func connectFailure(_ message: String) -> NSDictionary {
    let value: NSDictionary = [
        "code": "Failed",
        "message": message,
        "localizedMessage": message,
        "declineCode": NSNull(),
        "stripeErrorCode": NSNull(),
        "type": NSNull(),
    ]
    return ["error": value]
}

private func connectFailure(_ error: NSError) -> NSDictionary {
    return connectFailure(error.localizedDescription)
}
