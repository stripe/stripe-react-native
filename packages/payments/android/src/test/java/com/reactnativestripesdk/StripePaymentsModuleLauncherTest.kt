package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.Stripe
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class StripePaymentsModuleLauncherTest {
  private lateinit var context: BridgeReactContext
  private lateinit var module: StripePaymentsModule

  @Before
  fun setUpLauncherModule() {
    val application = RuntimeEnvironment.getApplication()
    StripeClientHolder.clear()
    context = BridgeReactContext(application)
    module = StripePaymentsModule(context)
    StripeClientHolder.install(
      application,
      Stripe(application, "pk_test_launcher_module"),
      "pk_test_launcher_module",
      null,
    )
  }

  @After
  fun tearDownLauncherModule() {
    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()
    context.destroy()
    StripeClientHolder.clear()
  }

  @Test
  fun secondConfirmationWhileOneIsAwaiting_resolvesFailedAlreadyInProgress() = runTest {
    val first = FakePromise()
    val launcher = awaitingLauncher(first)
    ReflectionHelpers.setField(module, "paymentLauncherManager", launcher)

    val second = FakePromise()
    module.handleNextAction("pi_test_secret", null, null, second)
    shadowOf(Looper.getMainLooper()).idle()

    val settled = second.resolveCalls.awaitItem().value as ReadableMap
    assertThat(settled.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(settled.getMap("error")?.getString("message"))
      .isEqualTo("A payment confirmation is already in progress.")
    second.ensureAllEventsConsumed()
    first.ensureAllEventsConsumed()
    assertThat(launcher.isAwaitingResult()).isTrue()
  }

  @Test
  fun invalidate_settlesAnOpenLauncherWithTheTornDownMessage() = runTest {
    val promise = FakePromise()
    val launcher = awaitingLauncher(promise)
    ReflectionHelpers.setField(module, "paymentLauncherManager", launcher)

    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()

    val settled = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(settled.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(settled.getMap("error")?.getString("message"))
      .isEqualTo(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
    promise.ensureAllEventsConsumed()
    assertThat(launcher.isAwaitingResult()).isFalse()
  }

  private fun awaitingLauncher(promise: FakePromise): PaymentLauncherManager {
    val launcher = PaymentLauncherManager(context)
    ReflectionHelpers.setField(launcher, "promise", promise)
    return launcher
  }
}
