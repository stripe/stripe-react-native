#import <XCTest/XCTest.h>
#import <UIKit/UIKit.h>

#import <React/RCTViewComponentView.h>
#import <hermes/hermes.h>
#import <react/renderer/components/rnstripe/EventEmitters.h>
#import <react/renderer/core/EventDispatcher.h>
#import <react/renderer/runtimescheduler/RuntimeScheduler.h>

using namespace facebook::react;

/// Fabric component-view coverage without production test hooks.
/// `clear` and the empty `onFocusChange` payload are reached through
/// NSClassFromString and performSelector, same as
/// PaymentMethodMessagingElementComponentViewTests.
@interface CardFormComponentViewTests : XCTestCase
@end

@implementation CardFormComponentViewTests

- (void)testClearDropsTheEmbeddedCardNumber
{
  Class componentViewClass = NSClassFromString(@"CardFormComponentView");
  XCTAssertNotNil(componentViewClass);

  RCTViewComponentView *componentView =
      [[componentViewClass alloc] initWithFrame:CGRectMake(0, 0, 320, 200)];
  UIView *cardFormView = componentView.contentView;
  XCTAssertEqualObjects(NSStringFromClass(cardFormView.class), @"CardFormView");

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
  [cardFormView performSelector:@selector(didSetProps)];
#pragma clang diagnostic pop

  UIView *firstForm = cardFormView.subviews.firstObject;
  XCTAssertNotNil(firstForm);
  UITextField *numberField = [self firstTextFieldIn:firstForm classNameContaining:@"CardNumberInput"];
  XCTAssertNotNil(numberField);
  numberField.text = @"4242424242424242";

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
  [componentView performSelector:@selector(clear)];
#pragma clang diagnostic pop

  UIView *rebuiltForm = cardFormView.subviews.firstObject;
  XCTAssertNotNil(rebuiltForm);
  XCTAssertNotEqual(firstForm, rebuiltForm);
  XCTAssertNotEqualObjects(
      [self firstTextFieldIn:rebuiltForm classNameContaining:@"CardNumberInput"].text,
      @"4242424242424242");
}

- (void)testOnFocusChangeEmitsEmptyFocusedField
{
  Class componentViewClass = NSClassFromString(@"CardFormComponentView");
  XCTAssertNotNil(componentViewClass);

  std::vector<std::pair<std::string, std::string>> captured;
  auto runtime = facebook::hermes::makeHermesRuntime();
  auto scheduler = std::make_unique<RuntimeScheduler>(
      [](std::function<void(facebook::jsi::Runtime &)> &&) {});
  auto ownerBox = std::make_shared<EventBeat::OwnerBox>();
  auto dispatcher = std::make_shared<EventDispatcher>(
      EventQueueProcessor(
          [](facebook::jsi::Runtime &,
             EventTarget *,
             const std::string &,
             ReactEventPriority,
             const EventPayload &,
             HighResTimeStamp) {},
          [](facebook::jsi::Runtime &) {},
          [](const StateUpdate &) {},
          std::weak_ptr<EventLogger>{}),
      std::make_unique<EventBeat>(ownerBox, *scheduler),
      [](const StateUpdate &) {},
      std::weak_ptr<EventLogger>{});

  dispatcher->addListener(std::make_shared<EventListener>([&](const RawEvent &event) {
    std::string focusedField;
    if (event.eventPayload) {
      facebook::jsi::Value value = event.eventPayload->asJSIValue(*runtime);
      if (value.isObject()) {
        facebook::jsi::Value field =
            value.getObject(*runtime).getProperty(*runtime, "focusedField");
        if (field.isString()) {
          focusedField = field.asString(*runtime).utf8(*runtime);
        }
      }
    }
    captured.emplace_back(event.type, focusedField);
    return true;
  }));

  RCTViewComponentView *componentView =
      [[componentViewClass alloc] initWithFrame:CGRectZero];
  auto emitter = std::make_shared<CardFormEventEmitter>(nullptr, dispatcher);
  [componentView updateEventEmitter:emitter];

  UIView *cardFormView = componentView.contentView;
  XCTAssertEqualObjects(NSStringFromClass(cardFormView.class), @"CardFormView");
  void (^onFocusChange)(NSDictionary *) = [cardFormView valueForKey:@"onFocusChange"];
  XCTAssertNotNil(onFocusChange);

  onFocusChange(@{@"focusedField" : @""});
  onFocusChange(@{});
  onFocusChange(@{@"focusedField" : @"Name"});

  XCTAssertEqual(captured.size(), 3u);
  XCTAssertEqualObjects([NSString stringWithUTF8String:captured[0].first.c_str()], @"topFocusChange");
  XCTAssertEqualObjects([NSString stringWithUTF8String:captured[0].second.c_str()], @"");
  XCTAssertEqualObjects([NSString stringWithUTF8String:captured[1].first.c_str()], @"topFocusChange");
  XCTAssertEqualObjects([NSString stringWithUTF8String:captured[1].second.c_str()], @"");
  XCTAssertEqualObjects([NSString stringWithUTF8String:captured[2].first.c_str()], @"topFocusChange");
  XCTAssertEqualObjects([NSString stringWithUTF8String:captured[2].second.c_str()], @"Name");
}

- (UITextField *)firstTextFieldIn:(UIView *)view classNameContaining:(NSString *)needle
{
  if ([view isKindOfClass:[UITextField class]] &&
      [NSStringFromClass(view.class) containsString:needle]) {
    return (UITextField *)view;
  }
  for (UIView *subview in view.subviews) {
    UITextField *field = [self firstTextFieldIn:subview classNameContaining:needle];
    if (field) {
      return field;
    }
  }
  return nil;
}

@end
