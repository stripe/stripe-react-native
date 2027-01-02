package com.reactnativestripesdk

import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripe.core.StripeSdkModule
import com.stripe.android.ApiResultCallback
import com.stripe.android.Stripe
import com.stripe.android.core.AppInfo
import com.stripe.android.core.reactnative.ReactNativeAnalytics
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.model.RadarSession
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.eq
import org.mockito.ArgumentMatchers.nullable
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
@OptIn(ReactNativeSdkInternal::class)
class CoreRadarSessionTest {
  private fun <T> uninitialized(): T = null as T

  private fun <T> anyNonNull(): T {
    any<T>()
    return uninitialized()
  }

  private var savedAppInfo: AppInfo? = null
  private var savedIsNewArchitecture: Boolean? = null
  private var savedReactNativeVersion: String? = null

  @Before
  fun setUp() {
    savedAppInfo = Stripe.appInfo
    savedIsNewArchitecture = ReactNativeAnalytics.isNewArchitecture
    savedReactNativeVersion = ReactNativeAnalytics.reactNativeVersion
  }

  @After
  fun tearDown() {
    StripeClientHolder.clear()
    Stripe.appInfo = savedAppInfo
    ReactNativeAnalytics.isNewArchitecture = savedIsNewArchitecture
    ReactNativeAnalytics.reactNativeVersion = savedReactNativeVersion
  }

  @Test
  fun createRadarSession_resolvesIdFromOnSuccess() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val stripe = mock(Stripe::class.java)
    val session = RadarSession("rse_success")
    doAnswer { invocation ->
      @Suppress("UNCHECKED_CAST")
      val callback = invocation.arguments[1] as ApiResultCallback<RadarSession>
      callback.onSuccess(session)
      null
    }.`when`(stripe).createRadarSession(
      nullable(String::class.java),
      anyNonNull(),
      nullable(androidx.appcompat.app.AppCompatActivity::class.java),
    )
    val module = StripeSdkModule(context)
    StripeClientHolder.install(context, stripe, "pk_test_radar", "acct_radar", module)

