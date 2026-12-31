import Foundation
@_spi(ReactNativeSDK) import StripePaymentSheet

// The root target still compiles ios/StripeSdkImpl.swift as StripeSdkImpl.
// This shell uses a distinct ObjC name until that class leaves the root pod.
// The StripeSdkEmitter protocol lives in this pod. StripePaymentsModule in ios/StripeSdk.mm still conforms to it. Root StripeSdkImpl holds emitter.
// The root class still owns the invalidate methods.
@objc(StripePaymentsSdkImpl)
public class StripeSdkImpl: NSObject {

    @objc public static let shared = StripeSdkImpl()

    public weak var cardFieldView: CardFieldView?
    public weak var cardFormView: CardFormView?
    public var embeddedInstance: EmbeddedPaymentElement?

    @objc public func invalidateCustomerSessionRequests() {}

    @objc public func invalidateCheckoutControllers() {}
}
