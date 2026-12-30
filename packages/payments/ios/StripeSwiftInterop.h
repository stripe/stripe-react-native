// Import this header instead of StripeReactNativePayments-Swift.h so the
// generated header's protocol references are declared first.

@protocol STPAuthenticationContext;
@protocol PKPaymentAuthorizationViewControllerDelegate;
@protocol STPAUBECSDebitFormViewDelegate;
@protocol STPPaymentCardTextFieldDelegate;
@protocol STPCardFormViewDelegate;

typedef NS_ENUM(NSInteger, STPPaymentStatus);

#import <React/RCTBridgeModule.h>
#import <React/RCTVersion.h>
#import <React/RCTViewManager.h>

#if __has_include(<StripeReactNativePayments/StripeReactNativePayments-Swift.h>)
#import <StripeReactNativePayments/StripeReactNativePayments-Swift.h>
#elif __has_include("StripeReactNativePayments-Swift.h")
#import "StripeReactNativePayments-Swift.h"
#endif
