package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.utils.readableArrayOf
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class StripePaymentsModuleCustomerSheetTest {
  @Test
  fun customerSheetRequestCallback_resolvesOnceAfterComplete() = runTest {
    runWithModule { module ->
      val manager = CustomerSheetManager(
        BridgeReactContext(RuntimeEnvironment.getApplication()),
        JavaOnlyMap(),
        JavaOnlyMap(),
        FakePromise(),
      )
      val waiter = manager.customerSheetRequests.begin("req_1")
      ReflectionHelpers.setField(module, "customerSheetManager", manager)

      assertSettlesOnce { promise ->
        module.customerSheetRequestCallback(
          JavaOnlyMap.of("requestId", "req_1", "clientSecret", "seti_secret"),
          promise,
        )
      }
      assertThat(waiter.isCompleted).isTrue()
      assertThat(waiter.getCompleted().getString("clientSecret")).isEqualTo("seti_secret")

      val duplicate = FakePromise()
      module.customerSheetRequestCallback(
        JavaOnlyMap.of("requestId", "req_1", "clientSecret", "again"),
        duplicate,
      )
      val duplicateResult = duplicate.resolveCalls.awaitItem().value as ReadableMap
      assertThat(duplicateResult.getMap("error")?.getString("code")).isEqualTo("Failed")
    }
  }

  @Test
  fun customerSheetRequestCallback_unknownAndMissingIdsSettleFailed() = runTest {
    runWithModule { module ->
      val missing = FakePromise()
      module.customerSheetRequestCallback(JavaOnlyMap(), missing)
      val missingResult = missing.resolveCalls.awaitItem().value as ReadableMap
      assertThat(missingResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(missingResult.getMap("error")?.getString("message"))
        .isEqualTo("Missing Customer Sheet request ID")

      val unknown = FakePromise()
      module.customerSheetRequestCallback(
        JavaOnlyMap.of("requestId", "unknown"),
        unknown,
      )
      val unknownResult = unknown.resolveCalls.awaitItem().value as ReadableMap
      assertThat(unknownResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(unknownResult.getMap("error")?.getString("message"))
        .isEqualTo("Unknown or completed Customer Sheet request ID")
    }
  }

  @Test
  fun initCustomerSheet_withBothSecretsResolvesOnce() = runTest {
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activityController.get())
    val promise = FakePromise()
    val arguments =
      JavaOnlyMap.of(
        "merchantDisplayName",
        "Promise settle test",
        "customerId",
        "cus_test",
        "customerEphemeralKeySecret",
        "ek_test",
        "intentConfiguration",
        JavaOnlyMap.of("paymentMethodTypes", readableArrayOf("card")),
      )
    val manager = CustomerSheetManager(context, arguments, JavaOnlyMap(), promise)
    try {
      manager.create()
      shadowOf(Looper.getMainLooper()).idle()
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message"))
        .contains("but not both")
      promise.ensureAllEventsConsumed()
    } finally {
      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()
      context.onHostPause()
      context.onHostDestroy()
      context.destroy()
      activityController.pause().stop().destroy()
    }
  }

  private suspend fun assertSettlesOnce(block: (FakePromise) -> Unit) {
    val promise = FakePromise()
    block(promise)
    val value = promise.resolveCalls.awaitItem().value
    assertThat(value).isInstanceOf(WritableMap::class.java)
    assertThat((value as ReadableMap).hasKey("error")).isFalse()
    promise.ensureAllEventsConsumed()
  }

  private suspend fun runWithModule(block: suspend (StripePaymentsModule) -> Unit) {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    try {
      block(module)
    } finally {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.destroy()
    }
  }
}
