#import "ConnectContentInsetComponentView.h"

#import <react/renderer/components/rnstripe/ComponentDescriptors.h>
#import <react/renderer/components/rnstripe/EventEmitters.h>
#import <react/renderer/components/rnstripe/Props.h>
#import <react/renderer/components/rnstripe/RCTComponentViewHelpers.h>

#import <React/RCTFabricComponentsPlugins.h>
#import <WebKit/WebKit.h>

using namespace facebook::react;

@interface ConnectContentInsetComponentView () <RCTStripeConnectContentInsetViewViewProtocol>
@end

@implementation ConnectContentInsetComponentView {
  CGFloat _reportedTop;
  CGFloat _reportedContentOffset;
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
    _reportedContentOffset = -2;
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
  _reportedContentOffset = -2;
  [self reportContentInset];
}

- (void)prepareForRecycle
{
  [super prepareForRecycle];
  _reportedTop = -1;
  _reportedContentOffset = -2;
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
  // A web view that insets its scroll view moves the page down itself. Otherwise the page gets the safe area and
  // lays itself out below it, which this view knows before the web view does.
  WKWebView *webView = [self findWebViewIn:self];
  CGFloat scrollInset = webView ? webView.scrollView.adjustedContentInset.top : 0;
  CGFloat webViewTop = webView ? [webView convertPoint:CGPointZero toView:self].y : 0;
  CGFloat top = scrollInset > 0 ? webViewTop + scrollInset : MAX(webViewTop, self.safeAreaInsets.top);
  CGFloat contentOffset = webView ? webViewTop + scrollInset : -1;
  if (top == _reportedTop && contentOffset == _reportedContentOffset) {
    return;
  }
  _reportedTop = top;
  _reportedContentOffset = contentOffset;
  StripeConnectContentInsetViewEventEmitter::OnContentInsetChange event = {.top = top, .contentOffset = contentOffset};
  std::static_pointer_cast<const StripeConnectContentInsetViewEventEmitter>(_eventEmitter)
      ->onContentInsetChange(std::move(event));
}

// The web view's own inset is what moves Connect.js's content, and can differ from this view's safe area.
- (nullable WKWebView *)findWebViewIn:(UIView *)view
{
  for (UIView *subview in view.subviews) {
    if ([subview isKindOfClass:WKWebView.class]) {
      return (WKWebView *)subview;
    }
    WKWebView *webView = [self findWebViewIn:subview];
    if (webView) {
      return webView;
    }
  }
  return nil;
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
