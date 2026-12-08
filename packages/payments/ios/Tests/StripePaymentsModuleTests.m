#import <React/RCTBridge+Private.h>
#import <React/RCTBridgeModule.h>
#import <XCTest/XCTest.h>
#import <objc/runtime.h>

// The payments pod keeps StripePaymentsModule.h private, so the test looks the
// class up at runtime and declares the exported method itself.
@protocol StripePaymentsModuleAvailability
- (void)isAvailable:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject;
@end

@interface StripePaymentsModuleTests : XCTestCase
@end

@implementation StripePaymentsModuleTests

- (BOOL)class:(Class)cls declaresMethod:(NSString *)name
{
  unsigned int count = 0;
  Method *methods = class_copyMethodList(cls, &count);
  BOOL found = NO;
  NSString *prefix = [name stringByAppendingString:@":"];
  for (unsigned int index = 0; index < count; index++) {
    NSString *selector = NSStringFromSelector(method_getName(methods[index]));
    if ([selector isEqualToString:name] || [selector hasPrefix:prefix]) {
      found = YES;
      break;
    }
  }
  free(methods);
  return found;
}

- (void)testStripePaymentsBelongsToThePaymentsModule
{
  Class payments = NSClassFromString(@"StripePaymentsModule");
  Class legacy = NSClassFromString(@"StripeLegacySdkModule");
  XCTAssertNotEqual(payments, Nil);
  XCTAssertNotEqual(legacy, Nil);
  XCTAssertEqualObjects([payments moduleName], @"StripePayments");
  XCTAssertEqualObjects([legacy moduleName], @"StripeUnextracted");

  NSArray<NSString *> *paymentMethods = @[
    @"confirmPayment",
    @"confirmSetupIntent",
    @"createPaymentMethod",
    @"initPaymentSheet",
    @"presentPaymentSheet",
    @"createToken",
    @"handleNextAction",
    @"initCustomerSheet",
    @"createEmbeddedPaymentElement",
    @"createCheckout",
    @"initLinkController",
    @"confirmPlatformPay",
    @"handleURLCallback",
    @"retrievePaymentIntent",
    @"confirmPaymentSheetPayment",
    @"handleNextActionForSetup",
    @"presentCustomerSheet",
    @"confirmCheckout",
  ];
  for (NSString *method in paymentMethods) {
    XCTAssertTrue([self class:payments declaresMethod:method], @"%@ missing from StripePayments", method);
    XCTAssertFalse([self class:legacy declaresMethod:method], @"%@ is still on StripeUnextracted", method);
  }
  for (NSString *method in @[
    @"collectBankAccount",
    @"canAddCardToWallet",
    @"isCardInWallet",
    @"openAuthenticatedWebView",
    @"downloadAndShareFile",
  ]) {
    XCTAssertTrue([self class:legacy declaresMethod:method], @"%@ missing from StripeUnextracted", method);
    XCTAssertFalse([self class:payments declaresMethod:method], @"%@ was moved onto StripePayments", method);
  }

  NSArray<NSString *> *paymentViews = @[
    @"CardFieldComponentView",
    @"CardFormComponentView",
    @"AuBECSDebitFormComponentView",
    @"ApplePayButtonComponentView",
    @"AddressSheetViewComponentView",
    @"EmbeddedPaymentElementViewComponentView",
    @"PaymentMethodMessagingElementViewComponentView",
    @"CheckoutPaymentElementViewComponentView",
    @"CheckoutCurrencySelectorElementViewComponentView",
    @"CheckoutExpressCheckoutElementViewComponentView",
    @"StripeContainerComponentView",
  ];
  const char *paymentsImage = class_getImageName(payments);
  const char *legacyImage = class_getImageName(legacy);
  XCTAssertTrue(paymentsImage != NULL);
  XCTAssertTrue(legacyImage != NULL);
  for (NSString *viewName in paymentViews) {
    Class view = NSClassFromString(viewName);
    XCTAssertNotEqual(view, Nil, @"%@", viewName);
    XCTAssertEqual(strcmp(class_getImageName(view), paymentsImage), 0, @"%@ is not in the payments image", viewName);
    XCTAssertNotEqual(strcmp(class_getImageName(view), legacyImage), 0);
  }
  Class navigationBar = NSClassFromString(@"NavigationBarComponentView");
  XCTAssertNotEqual(navigationBar, Nil);
  XCTAssertEqual(strcmp(class_getImageName(navigationBar), legacyImage), 0);
  XCTAssertNotEqual(strcmp(class_getImageName(navigationBar), paymentsImage), 0);

  NSUInteger paymentsOwners = 0;
  NSUInteger unextractedOwners = 0;
  for (Class cls in RCTGetModuleClasses()) {
    if (![cls respondsToSelector:@selector(moduleName)]) {
      continue;
    }
    NSString *name = [cls moduleName];
    if ([name isEqualToString:@"StripePayments"]) {
      paymentsOwners += 1;
      XCTAssertEqual(cls, payments);
    } else if ([name isEqualToString:@"StripeUnextracted"]) {
      unextractedOwners += 1;
      XCTAssertEqual(cls, legacy);
    }
    XCTAssertFalse([name isEqualToString:@"StripeSdk"] && cls == legacy);
  }

  XCTAssertEqual(paymentsOwners, 1u);
  XCTAssertEqual(unextractedOwners, 1u);
}

- (void)testIsAvailableResolvesTrue
{
  Class moduleClass = NSClassFromString(@"StripePaymentsModule");
  XCTAssertNotEqual(moduleClass, Nil);
  id<StripePaymentsModuleAvailability> module = [[moduleClass alloc] init];

  __block id resolved = nil;
  __block NSString *rejectedCode = nil;
  [module isAvailable:^(id result) {
    resolved = result;
  }
               reject:^(NSString *code, NSString *message, NSError *error) {
                 rejectedCode = code;
               }];

  XCTAssertEqualObjects(resolved, @YES);
  XCTAssertNil(rejectedCode);
}

@end
