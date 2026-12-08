package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class ConfirmPlatformPayClientGuardTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private lateinit var module: StripePaymentsModule
  private var savedStripe: Stripe? = null

  @Before
  fun setUp() {
    savedStripe = StripeClientHolder.stripe
    setHolderFields(stripe = mock(Stripe::class.java))
    module = StripePaymentsModule(context)
  }

  @After
  fun tearDown() {
    module.invalidate()
    setHolderFields(stripe = savedStripe)
  }

  @Test
  fun buildsTheGooglePayLauncherForTheInstalledClient() =
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      for (client in listOf(null, client(PROCESS_KEY, PROCESS_ACCOUNT))) {
        ReflectionHelpers.setField(module, "googlePayLauncherManager", null)
        confirm(client)
        assertThat(ReflectionHelpers.getField<GooglePayLauncherManager?>(module, "googlePayLauncherManager"))
          .isNotNull()
      }
    }

  @Test
  fun resolvesTheMismatchWithTheIntentRemedyForADifferentClient() =
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      val error = requireNotNull((confirm(client(CALL_KEY, null)) as ReadableMap).getMap("error"))
      assertThat(error.getString("code")).isEqualTo("Failed")
      assertThat(error.getString("message"))
        .isEqualTo(
          "Google Pay confirm on Android can only use the installed Stripe client. " +
            "This call's client is pk_test_…call (stripeAccountId: none). " +
            "The installed client is pk_test_…cess (stripeAccountId: acct_process). " +
            "Use the root StripeClientProvider client, or pass an `intent` configuration with `onConfirm` " +
            "instead of a client secret.",
        )
      assertThat(error.getString("stripeErrorCode")).isEqualTo("client_mismatch")
      assertThat(ReflectionHelpers.getField<GooglePayLauncherManager?>(module, "googlePayLauncherManager")).isNull()
    }

  @Test
  fun resolvesTheMismatchWhenAnotherClientIsInstalledBeforeTheLauncherIsCreated() =
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      try {
        val promise = FakePromise()
        module.confirmPlatformPay("pi_secret", googlePayParams(), true, client(PROCESS_KEY, PROCESS_ACCOUNT), promise)
        // Resumed after the call so the module installs no Compose view into this activity.
        context.onHostResume(host.get())
        withInstalledClient(CALL_KEY) { shadowOf(Looper.getMainLooper()).idle() }
        val error = requireNotNull((promise.resolveCalls.takeItem().value as ReadableMap).getMap("error"))
        assertThat(error.getString("message"))
          .isEqualTo(
            "Google Pay confirm on Android can only use the installed Stripe client. " +
              "This call's client is pk_test_…cess (stripeAccountId: acct_process). " +
              "The installed client is pk_test_…call (stripeAccountId: none). " +
              "Use the root StripeClientProvider client, or pass an `intent` configuration with `onConfirm` " +
              "instead of a client secret.",
          )
        assertThat(error.getString("stripeErrorCode")).isEqualTo("client_mismatch")
        val manager = ReflectionHelpers.getField<GooglePayLauncherManager>(module, "googlePayLauncherManager")
        assertThat(ReflectionHelpers.getField<Any?>(manager, "launcher")).isNull()
      } finally {
        context.onHostPause()
        context.onHostDestroy()
        host.pause().stop().destroy()
      }
    }

  @Test
  fun resolvesTheMismatchWhenNoClientIsPassedAndAnotherClientIsInstalledBeforeTheLauncherIsCreated() =
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      try {
        val promise = FakePromise()
        module.confirmPlatformPay("pi_secret", googlePayParams(), true, null, promise)
        // Resumed after the call so the module installs no Compose view into this activity.
        context.onHostResume(host.get())
        withInstalledClient(CALL_KEY) { shadowOf(Looper.getMainLooper()).idle() }
        val error = requireNotNull((promise.resolveCalls.takeItem().value as ReadableMap).getMap("error"))
        val message = error.getString("message")
        assertThat(message).contains("This call's client is pk_test_…cess (stripeAccountId: acct_process)")
        assertThat(message).contains("The installed client is pk_test_…call (stripeAccountId: none)")
        assertThat(message).endsWith("Use the root StripeClientProvider client for this call.")
        assertThat(message).doesNotContain("install the client again")
        assertThat(message).doesNotContain("Native PaymentConfiguration")
        assertThat(error.getString("stripeErrorCode")).isEqualTo("client_mismatch")
        val manager = ReflectionHelpers.getField<GooglePayLauncherManager>(module, "googlePayLauncherManager")
        assertThat(ReflectionHelpers.getField<Any?>(manager, "launcher")).isNull()
      } finally {
        context.onHostPause()
        context.onHostDestroy()
        host.pause().stop().destroy()
      }
    }

  @Test
  fun resolvesTheInstallAgainRemedyWhenPaymentConfigurationChanged() =
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      for (passed in listOf(null, client(PROCESS_KEY, PROCESS_ACCOUNT))) {
        PaymentConfiguration.init(context, CALL_KEY)
        val error = requireNotNull((confirm(passed) as ReadableMap).getMap("error"))
        assertThat(error.getString("stripeErrorCode")).isEqualTo("client_mismatch")
        assertThat(error.getString("message")).contains("Native PaymentConfiguration no longer matches it")
        assertThat(error.getString("message"))
          .endsWith("install the client again with installStripeClient.")
        assertThat(ReflectionHelpers.getField<GooglePayLauncherManager?>(module, "googlePayLauncherManager")).isNull()
      }
    }

  private fun confirm(client: ReadableMap?): Any? {
    val promise = FakePromise()
    module.confirmPlatformPay("pi_secret", googlePayParams(), true, client, promise)
    shadowOf(Looper.getMainLooper()).idle()
    return promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value
  }

  private fun googlePayParams(): ReadableMap =
    readableMapOf(
      "googlePay" to readableMapOf("testEnv" to true, "merchantCountryCode" to "US", "currencyCode" to "USD"),
    )

  private fun client(
    publishableKey: String,
    stripeAccountId: String?,
  ): ReadableMap =
    if (stripeAccountId == null) {
      readableMapOf("publishableKey" to publishableKey)
    } else {
      readableMapOf("publishableKey" to publishableKey, "stripeAccountId" to stripeAccountId)
    }

  private companion object {
    const val PROCESS_KEY = "pk_test_google_process"
    const val PROCESS_ACCOUNT = "acct_process"
    const val CALL_KEY = "pk_test_google_call"
  }
}
