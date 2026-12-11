#import "StripeOnrampSdk.h"
#import <StripeReactNativeCore/StripeReactNativeCore-Swift.h>
// Name the protocol before StripeReactNativeOnramp-Swift.h. Its ObjC
// declaration is generated into StripePayments-Swift.h. That header is not
// in StripePayments.framework/Headers, and including it textually fails
// under -fno-cxx-modules.
@protocol STPAuthenticationContext;
#import <StripeReactNativeOnramp/StripeReactNativeOnramp-Swift.h>

@interface StripeOnrampSdk () <OnrampSdkEmitter>
@end

@implementation StripeOnrampSdk
RCT_EXPORT_MODULE(OnrampSdk)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  self = [super init];
  if (self) {
    OnrampSdkImpl.shared.emitter = self;
  }
  return self;
}

RCT_EXPORT_METHOD(configureOnramp:(nonnull NSDictionary *)config
                           client:(nullable NSDictionary *)client
                          resolve:(nonnull RCTPromiseResolveBlock)resolve
                           reject:(nonnull RCTPromiseRejectBlock)reject)
{
  NSLog(@"[OnrampSdk] configureOnramp called with config: %@", config);
  [OnrampSdkImpl.shared configureOnramp:config client:client resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(isSamsungPaySupported:(nonnull RCTPromiseResolveBlock)resolve
                                reject:(nonnull RCTPromiseRejectBlock)reject)
{
  resolve(@NO);
}

RCT_EXPORT_METHOD(hasLinkAccount:(nonnull NSString *)email
                         resolve:(nonnull RCTPromiseResolveBlock)resolve
                          reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared hasLinkAccount:email resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(registerLinkUser:(nonnull NSDictionary *)info
                           resolve:(nonnull RCTPromiseResolveBlock)resolve
                            reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared registerLinkUser:info resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(authenticateUserWithToken:(nonnull NSString *)linkAuthTokenClientSecret
                                    resolve:(nonnull RCTPromiseResolveBlock)resolve
                                     reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared authenticateUserWithToken:linkAuthTokenClientSecret resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(registerWalletAddress:(nonnull NSString *)address
                                network:(nonnull NSString *)network
                                resolve:(nonnull RCTPromiseResolveBlock)resolve
                                 reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared registerWalletAddress:address network:network resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(deleteWalletAddress:(nonnull NSString *)walletId
                              resolve:(nonnull RCTPromiseResolveBlock)resolve
                               reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared deleteWalletAddress:walletId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(getWalletOwnershipChallenge:(nonnull NSString *)walletAddress
                                      network:(nonnull NSString *)network
                                      resolve:(nonnull RCTPromiseResolveBlock)resolve
                                       reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared getWalletOwnershipChallenge:walletAddress network:network resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(submitWalletOwnershipSignature:(nonnull NSString *)challengeId
                                         signature:(nonnull NSString *)signature
                                           resolve:(nonnull RCTPromiseResolveBlock)resolve
                                            reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared submitWalletOwnershipSignature:challengeId signature:signature resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(attachKycInfo:(nonnull NSDictionary *)info
                        resolve:(nonnull RCTPromiseResolveBlock)resolve
                         reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared attachKycInfo:info resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(retrieveMissingIdentifiers:(nonnull RCTPromiseResolveBlock)resolve
                                      reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared retrieveMissingIdentifiers:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(submitIdentifiers:(nonnull NSArray *)identifiers
                            resolve:(nonnull RCTPromiseResolveBlock)resolve
                             reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared submitIdentifiers:identifiers resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(presentUserAttestation:(nonnull RCTPromiseResolveBlock)resolve
                                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared presentUserAttestation:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(fulfillKycRequirements:(nonnull RCTPromiseResolveBlock)resolve
                                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared fulfillKycRequirements:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(presentTermsAndConditionsIfNeeded:(nonnull RCTPromiseResolveBlock)resolve
                                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared presentTermsAndConditionsIfNeeded:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(presentTermsOfServiceIfNeeded:(nonnull RCTPromiseResolveBlock)resolve
                                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared presentTermsOfServiceIfNeeded:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(presentKycInfoVerification:(NSDictionary *)updatedAddress
                                     resolve:(nonnull RCTPromiseResolveBlock)resolve
                                      reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared presentKycInfoVerification:updatedAddress resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(updatePhoneNumber:(nonnull NSString *)phone
                            resolve:(nonnull RCTPromiseResolveBlock)resolve
                             reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared updatePhoneNumber:phone resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(verifyIdentity:(nonnull RCTPromiseResolveBlock)resolve
                          reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared verifyIdentity:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(collectPaymentMethod:(nonnull NSString *)paymentMethod
                     platformPayParams:(nonnull NSDictionary *)platformPayParams
                               resolve:(nonnull RCTPromiseResolveBlock)resolve
                                reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared collectPaymentMethod:paymentMethod platformPayParams:platformPayParams resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(createCryptoPaymentToken:(nonnull RCTPromiseResolveBlock)resolve
                                    reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared createCryptoPaymentToken:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(performCheckout:(nonnull NSString *)onrampSessionId
                          resolve:(nonnull RCTPromiseResolveBlock)resolve
                           reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared performCheckout:onrampSessionId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(provideCheckoutClientSecret:(NSString *)clientSecret)
{
  [OnrampSdkImpl.shared provideCheckoutClientSecret:clientSecret];
}

RCT_EXPORT_METHOD(logout:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared logout:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(onrampAuthorize:(nonnull NSString *)linkAuthIntentId
                          resolve:(nonnull RCTPromiseResolveBlock)resolve
                           reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared onrampAuthorize:linkAuthIntentId resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(getCryptoTokenDisplayData:(nonnull NSDictionary *)token
                          resolve:(nonnull RCTPromiseResolveBlock)resolve
                           reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [OnrampSdkImpl.shared getCryptoTokenDisplayData:token resolver:resolve rejecter:reject];
}

- (void)invalidate
{
  [OnrampSdkImpl.shared failPendingCheckoutClientSecret];
  [StripeSdkModule clearProcessClientOwnedBy:self];
  [super invalidate];
}

RCT_EXPORT_METHOD(initialise:(nonnull NSDictionary *)params
                     resolve:(nonnull RCTPromiseResolveBlock)resolve
                      reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeSdkModule.shared initialise:params owner:self resolver:resolve rejecter:reject];
}


- (NSArray<NSString *> *)supportedEvents
{
  return @[ @"onCheckoutClientSecretRequested" ];
}

- (void)emitOnCheckoutClientSecretRequested:(NSDictionary *)value
{
  [self sendEventWithName:@"onCheckoutClientSecretRequested" body:value];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeOnrampSdkModuleSpecJSI>(params);
}

@end
