import Foundation

@objc public protocol StripeOnrampSdkEmitter {
    func emitOnCheckoutClientSecretRequested(_ value: [String: Any])
}
