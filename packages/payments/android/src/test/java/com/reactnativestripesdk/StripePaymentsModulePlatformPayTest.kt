package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.Stripe
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripePaymentsModulePlatformPayTest {
  @After
  fun tearDownPlatformPayModule() {
    StripeClientHolder.clear()
  }

  @Test
  fun invalidateDestroysTheOpenPlatformPayLauncher() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    val launcher = GooglePayRequestLauncher(context) { }
    ReflectionHelpers.setField(module, "platformPayLauncher", launcher)
    val promise = FakePromise()
    ReflectionHelpers.setField(module, "createPlatformPayPaymentMethodPromise", promise)

    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(ReflectionHelpers.getField<GooglePayRequestLauncher?>(module, "platformPayLauncher"))
      .isNull()
    assertThat(ReflectionHelpers.getField<Any?>(module, "createPlatformPayPaymentMethodPromise"))
      .isNull()
    assertThat(ReflectionHelpers.getField<Boolean>(launcher, "destroyed")).isTrue()
  }

  @Test
  fun createPlatformPayPaymentMethodWithoutGooglePayResolvesMissingParameter() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    val promise = FakePromise()

    module.createPlatformPayPaymentMethod(JavaOnlyMap(), false, null, promise)

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
    val result = resolved?.value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo("You must provide the `googlePay` parameter.")
    module.invalidate()
  }

  @Test
  fun confirmPlatformPayWithoutGooglePayResolvesMissingParameter() {
    val application = RuntimeEnvironment.getApplication()
    StripeClientHolder.install(
      application,
      Stripe(application, "pk_test_platform_pay"),
      "pk_test_platform_pay",
      null,
    )
    val module = StripePaymentsModule(BridgeReactContext(application))
    val promise = FakePromise()

    module.confirmPlatformPay("pi_secret", JavaOnlyMap(), true, promise)

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
    val result = resolved?.value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo("You must provide the `googlePay` parameter.")
    module.invalidate()
  }

  @Test
  fun presentPlatformPayResolvesIosOnly() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    val promise = FakePromise()

    module.presentPlatformPay(JavaOnlyMap(), null, promise)

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
    val result = resolved?.value as ReadableMap
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo("presentPlatformPay is only available on iOS.")
    module.invalidate()
  }

  @Test
  fun openApplePaySetupResolvesOnAndroid() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    val promise = FakePromise()

    module.openApplePaySetup(promise)

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
    assertThat(resolved).isNotNull()
    module.invalidate()
  }
}
