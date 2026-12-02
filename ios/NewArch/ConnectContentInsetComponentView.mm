#import "ConnectContentInsetComponentView.h"

#import <react/renderer/components/rnstripe/ComponentDescriptors.h>
#import <react/renderer/components/rnstripe/EventEmitters.h>
#import <react/renderer/components/rnstripe/Props.h>
#import <react/renderer/components/rnstripe/RCTComponentViewHelpers.h>

#import <React/RCTFabricComponentsPlugins.h>

using namespace facebook::react;

@interface ConnectContentInsetComponentView () <RCTStripeConnectContentInsetViewViewProtocol>
@end

@implementation ConnectContentInsetComponentView {
  CGFloat _reportedTop;
  BOOL _isReportScheduled;
}

// Needed because of this: https://github.com/facebook/react-native/pull/37274
+ (void)load
{
  [super load];
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps = std::make_shared<const StripeConnectContentInsetViewProps>();
    _props = defaultProps;
    _reportedTop = -1;
  }

  return self;
}

- (void)safeAreaInsetsDidChange
{
  [super safeAreaInsetsDidChange];
  [self reportContentInset];
}

- (void)layoutSubviews
{
  [super layoutSubviews];
  [self reportContentInset];
}

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  [self reportContentInset];
}

- (void)updateEventEmitter:(const EventEmitter::Shared &)eventEmitter
{
  [super updateEventEmitter:eventEmitter];
  // The first inset can arrive before React has an event emitter to send it with.
  _reportedTop = -1;
  [self reportContentInset];
}

- (void)prepareForRecycle
{
  [super prepareForRecycle];
  _reportedTop = -1;
}

- (void)reportContentInset
{
  // A view that just moved into a window gets its view controller's safe area a moment later, so wait for it.
  if (_isReportScheduled) {
    return;
  }
  _isReportScheduled = YES;
  __weak __typeof(self) weakSelf = self;
  dispatch_async(dispatch_get_main_queue(), ^{
    __typeof(self) strongSelf = weakSelf;
    if (!strongSelf) {
      return;
    }
    strongSelf->_isReportScheduled = NO;
    [strongSelf sendContentInset];
  });
}

- (void)sendContentInset
{
  // Outside a window the inset is always zero, which would put the spinner too high for a frame.
  if (!_eventEmitter || !self.window) {
    return;
  }
  CGFloat top = self.safeAreaInsets.top;
  if (top == _reportedTop) {
    return;
  }
  _reportedTop = top;
  StripeConnectContentInsetViewEventEmitter::OnContentInsetChange event = {.top = top};
  std::static_pointer_cast<const StripeConnectContentInsetViewEventEmitter>(_eventEmitter)
      ->onContentInsetChange(std::move(event));
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<StripeConnectContentInsetViewComponentDescriptor>();
}

@end

Class<RCTComponentViewProtocol> StripeConnectContentInsetViewCls(void)
{
  return ConnectContentInsetComponentView.class;
}
