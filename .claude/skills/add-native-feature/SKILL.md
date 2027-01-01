---
name: add-native-feature
description: Step-by-step guide for adding features requiring JS-to-native bridge communication in the Stripe React Native SDK. Covers TypeScript types, Android Kotlin, iOS Swift, event emitters, bidirectional callbacks, and native module specs.
when_to_use: Use when adding new native functionality, payment methods, extending components with platform-specific capabilities, implementing native-to-JS event communication, or adding new parameters that flow from JavaScript to native iOS/Android code.
---

# How to add features to React Native SDK

This guide explains how to add new features that require communication between React Native (JavaScript) and native code (iOS/Android). Use this when adding new native functionality, payment methods, or extending existing components with platform-specific capabilities.

## Overview

The SDK uses a **bidirectional communication pattern**:
1. **Native -> JavaScript**: Native code emits events that JavaScript listens for
2. **JavaScript -> Native**: JavaScript invokes callbacks to return data to native code


## Part 1: Passing Simple Data to Native SDKs

Use this when adding new configuration parameters that flow one-way from JavaScript to native code.

### Step 1: Update TypeScript Types

Add your new parameter to the relevant type definition in `src/types/`.

**Example:** Adding `onBehalfOf` to `PaymentSheet.IntentConfiguration`

**File:** `src/types/PaymentSheet.ts`

```typescript
export type IntentConfiguration = {
  mode: Mode;
  paymentMethodTypes?: PaymentMethod.Type[];
  onBehalfOf?: string; // New parameter
};
```

### Step 2: Parse Parameters in Native Code

Extract the parameter from the bridge arguments and pass it to the native SDK.

#### Android Implementation

**File:** `packages/payments/android/src/main/java/com/reactnativestripesdk/PaymentSheetManager.kt` (or similar)

```kotlin
override fun onCreate() {
  // Parse the parameter from arguments
  val onBehalfOf = arguments?.getString("onBehalfOf")

  // Pass it to the native SDK
  val intentConfiguration = PaymentSheet.IntentConfiguration(
    mode = mode,
    // ... other existing parameters ...
    onBehalfOf = onBehalfOf
  )
}
```

#### iOS Implementation

**File:** `packages/payments/ios/StripeSdkImpl+PaymentSheet.swift`

```swift
guard let intentConfiguration = params["intentConfiguration"] as? NSDictionary else {
  // handle error
  return
}

// Extract the parameter
let onBehalfOf = intentConfiguration["onBehalfOf"] as? String

// Build the configuration
let intentConfig = PaymentSheet.IntentConfiguration(
  mode: mode,
  // ... other existing parameters ...
  onBehalfOf: onBehalfOf
)
```

---

## Part 2: Implementing Bidirectional Communication

Use this when native code needs to request data from JavaScript (e.g., fetching client secrets, custom validation).

### Communication Flow

```
React Native (JS)  ->  Registers Event Listener
                  |
Native Code (iOS/Android)  ->  Emits Event  ->  JS Listener Triggered
                  |
JS Executes Logic (API call, user input, etc.)
                  |
JS Invokes Native Callback  ->  Native Code Receives Result
                  |
Native Code Continues Execution
```

### Step 1: Emit an Event from Native Code

Create the native code that will request data from JavaScript. Each request has its own id, because two can be open at once and each answer must reach the request that asked for it.

#### Android Implementation

**File:** `packages/payments/android/src/main/java/com/reactnativestripesdk/customersheet/ReactNativeCustomerSessionProvider.kt` (or similar)

```kotlin
override suspend fun provideSetupIntentClientSecret(customerId: String): Result<String> =
  try {
    // Emit the event with a new request id, then wait for the answer to that id
    val response =
      CustomerSheetRequests.ask(requests) { requestId ->
        stripePaymentsModule?.eventEmitter?.emitOnCustomerSessionProviderSetupIntentClientSecret(
          Arguments.createMap().apply { putString("requestId", requestId) },
        )
      }
    response.getString("error")?.let { return Result.failure(IllegalStateException(it)) }
    val clientSecret = response.getString("clientSecret")
    if (clientSecret.isNullOrEmpty()) {
      Result.failure(IllegalStateException("Missing SetupIntent client secret"))
    } else {
      Result.success(clientSecret)
    }
  } catch (error: CallbackRegistryException) {
    Result.failure(error) // The sheet was destroyed first
  } // ... other exceptions ...
```

