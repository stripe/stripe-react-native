#import <React/RCTBridge+Private.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>
#import <XCTest/XCTest.h>
#import <objc/runtime.h>

// The payments pod keeps StripePaymentsModule.h private, so the test looks the
// class up at runtime.
@protocol StripeSdkImplAccess
+ (NSObject *)shared;
@end

@protocol StripePaymentsModuleRuntime <NSObject>
- (NSArray<NSString *> *)supportedEvents;
- (void)addListener:(NSString *)eventName;
- (void)invalidate;
@end

static NSString *StripePaymentsRecordedEventName = nil;
static id StripePaymentsRecordedEventBody = nil;
static NSUInteger StripePaymentsStartObservingCount = 0;
static NSUInteger StripePaymentsStopObservingCount = 0;

static Class StripePaymentsRecordingClass(void)
{
  static Class recordingClass = Nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    Class existing = NSClassFromString(@"StripePaymentsModuleRecordingEmitter");
    if (existing != Nil) {
      recordingClass = existing;
      return;
    }
    Class base = NSClassFromString(@"StripePaymentsModule");
    if (base == Nil) {
      return;
    }
    recordingClass = objc_allocateClassPair(base, "StripePaymentsModuleRecordingEmitter", 0);
    class_addMethod(
        recordingClass,
        @selector(sendEventWithName:body:),
        imp_implementationWithBlock(^(__unused id self, NSString *name, id body) {
          StripePaymentsRecordedEventName = name;
          StripePaymentsRecordedEventBody = body;
        }),
        "v@:@@");
    class_addMethod(
        recordingClass,
        @selector(startObserving),
        imp_implementationWithBlock(^(__unused id self) {
          StripePaymentsStartObservingCount += 1;
        }),
        "v@:");
    class_addMethod(
        recordingClass,
        @selector(stopObserving),
        imp_implementationWithBlock(^(__unused id self) {
          StripePaymentsStopObservingCount += 1;
        }),
        "v@:");
    objc_registerClassPair(recordingClass);
  });
  return recordingClass;
}

static NSObject *StripePaymentsSharedImpl(void)
{
  Class implClass = NSClassFromString(@"StripeSdkImpl");
  return [(id<StripeSdkImplAccess>)implClass shared];
}

@interface StripePaymentsModuleTests : XCTestCase
@property (nonatomic, strong) id savedEmitter;
@end

@implementation StripePaymentsModuleTests

- (void)setUp
{
  [super setUp];
  self.savedEmitter = [StripePaymentsSharedImpl() valueForKey:@"emitter"];
  StripePaymentsRecordedEventName = nil;
  StripePaymentsRecordedEventBody = nil;
  StripePaymentsStartObservingCount = 0;
  StripePaymentsStopObservingCount = 0;
}

