import Foundation
import React
import StripeReactNativePayments

// Root Embedded methods forward to the payments StripeSdkImpl.
extension StripeSdkImpl {
  @objc(createEmbeddedPaymentElement:configuration:resolve:reject:)
  public func createEmbeddedPaymentElement(intentConfig: NSDictionary,
                                           configuration: NSDictionary,
                                           resolve: @escaping RCTPromiseResolveBlock,
                                           reject: @escaping RCTPromiseRejectBlock) {
    StripeReactNativePayments.StripeSdkImpl.shared.createEmbeddedPaymentElement(
      intentConfig: intentConfig,
      configuration: configuration,
      resolve: resolve,
      reject: reject
    )
  }

  @objc(confirmEmbeddedPaymentElement:reject:)
  public func confirmEmbeddedPaymentElement(resolve: @escaping RCTPromiseResolveBlock,
                                            reject: @escaping RCTPromiseRejectBlock) {
    StripeReactNativePayments.StripeSdkImpl.shared.confirmEmbeddedPaymentElement(
      resolve: resolve,
      reject: reject
    )
  }

  @objc(updateEmbeddedPaymentElement:resolve:reject:)
  public func updateEmbeddedPaymentElement(
    intentConfig: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    StripeReactNativePayments.StripeSdkImpl.shared.updateEmbeddedPaymentElement(
      intentConfig: intentConfig,
      resolve: resolve,
      reject: reject
    )
  }

  @objc(clearEmbeddedPaymentOption)
  public func clearEmbeddedPaymentOption() {
    StripeReactNativePayments.StripeSdkImpl.shared.clearEmbeddedPaymentOption()
  }
}
