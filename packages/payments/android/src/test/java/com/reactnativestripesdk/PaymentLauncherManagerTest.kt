package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.stripe.android.Stripe
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import java.util.concurrent.atomic.AtomicReference

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class PaymentLauncherManagerTest {
  @Test
  fun present_withNoActivity_settlesTheMissingActivityErrorOnce() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val launcher = PaymentLauncherManager(context)
    val promise = FakePromise()

    launcher.present(promise)
    shadowOf(Looper.getMainLooper()).idle()

    assertFailedOnce(promise, "Activity doesn't exist yet. You can safely retry this method.")
    assertThat(launcher.isAwaitingResult()).isFalse()
  }

  @Test
  fun present_withAFinishingActivity_settlesTheHostDestroyedErrorOnce() = runTest {
    val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      val activity = controller.get()
      activity.finish()
      assertThat(activity.isFinishing).isTrue()
      val (launcher, promise) = presentOn(activity)

      assertFailedOnce(promise, PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
      assertThat(launcher.isAwaitingResult()).isFalse()
      shadowOf(Looper.getMainLooper()).idle()
      promise.ensureAllEventsConsumed()
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  @Test
  fun present_withADestroyedActivity_settlesTheHostDestroyedErrorOnce() = runTest {
    val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val activity = controller.get()
    controller.pause().stop().destroy()
    assertThat(activity.isDestroyed).isTrue()
    val (launcher, promise) = presentOn(activity)

    assertFailedOnce(promise, PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
    assertThat(launcher.isAwaitingResult()).isFalse()
  }

  @Test
  fun present_onALiveHost_settlesTheHostDestroyedErrorWhenTheHostIsDestroyed() = runTest {
    val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      val activity = controller.get()
      assertThat(activity.isDestroyed).isFalse()
      assertThat(activity.isFinishing).isFalse()
      val (launcher, promise) = presentLiveHost(activity)

      assertThat(launcher.isAwaitingResult()).isTrue()
      promise.ensureAllEventsConsumed()

      controller.pause().stop().destroy()
      shadowOf(Looper.getMainLooper()).idle()

      assertFailedOnce(promise, PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
      assertThat(launcher.isAwaitingResult()).isFalse()
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  @Test
  fun abandon_fromAWorkerThread_withALiveHost_settlesThePromise() = runTest {
    val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      val activity = controller.get()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      val launcher = PaymentLauncherManager(context)
      val promise = FakePromise()
      ReflectionHelpers.setField(launcher, "promise", promise)

      launcher.observeHostLifecycle(activity)
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(launcher.isAwaitingResult()).isTrue()
      promise.ensureAllEventsConsumed()

      val thrown = AtomicReference<Throwable>()
      val worker =
        Thread {
          try {
            launcher.abandon(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
          } catch (error: Throwable) {
            thrown.set(error)
          }
        }
      worker.start()
      worker.join(5000)
      shadowOf(Looper.getMainLooper()).idle()

      assertThat(thrown.get()).isNull()
      assertFailedOnce(promise, PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
      assertThat(launcher.isAwaitingResult()).isFalse()
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  @Test
  fun abandon_withTheTornDownMessage_settlesAnOpenLauncher() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val launcher = PaymentLauncherManager(context)
    val promise = FakePromise()
    ReflectionHelpers.setField(launcher, "promise", promise)

    launcher.abandon(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
    shadowOf(Looper.getMainLooper()).idle()

    assertFailedOnce(promise, PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
    assertThat(launcher.isAwaitingResult()).isFalse()
  }

  @Test
  fun onHostDestroy_withALiveRecordedHost_doesNotSettle() = runTest {
    val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      val activity = controller.get()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      val launcher = PaymentLauncherManager(context)
      val promise = FakePromise()
      ReflectionHelpers.setField(launcher, "promise", promise)

      launcher.observeHostLifecycle(activity)
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(launcher.isAwaitingResult()).isTrue()
      promise.ensureAllEventsConsumed()

      launcher.onHostDestroy()
      shadowOf(Looper.getMainLooper()).idle()

      promise.ensureAllEventsConsumed()
      assertThat(launcher.isAwaitingResult()).isTrue()
      assertThat(activity.isDestroyed).isFalse()
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  @Test
  fun observeHostLifecycle_withAFinishingHost_settlesTheHostDestroyedErrorOnce() = runTest {
    val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      val activity = controller.get()
      activity.finish()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      val launcher = PaymentLauncherManager(context)
      val promise = FakePromise()
      ReflectionHelpers.setField(launcher, "promise", promise)

      launcher.observeHostLifecycle(activity)
      shadowOf(Looper.getMainLooper()).idle()

      assertFailedOnce(promise, PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
      assertThat(launcher.isAwaitingResult()).isFalse()
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  @Test
  fun onStop_withAFinishingHost_settlesTheHostDestroyedErrorOnce() = runTest {
    val controller = Robolectric.buildActivity(FinishingHostActivity::class.java).setup()
    try {
      val activity = controller.get()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      val launcher = PaymentLauncherManager(context)
      val promise = FakePromise()
      ReflectionHelpers.setField(launcher, "promise", promise)

      launcher.observeHostLifecycle(activity)
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(launcher.isAwaitingResult()).isTrue()
      promise.ensureAllEventsConsumed()

      activity.reportFinishing = true
      controller.pause().stop()

      assertFailedOnce(promise, PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
      assertThat(launcher.isAwaitingResult()).isFalse()
      assertThat(activity.isDestroyed).isFalse()

      controller.destroy()
      shadowOf(Looper.getMainLooper()).idle()
      promise.ensureAllEventsConsumed()
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  @Test
  fun onHostDestroy_withNoLiveRecordedHost_settlesTheHostDestroyedErrorOnce() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val launcher = PaymentLauncherManager(context)
    val promise = FakePromise()
    ReflectionHelpers.setField(launcher, "promise", promise)

    launcher.onHostDestroy()

    assertFailedOnce(promise, PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
    assertThat(launcher.isAwaitingResult()).isFalse()

    launcher.onHostDestroy()
    shadowOf(Looper.getMainLooper()).idle()
    promise.ensureAllEventsConsumed()
  }

  @Test
  fun onStop_withALiveHost_keepsThePromiseUntilDestroy() = runTest {
    val controller = Robolectric.buildActivity(FinishingHostActivity::class.java).setup()
    try {
      val activity = controller.get()
      val context = BridgeReactContext(RuntimeEnvironment.getApplication())
      val launcher = PaymentLauncherManager(context)
      val promise = FakePromise()
      ReflectionHelpers.setField(launcher, "promise", promise)

      launcher.observeHostLifecycle(activity)
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(launcher.isAwaitingResult()).isTrue()
      promise.ensureAllEventsConsumed()

      assertThat(activity.isFinishing).isFalse()
      assertThat(activity.isDestroyed).isFalse()
      controller.pause().stop()

      promise.ensureAllEventsConsumed()
      assertThat(launcher.isAwaitingResult()).isTrue()

      activity.reportFinishing = true
      controller.destroy()

      assertFailedOnce(promise, PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
      assertThat(launcher.isAwaitingResult()).isFalse()
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  private fun presentOn(activity: android.app.Activity): Pair<PaymentLauncherManager, FakePromise> {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activity)
    val launcher = PaymentLauncherManager(context)
    val promise = FakePromise()
    launcher.present(promise)
    shadowOf(Looper.getMainLooper()).idle()
    return launcher to promise
  }

  private fun presentLiveHost(activity: FragmentActivity): Pair<PaymentLauncherManager, FakePromise> {
    val application = RuntimeEnvironment.getApplication()
    val context = BridgeReactContext(application)
    context.onHostResume(activity)
    val launcher =
      PaymentLauncherManager.forNextActionPayment(
        context,
        Stripe(application, "pk_test_launcher"),
        "pk_test_launcher",
        null,
        "pi_test_secret",
      )
    val promise = FakePromise()
    launcher.present(promise)
    shadowOf(Looper.getMainLooper()).idle()
    return launcher to promise
  }

  private suspend fun assertFailedOnce(
    promise: FakePromise,
    message: String,
  ) {
    val settled = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(settled.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(settled.getMap("error")?.getString("message")).isEqualTo(message)
    promise.ensureAllEventsConsumed()
  }
}

class FinishingHostActivity : FragmentActivity() {
  var reportFinishing: Boolean = false

  override fun isFinishing(): Boolean = reportFinishing || super.isFinishing()
}
