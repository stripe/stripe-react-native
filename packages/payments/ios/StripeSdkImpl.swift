import Foundation

// The root target still compiles ios/StripeSdkImpl.swift as StripeSdkImpl.
// This shell uses a distinct ObjC name until that class leaves the root pod.
// The StripeSdkEmitter protocol lives in this pod. StripePaymentsModule in ios/StripeSdk.mm still conforms to it. Root StripeSdkImpl holds emitter.
// The root class still owns the invalidate methods.
@objc(StripePaymentsSdkImpl)
public class StripeSdkImpl: NSObject {

    @objc public static let shared = StripeSdkImpl()

    @objc public func invalidateCustomerSessionRequests() {}

    @objc public func invalidateCheckoutControllers() {}
}
