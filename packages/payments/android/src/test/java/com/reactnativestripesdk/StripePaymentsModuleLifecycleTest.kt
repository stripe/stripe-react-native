package com.reactnativestripesdk

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Looper
import android.view.View
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.BridgeReactContext
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.Stripe
import com.stripe.android.testing.PaymentsLifecycleStripeActivity
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import org.robolectric.util.ReflectionHelpers.ClassParameter
import java.util.concurrent.CountDownLatch
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripePaymentsModuleLifecycleTest {
  private lateinit var application: Application
  private lateinit var context: BridgeReactContext
  private lateinit var module: StripePaymentsModule

  @Before
  fun setUpPaymentsLifecycle() {
    application = RuntimeEnvironment.getApplication()
    StripeClientHolder.clear()
    context = BridgeReactContext(application)
    module = StripePaymentsModule(context)
  }

  @After
  fun tearDownPaymentsLifecycle() {
    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()
    context.destroy()
    StripeClientHolder.clear()
  }

  @Test
  fun paymentsRecreationFinishesAStripeActivity() {
    installClient()
    module.bindInstalledClient()

    val stripeActivity = PaymentsLifecycleStripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    assertThat(stripeActivity.finished).isTrue()
  }

  @Test
  fun paymentsAuthWebViewKeepsAStripeActivityDuringRecreation() {
    installClient()
    module.bindInstalledClient()
    module.isAuthWebViewActive = true

    val stripeActivity = PaymentsLifecycleStripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    assertThat(stripeActivity.finished).isFalse()
  }

  @Test
  fun paymentsRepeatedBindClearsTheRecreationFlag() {
    installClient()
    module.bindInstalledClient()

    dispatchActivityCreated(reactActivity(), Bundle())
    module.bindInstalledClient()

    val stripeActivity = PaymentsLifecycleStripeActivity()
    dispatchActivityCreated(stripeActivity)

    assertThat(stripeActivity.finished).isFalse()
  }

  @Test
  fun paymentsInvalidateUnregistersTheRecreationCallback() {
    installClient()
    module.bindInstalledClient()
    module.invalidate()

    val stripeActivity = PaymentsLifecycleStripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    assertThat(stripeActivity.finished).isFalse()
  }

  @Test
  fun paymentsConcurrentBindsRegisterTheCallbackOnce() {
    installClient()
    bindInstalledClientConcurrently()
    shadowOf(Looper.getMainLooper()).idle()

    val stripeActivity = PaymentsLifecycleStripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)
    assertThat(stripeActivity.finished).isTrue()

    assertThat(registeredRecreationCallbackCount()).isEqualTo(1)

    module.invalidate()
    assertThat(registeredRecreationCallbackCount()).isEqualTo(0)
    val leftoverStripeActivity = PaymentsLifecycleStripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(leftoverStripeActivity)
    assertThat(leftoverStripeActivity.finished).isFalse()
  }

  @Test
  fun paymentsBindInstalledClientUsesTheModuleLock() {
    installClient()
    val started = CountDownLatch(1)
    lateinit var worker: Thread
    synchronized(module) {
      worker =
        Thread {
          started.countDown()
          module.bindInstalledClient()
        }
      worker.start()
      assertThat(started.await(5, TimeUnit.SECONDS)).isTrue()
      val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
      while (
        worker.state != Thread.State.BLOCKED &&
        worker.state != Thread.State.TERMINATED &&
        System.nanoTime() < deadline
      ) {
        Thread.yield()
      }
      assertThat(worker.state).isEqualTo(Thread.State.BLOCKED)
    }
    worker.join(5000)
    assertThat(worker.state).isEqualTo(Thread.State.TERMINATED)
    assertThat(registeredRecreationCallbackCount()).isEqualTo(1)
  }

  @Test
  fun paymentsBindWithoutAnInstalledClientDoesNotRegister() {
    assertThat(StripeClientHolder.snapshot().cleared).isTrue()
    module.bindInstalledClient()

    val stripeActivity = PaymentsLifecycleStripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    assertThat(stripeActivity.finished).isFalse()
  }

  private fun installClient() {
    StripeClientHolder.install(
      application,
      mock(Stripe::class.java),
      "pk_test_payments_lifecycle",
      null,
    )
  }

  private fun bindInstalledClientConcurrently() {
    val workers = 8
    val start = CyclicBarrier(workers)
    val pool = Executors.newFixedThreadPool(workers)
    try {
      val futures =
        List(workers) {
          pool.submit {
            start.await(5, TimeUnit.SECONDS)
            module.bindInstalledClient()
          }
        }
      futures.forEach { it.get(5, TimeUnit.SECONDS) }
    } finally {
      pool.shutdownNow()
    }
  }

  private fun registeredRecreationCallbackCount(): Int {
    val callback = ReflectionHelpers.getField<Any>(module, "activityLifecycleCallbacks")
    val callbacks =
      ReflectionHelpers.getField<MutableList<*>>(application, "mActivityLifecycleCallbacks")
    return callbacks.count { it === callback }
  }

  private fun reactActivity(): ReactActivity = Robolectric.buildActivity(FakeReactActivity::class.java).get()

  private fun dispatchActivityCreated(
    activity: Activity,
    savedInstanceState: Bundle? = null,
  ) {
    ReflectionHelpers.callInstanceMethod<Unit>(
      application,
      "dispatchActivityCreated",
      ClassParameter.from(Activity::class.java, activity),
      ClassParameter.from(Bundle::class.java, savedInstanceState),
    )
  }

  private class FakeReactActivity : ReactActivity() {
    // These callback tests do not mount React content or initialize its UI.
    override fun <T : View> findViewById(id: Int): T? = null
  }
}