**File:** `packages/payments/android/src/main/java/com/reactnativestripesdk/customersheet/CustomerSheetRequests.kt`

```kotlin
suspend fun ask(requests: CustomerSheetRequestStore, emit: (String) -> Unit): ReadableMap {
  val requestId = UUID.randomUUID().toString()
  val waiter = requests.begin(requestId)
  emit(requestId)
  return waiter.await()
}
```

#### iOS Implementation

**File:** `packages/payments/ios/StripeSdkImpl.swift`

```swift
// The open requests of the current sheet
var customerSheetRequests = CustomerSheetJsRequests()

func askCustomerSheetJs(
  _ requests: CustomerSheetJsRequests,
  _ emit: @escaping (String) -> Void
) async throws -> NSDictionary {
  let requestId = UUID().uuidString
  let waiter = try requests.begin(requestId)
  emit(requestId)
  let response = try await waiter.value()
  // ... throw when response["error"] is set ...
  return response
}
```

**File:** `packages/payments/ios/StripeSdkImpl+CustomerSheet.swift`

```swift
let intentConfiguration = CustomerSheet.IntentConfiguration(
  // ... other parameters ...
  setupIntentClientSecretProvider: { [requests = self.customerSheetRequests] in
    // Emit the event with a new request id, then wait for the answer to that id
    let response = try await self.askCustomerSheetJs(requests) { requestId in
      self.emitter?.emitOnCustomerSessionProviderSetupIntentClientSecret(["requestId": requestId])
    }
    guard let clientSecret = response["clientSecret"] as? String else {
      // ... throw "Missing SetupIntent client secret" ...
    }
    return clientSecret
  }
)
```

### Step 2: Define and Implement the Event Emitter

#### 2a. Define the Event Type

**File:** `src/events.ts`

Add your event to the `Events` type:

```typescript
type Events = {
  // ... existing events ...
  onCustomerSessionProviderSetupIntentClientSecret: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  // OR if the request also passes data:
  onCustomerAdapterAttachPaymentMethodCallback: CodegenTypes.EventEmitter<{
    requestId: string;
    paymentMethodId: string;
  }>;
};
```

**Guidelines:**
- Always include `requestId: string` if native waits for an answer
- Use `CodegenTypes.EventEmitter<void>` if no data is passed from native to JS
- Use `CodegenTypes.EventEmitter<{ param: type }>` for simple parameters
- Use `CodegenTypes.EventEmitter<UnsafeObject<any>>` for complex objects (use sparingly)

#### 2b. Implement Android Emitter

**File:** `packages/payments/android/src/main/java/com/reactnativestripesdk/EventEmitterCompat.kt`

```kotlin
fun emitOnCustomerSessionProviderSetupIntentClientSecret(value: ReadableMap) {
  invoke("onCustomerSessionProviderSetupIntentClientSecret", value)
}
```

#### 2c. Implement iOS Emitter

**File:** `packages/payments/ios/StripeSdkEmitter.swift`

```swift
@objc public protocol StripeSdkEmitter {
  // ... existing methods ...

  // For events with parameters:
  func emitOnCustomerSessionProviderSetupIntentClientSecret(_ value: [String: Any])

  // For events without parameters:
  func emitOnOrderTrackingCallback()
}
```

### Step 3: Define Native Callback Signatures

This is the method JavaScript will call to return data to native code. One callback answers every Customer Sheet request: `requestId` says which one, and either `error` or the field that request needs holds the answer.

#### 3a. TypeScript Spec

**File:** `src/specs/NativeStripeSdkModule.ts`

```typescript
export interface Spec extends TurboModule {
  // ... existing methods ...

  customerSheetRequestCallback(
    response: UnsafeObject<{
      requestId: string;
      error?: string;
      // ... one optional field for each other kind of answer ...
      clientSecret?: string;
    }>
  ): Promise<void>;
}
```

#### 3b. Android Spec

Android specs are generated from the TypeScript spec during the native build. No checked-in code additions are needed.

#### 3c. iOS Bridge Declaration

