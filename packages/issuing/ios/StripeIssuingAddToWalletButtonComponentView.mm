#import "StripeIssuingAddToWalletButtonComponentView.h"

#import <react/renderer/components/rnstripeissuing/ComponentDescriptors.h>
#import <react/renderer/components/rnstripeissuing/EventEmitters.h>
#import <react/renderer/components/rnstripeissuing/Props.h>
#import <react/renderer/components/rnstripeissuing/RCTComponentViewHelpers.h>

#import <React/RCTConversions.h>
#import <React/RCTFabricComponentsPlugins.h>

#if __has_include(<react/utils/FollyConvert.h>)
#import <react/utils/FollyConvert.h>
#elif __has_include("FollyConvert.h")
#import "FollyConvert.h"
#elif __has_include("RCTFollyConvert.h")
#import "RCTFollyConvert.h"
#else
#error "FollyConvert.h not found. Ensure React-utils & RCT-Folly pods are installed."
#endif

#import "StripeSwiftInterop.h"

using namespace facebook::react;

static NSDictionary *_Nullable IssuingDictionaryFromDynamic(const folly::dynamic &dyn)
{
  if (!dyn.isObject()) {
    return nil;
  }
  NSMutableDictionary *dict = [[NSMutableDictionary alloc] initWithCapacity:dyn.size()];
  for (const auto &elem : dyn.items()) {
    id key = facebook::react::convertFollyDynamicToId(elem.first);
    id value = facebook::react::convertFollyDynamicToId(elem.second);
    if (key && value && value != (id)kCFNull) {
      dict[key] = value;
    }
  }
  return dict;
}

@interface StripeIssuingAddToWalletButtonComponentView () <RCTStripeIssuingAddToWalletButtonViewProtocol>
@end

@implementation StripeIssuingAddToWalletButtonComponentView {
  StripeIssuingAddToWalletButtonView *_view;
}

// Needed because of this: https://github.com/facebook/react-native/pull/37274
+ (void)load
{
  [super load];
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps = std::make_shared<const StripeIssuingAddToWalletButtonProps>();
    _props = defaultProps;
    [self prepareView];
  }

  return self;
}

- (void)prepareView
{
  _view = [[StripeIssuingAddToWalletButtonView alloc] initWithFrame:self.frame];
  self.contentView = _view;

  __weak __typeof(self) weakSelf = self;

  _view.onCompleteAction = ^(NSDictionary *event) {
    __typeof(self) strongSelf = weakSelf;
    if (!strongSelf || !strongSelf->_eventEmitter) {
      return;
    }
    NSString *status = event[@"status"] ?: @"";
    StripeIssuingAddToWalletButtonEventEmitter::OnCompleteAction emitterEvent = {
        .status = RCTStringFromNSString(status),
        .error = convertIdToFollyDynamic(event[@"error"])};
    std::static_pointer_cast<const StripeIssuingAddToWalletButtonEventEmitter>(strongSelf->_eventEmitter)
        ->onCompleteAction(std::move(emitterEvent));
  };
}

- (void)updateProps:(const facebook::react::Props::Shared &)props
           oldProps:(const facebook::react::Props::Shared &)oldProps
{
  const auto &newViewProps = *std::static_pointer_cast<const StripeIssuingAddToWalletButtonProps>(props);

  _view.iosTheme = RCTNSStringFromStringNilIfEmpty(newViewProps.iosTheme);
  _view.androidDisplayMode = RCTNSStringFromStringNilIfEmpty(newViewProps.androidDisplayMode);
  _view.testEnv = newViewProps.testEnv;
  _view.isBounceProvisioned = newViewProps.isBounceProvisioned;
  _view.client = IssuingDictionaryFromDynamic(newViewProps.client);
  _view.cardDetails = IssuingDictionaryFromDynamic(newViewProps.cardDetails);
  _view.ephemeralKey = IssuingDictionaryFromDynamic(newViewProps.ephemeralKey);
  _view.token = IssuingDictionaryFromDynamic(newViewProps.token);

  [super updateProps:props oldProps:oldProps];
}

#pragma mark - RCTComponentViewProtocol

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<StripeIssuingAddToWalletButtonComponentDescriptor>();
}

- (void)prepareForRecycle
{
  [super prepareForRecycle];
  [self prepareView];
}

@end

Class<RCTComponentViewProtocol> StripeIssuingAddToWalletButtonCls(void)
{
  return StripeIssuingAddToWalletButtonComponentView.class;
}
