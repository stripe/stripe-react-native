package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.systeminfo.ReactNativeVersion
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripe.core.StripeSdkModule
import com.stripe.android.ApiResultCallback
import com.stripe.android.PaymentAuthConfig
import com.stripe.android.Stripe
import com.stripe.android.core.ApiVersion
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
import org.mockito.ArgumentMatchers.nullable
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
@OptIn(ReactNativeSdkInternal::class)
class CoreConstantsTest {
  private fun <T> uninitialized(): T = null as T

  private fun <T> anyNonNull(): T {
    any<T>()
    return uninitialized()
  }

  private var savedAppInfo: AppInfo? = null
  private var savedFraudSignals: Boolean = true
  private var savedPaymentAuthConfig: PaymentAuthConfig? = null
  private var savedIsNewArchitecture: Boolean? = null
  private var savedReactNativeVersion: String? = null

  @Before
  fun setUp() {
    savedAppInfo = Stripe.appInfo
    savedFraudSignals = Stripe.advancedFraudSignalsEnabled
    savedPaymentAuthConfig = PaymentAuthConfig.get()
    savedIsNewArchitecture = ReactNativeAnalytics.isNewArchitecture
    savedReactNativeVersion = ReactNativeAnalytics.reactNativeVersion
  }

  @After
  fun tearDown() {
    StripeClientHolder.clear()
    Stripe.appInfo = savedAppInfo
    Stripe.advancedFraudSignalsEnabled = savedFraudSignals
    savedPaymentAuthConfig?.let { PaymentAuthConfig.init(it) }
    ReactNativeAnalytics.isNewArchitecture = savedIsNewArchitecture
    ReactNativeAnalytics.reactNativeVersion = savedReactNativeVersion
  }

  @Test
  fun getConstants_exposesApiVersionsAndSystemInfo() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val constants = module.constants!!

    @Suppress("UNCHECKED_CAST")
    val api = constants["API_VERSIONS"] as Map<String, Any?>

