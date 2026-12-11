import Foundation
import PassKit
import React
@_spi(ReactNativeSDK) import StripeCore
@_spi(ReactNativeSDK) import StripeIssuing

@objc(StripeIssuingAddToWalletButtonView)
public class StripeIssuingAddToWalletButtonView: UIView, PKAddPaymentPassViewControllerDelegate, STPIssuingCardEphemeralKeyProvider {
    private var pushProvisioningContext: STPPushProvisioningContext?
    private var addButton: PKAddPassButton?
    private var presentedController: UIViewController?
    // PassKit can report a flow again through didFinishAdding after the
    // button already finished it, so each started flow emits once. Nil means
    // no flow was started; finish is then not deduplicated, by design, so a
    // call made before any beginPushProvisioning still emits every time.
    private var flowFinished: Bool?

    @objc public var iosTheme: NSString? {
        didSet { installButton() }
    }
    @objc public var androidDisplayMode: NSString?
    @objc public var testEnv: Bool = false
    @objc public var isBounceProvisioned: Bool = false
    @objc public var client: NSDictionary?
    @objc public var cardDetails: NSDictionary?
    @objc public var ephemeralKey: NSDictionary?
    @objc public var token: NSDictionary?
    @objc public var onCompleteAction: RCTDirectEventBlock?

    public override init(frame: CGRect) {
        super.init(frame: frame)
        installButton()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        addButton?.frame = bounds
    }

