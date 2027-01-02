package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class StripeSdkModulePromiseTest {
  @Test
  fun updateEmbeddedPaymentElement_resolvesFailedInsteadOfHanging() = runTest {
    runWithModule { _, paymentsModule ->
      val promise = FakePromise()
      paymentsModule.updateEmbeddedPaymentElement(JavaOnlyMap(), promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message"))
        .isEqualTo("not supported on Android; use the hook's update")
      promise.ensureAllEventsConsumed()
    }
  }

  @Test
  fun dismissPlatformPay_resolvesFalse() = runTest {
    runWithModule { _, paymentsModule ->
      val promise = FakePromise()
      paymentsModule.dismissPlatformPay(promise)
      assertThat(promise.resolveCalls.awaitItem().value).isEqualTo(false)
      promise.ensureAllEventsConsumed()
    }
  }

  @Test
  fun updatePlatformPaySheet_resolvesEmptyMap() = runTest {
    runWithModule { _, paymentsModule ->
      val promise = FakePromise()
      paymentsModule.updatePlatformPaySheet(null, null, null, promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.toHashMap()).isEmpty()
      promise.ensureAllEventsConsumed()
    }
  }

  @Test
  fun intentCreationCallback_resolvesNullWhenOnlyEmbeddedIsWaiting() = runTest {
    runWithModule { module, paymentsModule ->
      val waiter = paymentsModule.embeddedIntentCreationResults.begin("req-root")
      val promise = FakePromise()
      paymentsModule.intentCreationCallback(
        JavaOnlyMap.of("clientSecret", "pi_secret", "requestId", "req-root"),
        promise,
      )
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
      assertThat(waiter.isCompleted).isTrue()
      assertThat(waiter.getCompleted().getString("clientSecret")).isEqualTo("pi_secret")
    }
  }

  @Test
  fun confirmationTokenCreationCallback_resolvesNullWhenOnlyEmbeddedIsWaiting() = runTest {
    runWithModule { module, paymentsModule ->
      val waiter = paymentsModule.embeddedConfirmationTokenCreationResults.begin("req-token-root")
      val promise = FakePromise()
      paymentsModule.confirmationTokenCreationCallback(
        JavaOnlyMap.of("clientSecret", "ct_secret", "requestId", "req-token-root"),
        promise,
      )
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
      assertThat(waiter.isCompleted).isTrue()
      assertThat(waiter.getCompleted().getString("clientSecret")).isEqualTo("ct_secret")
    }
  }

  private suspend fun runWithModule(block: suspend (StripeSdkModule, StripePaymentsModule) -> Unit) {
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context =
      object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          when {
            nativeModuleInterface.isInstance(module) -> nativeModuleInterface.cast(module)
            nativeModuleInterface.isInstance(paymentsModule) ->
              nativeModuleInterface.cast(paymentsModule)
            else -> null
          }
      }
    module = StripeSdkModule(context)
    paymentsModule = StripePaymentsModule(context)
    try {
      block(module, paymentsModule)
    } finally {
      module.invalidate()
      paymentsModule.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.destroy()
    }
  }
}