**File:** `ios/StripeSdk.mm`

```objc
RCT_EXPORT_METHOD(customerSheetRequestCallback:(nonnull NSDictionary *)response
                                       resolve:(nonnull RCTPromiseResolveBlock)resolve
                                        reject:(nonnull RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    [StripePaymentsSdkImpl.shared customerSheetRequestCallback:response resolver:resolve rejecter:reject];
  });
}
```

### Step 4: Implement JavaScript Event Listener

Listen for the native event and invoke the callback with the same `requestId` and the result. If the user-provided function throws, send its message as `error`, so native fails that request instead of waiting forever.

**File:** `src/components/CustomerSheet.tsx` (or relevant component)

```typescript
// Declare the EventSubscription at the top of the file
let setupIntentClientSecretProviderCallback: EventSubscription | null = null;

async function answerCustomerSheetRequest(
  requestId: string,
  run: () => Promise<Omit<CustomerSheetRequestResponse, 'requestId'>>
): Promise<void> {
  let response: CustomerSheetRequestResponse;
  try {
    // Execute the user-provided function (e.g., API call)
    response = { requestId, ...(await run()) };
  } catch (error) {
    response = { requestId, error: customerSheetRequestError(error) };
  }
  // Return the result to native code
  await NativeStripeSdk.customerSheetRequestCallback(response);
}

function configureClientSecretProviderEventListeners(
  clientSecretProvider: ClientSecretProvider
): void {
  // Remove existing listener to prevent duplicates
  setupIntentClientSecretProviderCallback?.remove();

  // Register the event listener
  setupIntentClientSecretProviderCallback = addListener(
    'onCustomerSessionProviderSetupIntentClientSecret',
    async ({ requestId }) => {
      await answerCustomerSheetRequest(requestId, async () => ({
        clientSecret:
          await clientSecretProvider.provideSetupIntentClientSecret(),
      }));
    }
  );
}
```

**If the event includes other parameters from native,** destructure them next to `requestId`, as the `onCustomerAdapterAttachPaymentMethodCallback` listener does with `async ({ requestId, paymentMethodId }) => { ... }`.

**Important:** Don't forget to clean up listeners when the component unmounts or is reconfigured.

### Step 5: Complete the Native Callback Implementation

Find the request from Step 1 by its id and complete it with the data from JavaScript. A missing, unknown or already completed id resolves an error and leaves the other requests waiting.

#### Android Implementation

**File:** `packages/payments/android/src/main/java/com/reactnativestripesdk/StripePaymentsModule.kt`

```kotlin
override fun customerSheetRequestCallback(response: ReadableMap, promise: Promise) {
  val requestId = runCatching { response.getString("requestId") }.getOrNull()
  if (requestId == null) {
    promise.resolve(createError(ErrorType.Failed.toString(), "Missing Customer Sheet request ID"))
    return
  }
  // Complete the matching request with the response from JavaScript
  val snapshot = CustomerSheetRequests.copy(response)
  val completed = customerSheetManager?.customerSheetRequests?.resolve(requestId, snapshot) == true
  if (!completed) {
    promise.resolve(createError(ErrorType.Failed.toString(), "Unknown or completed Customer Sheet request ID"))
    return
  }
  promise.resolve(Arguments.createMap())
}
```

`customerSheetRequests` is a `CustomerSheetRequestStore`, which keeps the open requests of one sheet in a `CallbackRegistry<ReadableMap>`. `resolve` completes the one with that id and returns `false` if there is none. `CustomerSheetManager` calls `failAll` on it when the sheet is destroyed, so no request is left open.

#### iOS Implementation

**File:** `packages/payments/ios/StripeSdkImpl+CustomerSheet.swift`

```swift
@objc(customerSheetRequestCallback:resolver:rejecter:)
public func customerSheetRequestCallback(
  response: NSDictionary,
  resolver resolve: @escaping RCTPromiseResolveBlock,
  rejecter reject: @escaping RCTPromiseRejectBlock
) {
  guard let requestId = response["requestId"] as? String else {
    resolve(Errors.createError(ErrorType.Failed, "Missing Customer Sheet request ID"))
    return
  }
  // Complete the matching request with the response from JavaScript
  guard customerSheetRequests.resolve(requestId, response) else {
    resolve(Errors.createError(ErrorType.Failed, "Unknown or completed Customer Sheet request ID"))
    return
  }
  resolve([])
}
```