- (void)tearDown
{
  [StripePaymentsSharedImpl() setValue:self.savedEmitter forKey:@"emitter"];
  self.savedEmitter = nil;
  [super tearDown];
}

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
    @"canAddCardToWallet",
    @"isCardInWallet",
    @"openAuthenticatedWebView",
    @"downloadAndShareFile",
  ]) {
    XCTAssertTrue([self class:legacy declaresMethod:method], @"%@ missing from StripeUnextracted", method);
    XCTAssertFalse([self class:payments declaresMethod:method], @"%@ was moved onto StripePayments", method);
  }
  Class financialConnections = NSClassFromString(@"StripeFinancialConnectionsModule");
  XCTAssertNotEqual(financialConnections, Nil);
  XCTAssertEqualObjects([financialConnections moduleName], @"StripeFinancialConnections");
  for (NSString *method in @[
    @"collectBankAccount",
    @"collectBankAccountToken",
    @"collectFinancialConnectionsAccounts",
    @"verifyMicrodeposits",
    @"setFinancialConnectionsForceNativeFlow",
  ]) {
    XCTAssertTrue([self class:financialConnections declaresMethod:method], @"%@ missing from StripeFinancialConnections", method);
    XCTAssertFalse([self class:payments declaresMethod:method], @"%@ was moved onto StripePayments", method);
    XCTAssertFalse([self class:legacy declaresMethod:method], @"%@ is still on StripeUnextracted", method);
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

- (NSArray<NSDictionary *> *)emitCases
{
  return @[
    @{@"selector" : @"emitOnConfirmHandlerCallback:", @"event" : @"onConfirmHandlerCallback", @"sendsArgument" : @YES},
    @{@"selector" : @"emitOnPlatformPayConfirmHandlerCallback:", @"event" : @"onPlatformPayConfirmHandlerCallback", @"sendsArgument" : @YES},
    @{@"selector" : @"emitOnConfirmationTokenHandlerCallback:", @"event" : @"onConfirmationTokenHandlerCallback", @"sendsArgument" : @YES},
    @{@"selector" : @"emitOnOrderTrackingCallback", @"event" : @"onOrderTrackingCallback", @"sendsArgument" : @NO},
    @{@"selector" : @"emitOnOrderTrackingCallbackPayload:", @"event" : @"onOrderTrackingCallback", @"sendsArgument" : @YES},
    @{@"selector" : @"emitOnCustomerAdapterFetchPaymentMethodsCallback", @"event" : @"onCustomerAdapterFetchPaymentMethodsCallback", @"sendsArgument" : @NO},
    @{@"selector" : @"emitOnCustomerAdapterAttachPaymentMethodCallback:", @"event" : @"onCustomerAdapterAttachPaymentMethodCallback", @"sendsArgument" : @YES},
    @{@"selector" : @"emitOnCustomerAdapterDetachPaymentMethodCallback:", @"event" : @"onCustomerAdapterDetachPaymentMethodCallback", @"sendsArgument" : @YES},
    @{@"selector" : @"emitOnCustomerAdapterSetSelectedPaymentOptionCallback:", @"event" : @"onCustomerAdapterSetSelectedPaymentOptionCallback", @"sendsArgument" : @YES},
    @{@"selector" : @"emitOnCustomerAdapterFetchSelectedPaymentOptionCallback", @"event" : @"onCustomerAdapterFetchSelectedPaymentOptionCallback", @"sendsArgument" : @NO},
    @{@"selector" : @"emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback", @"event" : @"onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback", @"sendsArgument" : @NO},
    @{@"selector" : @"emitOnCustomerSessionProviderSetupIntentClientSecret", @"event" : @"onCustomerSessionProviderSetupIntentClientSecret", @"sendsArgument" : @NO},
    @{@"selector" : @"emitOnCustomerSessionProviderCustomerSessionClientSecret:", @"event" : @"onCustomerSessionProviderCustomerSessionClientSecret", @"sendsArgument" : @YES},
    @{@"selector" : @"emitEmbeddedPaymentElementDidUpdateHeight:", @"event" : @"embeddedPaymentElementDidUpdateHeight", @"sendsArgument" : @YES},
    @{@"selector" : @"emitEmbeddedPaymentElementWillPresent", @"event" : @"embeddedPaymentElementWillPresent", @"sendsArgument" : @NO},
    @{@"selector" : @"emitEmbeddedPaymentElementDidUpdatePaymentOption:", @"event" : @"embeddedPaymentElementDidUpdatePaymentOption", @"sendsArgument" : @YES},
    @{@"selector" : @"emitEmbeddedPaymentElementFormSheetConfirmComplete:", @"event" : @"embeddedPaymentElementFormSheetConfirmComplete", @"sendsArgument" : @YES},
    @{@"selector" : @"emitEmbeddedPaymentElementRowSelectionImmediateAction", @"event" : @"embeddedPaymentElementRowSelectionImmediateAction", @"sendsArgument" : @NO},
    @{@"selector" : @"emitEmbeddedPaymentElementRowSelectionImmediateActionPayload:", @"event" : @"embeddedPaymentElementRowSelectionImmediateAction", @"sendsArgument" : @YES},
    @{@"selector" : @"emitEmbeddedPaymentElementLoadingFailed:", @"event" : @"embeddedPaymentElementLoadingFailed", @"sendsArgument" : @YES},
    @{@"selector" : @"emitOnCustomPaymentMethodConfirmHandlerCallback:", @"event" : @"onCustomPaymentMethodConfirmHandlerCallback", @"sendsArgument" : @YES},
    @{@"selector" : @"emitPaymentMethodMessagingElementDidUpdateHeight:", @"event" : @"paymentMethodMessagingElementDidUpdateHeight", @"sendsArgument" : @YES},
    @{@"selector" : @"emitPaymentMethodMessagingElementConfigureResult:", @"event" : @"paymentMethodMessagingElementConfigureResult", @"sendsArgument" : @YES},
    @{@"selector" : @"emitCheckoutControllerDidUpdate:", @"event" : @"checkoutControllerDidUpdate", @"sendsArgument" : @YES},
    @{@"selector" : @"emitCheckoutControllerDidSelectPaymentOption:", @"event" : @"checkoutControllerDidSelectPaymentOption", @"sendsArgument" : @YES},
    @{@"selector" : @"emitCheckoutExpressCheckoutDidComplete:", @"event" : @"checkoutExpressCheckoutDidComplete", @"sendsArgument" : @YES},
    @{@"selector" : @"emitCheckoutServerUpdateRequested:", @"event" : @"checkoutServerUpdateRequested", @"sendsArgument" : @YES},
  ];
}

- (void)testInitAssignsTheSharedEmitter
{
  Class moduleClass = NSClassFromString(@"StripePaymentsModule");
  XCTAssertNotEqual(moduleClass, Nil);
  id module = [[moduleClass alloc] init];

  XCTAssertTrue([StripePaymentsSharedImpl() valueForKey:@"emitter"] == module);
}

- (void)testSupportedEvents
{
  Class moduleClass = NSClassFromString(@"StripePaymentsModule");
  id<StripePaymentsModuleRuntime> module = [[moduleClass alloc] init];
  NSArray<NSString *> *events = @[
    @"onOrderTrackingCallback",
    @"onConfirmHandlerCallback",
    @"onPlatformPayConfirmHandlerCallback",
    @"onConfirmationTokenHandlerCallback",
    @"onCustomerAdapterFetchPaymentMethodsCallback",
    @"onCustomerAdapterAttachPaymentMethodCallback",
    @"onCustomerAdapterDetachPaymentMethodCallback",
    @"onCustomerAdapterSetSelectedPaymentOptionCallback",
    @"onCustomerAdapterFetchSelectedPaymentOptionCallback",
    @"onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback",
    @"onCustomerSessionProviderSetupIntentClientSecret",
    @"onCustomerSessionProviderCustomerSessionClientSecret",
    @"embeddedPaymentElementDidUpdateHeight",
    @"embeddedPaymentElementWillPresent",
    @"embeddedPaymentElementDidUpdatePaymentOption",
    @"embeddedPaymentElementFormSheetConfirmComplete",
    @"embeddedPaymentElementRowSelectionImmediateAction",
    @"embeddedPaymentElementLoadingFailed",
    @"onCustomPaymentMethodConfirmHandlerCallback",
    @"paymentMethodMessagingElementDidUpdateHeight",
    @"paymentMethodMessagingElementConfigureResult",
    @"checkoutControllerDidUpdate",
    @"checkoutServerUpdateRequested",
    @"checkoutControllerDidSelectPaymentOption",
    @"checkoutExpressCheckoutDidComplete",
  ];

  XCTAssertEqualObjects([module supportedEvents], events);
}

- (void)testEmitMethodsSendTheEventNameAndBody
{
  Class moduleClass = NSClassFromString(@"StripePaymentsModule");
  Class recordingClass = StripePaymentsRecordingClass();
  XCTAssertNotEqual(recordingClass, Nil);
  id recorder = [[recordingClass alloc] init];
  NSArray<NSDictionary *> *cases = [self emitCases];

  NSMutableSet<NSString *> *discovered = [NSMutableSet set];
  unsigned int count = 0;
  Method *methods = class_copyMethodList(moduleClass, &count);
  for (unsigned int index = 0; index < count; index++) {
    NSString *selector = NSStringFromSelector(method_getName(methods[index]));
    if ([selector hasPrefix:@"emit"]) {
      [discovered addObject:selector];
    }
  }
  free(methods);

  NSMutableSet<NSString *> *expectedSelectors = [NSMutableSet set];
  NSMutableSet<NSString *> *emittedNames = [NSMutableSet set];
  for (NSDictionary *emitCase in cases) {
    [expectedSelectors addObject:emitCase[@"selector"]];
    [emittedNames addObject:emitCase[@"event"]];
  }
  XCTAssertEqualObjects(discovered, expectedSelectors);

  id<StripePaymentsModuleRuntime> typed = recorder;
  NSSet<NSString *> *supported = [NSSet setWithArray:[typed supportedEvents]];
  XCTAssertEqualObjects(emittedNames, supported);

  for (NSDictionary *emitCase in cases) {
    SEL selector = NSSelectorFromString(emitCase[@"selector"]);
    NSMethodSignature *signature = [recorder methodSignatureForSelector:selector];
    XCTAssertNotNil(signature, @"%@", emitCase[@"selector"]);
    NSInvocation *invocation = [NSInvocation invocationWithMethodSignature:signature];
    invocation.target = recorder;
    invocation.selector = selector;
    NSDictionary *body = @{@"selector" : emitCase[@"selector"]};
    if ([emitCase[@"sendsArgument"] boolValue]) {
      [invocation setArgument:&body atIndex:2];
    }
    [invocation invoke];

    XCTAssertEqualObjects(StripePaymentsRecordedEventName, emitCase[@"event"], @"%@", emitCase[@"selector"]);
    if ([emitCase[@"sendsArgument"] boolValue]) {
      XCTAssertEqualObjects(StripePaymentsRecordedEventBody, body, @"%@", emitCase[@"selector"]);
    } else {
      XCTAssertEqualObjects(StripePaymentsRecordedEventBody, @{}, @"%@", emitCase[@"selector"]);
    }
  }
}

- (void)testInvalidateClearsTheEmitterAndListeners
{
  Class moduleClass = NSClassFromString(@"StripePaymentsModule");
  Class recordingClass = StripePaymentsRecordingClass();
  id<StripePaymentsModuleRuntime> recorder = [[recordingClass alloc] init];
  NSObject *shared = StripePaymentsSharedImpl();
  XCTAssertTrue([shared valueForKey:@"emitter"] == recorder);

  [recorder addListener:@"onOrderTrackingCallback"];
  XCTAssertEqual(StripePaymentsStartObservingCount, 1u);

  [recorder invalidate];
  XCTAssertNil([shared valueForKey:@"emitter"]);
  XCTAssertEqual(StripePaymentsStopObservingCount, 1u);

  [recorder addListener:@"onOrderTrackingCallback"];
  XCTAssertEqual(StripePaymentsStartObservingCount, 2u);

  id<StripePaymentsModuleRuntime> replacement = [[moduleClass alloc] init];
  id<StripePaymentsModuleRuntime> stale = [[moduleClass alloc] init];
  XCTAssertTrue([shared valueForKey:@"emitter"] == stale);

  [replacement invalidate];
  XCTAssertTrue([shared valueForKey:@"emitter"] == stale);

  [stale invalidate];
  XCTAssertNil([shared valueForKey:@"emitter"]);
}

@end
