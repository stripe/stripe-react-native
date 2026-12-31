#import "StripePaymentsModule.h"
#import "StripeSwiftInterop.h"

#import <React/RCTEventEmitter.h>

@interface StripeReactNativePaymentsModule ()
@end

@implementation StripeReactNativePaymentsModule

RCT_EXTERN void RCTRegisterModule(Class);

+ (NSString *)moduleName
{
  return @"StripePayments";
}

+ (void)load
{
  RCTRegisterModule(self);
}

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  return [super init];
}

- (void)invalidate
{
  [StripePaymentsSdkImpl.shared invalidateCustomerSessionRequests];
  [StripePaymentsSdkImpl.shared invalidateCheckoutControllers];
  [StripePaymentsSdkImpl.shared invalidateCustomPaymentMethodResults];
  [super invalidate];
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[];
}

RCT_EXPORT_METHOD(createPaymentMethod:(nonnull NSDictionary *)params
                              options:(nonnull NSDictionary *)options
                              resolve:(nonnull RCTPromiseResolveBlock)resolve
                               reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared createPaymentMethod:params options:options resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(handleNextAction:(nonnull NSString *)paymentIntentClientSecret
                         returnURL:(NSString *_Nullable)returnURL
                           resolve:(nonnull RCTPromiseResolveBlock)resolve
                            reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared handleNextAction:paymentIntentClientSecret
                                       returnURL:returnURL
                                        resolver:resolve
                                        rejecter:reject];
}

RCT_EXPORT_METHOD(handleNextActionForSetup:(nonnull NSString *)setupIntentClientSecret
                                 returnURL:(NSString *_Nullable)returnURL
                                   resolve:(nonnull RCTPromiseResolveBlock)resolve
                                    reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared handleNextActionForSetup:setupIntentClientSecret
                                               returnURL:returnURL
                                                resolver:resolve
                                                rejecter:reject];
}

RCT_EXPORT_METHOD(confirmPayment:(nonnull NSString *)paymentIntentClientSecret
                          params:(NSDictionary *_Nullable)params
                         options:(nonnull NSDictionary *)options
                         resolve:(nonnull RCTPromiseResolveBlock)resolve
                          reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared confirmPayment:paymentIntentClientSecret
                                          data:params
                                       options:options
                                      resolver:resolve
                                      rejecter:reject];
}

RCT_EXPORT_METHOD(confirmSetupIntent:(nonnull NSString *)paymentIntentClientSecret
                              params:(nonnull NSDictionary *)params
                             options:(nonnull NSDictionary *)options
                             resolve:(nonnull RCTPromiseResolveBlock)resolve
                              reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared confirmSetupIntent:paymentIntentClientSecret
                                              data:params
                                           options:options
                                          resolver:resolve
                                          rejecter:reject];
}

