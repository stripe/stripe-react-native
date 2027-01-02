package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.content.Context
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class StripeSdkModuleBindClientTest {
  private var savedPublishableKey: String? = null
  private var savedStripeAccountId: String? = null
  private var hadPaymentConfiguration = false

  @Before
  fun savePaymentConfiguration() {
    val context = RuntimeEnvironment.getApplication()
    try {
      val configuration = PaymentConfiguration.getInstance(context)
      savedPublishableKey = configuration.publishableKey
      savedStripeAccountId = configuration.stripeAccountId
      hadPaymentConfiguration = true
    } catch (_: IllegalStateException) {
      hadPaymentConfiguration = false
      savedPublishableKey = null
      savedStripeAccountId = null
    }
    StripeClientHolder.clear()
  }

  @After
  @SuppressLint("RestrictedApi")
  fun tearDown() {
    StripeClientHolder.clear()
    val context = RuntimeEnvironment.getApplication()
    val key = savedPublishableKey
    if (hadPaymentConfiguration && key != null) {
      PaymentConfiguration.init(context, key, savedStripeAccountId)
    } else {
      PaymentConfiguration.clearInstance()
      val prefsName = PaymentConfiguration::class.java.canonicalName
      if (prefsName != null) {
        context
          .getSharedPreferences(prefsName, Context.MODE_PRIVATE)
          .edit()
          .remove("key_publishable_key")
          .remove("key_account_id")
          .apply()
      }
    }
  }

  @Test
  fun paymentCallUsesTheSecondInstalledClient() {
    withModules { module, paymentsModule ->
      val stripeA = mock(Stripe::class.java)
      val stripeB = mock(Stripe::class.java)
      StripeClientHolder.install(
        RuntimeEnvironment.getApplication(),
        stripeA,
        "pk_a",
        "acct_a",
      )
      bindByCreatePaymentMethod(paymentsModule)
      module.bindInstalledClient()
      assertSame(stripeA, ReflectionHelpers.getField(paymentsModule, "stripe"))
      assertEquals("pk_a", ReflectionHelpers.getField<String>(paymentsModule, "publishableKey"))
      assertEquals("acct_a", ReflectionHelpers.getField<String>(paymentsModule, "stripeAccountId"))
      assertSame(stripeA, ReflectionHelpers.getField(module, "stripe"))
      assertEquals("pk_a", ReflectionHelpers.getField<String>(module, "publishableKey"))
      assertEquals("acct_a", ReflectionHelpers.getField<String>(module, "stripeAccountId"))

      StripeClientHolder.install(
        RuntimeEnvironment.getApplication(),
        stripeB,
        "pk_b",
        "acct_b",
      )
      bindByCreatePaymentMethod(paymentsModule)
      module.bindInstalledClient()
      assertSame(stripeB, ReflectionHelpers.getField(paymentsModule, "stripe"))
      assertEquals("pk_b", ReflectionHelpers.getField<String>(paymentsModule, "publishableKey"))
      assertEquals("acct_b", ReflectionHelpers.getField<String>(paymentsModule, "stripeAccountId"))
      assertSame(stripeB, ReflectionHelpers.getField(module, "stripe"))
      assertEquals("pk_b", ReflectionHelpers.getField<String>(module, "publishableKey"))
      assertEquals("acct_b", ReflectionHelpers.getField<String>(module, "stripeAccountId"))
    }
  }

  @Test
  fun paymentsHeadlessCallsResolveMissingInitWhenNoClientIsInstalled() {
    withModules { _, paymentsModule ->
      val nextAction = FakePromise()
      paymentsModule.handleNextActionForSetup("seti_secret", null, null, nextAction)
      val nextActionResult = nextAction.resolveCalls.takeItem().value as ReadableMap
      assertEquals("Failed", nextActionResult.getMap("error")?.getString("code"))
      assertEquals(
        "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
        nextActionResult.getMap("error")?.getString("message"),
      )

      val retrieve = FakePromise()
      paymentsModule.retrieveSetupIntent("seti_secret", null, retrieve)
      val retrieveResult = retrieve.resolveCalls.takeItem().value as ReadableMap
      assertEquals("Failed", retrieveResult.getMap("error")?.getString("code"))
      assertEquals(
        "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
        retrieveResult.getMap("error")?.getString("message"),
      )

      val cvc = FakePromise()
      paymentsModule.createTokenForCVCUpdate("123", null, cvc)
      val cvcResult = cvc.resolveCalls.takeItem().value as ReadableMap
      assertEquals("Failed", cvcResult.getMap("error")?.getString("code"))
      assertEquals(
        "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
        cvcResult.getMap("error")?.getString("message"),
      )
    }
  }

  @Test
  fun paymentCallDropsACopiedClientAfterTheHolderIsCleared() {
    withModules { _, paymentsModule ->
      StripeClientHolder.install(
        RuntimeEnvironment.getApplication(),
        mock(Stripe::class.java),
        "pk_a",
        "acct_a",
      )
      bindByCreatePaymentMethod(paymentsModule)
      StripeClientHolder.clear()
      val promise = FakePromise()
      paymentsModule.retrievePaymentIntent("pi_secret", null, promise)
      val result = promise.resolveCalls.takeItem().value as ReadableMap
      assertEquals("Failed", result.getMap("error")?.getString("code"))
    }
  }

  @Test
  fun rootInitialiseStillSuppliesAClientWhenTheHolderIsEmpty() {
    withModules { module, paymentsModule ->
      module.initialise(
        JavaOnlyMap.of(
          "publishableKey",
          "pk_root",
          "stripeAccountId",
          "acct_root",
          "appInfo",
          JavaOnlyMap.of("name", "bind-client-test"),
        ),
        FakePromise(),
      )
      bindByCreatePaymentMethod(paymentsModule)
      assertEquals("pk_root", ReflectionHelpers.getField<String>(module, "publishableKey"))
      assertEquals("acct_root", ReflectionHelpers.getField<String>(module, "stripeAccountId"))
      assertEquals("pk_root", ReflectionHelpers.getField<String>(paymentsModule, "publishableKey"))
      assertEquals("acct_root", ReflectionHelpers.getField<String>(paymentsModule, "stripeAccountId"))
    }
  }

  private fun bindByCreatePaymentMethod(module: StripePaymentsModule) {
    module.createPaymentMethod(JavaOnlyMap(), JavaOnlyMap(), null, FakePromise())
  }

  private fun withModules(block: (StripeSdkModule, StripePaymentsModule) -> Unit) {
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
    }
  }
}
