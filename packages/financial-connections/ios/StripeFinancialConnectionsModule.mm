#import "StripeFinancialConnectionsModule.h"
#import <StripeReactNativeFinancialConnections/StripeReactNativeFinancialConnections-Swift.h>

@interface StripeFinancialConnectionsModule () <FinancialConnectionsEventEmitter>
@end

@implementation StripeFinancialConnectionsModule

RCT_EXPORT_MODULE(StripeFinancialConnections)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  self = [super init];
  if (self) {
    StripeFinancialConnectionsClient.shared.emitter = self;
  }
  return self;
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[ @"onFinancialConnectionsEvent" ];
}

- (void)emitFinancialConnectionsEvent:(NSDictionary *)body
{
  [self sendEventWithName:@"onFinancialConnectionsEvent" body:body];
}

RCT_EXPORT_METHOD(setFinancialConnectionsForceNativeFlow:(BOOL)enabled
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeFinancialConnectionsClient.shared setForceNativeFlow:enabled resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(collectFinancialConnectionsAccounts:(nonnull NSString *)clientSecret
                  params:(nonnull NSDictionary *)params
                  client:(nonnull NSDictionary *)client
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeFinancialConnectionsClient.shared collectAccounts:clientSecret params:params client:client resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(collectBankAccountToken:(nonnull NSString *)clientSecret
                  params:(nonnull NSDictionary *)params
                  client:(nonnull NSDictionary *)client
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeFinancialConnectionsClient.shared collectToken:clientSecret params:params client:client resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(collectBankAccount:(BOOL)isPaymentIntent
                  clientSecret:(nonnull NSString *)clientSecret
                  params:(nonnull NSDictionary *)params
                  client:(nonnull NSDictionary *)client
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeFinancialConnectionsClient.shared collectBankAccount:isPaymentIntent clientSecret:clientSecret params:params client:client resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(verifyMicrodeposits:(BOOL)isPaymentIntent
                  clientSecret:(nonnull NSString *)clientSecret
                  params:(nonnull NSDictionary *)params
                  client:(nonnull NSDictionary *)client
                  resolve:(nonnull RCTPromiseResolveBlock)resolve
                  reject:(nonnull RCTPromiseRejectBlock)reject)
{
  [StripeFinancialConnectionsClient.shared verifyMicrodeposits:isPaymentIntent clientSecret:clientSecret params:params client:client resolver:resolve rejecter:reject];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStripeFinancialConnectionsModuleSpecJSI>(params);
}

@end