    val promise = FakePromise()
    module.createRadarSession(null, promise)
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
    assertEquals("rse_success", result.getString("id"))
  }

  @Test
  fun createRadarSession_resolvesFailedFromOnError() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val stripe = mock(Stripe::class.java)
    doAnswer { invocation ->
      @Suppress("UNCHECKED_CAST")
      val callback = invocation.arguments[1] as ApiResultCallback<RadarSession>
      callback.onError(RuntimeException("radar down"))
      null
    }.`when`(stripe).createRadarSession(
      nullable(String::class.java),
      anyNonNull(),
      nullable(androidx.appcompat.app.AppCompatActivity::class.java),
    )
    val module = StripeSdkModule(context)
    StripeClientHolder.install(context, stripe, "pk_test_radar", "acct_radar", module)

    val promise = FakePromise()
    module.createRadarSession(null, promise)
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
    assertEquals("Failed", result.getMap("error")?.getString("code"))
    assertEquals("radar down", result.getMap("error")?.getString("message"))
  }

  @Test
  fun createRadarSession_resolvesFailedWhenActivityIsMissing() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    StripeClientHolder.clear()
    module.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_test_core_module",
        "appInfo",
        JavaOnlyMap.of("name", "core-module"),
      ),
      FakePromise(),
    )

    val promise = FakePromise()
    module.createRadarSession(null, promise)
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", result.getMap("error")?.getString("code"))
    assertTrue(result.getMap("error")?.getString("message")?.contains("Activity") == true)
  }

  @Test
  fun createRadarSession_passedKeySettlesOnTheActivityCheck() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    StripeClientHolder.clear()
    module.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_test_core_module",
        "appInfo",
        JavaOnlyMap.of("name", "core-module"),
      ),
      FakePromise(),
    )
    val processStripe = StripeClientHolder.installed().stripe
    assertNotNull(processStripe)

    for (key in listOf("pk_test_radar_arg", "sk_test_secret")) {
      val passed = FakePromise()
      module.createRadarSession(
        JavaOnlyMap.of("publishableKey", key, "stripeAccountId", "acct_radar"),
        passed,
      )
      val radarResult = passed.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
      assertTrue(radarResult.getMap("error")?.getString("message")?.contains("Activity") == true)
      assertSame(processStripe, StripeClientHolder.installed().stripe)
      assertEquals("pk_test_core_module", StripeClientHolder.installed().publishableKey)
    }
  }

  @Test
  fun createRadarSession_passedKeyStillRequiresProcessClientWhenHolderIsEmpty() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    StripeClientHolder.clear()
    val promise = FakePromise()
    module.createRadarSession(
      JavaOnlyMap.of("publishableKey", "pk_test_passed", "stripeAccountId", "acct_passed"),
      promise,
    )
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", result.getMap("error")?.getString("code"))
    assertTrue(result.getMap("error")?.getString("message")?.contains("not been initialized") == true)
    assertNull(StripeClientHolder.installed().publishableKey)
    assertNull(StripeClientHolder.installed().stripe)
  }

  @Test
  fun createRadarSession_usesPassedClientWhenItDiffersFromProcess() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val processStripe = mock(Stripe::class.java)
    val module = StripeSdkModule(context)
    StripeClientHolder.install(context, processStripe, "pk_test_radar_process", "acct_radar_process", module)

    val constructedKeys = mutableListOf<String>()
    mockConstruction(Stripe::class.java) { stripe, construction ->
      constructedKeys += construction.arguments().filterIsInstance<String>().first()
      doAnswer { invocation ->
        @Suppress("UNCHECKED_CAST")
        val callback = invocation.arguments[1] as ApiResultCallback<RadarSession>
        callback.onSuccess(RadarSession("rse_call_client"))
        null
      }.`when`(stripe).createRadarSession(
        nullable(String::class.java),
        anyNonNull(),
        nullable(androidx.appcompat.app.AppCompatActivity::class.java),
      )
    }.use { construction ->
      val promise = FakePromise()
      module.createRadarSession(
        JavaOnlyMap.of("publishableKey", "pk_test_radar_call", "stripeAccountId", "acct_radar_call"),
        promise,
      )
      val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
      assertEquals("rse_call_client", result.getString("id"))
      assertEquals(1, construction.constructed().size)
      assertEquals(listOf("pk_test_radar_call"), constructedKeys)
      assertSame(processStripe, StripeClientHolder.installed().stripe)
      assertEquals("pk_test_radar_process", StripeClientHolder.installed().publishableKey)
    }
  }

  @Test
  fun createRadarSession_usesProcessStripeWhenPassedClientMatches() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val stripe = mock(Stripe::class.java)
    val session = RadarSession("rse_process_match")
    doAnswer { invocation ->
      @Suppress("UNCHECKED_CAST")
      val callback = invocation.arguments[1] as ApiResultCallback<RadarSession>
      callback.onSuccess(session)
      null
    }.`when`(stripe).createRadarSession(
      nullable(String::class.java),
      anyNonNull(),
      nullable(androidx.appcompat.app.AppCompatActivity::class.java),
    )
    val module = StripeSdkModule(context)
    StripeClientHolder.install(context, stripe, "pk_test_radar_process", "acct_radar_process", module)

    mockConstruction(Stripe::class.java).use { construction ->
      val promise = FakePromise()
      module.createRadarSession(
        JavaOnlyMap.of(
          "publishableKey",
          "pk_test_radar_process",
          "stripeAccountId",
          "acct_radar_process",
        ),
        promise,
      )
      val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
      assertEquals("rse_process_match", result.getString("id"))
      assertEquals(0, construction.constructed().size)
      org.mockito.Mockito.verify(stripe).createRadarSession(
        eq("acct_radar_process"),
        anyNonNull(),
        nullable(androidx.appcompat.app.AppCompatActivity::class.java),
      )
    }
  }

  @Test
  fun createRadarSession_usesPassedAccountWhenKeyMatchesProcess() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val processStripe = mock(Stripe::class.java)
    val module = StripeSdkModule(context)
    StripeClientHolder.install(context, processStripe, "pk_test_radar_process", "acct_radar_process", module)

    mockConstruction(Stripe::class.java) { stripe, _ ->
      doAnswer { invocation ->
        @Suppress("UNCHECKED_CAST")
        val callback = invocation.arguments[1] as ApiResultCallback<RadarSession>
        callback.onSuccess(RadarSession("rse_call_account"))
        null
      }.`when`(stripe).createRadarSession(
        nullable(String::class.java),
        anyNonNull(),
        nullable(androidx.appcompat.app.AppCompatActivity::class.java),
      )
    }.use { construction ->
      val promise = FakePromise()
      module.createRadarSession(
        JavaOnlyMap.of(
          "publishableKey",
          "pk_test_radar_process",
          "stripeAccountId",
          "acct_radar_call",
        ),
        promise,
      )
      val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
      assertEquals("rse_call_account", result.getString("id"))
      assertEquals(1, construction.constructed().size)
      org.mockito.Mockito.verify(construction.constructed().single()).createRadarSession(
        eq("acct_radar_call"),
        anyNonNull(),
        nullable(androidx.appcompat.app.AppCompatActivity::class.java),
      )
      assertSame(processStripe, StripeClientHolder.installed().stripe)
      assertEquals("acct_radar_process", StripeClientHolder.installed().stripeAccountId)
    }
  }

  @Test
  fun createRadarSession_blankAccountMatchesProcessClientWithNoAccount() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val stripe = mock(Stripe::class.java)
    val session = RadarSession("rse_blank_account")
    doAnswer { invocation ->
      @Suppress("UNCHECKED_CAST")
      val callback = invocation.arguments[1] as ApiResultCallback<RadarSession>
      callback.onSuccess(session)
      null
    }.`when`(stripe).createRadarSession(
      nullable(String::class.java),
      anyNonNull(),
      nullable(androidx.appcompat.app.AppCompatActivity::class.java),
    )
    val module = StripeSdkModule(context)
    StripeClientHolder.install(context, stripe, "pk_test_radar_process", null, module)

    mockConstruction(Stripe::class.java).use { construction ->
      val promise = FakePromise()
      module.createRadarSession(
        JavaOnlyMap.of("publishableKey", "pk_test_radar_process", "stripeAccountId", "   "),
        promise,
      )
      val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
      assertEquals("rse_blank_account", result.getString("id"))
      assertEquals(0, construction.constructed().size)
    }
  }
}