    @Suppress("UNCHECKED_CAST")
    val system = constants["SYSTEM_INFO"] as Map<String, Any?>
    assertEquals(ApiVersion.API_VERSION_CODE, api["CORE"])
    assertEquals(issuingApiVersion(), api["ISSUING"])
    assertTrue((api["CORE"] as String).isNotEmpty())
    assertEquals(Stripe.VERSION_NAME, system["sdkVersion"])
    assertTrue(system["isNewArchitecture"] as Boolean)
    assertEquals(
      with(ReactNativeVersion.VERSION) {
        "${get("major")}.${get("minor")}.${get("patch")}"
      },
      system["reactNativeVersion"],
    )
  }

  @Test
  fun handleURLCallback_resolvesFalse() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("myapp://return", promise)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
  }

  @Test
  fun getConstants_issuingIsEmptyWhenPushProvisioningActivityIsAbsent() {
    val issuingPresent =
      try {
        Class.forName("com.stripe.android.pushProvisioning.PushProvisioningActivity")
        true
      } catch (_: Throwable) {
        false
      }
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))

    @Suppress("UNCHECKED_CAST")
    val api = module.constants!!["API_VERSIONS"] as Map<String, Any?>
    if (!issuingPresent) {
      assertEquals("", api["ISSUING"])
    } else {
      assertEquals(issuingApiVersion(), api["ISSUING"])
    }
  }

  @Test
  fun initialiseConfigureAndCreateRadarSession() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    StripeClientHolder.clear()

    val missingRadar = FakePromise()
    module.createRadarSession(null, missingRadar)
    val missing = missingRadar.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", missing.getMap("error")?.getString("code"))
    assertTrue(missing.getMap("error")?.getString("message")?.contains("not been initialized") == true)

    val appInfoBeforeInit = Stripe.appInfo
    val init = FakePromise()
    module.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_test_core_module",
        "stripeAccountId",
        "   ",
        "appInfo",
        JavaOnlyMap.of("name", "core-module"),
      ),
      init,
    )
    assertNull(init.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
    assertEquals("pk_test_core_module", StripeClientHolder.installed().publishableKey)
    assertNull(StripeClientHolder.installed().stripeAccountId)
    assertTrue(Stripe.appInfo !== appInfoBeforeInit)
    val appInfoAfterInit = Stripe.appInfo

    val badKey = FakePromise()
    module.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "sk_test_secret",
        "appInfo",
        JavaOnlyMap.of("name", "should-not-stick"),
      ),
      badKey,
    )
    val failed = badKey.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", failed.getMap("error")?.getString("code"))
    assertSame(appInfoAfterInit, Stripe.appInfo)
    assertEquals("pk_test_core_module", StripeClientHolder.installed().publishableKey)
  }

  @Test
  fun initialise_resolvesFailedWhenPublishableKeyIsMissing() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.initialise(JavaOnlyMap.of("appInfo", JavaOnlyMap.of("name", "core-module")), promise)
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", result.getMap("error")?.getString("code"))
    assertNull(StripeClientHolder.installed().publishableKey)
  }

  @Test
  fun initialise_resolvesFailedWhenAppInfoIsMissing() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.initialise(JavaOnlyMap.of("publishableKey", "pk_test_core_module"), promise)
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", result.getMap("error")?.getString("code"))
    assertEquals(
      "publishableKey and appInfo are required.",
      result.getMap("error")?.getString("message"),
    )
    assertNull(StripeClientHolder.installed().publishableKey)
    assertNull(StripeClientHolder.installed().stripe)
  }

  @Test
  fun configureKeepsInstalledPaymentAuthConfigWhenTimeoutIsAbsent() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    module.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_test_core_module",
        "appInfo",
        JavaOnlyMap.of("name", "core-module"),
      ),
      FakePromise(),
    )

    val configure = FakePromise()
    module.configure(
      JavaOnlyMap.of(
        "threeDSecureParams",
        JavaOnlyMap.of(
          "timeout",
          7,
          "textField",
          JavaOnlyMap.of("borderColor", "#111111"),
        ),
      ),
      configure,
    )
    assertEquals(7, stripe3dsTimeout())
    assertEquals("#111111", stripe3dsTextBoxBorderColor())
    val configureWithoutTimeout = FakePromise()
    module.configure(
      JavaOnlyMap.of(
        "threeDSecureParams",
        JavaOnlyMap.of("textField", JavaOnlyMap.of("borderColor", "#222222")),
      ),
      configureWithoutTimeout,
    )
    assertEquals(7, stripe3dsTimeout())
    assertEquals("#222222", stripe3dsTextBoxBorderColor())

    val previousFraudSignals = Stripe.advancedFraudSignalsEnabled
    try {
      val fraudOff = FakePromise()
      module.configure(JavaOnlyMap.of("advancedFraudSignalsEnabled", false), fraudOff)
      assertNull(fraudOff.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
      assertEquals(false, Stripe.advancedFraudSignalsEnabled)
      val fraudOn = FakePromise()
      module.configure(JavaOnlyMap.of("advancedFraudSignalsEnabled", true), fraudOn)
      assertEquals(true, Stripe.advancedFraudSignalsEnabled)
    } finally {
      Stripe.advancedFraudSignalsEnabled = previousFraudSignals
    }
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
  fun createRadarSession_ignoresPassedKeyAndResolvesMissingInitWhenHolderIsEmpty() {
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
  fun init_clearsAnUnownedClientAndKeepsALiveOwner() {
    val context = RuntimeEnvironment.getApplication()
    StripeClientHolder.clear()
    StripeClientHolder.install(context, Stripe(context, "pk_test_leftover"), "pk_test_leftover", null)
    assertEquals("pk_test_leftover", StripeClientHolder.installed().publishableKey)

    StripeSdkModule(BridgeReactContext(context))
    assertNull(StripeClientHolder.installed().publishableKey)
    assertNull(StripeClientHolder.installed().stripe)

    val owner = Any()
    StripeClientHolder.install(
      context,
      Stripe(context, "pk_test_live_owner"),
      "pk_test_live_owner",
      null,
      owner,
    )
    StripeSdkModule(BridgeReactContext(context))
    assertEquals("pk_test_live_owner", StripeClientHolder.installed().publishableKey)
  }

  @Test
  fun invalidate_dropsOwnedClientAndLateInitialiseResolvesMissingInit() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    StripeClientHolder.clear()
    val init = FakePromise()
    module.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_test_core_module",
        "appInfo",
        JavaOnlyMap.of("name", "core-module"),
      ),
      init,
    )
    assertNull(init.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
    assertEquals("pk_test_core_module", StripeClientHolder.installed().publishableKey)

    module.invalidate()
    assertNull(StripeClientHolder.installed().publishableKey)

    val late = FakePromise()
    module.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_test_after_invalidate",
        "appInfo",
        JavaOnlyMap.of("name", "should-not-install"),
      ),
      late,
    )
    val error = late.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", error.getMap("error")?.getString("code"))
    assertTrue(error.getMap("error")?.getString("message")?.contains("not been initialized") == true)
    assertNull(StripeClientHolder.installed().publishableKey)
    assertNull(StripeClientHolder.installed().stripe)
  }

  @Test
  fun initialise_afterInvalidateDoesNotInstallWhenHolderAlreadyCleared() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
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
    module.invalidate()

    val other = Any()
    StripeClientHolder.install(
      RuntimeEnvironment.getApplication(),
      Stripe(RuntimeEnvironment.getApplication(), "pk_test_other_runtime"),
      "pk_test_other_runtime",
      null,
      other,
    )
    val late = FakePromise()
    module.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_test_dead_runtime",
        "appInfo",
        JavaOnlyMap.of("name", "dead"),
      ),
      late,
    )
    val error = late.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", error.getMap("error")?.getString("code"))
    assertEquals("pk_test_other_runtime", StripeClientHolder.installed().publishableKey)
  }

  @Test
  fun initialise_resolvesFailedWhenAppInfoHasWrongType() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.initialise(
      JavaOnlyMap.of("publishableKey", "pk_test_core_module", "appInfo", "not-a-map"),
      promise,
    )
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", result.getMap("error")?.getString("code"))
    assertNull(StripeClientHolder.installed().publishableKey)
  }

  @Test
  fun configure_resolvesFailedWhenFraudSignalsHasWrongType() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.configure(JavaOnlyMap.of("advancedFraudSignalsEnabled", "yes"), promise)
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", result.getMap("error")?.getString("code"))
  }

  @Test
  fun configure_resolvesFailedWhenThreeDSecureColorIsInvalid() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.configure(
      JavaOnlyMap.of(
        "threeDSecureParams",
        JavaOnlyMap.of(
          "timeout",
          7,
          "textField",
          JavaOnlyMap.of("borderColor", "not-a-color"),
        ),
      ),
      promise,
    )
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as WritableMap
    assertEquals("Failed", result.getMap("error")?.getString("code"))
  }

  private fun issuingApiVersion(): String =
    try {
      Class
        .forName(
          "com.stripe.android.pushProvisioning.PushProvisioningActivity",
          true,
          StripeSdkModule::class.java.classLoader,
        ).getField("API_VERSION")
        .get(null) as? String ?: ""
    } catch (_: Throwable) {
      ""
    }

  private fun stripe3dsTimeout(): Int {
    val threeDs = stripe3ds2Config()
    return threeDs.javaClass
      .getMethod("getTimeout\$payments_core_release")
      .invoke(threeDs) as Int
  }

  private fun stripe3dsTextBoxBorderColor(): Any? {
    val threeDs = stripe3ds2Config()
    val uiCustomization =
      threeDs.javaClass
        .getMethod("getUiCustomization\$payments_core_release")
        .invoke(threeDs)
    val stripeUi = uiCustomization.javaClass.getMethod("getUiCustomization").invoke(uiCustomization)
    val textBox = stripeUi.javaClass.getMethod("getTextBoxCustomization").invoke(stripeUi)
    return textBox.javaClass.getMethod("getBorderColor").invoke(textBox)
  }

  private fun stripe3ds2Config(): Any {
    val config = PaymentAuthConfig.get()
    return config.javaClass
      .getMethod("getStripe3ds2Config\$payments_core_release")
      .invoke(config)
  }
}