    private func installButton() {
        addButton?.removeFromSuperview()
        let button = PKAddPassButton(addPassButtonStyle: IssuingWallet.passButtonStyle(iosTheme: iosTheme as String?))
        button.addTarget(self, action: #selector(beginPushProvisioning), for: .touchUpInside)
        addSubview(button)
        button.frame = bounds
        addButton = button
    }

    @objc func beginPushProvisioning() {
        flowFinished = false
        _ = androidDisplayMode
        _ = token
        _ = isBounceProvisioned
        let canAdd = testEnv
            ? STPFakeAddPaymentPassViewController.canAddPaymentPass()
            : PKAddPaymentPassViewController.canAddPaymentPass()
        if !canAdd {
            finish(status: "failed", message: "This app cannot add cards to Apple Pay. For information on requesting the necessary entitlement, see the Card Issuers section at developer.apple.com/apple-pay/.")
            return
        }
        let (message, configuration) = makeProvisioningRequest()
        guard let configuration = configuration else {
            finish(status: "failed", message: message ?? "Unable to build the Apple Pay request.")
            return
        }

        let controller: UIViewController? = testEnv
            ? STPFakeAddPaymentPassViewController(requestConfiguration: configuration, delegate: self)
            : PKAddPaymentPassViewController(requestConfiguration: configuration, delegate: self)
        // PassKit returned no add-pass controller, or this button is not in a
        // view-controller responder chain yet, so there is nothing to present.
        guard let controller = controller, let presenter = presenter() else {
            finish(status: "failed", message: "Unable to present Add to Wallet. You can safely retry.")
            return
        }
        presentedController = controller
        presenter.present(controller, animated: !testEnv)
    }

    func makeProvisioningRequest() -> (message: String?, configuration: PKAddPaymentPassRequestConfiguration?) {
        let name = cardDetails?["name"] as? String
        if let message = IssuingWallet.cardholderNameError(name) {
            return (message, nil)
        }
        guard let configuration = PKAddPaymentPassRequestConfiguration(encryptionScheme: .ECC_V2) else {
            return ("Unable to build the Apple Pay request.", nil)
        }
        configuration.cardholderName = name
        configuration.primaryAccountSuffix = cardDetails?["lastFour"] as? String
        configuration.localizedDescription = cardDetails?["description"] as? String
        configuration.style = .payment
        configuration.paymentNetwork = IssuingWallet.paymentNetwork(brand: cardDetails?["brand"] as? String)
        configuration.primaryAccountIdentifier = cardDetails?["primaryAccountIdentifier"] as? String
        return (nil, configuration)
    }

    private func presenter() -> UIViewController? {
        var responder: UIResponder? = self
        while let current = responder {
            if let controller = current as? UIViewController {
                var top = controller
                while let presented = top.presentedViewController {
                    top = presented
                }
                return top
            }
            responder = current.next
        }
        return nil
    }

    func finish(status: String, message: String? = nil) {
        if flowFinished == true {
            return
        }
        if flowFinished == false {
            flowFinished = true
        }
        var body: [String: Any] = ["status": status]
        if let message = message {
            body["error"] = [
                "code": status == "canceled" ? "Canceled" : "Failed",
                "message": message,
            ]
        }
        onCompleteAction?(body)
        presentedController?.dismiss(animated: true)
        presentedController = nil
    }

    public func addPaymentPassViewController(
        _ controller: PKAddPaymentPassViewController,
        generateRequestWithCertificateChain certificates: [Data],
        nonce: Data,
        nonceSignature: Data,
        completionHandler handler: @escaping (PKAddPaymentPassRequest) -> Void
    ) {
        generatePassRequest(
            controller: controller,
            certificates: certificates,
            nonce: nonce,
            nonceSignature: nonceSignature,
            completionHandler: handler
        )
    }

    func generatePassRequest(
        controller: PKAddPaymentPassViewController,
        certificates: [Data],
        nonce: Data,
        nonceSignature: Data,
        completionHandler handler: @escaping (PKAddPaymentPassRequest) -> Void
    ) {
        guard ephemeralKey != nil else {
            finish(
                status: "failed",
                message: "Missing parameters. `ephemeralKey` must be supplied in the props to <AddToWalletButton />"
            )
            handler(PKAddPaymentPassRequest())
            return
        }
        let context = buildPushProvisioningContext()
        pushProvisioningContext = context
        context.addPaymentPassViewController(
            controller,
            generateRequestWithCertificateChain: certificates,
            nonce: nonce,
            nonceSignature: nonceSignature,
            completionHandler: handler
        )
    }

    public func addPaymentPassViewController(
        _ controller: PKAddPaymentPassViewController,
        didFinishAdding pass: PKPaymentPass?,
        error: Error?
    ) {
        finishAdding(error: error)
    }

    func finishAdding(error: Error?) {
        let status = IssuingWallet.completionStatus(error: error as NSError?)
        if status == "completed" {
            finish(status: "completed")
        } else {
            finish(status: status, message: error?.localizedDescription ?? "The operation failed")
        }
    }

    func buildPushProvisioningContext() -> STPPushProvisioningContext {
        let context = STPPushProvisioningContext(keyProvider: self)
        context.apiClient = IssuingAPIClients.client(for: client)
        return context
    }

    public func createIssuingCardKey(
        withAPIVersion apiVersion: String,
        completion: @escaping STPJSONResponseCompletionBlock
    ) {
        if let ephemeralKey = ephemeralKey as? [AnyHashable: Any] {
            completion(ephemeralKey, nil)
        } else {
            finish(status: "failed", message: "Missing parameters. `ephemeralKey` must be supplied in the props to <AddToWalletButton />")
            completion(nil, nil)
        }
    }
}

enum IssuingAPIClients {
    private struct Key: Hashable {
        let publishableKey: String
        let stripeAccountId: String
    }

    private static let lock = NSLock()
    private static var clients: [Key: STPAPIClient] = [:]

    static func client(for args: NSDictionary?) -> STPAPIClient {
        guard let publishableKey = args?["publishableKey"] as? String, !publishableKey.isEmpty else {
            return .shared
        }
        let stripeAccountId = (args?["stripeAccountId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let key = Key(publishableKey: publishableKey, stripeAccountId: stripeAccountId ?? "")
        lock.lock()
        defer { lock.unlock() }
        if let existing = clients[key] {
            return existing
        }
        let apiClient = STPAPIClient(publishableKey: publishableKey)
        apiClient.stripeAccount = stripeAccountId
        apiClient.appInfo = STPAPIClient.shared.appInfo
        clients[key] = apiClient
        return apiClient
    }
}