`CustomerSheetJsRequests` in `packages/payments/ios/CustomerSheet/CustomerSheetJsRequests.swift` is the iOS version of `CustomerSheetRequestStore`. Its `failAll` runs when the sheet is replaced or the module is invalidated.

---

## Implementation Checklist

### Part 1: Simple Data Passing
- [ ] TypeScript types updated in `src/types/`
- [ ] Android parameter parsing implemented
- [ ] iOS parameter parsing implemented

### Part 2: Bidirectional Communication
- [ ] Event emission added in Android native code
- [ ] Event emission added in iOS native code
- [ ] Event type defined in `src/events.ts`
- [ ] Android emitter implemented in `EventEmitterCompat.kt`
- [ ] iOS emitter methods declared in `packages/payments/ios/StripeSdkEmitter.swift` (`ios/StripeSdkEmitter.swift` keeps the typealias)
- [ ] TypeScript callback spec added to `NativeStripeSdkModule.ts`
- [ ] iOS bridge method added to `StripeSdk.mm`
- [ ] JavaScript event listener implemented in component
- [ ] Android callback completion implemented in `StripePaymentsModule.kt`
- [ ] iOS callback completion implemented in Swift

### Testing & Documentation
- [ ] Unit tests written for TypeScript code
- [ ] Native tests written (iOS XCTest / Android)
- [ ] Example app updated to demonstrate feature
- [ ] E2E tests written using Maestro
- [ ] Code runs without linter errors (`yarn lint`)
- [ ] TypeScript compiles without errors (`yarn typescript`)
- [ ] Tested on both iOS and Android

---

## Common Pitfalls

### Memory Leaks
**Problem:** Forgetting to remove event listeners.
**Solution:** Always call `.remove()` on subscriptions before creating new ones or when unmounting.

```typescript
useEffect(() => {
  // Setup listener
  const subscription = addListener('myEvent', handler);

  return () => {
    // Cleanup on unmount
    subscription?.remove();
  };
}, []);
```

### Missing Error Handling
**Problem:** Not handling errors in async callbacks.
**Solution:** Wrap callback logic in try-catch blocks and handle failures gracefully.

```typescript
async ({ requestId }) => {
  let response: CustomerSheetRequestResponse;
  try {
    response = { requestId, ...(await userProvidedFunction()) };
  } catch (error) {
    // Native fails this request instead of waiting forever
    response = { requestId, error: customerSheetRequestError(error) };
  }
  await NativeStripeSdk.customerSheetRequestCallback(response);
}
```

### Thread Safety (iOS)
**Problem:** Updating UI from background threads.
**Solution:** Ensure UI updates happen on the main thread:

```swift
DispatchQueue.main.async {
  // UI updates here
}
```

### Incomplete Callback Resolution
**Problem:** Not calling `promise.resolve()` or `promise.reject()` in native code.
**Solution:** Always resolve or reject promises, even in error cases.

### Type Mismatches
**Problem:** TypeScript types don't match native expectations.
**Solution:** Use `UnsafeObject<T>` for complex types and validate in native code.

---

## Platform-Specific Considerations

### iOS
- **Async/Await:** Native waits with `async`/`await` for the answer to its request
- **Callbacks:** Each open request is kept by its `requestId` (`CustomerSheetJsRequests`), not in one stored closure
- **Threading:** UI operations must run on main thread
- **Memory:** Be careful with retain cycles; use `[weak self]` when needed

### Android
- **Async/Await:** Uses Kotlin coroutines; a `suspend` function waits for the answer to its request
- **Callbacks:** Each open request is a `CompletableDeferred` kept by its `requestId` (`CustomerSheetRequestStore`)
- **Threading:** React Native bridge handles threading automatically
- **Lifecycle:** Be aware of Activity/Fragment lifecycle when storing callbacks

---

## Additional Resources

- React Native TurboModules: https://reactnative.dev/docs/the-new-architecture/pillars-turbomodules
- Stripe iOS SDK: https://stripe.dev/stripe-ios
- Stripe Android SDK: https://stripe.dev/stripe-android
