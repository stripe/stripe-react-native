import Foundation
import StripeReactNativePayments

// Root names the protocol that lives in the payments pod.
// A typealias keeps that name in this module without a second ObjC protocol.
public typealias StripeSdkEmitter = StripeReactNativePayments.StripeSdkEmitter

@objc public protocol StripeOnrampSdkEmitter {
    func emitOnCheckoutClientSecretRequested(_ value: [String: Any])
}
