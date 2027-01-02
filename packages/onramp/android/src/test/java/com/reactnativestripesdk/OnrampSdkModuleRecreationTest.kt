package com.reactnativestripesdk

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Looper
import android.view.View
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.NativeModule
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.Stripe
import com.stripe.android.testing.OnrampRecreationStripeActivity
import org.junit.After
import org.junit.Assert.assertFalse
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

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class OnrampSdkModuleRecreationTest {
  private lateinit var application: Application
  private lateinit var context: BridgeReactContext
  private lateinit var payments: StripePaymentsModule
  private lateinit var onramp: OnrampSdkModule

  @Before
  fun setUp() {
    application = RuntimeEnvironment.getApplication()
    StripeClientHolder.clear()
    lateinit var paymentsModule: StripePaymentsModule
    context =
      object : BridgeReactContext(application) {
        override fun hasActiveReactInstance(): Boolean = true

        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          if (nativeModuleInterface.isInstance(paymentsModule)) {
            nativeModuleInterface.cast(paymentsModule)
          } else {
            null
          }
      }
    paymentsModule = StripePaymentsModule(context)
    payments = paymentsModule
    onramp = OnrampSdkModule(context)
    StripeClientHolder.install(
      application,
      mock(Stripe::class.java),
      "pk_test_onramp_recreation",
      null,
    )
    payments.bindInstalledClient()
  }

  @After
  fun tearDown() {
    onramp.invalidate()
    payments.invalidate()
    shadowOf(Looper.getMainLooper()).idle()
    context.destroy()
    StripeClientHolder.clear()
  }

  @Test
  fun recreationAfterOnrampPresentedDoesNotFinishALaterPaymentSheet() {
    onramp.verifyIdentity(FakePromise())
    shadowOf(Looper.getMainLooper()).idle()

    dispatchActivityCreated(reactActivity(), Bundle())
    payments.bindInstalledClient()

    val paymentSheet = OnrampRecreationStripeActivity()
    dispatchActivityCreated(paymentSheet)

    assertFalse(
      "a Payment Sheet activity was finished after Onramp's leftover recreation flag",
      paymentSheet.finished,
    )
  }

  @Test
  fun authWebViewGuardKeepsAStripeActivityAfterOnrampPresented() {
    onramp.verifyIdentity(FakePromise())
    shadowOf(Looper.getMainLooper()).idle()
    payments.isAuthWebViewActive = true

    val stripeActivity = OnrampRecreationStripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    assertFalse(
      "Onramp finished a Stripe activity while the auth web view guard was set",
      stripeActivity.finished,
    )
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
    override fun <T : View> findViewById(id: Int): T? = null
  }
}
