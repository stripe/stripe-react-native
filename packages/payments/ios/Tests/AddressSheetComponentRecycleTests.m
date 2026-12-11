#import <XCTest/XCTest.h>
#import <UIKit/UIKit.h>

@protocol RCTComponentViewProtocol;
// AddressSheetViewComponentView.mm defines this with C++ linkage.
extern Class<RCTComponentViewProtocol> AddressSheetViewCls(void) __asm("__Z19AddressSheetViewClsv");

@interface AddressSheetComponentRecycleTests : XCTestCase
@end

@implementation AddressSheetComponentRecycleTests

- (void)testAddressSheetViewClsAndComponentDescriptorProvider
{
  Class cls = AddressSheetViewCls();
  XCTAssertEqual(cls, NSClassFromString(@"AddressSheetViewComponentView"));
  [self assertComponentDescriptorName:@"AddressSheetView" onClass:cls];
}

- (void)assertComponentDescriptorName:(NSString *)expectedName onClass:(Class)cls
{
  // +componentDescriptorProvider returns a C++ struct, so call it through NSInvocation.
  SEL selector = @selector(componentDescriptorProvider);
  NSMethodSignature *signature = [cls methodSignatureForSelector:selector];
  XCTAssertNotNil(signature);
  XCTAssertGreaterThanOrEqual(signature.methodReturnLength, sizeof(int64_t) + sizeof(const char *));

  NSInvocation *invocation = [NSInvocation invocationWithMethodSignature:signature];
  invocation.target = cls;
  invocation.selector = selector;
  [invocation invoke];

  NSMutableData *storage = [NSMutableData dataWithLength:signature.methodReturnLength];
  [invocation getReturnValue:storage.mutableBytes];
  const char *name = NULL;
  [storage getBytes:&name range:NSMakeRange(sizeof(int64_t), sizeof(name))];
  XCTAssertTrue(name != NULL);
  XCTAssertEqualObjects([NSString stringWithUTF8String:name], expectedName);
}

- (void)testPrepareForRecycleReappliesClientOntoTheFreshView
{
  Class componentViewClass = NSClassFromString(@"AddressSheetViewComponentView");
  XCTAssertNotNil(componentViewClass);
  UIView *componentView = [[componentViewClass alloc] initWithFrame:CGRectZero];
  UIView *oldView = componentView.subviews.firstObject;
  NSDictionary *client = @{@"publishableKey" : @"pk_test_address_recycle", @"stripeAccountId" : @"acct_recycle"};
  [oldView setValue:client forKey:@"client"];

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
  [componentView performSelector:@selector(prepareForRecycle)];
#pragma clang diagnostic pop

  UIView *fresh = componentView.subviews.firstObject;
  XCTAssertNotEqualObjects(oldView, fresh);
  XCTAssertEqualObjects([fresh valueForKey:@"client"][@"publishableKey"], @"pk_test_address_recycle");
  XCTAssertEqualObjects([fresh valueForKey:@"client"][@"stripeAccountId"], @"acct_recycle");
}

@end
