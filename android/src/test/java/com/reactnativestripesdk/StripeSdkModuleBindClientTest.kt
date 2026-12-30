package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.content.Context
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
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
    val context = RuntimeEnvironment.getApplication()
    val module = StripeSdkModule(BridgeReactContext(context))
    val stripeA = mock(Stripe::class.java)
    val stripeB = mock(Stripe::class.java)
    try {
      StripeClientHolder.install(context, stripeA, "pk_a", "acct_a")
      bindByCreatePaymentMethod(module)
      assertSame(stripeA, ReflectionHelpers.getField(module, "stripe"))
      assertEquals("pk_a", ReflectionHelpers.getField<String>(module, "publishableKey"))
      assertEquals("acct_a", ReflectionHelpers.getField<String>(module, "stripeAccountId"))

      StripeClientHolder.install(context, stripeB, "pk_b", "acct_b")
      bindByCreatePaymentMethod(module)
      assertSame(stripeB, ReflectionHelpers.getField(module, "stripe"))
      assertEquals("pk_b", ReflectionHelpers.getField<String>(module, "publishableKey"))
      assertEquals("acct_b", ReflectionHelpers.getField<String>(module, "stripeAccountId"))
    } finally {
      module.invalidate()
    }
  }

  @Test
  fun paymentCallDropsACopiedClientAfterTheHolderIsCleared() {
    val context = RuntimeEnvironment.getApplication()
    val module = StripeSdkModule(BridgeReactContext(context))
    try {
      StripeClientHolder.install(context, mock(Stripe::class.java), "pk_a", "acct_a")
      bindByCreatePaymentMethod(module)
      StripeClientHolder.clear()
      val promise = FakePromise()
      module.retrievePaymentIntent("pi_secret", promise)
      val result = promise.resolveCalls.takeItem().value as ReadableMap
      assertEquals("Failed", result.getMap("error")?.getString("code"))
    } finally {
      module.invalidate()
    }
  }

  @Test
  fun rootInitialiseStillSuppliesAClientWhenTheHolderIsEmpty() {
    val context = RuntimeEnvironment.getApplication()
    val module = StripeSdkModule(BridgeReactContext(context))
    try {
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
      bindByCreatePaymentMethod(module)
      assertEquals("pk_root", ReflectionHelpers.getField<String>(module, "publishableKey"))
      assertEquals("acct_root", ReflectionHelpers.getField<String>(module, "stripeAccountId"))
    } finally {
      module.invalidate()
    }
  }

  private fun bindByCreatePaymentMethod(module: StripeSdkModule) {
    module.createPaymentMethod(JavaOnlyMap(), JavaOnlyMap(), FakePromise())
  }
}
