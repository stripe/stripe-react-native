@file:OptIn(ExperimentalCryptoOnramp::class)

package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.stripe.android.crypto.onramp.ExperimentalCryptoOnramp
import com.stripe.android.crypto.onramp.OnrampCoordinator
import com.stripe.android.crypto.onramp.model.OnrampConfigurationResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class OnrampSdkModuleDestroyRaceTest {
  @Test
  fun destroyOnramp_clearsTheCoordinatorBeforeACreateThatDoesNotWait() {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    module.initialise(
      JavaOnlyMap.of("publishableKey", "pk_test_123", "appInfo", JavaOnlyMap()),
      FakePromise(),
    )
    val configureCalls = AtomicInteger(0)
    val configured = CountDownLatch(1)
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "configure") {
          configureCalls.incrementAndGet()
          configured.countDown()
          nativeResult(
            OnrampConfigurationResult.Failed::class.java,
            IllegalStateException("configure stopped"),
          )
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)
    setPrivateField(module, "isOnrampConfigured", true)

    try {
      module.destroyOnramp(FakePromise())
      assertNull(
        "destroyOnramp left the coordinator for a create that does not wait",
        privateField(module, "onrampCoordinator"),
      )
      assertNull(privateField(module, "onrampCallbacks"))
      assertEquals(false, privateField(module, "isOnrampConfigured"))

      module.configureOnramp(
        JavaOnlyMap.of("merchantDisplayName", "Test"),
        JavaOnlyMap.of("publishableKey", "pk_passed"),
        FakePromise(),
      )
      configured.await(2, TimeUnit.SECONDS)
      val launchJob = module.onrampLaunchJob
      if (launchJob != null) {
        joinWhileRunningMainLooper(launchJob)
      }
      assertEquals(
        "configureOnramp reused the coordinator destroyOnramp had not cleared yet",
        0,
        configureCalls.get(),
      )
      assertTrue(
        "configureOnramp should build a new coordinator after destroy",
        privateField(module, "onrampCoordinator") !== coordinator,
      )
    } finally {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
    }
  }

  @Test
  fun destroyOnramp_clearsTheCoordinatorWhileAPresenterIsStillBeingCreated() {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    module.initialise(
      JavaOnlyMap.of("publishableKey", "pk_test_123", "appInfo", JavaOnlyMap()),
      FakePromise(),
    )
    val configured = CountDownLatch(1)
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "configure") {
          configured.countDown()
          nativeResult(
            OnrampConfigurationResult.Completed::class.java,
          )
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    try {
      module.configureOnramp(
        JavaOnlyMap.of("merchantDisplayName", "Test"),
        JavaOnlyMap.of("publishableKey", "pk_passed"),
        FakePromise(),
      )
      assertTrue("configure was not called", configured.await(5, TimeUnit.SECONDS))
      module.destroyOnramp(FakePromise())
      assertNull(
        "destroyOnramp left the coordinator while the presenter was still being created",
        privateField(module, "onrampCoordinator"),
      )
      shadowOf(Looper.getMainLooper()).idle()
      assertNull(privateField(module, "onrampCoordinator"))
      assertEquals(false, privateField(module, "isOnrampConfigured"))
    } finally {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
    }
  }

  @Test
  fun invalidate_clearsTheCoordinatorOnTheModuleThread() {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val coordinator = mock(OnrampCoordinator::class.java)
    setPrivateField(module, "onrampCoordinator", coordinator)
    setPrivateField(module, "isOnrampConfigured", true)

    module.invalidate()
    assertNull(
      "invalidate left the coordinator until the UI thread ran",
      privateField(module, "onrampCoordinator"),
    )
    assertEquals(false, privateField(module, "isOnrampConfigured"))
    shadowOf(Looper.getMainLooper()).idle()
    assertNull(privateField(module, "onrampCoordinator"))
  }

  @Test
  fun destroyOnramp_doesNotClearACoordinatorCreatedAfterTheDestroyCall() {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    module.initialise(
      JavaOnlyMap.of("publishableKey", "pk_test_123", "appInfo", JavaOnlyMap()),
      FakePromise(),
    )
    val first = mock(OnrampCoordinator::class.java)
    setPrivateField(module, "onrampCoordinator", first)

    try {
      module.destroyOnramp(FakePromise())
      val second = mock(OnrampCoordinator::class.java)
      setPrivateField(module, "onrampCoordinator", second)
      shadowOf(Looper.getMainLooper()).idle()
      assertSame(
        "the destroy UI cleanup cleared a coordinator created after destroyOnramp",
        second,
        privateField(module, "onrampCoordinator"),
      )
    } finally {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
    }
  }

  private fun joinWhileRunningMainLooper(job: kotlinx.coroutines.Job) {
    val mainLooper = shadowOf(Looper.getMainLooper())
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
    while (!job.isCompleted) {
      assertTrue("$job did not finish within 5 seconds", System.nanoTime() < deadline)
      mainLooper.idle()
      kotlinx.coroutines.runBlocking {
        kotlinx.coroutines.withTimeoutOrNull(10) { job.join() }
      }
    }
  }

  private fun setPrivateField(
    owner: Any,
    name: String,
    value: Any?,
  ) {
    owner.javaClass.getDeclaredField(name).apply { isAccessible = true }.set(owner, value)
  }

  private fun privateField(
    owner: Any,
    name: String,
  ): Any? = owner.javaClass.getDeclaredField(name).apply { isAccessible = true }.get(owner)

  @Suppress("UNCHECKED_CAST")
  private fun <T> nativeResult(
    type: Class<T>,
    vararg arguments: Any,
  ): T =
    type.declaredConstructors
      .single { !it.isSynthetic && it.parameterCount == arguments.size }
      .apply { isAccessible = true }
      .newInstance(*arguments) as T
}
