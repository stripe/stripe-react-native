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

@objc(StripeConnectImpl)
public class StripeConnectImpl: NSObject {
    @objc public static let shared = StripeConnectImpl()

    var authenticationSession: ASWebAuthenticationSession?
    var authenticationContextProvider: Any?

    static let authenticatedWebViewReturnURLScheme = "stripe-connect"

    @objc public func getConstants() -> [AnyHashable: Any] {
        return [:]
    }

    @objc(openAuthenticatedWebView:url:resolver:rejecter:)
    public func openAuthenticatedWebView(
        id: String,
        url: String,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let url = URL(string: url) else {
            resolve(connectErrorMessage("Invalid URL"))
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                resolve(connectErrorMessage("StripeConnectImpl instance deallocated"))
                return
            }

            // Create the authentication session with the configured URL scheme
            self.authenticationSession = ASWebAuthenticationSession(
                url: url,
                callbackURLScheme: StripeConnectImpl.authenticatedWebViewReturnURLScheme
            ) { callbackURL, error in
                if let error = error {
                    // User canceled or an error occurred
                    if (error as NSError).code == ASWebAuthenticationSessionError.canceledLogin.rawValue {
                        // User canceled - resolve successfully as this is expected behavior
                        resolve([])
                    } else {
                        resolve(connectErrorValue(error as NSError))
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
                resolve(connectErrorMessage("Failed to start authentication session"))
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
        // The root can't present while a modal or inline sheet is open, so use the top-most view controller.
        let presenter = findViewControllerPresenter(from: rootViewController)
        // UIKit drops these presentations without calling back, which would leave the promise pending.
        guard !presenter.isBeingDismissed, !presenter.isBeingPresented, presenter.viewIfLoaded?.window != nil else {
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
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(
                x: presenter.view.bounds.midX,
                y: presenter.view.bounds.midY,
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

        presenter.present(activityVC, animated: true)
    }

    @objc public func pollAndClearPendingStripeConnectUrls(
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        // No-op for iOS - iOS doesn't need this mechanism
        resolve([])
    }
}

private func connectErrorMessage(_ message: String) -> NSDictionary {
    return [
        "error": [
            "code": "Failed",
            "message": message,
            "localizedMessage": message,
            "declineCode": NSNull(),
            "stripeErrorCode": NSNull(),
            "type": NSNull(),
        ],
    ]
}

private func connectErrorValue(_ error: NSError) -> NSDictionary {
    return [
        "error": [
            "code": "Failed",
            "message": error.localizedDescription,
            "localizedMessage": error.localizedDescription,
            "declineCode": NSNull(),
            "stripeErrorCode": NSNull(),
            "type": NSNull(),
        ],
    ]
}