RCT_EXPORT_METHOD(retrievePaymentIntent:(nonnull NSString *)clientSecret
                                resolve:(nonnull RCTPromiseResolveBlock)resolve
                                 reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared retrievePaymentIntent:clientSecret resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(retrieveSetupIntent:(nonnull NSString *)clientSecret
                              resolve:(nonnull RCTPromiseResolveBlock)resolve
                               reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared retrieveSetupIntent:clientSecret resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(createTokenForCVCUpdate:(nonnull NSString *)cvc
                                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                                   reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared createTokenForCVCUpdate:cvc resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(createToken:(nonnull NSDictionary *)params
                      resolve:(nonnull RCTPromiseResolveBlock)resolve
                       reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared createToken:params resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(handleURLCallback:(nonnull NSString *)url
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  (void)url;
  resolve(@NO);
}

RCT_EXPORT_METHOD(initPaymentSheet:(nonnull NSDictionary *)params
                           resolve:(nonnull RCTPromiseResolveBlock)resolve
                            reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared initPaymentSheet:params resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(presentPaymentSheet:(nonnull NSDictionary *)options
                              resolve:(nonnull RCTPromiseResolveBlock)resolve
                               reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared presentPaymentSheet:options resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(confirmPaymentSheetPayment:(nonnull RCTPromiseResolveBlock)resolve
                                      reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared confirmPaymentSheetPayment:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(resetPaymentSheetCustomer:(nonnull RCTPromiseResolveBlock)resolve
                                     reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared resetPaymentSheetCustomer:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(intentCreationCallback:(nonnull NSDictionary *)result
                                 resolve:(nonnull RCTPromiseResolveBlock)resolve
                                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared intentCreationCallback:result resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(confirmationTokenCreationCallback:(nonnull NSDictionary *)result
                                            resolve:(nonnull RCTPromiseResolveBlock)resolve
                                             reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared confirmationTokenCreationCallback:result resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(customPaymentMethodResultCallback:(nonnull NSDictionary *)result
                                            resolve:(nonnull RCTPromiseResolveBlock)resolve
                                             reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared customPaymentMethodResultCallback:result resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(createCheckout:(nonnull NSDictionary *)params
                   controllerId:(nonnull NSString *)controllerId
                         resolve:(nonnull RCTPromiseResolveBlock)resolve
                          reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared createCheckout:params controllerId:controllerId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(clearCheckoutLocalCustomerData:(nonnull RCTPromiseResolveBlock)resolve
                               reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared clearCheckoutLocalCustomerData:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(destroyCheckout:(nonnull NSString *)controllerId
                          resolve:(nonnull RCTPromiseResolveBlock)resolve
                           reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared destroyCheckout:controllerId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(updateCheckoutEmail:(nonnull NSString *)controllerId
                                email:(nullable NSString *)email
                              resolve:(nonnull RCTPromiseResolveBlock)resolve
                               reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared updateCheckoutEmail:controllerId email:email resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(updateCheckoutShippingAddress:(nonnull NSString *)controllerId
                                          params:(nonnull NSDictionary *)params
                                         resolve:(nonnull RCTPromiseResolveBlock)resolve
                                          reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared updateCheckoutShippingAddress:controllerId params:params resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(applyCheckoutPromotionCode:(nonnull NSString *)controllerId
                               promotionCode:(nonnull NSString *)promotionCode
                                      resolve:(nonnull RCTPromiseResolveBlock)resolve
                                       reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared applyCheckoutPromotionCode:controllerId promotionCode:promotionCode resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(removeCheckoutPromotionCode:(nonnull NSString *)controllerId
                                       resolve:(nonnull RCTPromiseResolveBlock)resolve
                                        reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared removeCheckoutPromotionCode:controllerId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(clearCheckoutPaymentOption:(nonnull NSString *)controllerId
                                      resolve:(nonnull RCTPromiseResolveBlock)resolve
                                       reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared clearCheckoutPaymentOption:controllerId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(confirmCheckout:(nonnull NSString *)controllerId
                           resolve:(nonnull RCTPromiseResolveBlock)resolve
                            reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared confirmCheckout:controllerId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(presentCheckoutPaymentElement:(nonnull NSString *)controllerId
                                       resolve:(nonnull RCTPromiseResolveBlock)resolve
                                        reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared presentCheckoutPaymentElement:controllerId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(presentCheckoutShippingAddressElement:(nonnull NSString *)controllerId
                                              resolve:(nonnull RCTPromiseResolveBlock)resolve
                                               reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared presentCheckoutShippingAddressElement:controllerId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(runCheckoutServerUpdate:(nonnull NSString *)controllerId
                              operationId:(nonnull NSString *)operationId
                                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                                   reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared runCheckoutServerUpdate:controllerId operationId:operationId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(completeCheckoutServerUpdate:(nonnull NSString *)controllerId
                                   operationId:(nonnull NSString *)operationId
                                         error:(nullable NSString *)error
                                       resolve:(nonnull RCTPromiseResolveBlock)resolve
                                        reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripePaymentsSdkImpl.shared completeCheckoutServerUpdate:controllerId operationId:operationId error:error resolver:resolve rejecter:reject];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripePaymentsModuleSpecJSI>(params);
}

@end
