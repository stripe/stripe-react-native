package com.reactnativestripesdk

import android.app.Activity
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.readableArrayOf
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.core.ApiConfiguration
import com.stripe.android.core.ApiConfigurationPreview
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.core.reactnative.UnregisterSignal
import com.stripe.android.model.ConfirmationToken
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentelement.ConfirmCustomPaymentMethodCallback
import com.stripe.android.paymentelement.CreateIntentWithConfirmationTokenCallback
import com.stripe.android.paymentelement.PaymentMethodOptionsSetupFutureUsagePreview
import com.stripe.android.paymentsheet.CreateIntentCallback
import com.stripe.android.paymentsheet.PaymentOptionResult
import com.stripe.android.paymentsheet.PaymentOptionResultCallback
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.model.PaymentOption
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentCaptor
import org.mockito.Mockito.RETURNS_SELF
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.doReturn
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.never
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.mockito.Mockito.withSettings
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@OptIn(PaymentMethodOptionsSetupFutureUsagePreview::class)
@Suppress("LargeClass")
class PaymentSheetManagerTest {
  @Test
  fun runWhenActivityAvailable_RunsImmediatelyWhenActivityIsAttached() {
    val context = mock(ReactApplicationContext::class.java)
    `when`(context.currentActivity).thenReturn(mock(Activity::class.java))
    var didRun = false

    runWhenActivityAvailable(context) {
      didRun = true
    }

    assertTrue(didRun)
  }

  @Test
  fun runWhenActivityAvailable_WaitsForHostResumeWhenActivityIsDetached() {
    val context = mock(ReactApplicationContext::class.java)
    var activity: Activity? = null
    `when`(context.currentActivity).thenAnswer { activity }
    var didRun = false

    runWhenActivityAvailable(context) {
      didRun = true
    }

    assertFalse(didRun)
    val listener = captureLifecycleEventListener(context)
    activity = mock(Activity::class.java)
    listener.onHostResume()

    assertTrue(didRun)
    verify(context).removeLifecycleEventListener(listener)
  }

  @Test
  fun runWhenActivityAvailable_HandlesActivityResumingDuringRegistration() {
    val context = mock(ReactApplicationContext::class.java)
    var activity: Activity? = null
    `when`(context.currentActivity).thenAnswer { activity }
    doAnswer {
      activity = mock(Activity::class.java)
      null
    }.`when`(context).addLifecycleEventListener(any())
    var didRun = false

    runWhenActivityAvailable(context) {
      didRun = true
    }

    assertTrue(didRun)
    verify(context).removeLifecycleEventListener(any())
  }

  @Test
  @OptIn(ApiConfigurationPreview::class)
  fun initPaymentSheet_SetsApiConfigurationWheneverTheCallPassesAClient() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedGeneration = StripeClientHolder.generation
    val savedCleared = StripeClientHolder.cleared
    val savedConfiguration = savedPaymentConfiguration(context)
    val stripe: Stripe
    if (savedStripe != null) {
      stripe = savedStripe
    } else {
      val created = mock(Stripe::class.java)
      stripe = created
    }
    StripeClientHolder.install(context, stripe, "pk_test_installed", null)
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val params = readableMapOf("merchantDisplayName" to "Example, Inc.", "paymentIntentClientSecret" to "pi_1_secret_2")
    fun sheetApiConfiguration(client: ReadableMap?): ApiConfiguration.State? {
      module.initPaymentSheet(params, client, FakePromise())
      shadowOf(Looper.getMainLooper()).idle()
      val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
      val configuration = ReflectionHelpers.getField<PaymentSheet.Configuration>(manager, "paymentSheetConfiguration")
      return ReflectionHelpers.getField(configuration, "apiConfiguration")
    }
    try {
      val callClient = readableMapOf("publishableKey" to "pk_test_call", "stripeAccountId" to "acct_call")
      val different = sheetApiConfiguration(callClient)
      assertEquals("pk_test_call", different?.publishableKey)
      assertEquals("acct_call", different?.stripeAccountId)

      val equal = sheetApiConfiguration(readableMapOf("publishableKey" to "pk_test_installed"))
      assertEquals("pk_test_installed", equal?.publishableKey)
      assertNull(equal?.stripeAccountId)
      assertNull(sheetApiConfiguration(null))
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class)
  @Suppress("LongMethod")
  fun aRetiredControllerCannotPresentOrConfirmTheLiveSheet() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    fun init(controllerId: String, key: String, secret: String) {
      module.initPaymentSheet(
        readableMapOf(
          "merchantDisplayName" to "Example, Inc.",
          "paymentIntentClientSecret" to secret,
          "controllerId" to controllerId,
        ),
        readableMapOf("publishableKey" to key),
        FakePromise(),
      )
      shadowOf(Looper.getMainLooper()).idle()
    }
    try {
      init("controller-a", "pk_test_a", "pi_a_secret_a")
      init("controller-b", "pk_test_b", "pi_b_secret_b")
      val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
      val configuration = ReflectionHelpers.getField<PaymentSheet.Configuration>(manager, "paymentSheetConfiguration")
      val apiConfiguration = ReflectionHelpers.getField<ApiConfiguration.State?>(configuration, "apiConfiguration")
      assertEquals("pk_test_b", apiConfiguration?.publishableKey)
      assertEquals("pi_b_secret_b", ReflectionHelpers.getField<String>(manager, "paymentIntentClientSecret"))

      val staleInit = FakePromise()
      module.initPaymentSheet(
        readableMapOf(
          "merchantDisplayName" to "Example, Inc.",
          "paymentIntentClientSecret" to "pi_a_secret_a",
          "controllerId" to "controller-a",
        ),
        readableMapOf("publishableKey" to "pk_test_a"),
        staleInit,
      )
      shadowOf(Looper.getMainLooper()).idle()
      val staleInitResult = staleInit.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", staleInitResult.getMap("error")?.getString("code"))
      assertEquals(
        PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
        staleInitResult.getMap("error")?.getString("message"),
      )
      assertEquals("pi_b_secret_b", ReflectionHelpers.getField<String>(manager, "paymentIntentClientSecret"))
      assertEquals(
        "pk_test_b",
        ReflectionHelpers
          .getField<ApiConfiguration.State?>(
            ReflectionHelpers.getField<PaymentSheet.Configuration>(manager, "paymentSheetConfiguration"),
            "apiConfiguration",
          )?.publishableKey,
      )

      val stalePresent = FakePromise()
      module.presentPaymentSheet(readableMapOf("controllerId" to "controller-a"), stalePresent)
      val stalePresentResult = stalePresent.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", stalePresentResult.getMap("error")?.getString("code"))
      assertEquals("pi_b_secret_b", ReflectionHelpers.getField<String>(manager, "paymentIntentClientSecret"))

      val staleConfirm = FakePromise()
      manager.confirmPayment(staleConfirm, "controller-a")
      val staleConfirmResult = staleConfirm.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", staleConfirmResult.getMap("error")?.getString("code"))
      assertEquals("pi_b_secret_b", ReflectionHelpers.getField<String>(manager, "paymentIntentClientSecret"))
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aFailedCustomFlowInitLeavesThePreviousSheetClientAndSurface() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    fun init(params: ReadableMap, client: ReadableMap, promise: Promise) {
      module.initPaymentSheet(params, client, promise)
      shadowOf(Looper.getMainLooper()).idle()
    }
    try {
      val live = FakePromise()
      init(
        readableMapOf(
          "merchantDisplayName" to "Example, Inc.",
          "paymentIntentClientSecret" to "pi_a_secret_a",
          "controllerId" to "controller-a",
          "confirmSurfaceId" to "surface-a",
        ),
        readableMapOf("publishableKey" to "pk_test_a"),
        live,
      )
      live.resolveCalls.awaitItem()
      val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
      val sheet = ReflectionHelpers.getField<PaymentSheet>(manager, "paymentSheet")
      assertNotNull(sheet)

      val missing = FakePromise()
      init(
        readableMapOf(
          "merchantDisplayName" to "Example, Inc.",
          "customFlow" to true,
          "controllerId" to "controller-b",
          "confirmSurfaceId" to "surface-b",
        ),
        readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
        missing,
      )
      val missingResult = missing.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", missingResult.getMap("error")?.getString("code"))
      assertEquals(
        "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration` is required",
        missingResult.getMap("error")?.getString("message"),
      )
      assertLiveSheetUnchanged(manager, sheet)

      val failed = FakePromise()
      mockConstruction(
        PaymentSheet.FlowController.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        val controller = mock(PaymentSheet.FlowController::class.java)
        doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
        doAnswer { invocation ->
          invocation
            .getArgument<PaymentSheet.FlowController.ConfigCallback>(2)
            .onConfigured(false, IllegalStateException("configure failed"))
          null
        }.`when`(controller).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
      }.use {
        init(
          customFlowArguments("controller-b", "surface-b", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          failed,
        )
      }
      val failedResult = failed.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", failedResult.getMap("error")?.getString("code"))
      assertEquals("configure failed", failedResult.getMap("error")?.getString("message"))
      assertLiveSheetUnchanged(manager, sheet)
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class)
  @Suppress("LongMethod")
  fun aMalformedPaymentIntentClientSecretLeavesTheLiveSheet() = runTest {
    val context = SheetModuleContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    fun init(params: ReadableMap, client: ReadableMap, promise: Promise) {
      module.initPaymentSheet(params, client, promise)
      shadowOf(Looper.getMainLooper()).idle()
    }
    try {
      val live = FakePromise()
      init(
        readableMapOf(
          "merchantDisplayName" to "Example, Inc.",
          "paymentIntentClientSecret" to "pi_a_secret_a",
          "controllerId" to "controller-a",
          "confirmSurfaceId" to "surface-a",
        ),
        readableMapOf("publishableKey" to "pk_test_a"),
        live,
      )
      assertNull((live.resolveCalls.awaitItem().value as ReadableMap).getMap("error"))
      val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
      val sheet = ReflectionHelpers.getField<PaymentSheet>(manager, "paymentSheet")
      assertNotNull(sheet)

      val malformed = FakePromise()
      init(
        readableMapOf(
          "merchantDisplayName" to "Example, Inc.",
          "paymentIntentClientSecret" to "pi_bad",
          "controllerId" to "controller-b",
          "confirmSurfaceId" to "surface-b",
        ),
        readableMapOf("publishableKey" to "pk_test_b"),
        malformed,
      )
      val malformedResult = malformed.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", malformedResult.getMap("error")?.getString("code"))
      assertEquals(
        "`secret` format does not match expected client secret formatting.",
        malformedResult.getMap("error")?.getString("message"),
      )
      assertLiveSheetUnchanged(manager, sheet)

      val wellFormed = FakePromise()
      init(
        readableMapOf(
          "merchantDisplayName" to "Example, Inc.",
          "paymentIntentClientSecret" to "pi_b_secret_b",
          "controllerId" to "controller-a",
          "confirmSurfaceId" to "surface-a",
        ),
        readableMapOf("publishableKey" to "pk_test_a"),
        wellFormed,
      )
      val wellFormedResult = wellFormed.resolveCalls.awaitItem().value as ReadableMap
      assertNull(wellFormedResult.getMap("error"))
      assertSame(sheet, ReflectionHelpers.getField<PaymentSheet>(manager, "paymentSheet"))
      assertEquals("pi_b_secret_b", ReflectionHelpers.getField<String>(manager, "paymentIntentClientSecret"))
      assertEquals("controller-a", manager.controllerId)
      assertEquals("surface-a", manager.confirmSurfaceId)
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class)
  fun onDestroyFailsTheConfirmWaiterForThatSurface() = runTest {
    val context = SheetModuleContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    try {
      val live = FakePromise()
      module.initPaymentSheet(
        readableMapOf(
          "merchantDisplayName" to "Example, Inc.",
          "paymentIntentClientSecret" to "pi_a_secret_a",
          "controllerId" to "controller-a",
          "confirmSurfaceId" to "surface-owned",
        ),
        readableMapOf("publishableKey" to "pk_test_a"),
        live,
      )
      shadowOf(Looper.getMainLooper()).idle()
      assertNull((live.resolveCalls.awaitItem().value as ReadableMap).getMap("error"))
      val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
      val owned = module.beginIntentWaiter("owned-request", checkNotNull(manager.confirmSurfaceId))
      val other = module.beginIntentWaiter("other-request", "surface-other")

      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()

      assertTrue(owned.isCompleted)
      val failed = owned.getCompleted()
      assertEquals("Failed", failed.getMap("error")?.getString("code"))
      assertEquals(
        PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
        failed.getMap("error")?.getString("message"),
      )
      assertFalse(other.isCompleted)
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aFailedCustomFlowConfigureLeavesThePreviousFlowController() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val built = mutableListOf<PaymentSheet.FlowController>()
    val held = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    var holdConfigure = false
    try {
      mockConstruction(
        PaymentSheet.FlowController.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        val controller = mock(PaymentSheet.FlowController::class.java)
        built.add(controller)
        doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
        doAnswer { invocation ->
          val callback = invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2)
          if (holdConfigure) {
            held.add(callback)
          } else {
            callback.onConfigured(true, null)
          }
          null
        }.`when`(controller).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
      }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val previous = built.single()
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")

        holdConfigure = true
        val failed = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-b", "surface-b", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          failed,
        )
        shadowOf(Looper.getMainLooper()).idle()
        val replacement = built.last()
        assertNotSame(previous, replacement)
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")
        manager.confirmPayment(FakePromise(), "controller-a")
        verify(previous).confirm()
        verify(replacement, never()).confirm()

        held.single().onConfigured(false, IllegalStateException("configure failed"))
        val failedResult = failed.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", failedResult.getMap("error")?.getString("code"))
        assertEquals("configure failed", failedResult.getMap("error")?.getString("message"))
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")
        verify(replacement, never()).confirm()
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun anOlderCustomFlowFailureDoesNotReplaceANewerFlowController() = runTest {
    val context = SheetModuleContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    val built = mutableListOf<PaymentSheet.FlowController>()
    val held = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    var holdConfigure = false
    try {
      mockConstruction(
        PaymentSheet.FlowController.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        val controller = mock(PaymentSheet.FlowController::class.java)
        built.add(controller)
        doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
        doAnswer { invocation ->
          val callback = invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2)
          if (holdConfigure) {
            held.add(callback)
          } else {
            callback.onConfigured(true, null)
          }
          null
        }.`when`(controller).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
      }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val previous = built.single()

        holdConfigure = true
        val failed = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-b", "surface-b", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          failed,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")

        holdConfigure = false
        module.initPaymentSheet(
          customFlowArguments("controller-c", "surface-c", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_c", "stripeAccountId" to "acct_c"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val newer = built.last()
        assertNotSame(previous, newer)
        assertInstalledFlowController(manager, newer, "controller-c", "surface-c", "pk_test_c")

        val failedResult = failed.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", failedResult.getMap("error")?.getString("code"))
        assertEquals(
          PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
          failedResult.getMap("error")?.getString("message"),
        )
        held.single().onConfigured(false, IllegalStateException("configure failed"))
        failed.resolveCalls.expectNoEvents()
        assertInstalledFlowController(manager, newer, "controller-c", "surface-c", "pk_test_c")
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aSlowerCustomFlowConfigureDoesNotReplaceANewerController() = runTest {
    val context = SheetModuleContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    val built = mutableListOf<PaymentSheet.FlowController>()
    val slot = ActivityConfigureSlot()
    var holdConfigure = false
    try {
      mockFlowControllersSharingActivitySlot(built, slot) { holdConfigure }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val previous = built.single()

        holdConfigure = true
        val slower = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-slow", "surface-slow", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_slow"),
          slower,
        )
        val newerPromise = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-new", "surface-new", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_new", "stripeAccountId" to "acct_new"),
          newerPromise,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(3, built.size)
        assertEquals(1, slot.dropped)
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")
        val slowerResult = slower.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", slowerResult.getMap("error")?.getString("code"))
        assertEquals(
          PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
          slowerResult.getMap("error")?.getString("message"),
        )
        newerPromise.resolveCalls.expectNoEvents()
        manager.confirmPayment(FakePromise(), "controller-a")
        verify(previous).confirm()

        val newer = built[built.size - 1]
        checkNotNull(slot.callback).onConfigured(true, null)
        val newerResult = newerPromise.resolveCalls.awaitItem().value as ReadableMap
        assertNull(newerResult.getMap("error"))
        assertInstalledFlowController(manager, newer, "controller-new", "surface-new", "pk_test_new")
        assertNull(manager.rejectionForController("controller-new"))
        assertNull(manager.rejectionForRetiredController("controller-new"))
        manager.confirmPayment(FakePromise(), "controller-new")
        verify(newer).confirm()
        verify(built[1], never()).confirm()
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aRecreatedActivitySupersedesTheHeldConfigureBeforeCancellation() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val built = mutableListOf<PaymentSheet.FlowController>()
    val slot = ActivityConfigureSlot()
    val first = RecordingPromise()
    try {
      mockFlowControllersSharingActivitySlot(built, slot) { true }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          first,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, built.size)
        assertEquals(0, slot.dropped)
        assertEquals(0, slot.delivered)
        assertNull(first.settled)
        val original = host.get()
        val store = original.viewModelStore

        host.recreate()
        val recreated = host.get()
        assertNotSame(original, recreated)
        assertSame(store, recreated.viewModelStore)
        context.onHostResume(recreated)
        slot.onDrop = {
          val settled = checkNotNull(first.settled)
          assertEquals("Failed", settled.getMap("error")?.getString("code"))
          assertEquals(
            "This Payment Sheet is no longer active.",
            settled.getMap("error")?.getString("message"),
          )
          assertEquals(0, slot.delivered)
        }

        val second = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-b", "surface-b", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b"),
          second,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, built.size)
        assertEquals(1, slot.dropped)
        assertEquals(0, slot.delivered)
        val settled = first.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", settled.getMap("error")?.getString("code"))
        assertEquals(
          "This Payment Sheet is no longer active.",
          settled.getMap("error")?.getString("message"),
        )
        second.resolveCalls.expectNoEvents()
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aFailedFlowControllerUpdateLeavesThePublishedController() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val built = mutableListOf<PaymentSheet.FlowController>()
    val held = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    var holdConfigure = false
    try {
      mockConstruction(
        PaymentSheet.FlowController.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        val controller = mock(PaymentSheet.FlowController::class.java)
        built.add(controller)
        doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
        doAnswer { invocation ->
          val callback = invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2)
          if (holdConfigure) {
            held.add(callback)
          } else {
            callback.onConfigured(true, null)
          }
          null
        }.`when`(controller).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
      }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val published = built.single()
        val publishedIntent =
          ReflectionHelpers.getField<PaymentSheet.IntentConfiguration?>(manager, "intentConfiguration")
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")

        holdConfigure = true
        val failed = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          failed,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, built.size)
        assertSame(published, built.single())
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")
        assertSame(
          publishedIntent,
          ReflectionHelpers.getField<PaymentSheet.IntentConfiguration?>(manager, "intentConfiguration"),
        )
        manager.confirmPayment(FakePromise(), "controller-a")
        verify(published).confirm()

        held.single().onConfigured(false, IllegalStateException("update failed"))
        val failedResult = failed.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", failedResult.getMap("error")?.getString("code"))
        assertEquals("update failed", failedResult.getMap("error")?.getString("message"))
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")
        assertSame(
          publishedIntent,
          ReflectionHelpers.getField<PaymentSheet.IntentConfiguration?>(manager, "intentConfiguration"),
        )
        val intents = ArgumentCaptor.forClass(PaymentSheet.IntentConfiguration::class.java)
        FlowControllerVerifiers.verifyConfigure(published, 3, intents)
        assertSame(publishedIntent, intents.allValues[0])
        assertNotSame(publishedIntent, intents.allValues[1])
        assertSame(publishedIntent, intents.allValues[2])
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aFailedNewerReservationDoesNotLetAnOlderCreateCommit() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val built = mutableListOf<PaymentSheet.FlowController>()
    val slot = ActivityConfigureSlot()
    try {
      mockFlowControllersSharingActivitySlot(built, slot) { true }.use {
        val older = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-old", "surface-old", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_old"),
          older,
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        assertEquals(1L, ReflectionHelpers.getField<Long>(manager, "reservedConfigureGeneration"))
        assertEquals(0L, ReflectionHelpers.getField<Long>(manager, "committedConfigureGeneration"))
        older.resolveCalls.expectNoEvents()

        val failed = FakePromise()
        module.initPaymentSheet(
          readableMapOf(
            "merchantDisplayName" to "Example, Inc.",
            "customFlow" to true,
            "controllerId" to "controller-failed",
            "confirmSurfaceId" to "surface-failed",
          ),
          readableMapOf("publishableKey" to "pk_test_failed"),
          failed,
        )
        shadowOf(Looper.getMainLooper()).idle()
        val failedResult = failed.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", failedResult.getMap("error")?.getString("code"))
        assertEquals(2L, ReflectionHelpers.getField<Long>(manager, "reservedConfigureGeneration"))
        assertEquals(0L, ReflectionHelpers.getField<Long>(manager, "committedConfigureGeneration"))
        assertNull(manager.controllerId)
        older.resolveCalls.expectNoEvents()

        val newer = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-new", "surface-new", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_new"),
          newer,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, built.size)
        assertEquals(1, slot.dropped)
        assertEquals(3L, ReflectionHelpers.getField<Long>(manager, "reservedConfigureGeneration"))
        val olderResult = older.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", olderResult.getMap("error")?.getString("code"))
        assertEquals(
          PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
          olderResult.getMap("error")?.getString("message"),
        )
        newer.resolveCalls.expectNoEvents()
        assertEquals(0L, ReflectionHelpers.getField<Long>(manager, "committedConfigureGeneration"))
        assertNull(manager.controllerId)
        assertNull(manager.confirmSurfaceId)
        verify(built[0], never()).confirm()

        checkNotNull(slot.callback).onConfigured(true, null)
        val newerResult = newer.resolveCalls.awaitItem().value as ReadableMap
        assertNull(newerResult.getMap("error"))
        assertInstalledFlowController(manager, built[1], "controller-new", "surface-new", "pk_test_new")
        assertEquals(3L, ReflectionHelpers.getField<Long>(manager, "committedConfigureGeneration"))
        assertEquals(3L, ReflectionHelpers.getField<Long>(manager, "reservedConfigureGeneration"))
        manager.confirmPayment(FakePromise(), "controller-new")
        verify(built[1]).confirm()
        verify(built[0], never()).confirm()
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun intentAndConfirmationTokenCallbacksStampTheSurfaceCapturedWhenBuilt() = runTest {
    val context = SheetModuleContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    val intentCallbacks = mutableListOf<CreateIntentCallback>()
    val tokenCallbacks = mutableListOf<CreateIntentWithConfirmationTokenCallback>()
    try {
      mockConstruction(
        PaymentSheet.FlowController.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        val controller = mock(PaymentSheet.FlowController::class.java)
        doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
        doAnswer { invocation ->
          intentCallbacks.add(invocation.getArgument(0))
          builder
        }.`when`(builder).createIntentCallback(any(CreateIntentCallback::class.java))
        doAnswer { invocation ->
          tokenCallbacks.add(invocation.getArgument(0))
          builder
        }.`when`(builder).createIntentCallback(any(CreateIntentWithConfirmationTokenCallback::class.java))
        doAnswer { invocation ->
          invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2).onConfigured(true, null)
          null
        }.`when`(controller).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
      }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-intent", "surface-intent", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_intent"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        module.initPaymentSheet(
          customFlowArguments("controller-token", "surface-token", "confirmationTokenConfirmHandler"),
          readableMapOf("publishableKey" to "pk_test_token"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
      }

      val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
      assertEquals("surface-token", manager.confirmSurfaceId)
      assertEquals(1, intentCallbacks.size)
      assertEquals(1, tokenCallbacks.size)
      manager.confirmSurfaceId = "surface-latest"

      val intentJob =
        launch(start = CoroutineStart.UNDISPATCHED) {
          intentCallbacks.single().onCreateIntent(mock(PaymentMethod::class.java), false)
        }
      val intentWaiter = intentWaiters(module).single()
      assertEquals("surface-intent", intentWaiter.surfaceId)
      module.intentCreationCallback(
        readableMapOf(
          "confirmRequestId" to intentWaiter.requestId,
          "clientSecret" to "pi_callback_secret_value",
        ),
        FakePromise(),
      )
      intentJob.join()

      val tokenJob =
        launch(start = CoroutineStart.UNDISPATCHED) {
          tokenCallbacks.single().onCreateIntent(mock(ConfirmationToken::class.java))
        }
      val tokenWaiter = tokenWaiters(module).single()
      assertEquals("surface-token", tokenWaiter.surfaceId)
      module.confirmationTokenCreationCallback(
        readableMapOf(
          "confirmRequestId" to tokenWaiter.requestId,
          "clientSecret" to "pi_token_secret_value",
        ),
        FakePromise(),
      )
      tokenJob.join()
      assertEquals("surface-latest", manager.confirmSurfaceId)
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aSecondCreateWithoutAControllerIdBuildsANewFlowController() = runTest {
    val context = SheetModuleContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    val built = mutableListOf<PaymentSheet.FlowController>()
    val intentCallbacks = mutableListOf<CreateIntentCallback>()
    try {
      mockConstruction(
        PaymentSheet.FlowController.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        val controller = mock(PaymentSheet.FlowController::class.java)
        built.add(controller)
        doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
        doAnswer { invocation ->
          intentCallbacks.add(invocation.getArgument(0))
          builder
        }.`when`(builder).createIntentCallback(any(CreateIntentCallback::class.java))
        doAnswer { invocation ->
          invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2).onConfigured(true, null)
          null
        }.`when`(controller).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
      }.use {
        module.initPaymentSheet(
          customFlowArgumentsWithoutController("surface-a"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        module.initPaymentSheet(
          customFlowArgumentsWithoutController("surface-b"),
          readableMapOf("publishableKey" to "pk_test_b"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
      }

      val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
      assertEquals(2, built.size)
      assertNotSame(built[0], built[1])
      assertSame(built[1], ReflectionHelpers.getField<PaymentSheet.FlowController?>(manager, "flowController"))
      assertEquals("surface-b", manager.confirmSurfaceId)
      assertEquals(2, intentCallbacks.size)

      val newJob =
        launch(start = CoroutineStart.UNDISPATCHED) {
          intentCallbacks[1].onCreateIntent(mock(PaymentMethod::class.java), false)
        }
      val oldJob =
        launch(start = CoroutineStart.UNDISPATCHED) {
          intentCallbacks[0].onCreateIntent(mock(PaymentMethod::class.java), false)
        }
      val waiters = intentWaiters(module)
      assertEquals(listOf("surface-b", "surface-a"), waiters.map { it.surfaceId })
      val newWaiter = waiters.first { it.surfaceId == "surface-b" }

      module.failConfirmWaiters("surface-a", PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED)
      assertFalse(newWaiter.deferred.isCompleted)
      oldJob.join()

      module.intentCreationCallback(
        readableMapOf(
          "confirmRequestId" to newWaiter.requestId,
          "clientSecret" to "pi_new_secret_value",
        ),
        FakePromise(),
      )
      newJob.join()
      assertEquals("surface-b", manager.confirmSurfaceId)
      verify(built[0], never()).confirm()
      manager.confirmPayment(FakePromise(), null)
      verify(built[1]).confirm()
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun anOverlappingUpdateOfTheLiveFlowControllerCompletesTheOlderPromise() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val built = mutableListOf<PaymentSheet.FlowController>()
    val held = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    var holdConfigure = false
    try {
      mockConstruction(
        PaymentSheet.FlowController.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        val controller = mock(PaymentSheet.FlowController::class.java)
        built.add(controller)
        doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
        doAnswer { invocation ->
          val callback = invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2)
          if (holdConfigure) {
            held.add(callback)
          } else {
            callback.onConfigured(true, null)
          }
          null
        }.`when`(controller).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
      }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val published = built.single()
        val publishedIntent =
          ReflectionHelpers.getField<PaymentSheet.IntentConfiguration?>(manager, "intentConfiguration")
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")

        holdConfigure = true
        val older = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          older,
        )
        val newer = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_c", "stripeAccountId" to "acct_c"),
          newer,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, built.size)
        assertEquals(2, held.size)
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")

        val olderResult = older.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", olderResult.getMap("error")?.getString("code"))
        assertEquals(
          PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
          olderResult.getMap("error")?.getString("message"),
        )

        held[1].onConfigured(false, IllegalStateException("update failed"))
        val newerResult = newer.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", newerResult.getMap("error")?.getString("code"))
        assertEquals("update failed", newerResult.getMap("error")?.getString("message"))
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")
        assertSame(
          publishedIntent,
          ReflectionHelpers.getField<PaymentSheet.IntentConfiguration?>(manager, "intentConfiguration"),
        )
        val intents = ArgumentCaptor.forClass(PaymentSheet.IntentConfiguration::class.java)
        FlowControllerVerifiers.verifyConfigure(published, 4, intents)
        assertSame(publishedIntent, intents.allValues[0])
        assertNotSame(publishedIntent, intents.allValues[1])
        assertNotSame(publishedIntent, intents.allValues[2])
        assertSame(publishedIntent, intents.allValues[3])
        manager.confirmPayment(FakePromise(), "controller-a")
        verify(published).confirm()
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aSuccessfulNewerCreateSettlesAnInFlightUpdateAndPublishesTheNewController() = runTest {
    val context = SheetModuleContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    val built = mutableListOf<PaymentSheet.FlowController>()
    val slot = ActivityConfigureSlot()
    var holdConfigure = false
    try {
      mockFlowControllersSharingActivitySlot(built, slot) { holdConfigure }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val published = built.single()
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")

        holdConfigure = true
        val update = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          update,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, built.size)
        assertSame(published, built.single())
        update.resolveCalls.expectNoEvents()

        val created = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-b", "surface-b", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_c", "stripeAccountId" to "acct_c"),
          created,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, built.size)
        assertEquals(1, slot.dropped)
        val updateResult = update.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", updateResult.getMap("error")?.getString("code"))
        assertEquals(
          PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
          updateResult.getMap("error")?.getString("message"),
        )
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")
        created.resolveCalls.expectNoEvents()

        checkNotNull(slot.callback).onConfigured(true, null)
        shadowOf(Looper.getMainLooper()).idle()
        val createdResult = created.resolveCalls.awaitItem().value as ReadableMap
        assertFalse(createdResult.hasKey("error"))
        assertInstalledFlowController(manager, built[1], "controller-b", "surface-b", "pk_test_c")
        assertEquals(1, slot.dropped)
        assertEquals(3L, ReflectionHelpers.getField<Long>(manager, "committedConfigureGeneration"))
        assertEquals(3L, ReflectionHelpers.getField<Long>(manager, "reservedConfigureGeneration"))
        manager.confirmPayment(FakePromise(), "controller-b")
        verify(built[1]).confirm()
        verify(published, never()).confirm()
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aFailedNewerCreateSettlesAnInFlightUpdateOnTheLiveController() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val built = mutableListOf<PaymentSheet.FlowController>()
    val slot = ActivityConfigureSlot()
    var holdConfigure = false
    try {
      mockFlowControllersSharingActivitySlot(built, slot) { holdConfigure }.use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val published = built.single()
        val publishedIntent =
          ReflectionHelpers.getField<PaymentSheet.IntentConfiguration?>(manager, "intentConfiguration")
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")

        holdConfigure = true
        val update = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          update,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, built.size)
        assertSame(published, built.single())
        update.resolveCalls.expectNoEvents()
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")

        val failedCreate = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-b", "surface-b", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_c", "stripeAccountId" to "acct_c"),
          failedCreate,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, built.size)
        assertEquals(1, slot.dropped)
        val updateResult = update.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", updateResult.getMap("error")?.getString("code"))
        assertEquals(
          PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
          updateResult.getMap("error")?.getString("message"),
        )
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")
        failedCreate.resolveCalls.expectNoEvents()
        assertEquals(1L, ReflectionHelpers.getField<Long>(manager, "committedConfigureGeneration"))
        assertEquals(3L, ReflectionHelpers.getField<Long>(manager, "reservedConfigureGeneration"))

        checkNotNull(slot.callback).onConfigured(false, IllegalStateException("configure failed"))
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, slot.dropped)
        val failedResult = failedCreate.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", failedResult.getMap("error")?.getString("code"))
        assertEquals("configure failed", failedResult.getMap("error")?.getString("message"))
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")
        assertSame(
          publishedIntent,
          ReflectionHelpers.getField<PaymentSheet.IntentConfiguration?>(manager, "intentConfiguration"),
        )
        assertEquals(1L, ReflectionHelpers.getField<Long>(manager, "committedConfigureGeneration"))
        assertEquals(3L, ReflectionHelpers.getField<Long>(manager, "reservedConfigureGeneration"))
        val intents = ArgumentCaptor.forClass(PaymentSheet.IntentConfiguration::class.java)
        FlowControllerVerifiers.verifyConfigure(published, 3, intents)
        assertSame(publishedIntent, intents.allValues[0])
        assertNotSame(publishedIntent, intents.allValues[1])
        assertSame(publishedIntent, intents.allValues[2])
        FlowControllerVerifiers.verifyConfigure(built[1], 1)
        manager.confirmPayment(FakePromise(), "controller-a")
        verify(published).confirm()

        val attempts = ReflectionHelpers.getField<List<*>>(manager, "flowConfigureAttempts")
        assertEquals(1, attempts.size)
        val restoreAttempt = checkNotNull(attempts.single())
        val restoreGeneration = ReflectionHelpers.getField<Long>(restoreAttempt, "generation")
        assertTrue(restoreGeneration < 0L)
        assertSame(
          published,
          ReflectionHelpers.getField<PaymentSheet.FlowController>(restoreAttempt, "controller"),
        )

        val later = FakePromise()
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_d", "stripeAccountId" to "acct_d"),
          later,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, built.size)
        assertEquals(3, slot.dropped)
        later.resolveCalls.expectNoEvents()
        val superseded =
          ReflectionHelpers.getField<Set<Long>>(manager, "supersededFlowConfigureGenerations")
        assertTrue(restoreGeneration in superseded)
        checkNotNull(slot.callback).onConfigured(false, IllegalStateException("later update failed"))
        val laterResult = later.resolveCalls.awaitItem().value as ReadableMap
        assertEquals("Failed", laterResult.getMap("error")?.getString("code"))
        assertEquals("later update failed", laterResult.getMap("error")?.getString("message"))
        assertInstalledFlowController(manager, published, "controller-a", "surface-a", "pk_test_a")
        assertSame(
          publishedIntent,
          ReflectionHelpers.getField<PaymentSheet.IntentConfiguration?>(manager, "intentConfiguration"),
        )
        assertEquals(1L, ReflectionHelpers.getField<Long>(manager, "committedConfigureGeneration"))
        assertEquals(4L, ReflectionHelpers.getField<Long>(manager, "reservedConfigureGeneration"))
        assertEquals(2, built.size)
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun presentAndConfirmStayOnTheCommittedFlowWhilePaymentOptionConfigureIsInFlight() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val built = mutableListOf<PaymentSheet.FlowController>()
    val held = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val gate = GateDrawable()
    val configuring = RecordingPromise()
    try {
      mockCustomFlowControllers(built, held, paymentOption(gate)).use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val previous = built.single()
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")

        module.initPaymentSheet(
          customFlowArguments("controller-b", "surface-b", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          configuring,
        )
        shadowOf(Looper.getMainLooper()).idle()
        val replacement = built.last()
        assertNotSame(previous, replacement)
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")

        held.single().onConfigured(true, null)
        val deadline = System.nanoTime() + 2_000_000_000L
        while (gate.callback == null && System.nanoTime() < deadline) {
          Thread.yield()
        }
        assertNotNull(gate.callback)
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")

        val presentPromise = FakePromise()
        module.presentPaymentSheet(
          readableMapOf("controllerId" to "controller-a", "confirmSurfaceId" to "surface-a"),
          presentPromise,
        )
        val confirmPromise = FakePromise()
        module.confirmPaymentSheetPayment(
          readableMapOf("confirmSurfaceId" to "surface-a"),
          confirmPromise,
        )
        assertSuperseded(presentPromise)
        assertSuperseded(confirmPromise)
        verify(previous, never()).presentPaymentOptions()
        verify(previous, never()).confirm()
        verify(replacement, never()).presentPaymentOptions()
        verify(replacement, never()).confirm()

        gate.open()
        idleMainUntil { manager.controllerId == "controller-b" }
        assertInstalledFlowController(manager, replacement, "controller-b", "surface-b", "pk_test_b")
        assertNull((configuring.resolveCalls.awaitItem().value as ReadableMap).getMap("error"))
        assertSuperseded(manager.rejectionForController("controller-a"))
        val rejectedPresent = FakePromise()
        module.presentPaymentSheet(
          readableMapOf("controllerId" to "controller-a", "confirmSurfaceId" to "surface-a"),
          rejectedPresent,
        )
        assertSuperseded(rejectedPresent)
        verify(previous, never()).presentPaymentOptions()
        verify(replacement, never()).presentPaymentOptions()
        verify(previous, never()).confirm()
        verify(replacement, never()).confirm()
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun aThrowingPaymentOptionImageRestoresTheCommittedFlowController() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val built = mutableListOf<PaymentSheet.FlowController>()
    val held = mutableListOf<PaymentSheet.FlowController.ConfigCallback>()
    val failed = RecordingPromise()
    try {
      mockCustomFlowControllers(built, held, paymentOption(ThrowingDrawable())).use {
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          FakePromise(),
        )
        shadowOf(Looper.getMainLooper()).idle()
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        val previous = built.single()
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")

        module.initPaymentSheet(
          customFlowArguments("controller-b", "surface-b", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_b", "stripeAccountId" to "acct_b"),
          failed,
        )
        shadowOf(Looper.getMainLooper()).idle()
        val replacement = built.last()
        held.single().onConfigured(true, null)
        idleMainUntil { failed.settled != null }
        val failedResult = checkNotNull(failed.settled)
        assertEquals("Failed", failedResult.getMap("error")?.getString("code"))
        assertEquals(
          "Failed to process payment option image: image failed",
          failedResult.getMap("error")?.getString("message"),
        )
        assertInstalledFlowController(manager, previous, "controller-a", "surface-a", "pk_test_a")
        verify(previous, times(2)).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
        assertNull(manager.rejectionForController("controller-a"))

        val presentPromise = FakePromise()
        module.presentPaymentSheet(
          readableMapOf("controllerId" to "controller-a", "confirmSurfaceId" to "surface-a"),
          presentPromise,
        )
        verify(previous).presentPaymentOptions()
        verify(replacement, never()).presentPaymentOptions()
        verify(replacement, never()).confirm()
        presentPromise.resolveCalls.expectNoEvents()
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun presentReturnsTheSelectedOptionWithAnEmptyImageWhenItsIconThrows() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context)
    val optionCallbacks = mutableListOf<PaymentOptionResultCallback>()
    try {
      mockConstruction(
        PaymentSheet.FlowController.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, construction ->
        optionCallbacks.add(construction.arguments().filterIsInstance<PaymentOptionResultCallback>().single())
        val controller = mock(PaymentSheet.FlowController::class.java)
        doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
        doAnswer { invocation ->
          invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2).onConfigured(true, null)
          null
        }.`when`(controller).configureWithIntentConfiguration(
          any(PaymentSheet.IntentConfiguration::class.java),
          any(PaymentSheet.Configuration::class.java),
          any(PaymentSheet.FlowController.ConfigCallback::class.java),
        )
      }.use {
        val initPromise = RecordingPromise()
        module.initPaymentSheet(
          customFlowArguments("controller-a", "surface-a", "confirmHandler"),
          readableMapOf("publishableKey" to "pk_test_a"),
          initPromise,
        )
        idleMainUntil { initPromise.settled != null }
        assertNull(checkNotNull(initPromise.settled).getMap("error"))

        for (didCancel in listOf(false, true)) {
          val presentPromise = RecordingPromise()
          module.presentPaymentSheet(
            readableMapOf("controllerId" to "controller-a", "confirmSurfaceId" to "surface-a"),
            presentPromise,
          )
          val option = paymentOption(ThrowingDrawable())
          val optionResult = mock(PaymentOptionResult::class.java)
          `when`(optionResult.paymentOption).thenReturn(option)
          `when`(optionResult.didCancel).thenReturn(didCancel)
          optionCallbacks.single().onPaymentOptionResult(optionResult)
          idleMainUntil { presentPromise.settled != null }

          val result = checkNotNull(presentPromise.settled) { "didCancel=$didCancel" }
          assertNull("didCancel=$didCancel", result.getMap("error"))
          assertEquals("Card", result.getMap("paymentOption")?.getString("label"))
          assertEquals("", result.getMap("paymentOption")?.getString("image"))
          assertEquals(didCancel, result.getBoolean("didCancel"))
        }
      }
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  @OptIn(ApiConfigurationPreview::class, ReactNativeSdkInternal::class)
  @Suppress("LongMethod")
  fun customPaymentMethodCallbackKeepsTheSurfaceCapturedWhenItWasBuilt() = runTest {
    val context = EmittingSheetContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedConfiguration = savedPaymentConfiguration(context)
    installProcessClient(context)
    PaymentConfiguration.init(context, "pk_test_installed")
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    val callbacks = mutableListOf<ConfirmCustomPaymentMethodCallback>()
    try {
      mockConstruction(
        PaymentSheet.Builder::class.java,
        withSettings().defaultAnswer(RETURNS_SELF),
      ) { builder, _ ->
        doAnswer { invocation ->
          callbacks.add(invocation.getArgument(0))
          invocation.mock
        }.`when`(builder).confirmCustomPaymentMethodCallback(
          any(ConfirmCustomPaymentMethodCallback::class.java),
        )
        doReturn(mock(PaymentSheet::class.java)).`when`(builder).build(
          any(ComponentActivity::class.java),
          any(UnregisterSignal::class.java),
        )
      }.use {
        val first = FakePromise()
        module.initPaymentSheet(
          readableMapOf(
            "merchantDisplayName" to "Example, Inc.",
            "paymentIntentClientSecret" to "pi_a_secret_a",
            "controllerId" to "controller-a",
            "confirmSurfaceId" to "surface-a",
          ),
          readableMapOf("publishableKey" to "pk_test_a"),
          first,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertNull((first.resolveCalls.awaitItem().value as ReadableMap).getMap("error"))
        val manager = ReflectionHelpers.getField<PaymentSheetManager>(module, "paymentSheetManager")
        assertEquals("surface-a", manager.confirmSurfaceId)

        val second = FakePromise()
        module.initPaymentSheet(
          readableMapOf(
            "merchantDisplayName" to "Example, Inc.",
            "paymentIntentClientSecret" to "pi_b_secret_b",
            "controllerId" to "controller-b",
            "confirmSurfaceId" to "surface-b",
          ),
          readableMapOf("publishableKey" to "pk_test_b"),
          second,
        )
        shadowOf(Looper.getMainLooper()).idle()
        assertNull((second.resolveCalls.awaitItem().value as ReadableMap).getMap("error"))
        assertEquals("surface-b", manager.confirmSurfaceId)
        assertEquals("controller-b", manager.controllerId)
        ReflectionHelpers.setField(manager, "customPaymentMethodInitDelayMs", 0L)
        callbacks.first().onConfirmCustomPaymentMethod(
          PaymentSheet.CustomPaymentMethod("cpmt_surface_a", null as String?, false),
          PaymentMethod.BillingDetails(),
        )
        idleMainUntil { context.events.isNotEmpty() }
      }

      val event = context.events.single()
      assertEquals("onCustomPaymentMethodConfirmHandlerCallback", event.first)
      assertEquals("surface-a", event.second.getString("confirmSurfaceId"))
      val queue =
        ReflectionHelpers.getField<ArrayDeque<StripePaymentsModule.CustomPaymentWaiter>>(
          module,
          "customPaymentResultQueue",
        )
      assertEquals("surface-a", queue.single().surfaceId)
      assertFalse(queue.single().deferred.isCompleted)
      val otherSurface = FakePromise()
      module.customPaymentMethodResultCallback(
        readableMapOf("status" to "completed", "confirmSurfaceId" to "surface-b"),
        otherSurface,
      )
      assertFalse(queue.single().deferred.isCompleted)
      val otherResult = otherSurface.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", otherResult.getMap("error")?.getString("code"))
    } finally {
      module.invalidate()
      context.onHostPause()
      host.pause().stop().destroy()
      restoreProcessClient(context, savedStripe, savedKey, savedAccount)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  private fun installProcessClient(context: ReactApplicationContext) {
    val installed = StripeClientHolder.stripe
    if (installed != null) {
      StripeClientHolder.install(context, installed, "pk_test_installed", null)
      return
    }
    val created = mock(Stripe::class.java)
    StripeClientHolder.install(context, created, "pk_test_installed", null)
  }

  @Suppress("UNCHECKED_CAST")
  private inline fun <T> any(type: Class<T>): T {
    org.mockito.ArgumentMatchers.any(type)
    return null as T
  }

  @Suppress("UNCHECKED_CAST")
  private inline fun <T> any(): T {
    org.mockito.ArgumentMatchers.any<T>()
    return null as T
  }

  @Suppress("UNCHECKED_CAST")
  private inline fun <T> capture(captor: ArgumentCaptor<T>): T {
    captor.capture()
    return null as T
  }

  private fun restoreProcessClient(
    context: ReactApplicationContext,
    stripe: Stripe?,
    key: String?,
    account: String?,
  ) {
    if (stripe != null && key != null) {
      StripeClientHolder.install(context, stripe, key, account)
    } else {
      StripeClientHolder.clear()
    }
  }

  private fun mockCustomFlowControllers(
    built: MutableList<PaymentSheet.FlowController>,
    held: MutableList<PaymentSheet.FlowController.ConfigCallback>,
    replacementOption: PaymentOption?,
  ) =
    mockConstruction(
      PaymentSheet.FlowController.Builder::class.java,
      withSettings().defaultAnswer(RETURNS_SELF),
    ) { builder, _ ->
      val controller = mock(PaymentSheet.FlowController::class.java)
      built.add(controller)
      doReturn(controller).`when`(builder).build(any(FragmentActivity::class.java))
      if (replacementOption != null && built.size > 1) {
        doReturn(replacementOption).`when`(controller).getPaymentOption()
      }
      doAnswer { invocation ->
        val callback = invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2)
        if (controller === built.first()) {
          callback.onConfigured(true, null)
        } else {
          held.add(callback)
        }
        null
      }.`when`(controller).configureWithIntentConfiguration(
        any(PaymentSheet.IntentConfiguration::class.java),
        any(PaymentSheet.Configuration::class.java),
        any(PaymentSheet.FlowController.ConfigCallback::class.java),
      )
    }

  private fun paymentOption(drawable: Drawable): PaymentOption {
    val option = mock(PaymentOption::class.java)
    `when`(option.label).thenReturn("Card")
    `when`(option.icon()).thenReturn(drawable)
    return option
  }

  private fun idleMainUntil(condition: () -> Boolean) {
    val deadline = System.nanoTime() + 2_000_000_000L
    while (!condition() && System.nanoTime() < deadline) {
      shadowOf(Looper.getMainLooper()).idle()
      Thread.yield()
    }
  }

  private suspend fun assertSuperseded(promise: FakePromise) {
    assertSuperseded(promise.resolveCalls.awaitItem().value as ReadableMap)
  }

  private fun assertSuperseded(result: ReadableMap?) {
    assertEquals("Failed", result?.getMap("error")?.getString("code"))
    assertEquals(
      PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
      result?.getMap("error")?.getString("message"),
    )
  }

  private fun mockFlowControllersSharingActivitySlot(
    built: MutableList<PaymentSheet.FlowController>,
    slot: ActivityConfigureSlot,
    holdConfigure: () -> Boolean,
  ) =
    mockConstruction(
      PaymentSheet.FlowController.Builder::class.java,
      withSettings().defaultAnswer(RETURNS_SELF),
    ) { builder, _ ->
      val controller = mock(PaymentSheet.FlowController::class.java)
      built.add(controller)
      var activity: FragmentActivity? = null
      doAnswer { invocation ->
        activity = invocation.getArgument(0)
        controller
      }.`when`(builder).build(any(FragmentActivity::class.java))
      doAnswer { invocation ->
        val callback = invocation.getArgument<PaymentSheet.FlowController.ConfigCallback>(2)
        slot.replace(checkNotNull(activity), callback, holdConfigure())
        null
      }.`when`(controller).configureWithIntentConfiguration(
        any(PaymentSheet.IntentConfiguration::class.java),
        any(PaymentSheet.Configuration::class.java),
        any(PaymentSheet.FlowController.ConfigCallback::class.java),
      )
    }

  private fun assertInstalledFlowController(
    manager: PaymentSheetManager,
    controller: PaymentSheet.FlowController,
    controllerId: String,
    surfaceId: String,
    key: String,
  ) {
    assertSame(controller, ReflectionHelpers.getField<PaymentSheet.FlowController?>(manager, "flowController"))
    assertEquals(controllerId, manager.controllerId)
    assertEquals(surfaceId, manager.confirmSurfaceId)
    assertEquals(key, publishableKey(manager))
    assertEquals(true, ReflectionHelpers.getField<Boolean?>(manager, "lastConfigureWasCustomFlow"))
  }

  private fun assertLiveSheetUnchanged(manager: PaymentSheetManager, sheet: PaymentSheet) {
    assertSame(sheet, ReflectionHelpers.getField<PaymentSheet>(manager, "paymentSheet"))
    assertNull(ReflectionHelpers.getField<PaymentSheet.FlowController?>(manager, "flowController"))
    assertEquals("controller-a", manager.controllerId)
    assertEquals("surface-a", manager.confirmSurfaceId)
    assertEquals("pi_a_secret_a", ReflectionHelpers.getField<String>(manager, "paymentIntentClientSecret"))
    assertEquals("pk_test_a", publishableKey(manager))
    assertEquals(false, ReflectionHelpers.getField<Boolean?>(manager, "lastConfigureWasCustomFlow"))
    assertNull(manager.rejectionForController("controller-a"))
    assertNull(manager.rejectionForRetiredController("controller-a"))
  }

  @OptIn(ApiConfigurationPreview::class)
  private fun publishableKey(manager: PaymentSheetManager): String? {
    val configuration = ReflectionHelpers.getField<PaymentSheet.Configuration>(manager, "paymentSheetConfiguration")
    return ReflectionHelpers.getField<ApiConfiguration.State?>(configuration, "apiConfiguration")?.publishableKey
  }

  private fun customFlowArgumentsWithoutController(surfaceId: String): ReadableMap =
    readableMapOf(
      "merchantDisplayName" to "Example, Inc.",
      "customFlow" to true,
      "confirmSurfaceId" to surfaceId,
      "intentConfiguration" to
        readableMapOf(
          "confirmHandler" to true,
          "mode" to
            readableMapOf(
              "type" to "payment",
              "amount" to 1000,
              "currencyCode" to "usd",
            ),
        ),
    )

  private fun customFlowArguments(controllerId: String, surfaceId: String, handler: String): ReadableMap =
    readableMapOf(
      "merchantDisplayName" to "Example, Inc.",
      "customFlow" to true,
      "controllerId" to controllerId,
      "confirmSurfaceId" to surfaceId,
      "intentConfiguration" to
        readableMapOf(
          handler to true,
          "mode" to
            readableMapOf(
              "type" to "payment",
              "amount" to 1000,
              "currencyCode" to "usd",
            ),
        ),
    )

  private fun intentWaiters(module: StripePaymentsModule): ArrayDeque<StripePaymentsModule.ConfirmWaiter> =
    ReflectionHelpers.getField(module, "intentWaiters")

  private fun tokenWaiters(module: StripePaymentsModule): ArrayDeque<StripePaymentsModule.ConfirmWaiter> =
    ReflectionHelpers.getField(module, "confirmationTokenWaiters")

  private fun captureLifecycleEventListener(
    context: ReactApplicationContext,
  ): LifecycleEventListener {
    val captor = ArgumentCaptor.forClass(LifecycleEventListener::class.java)
    verify(context).addLifecycleEventListener(capture(captor))
    return captor.value
  }

  // ============================================
  // mapToCollectionMode Tests
  // ============================================

  @Test
  fun mapToCollectionMode_ValidValues() {
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Automatic,
      mapToCollectionMode("automatic"),
    )
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Never,
      mapToCollectionMode("never"),
    )
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Always,
      mapToCollectionMode("always"),
    )
  }

  @Test
  fun mapToCollectionMode_InvalidValue_DefaultsToAutomatic() {
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Automatic,
      mapToCollectionMode("invalid"),
    )
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Automatic,
      mapToCollectionMode(""),
    )
  }

  @Test
  fun mapToCollectionMode_NullValue_DefaultsToAutomatic() {
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Automatic,
      mapToCollectionMode(null),
    )
  }

  // ============================================
  // mapToPaymentMethodLayout Tests
  // ============================================

  @Test
  fun mapToPaymentMethodLayout_ValidValues() {
    assertEquals(
      PaymentSheet.PaymentMethodLayout.Horizontal,
      mapToPaymentMethodLayout("Horizontal"),
    )
    assertEquals(
      PaymentSheet.PaymentMethodLayout.Vertical,
      mapToPaymentMethodLayout("Vertical"),
    )
    assertEquals(
      PaymentSheet.PaymentMethodLayout.Automatic,
      mapToPaymentMethodLayout("Automatic"),
    )
  }

  @Test
  fun mapToPaymentMethodLayout_InvalidValue_DefaultsToAutomatic() {
    assertEquals(
      PaymentSheet.PaymentMethodLayout.Automatic,
      mapToPaymentMethodLayout("invalid"),
    )
    assertEquals(
      PaymentSheet.PaymentMethodLayout.Automatic,
      mapToPaymentMethodLayout(""),
    )
  }

  @Test
  fun mapToPaymentMethodLayout_NullValue_DefaultsToAutomatic() {
    assertEquals(
      PaymentSheet.PaymentMethodLayout.Automatic,
      mapToPaymentMethodLayout(null),
    )
  }

  // ============================================
  // mapToAddressCollectionMode Tests
  // ============================================

  @Test
  fun mapToAddressCollectionMode_ValidValues() {
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Automatic,
      mapToAddressCollectionMode("automatic"),
    )
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Never,
      mapToAddressCollectionMode("never"),
    )
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Full,
      mapToAddressCollectionMode("full"),
    )
  }

  @Test
  fun mapToAddressCollectionMode_InvalidValue_DefaultsToAutomatic() {
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Automatic,
      mapToAddressCollectionMode("invalid"),
    )
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Automatic,
      mapToAddressCollectionMode(""),
    )
  }

  @Test
  fun mapToAddressCollectionMode_NullValue_DefaultsToAutomatic() {
    assertEquals(
      PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Automatic,
      mapToAddressCollectionMode(null),
    )
  }

  // ============================================
  // mapToCardBrandCategory Tests
  // ============================================

  @Test
  fun mapToCardBrandCategory_ValidValues() {
    assertEquals(
      PaymentSheet.CardBrandAcceptance.BrandCategory.Visa,
      mapToCardBrandCategory("visa"),
    )
    assertEquals(
      PaymentSheet.CardBrandAcceptance.BrandCategory.Mastercard,
      mapToCardBrandCategory("mastercard"),
    )
    assertEquals(
      PaymentSheet.CardBrandAcceptance.BrandCategory.Amex,
      mapToCardBrandCategory("amex"),
    )
    assertEquals(
      PaymentSheet.CardBrandAcceptance.BrandCategory.Discover,
      mapToCardBrandCategory("discover"),
    )
  }

  @Test
  fun mapToCardBrandCategory_InvalidValue_ReturnsNull() {
    assertEquals(null, mapToCardBrandCategory("invalid"))
    assertEquals(null, mapToCardBrandCategory(""))
    assertEquals(null, mapToCardBrandCategory("unknown"))
  }

  // ============================================
  // mapToCardBrandAcceptance Tests
  // ============================================

  @Test
  fun mapToCardBrandAcceptance_NullParams_ReturnsAll() {
    val result = mapToCardBrandAcceptance(null)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_NoCardBrandAcceptanceKey_ReturnsAll() {
    val params =
      readableMapOf(
        "someOtherKey" to "value",
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "all",
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterAllowed_WithBrands() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "allowed",
            "brands" to readableArrayOf("visa", "mastercard"),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterAllowed_EmptyBrands_ReturnsAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "allowed",
            "brands" to readableArrayOf(),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterAllowed_NullBrands_ReturnsAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "allowed",
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterAllowed_InvalidBrands_ReturnsAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "allowed",
            "brands" to readableArrayOf("invalid", "unknown"),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterAllowed_MixedValidInvalidBrands() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "allowed",
            "brands" to readableArrayOf("visa", "invalid", "amex"),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterDisallowed_WithBrands() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "disallowed",
            "brands" to readableArrayOf("amex", "discover"),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterDisallowed_EmptyBrands_ReturnsAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "disallowed",
            "brands" to readableArrayOf(),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterDisallowed_NullBrands_ReturnsAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "disallowed",
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterDisallowed_InvalidBrands_ReturnsAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "disallowed",
            "brands" to readableArrayOf("invalid", "unknown"),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_FilterDisallowed_MixedValidInvalidBrands() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "disallowed",
            "brands" to readableArrayOf("mastercard", "invalid", "discover"),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_InvalidFilter_ReturnsAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "filter" to "invalid",
            "brands" to readableArrayOf("visa"),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  @Test
  fun mapToCardBrandAcceptance_NullFilter_ReturnsAll() {
    val params =
      readableMapOf(
        "cardBrandAcceptance" to
          readableMapOf(
            "brands" to readableArrayOf("visa"),
          ),
      )
    val result = mapToCardBrandAcceptance(params)
    assertNotNull(result)
  }

  // ============================================
  // mapToSetupFutureUse Tests
  // ============================================

  @Test
  fun mapToSetupFutureUse_ValidValues() {
    assertEquals(
      PaymentSheet.IntentConfiguration.SetupFutureUse.OffSession,
      mapToSetupFutureUse("OffSession"),
    )
    assertEquals(
      PaymentSheet.IntentConfiguration.SetupFutureUse.OnSession,
      mapToSetupFutureUse("OnSession"),
    )
    assertEquals(
      PaymentSheet.IntentConfiguration.SetupFutureUse.None,
      mapToSetupFutureUse("None"),
    )
  }

  @Test
  fun mapToSetupFutureUse_InvalidValue_ReturnsNull() {
    assertEquals(null, mapToSetupFutureUse("Unknown"))
    assertEquals(null, mapToSetupFutureUse("OneTime"))
    assertEquals(null, mapToSetupFutureUse("invalid"))
    assertEquals(null, mapToSetupFutureUse(""))
  }

  @Test
  fun mapToSetupFutureUse_NullValue_ReturnsNull() {
    assertEquals(null, mapToSetupFutureUse(null))
  }

  // ============================================
  // mapToCaptureMethod Tests
  // ============================================

  @Test
  fun mapToCaptureMethod_ValidValues() {
    assertEquals(
      PaymentSheet.IntentConfiguration.CaptureMethod.Automatic,
      mapToCaptureMethod("Automatic"),
    )
    assertEquals(
      PaymentSheet.IntentConfiguration.CaptureMethod.Manual,
      mapToCaptureMethod("Manual"),
    )
    assertEquals(
      PaymentSheet.IntentConfiguration.CaptureMethod.AutomaticAsync,
      mapToCaptureMethod("AutomaticAsync"),
    )
  }

  @Test
  fun mapToCaptureMethod_InvalidValue_DefaultsToAutomatic() {
    assertEquals(
      PaymentSheet.IntentConfiguration.CaptureMethod.Automatic,
      mapToCaptureMethod("invalid"),
    )
    assertEquals(
      PaymentSheet.IntentConfiguration.CaptureMethod.Automatic,
      mapToCaptureMethod(""),
    )
  }

  @Test
  fun mapToCaptureMethod_NullValue_DefaultsToAutomatic() {
    assertEquals(
      PaymentSheet.IntentConfiguration.CaptureMethod.Automatic,
      mapToCaptureMethod(null),
    )
  }

  // ============================================
  // mapToPaymentMethodOptions Tests
  // ============================================

  @Test
  fun mapToPaymentMethodOptions_NullOptions_ReturnsNull() {
    assertEquals(null, mapToPaymentMethodOptions(null))
  }

  @Test
  fun mapToPaymentMethodOptions_ValidOptions() {
    val options =
      readableMapOf(
        "setupFutureUsageValues" to
          readableMapOf(
            "card" to "OffSession",
            "us_bank_account" to "OnSession",
          ),
      )

    val result = mapToPaymentMethodOptions(options)

    assertNotNull(result)
  }

  @Test
  fun mapToPaymentMethodOptions_EmptyMap_ReturnsNull() {
    val options =
      readableMapOf(
        "setupFutureUsageValues" to readableMapOf(),
      )

    val result = mapToPaymentMethodOptions(options)

    assertEquals(null, result)
  }

  @Test
  fun mapToPaymentMethodOptions_InvalidPaymentMethodCodes_ReturnsNull() {
    val options =
      readableMapOf(
        "setupFutureUsageValues" to
          readableMapOf(
            "invalid_code" to "OffSession",
            "another_invalid" to "OnSession",
          ),
      )

    val result = mapToPaymentMethodOptions(options)

    assertEquals(null, result)
  }

  @Test
  fun mapToPaymentMethodOptions_MixedValidInvalidCodes() {
    val options =
      readableMapOf(
        "setupFutureUsageValues" to
          readableMapOf(
            "card" to "OffSession",
            "invalid_code" to "OnSession",
            "us_bank_account" to "None",
          ),
      )

    val result = mapToPaymentMethodOptions(options)

    assertNotNull(result)
  }

  @Test
  fun mapToPaymentMethodOptions_InvalidSetupFutureUsageValue_SkipsThatEntry() {
    val options =
      readableMapOf(
        "setupFutureUsageValues" to
          readableMapOf(
            "card" to "InvalidValue",
            "us_bank_account" to "OnSession",
          ),
      )

    val result = mapToPaymentMethodOptions(options)

    assertNotNull(result)
  }

  // ============================================
  // handleFlowControllerConfigured Tests
  // ============================================

  @Test
  fun handleFlowControllerConfigured_Failure_ResolvesWithError() {
    val promise = mock(Promise::class.java)
    val errorMessage = "Configuration failed: invalid API key"

    handleFlowControllerConfigured(
      success = false,
      error = IllegalArgumentException(errorMessage),
      promise = promise,
      flowController = null,
    )

    val captor = ArgumentCaptor.forClass(WritableMap::class.java)
    verify(promise).resolve(capture(captor))
    val resolved = captor.value
    assertNotNull(resolved)
    val errorMap = resolved.getMap("error")
    assertNotNull(errorMap)
    assertEquals(errorMessage, errorMap!!.getString("message"))
    assertEquals("Failed", errorMap.getString("code"))
  }

  @Test
  fun handleFlowControllerConfigured_FailureWithNullError_UsesDefaultMessage() {
    val promise = mock(Promise::class.java)

    handleFlowControllerConfigured(
      success = false,
      error = null,
      promise = promise,
      flowController = null,
    )

    val captor = ArgumentCaptor.forClass(WritableMap::class.java)
    verify(promise).resolve(capture(captor))
    val resolved = captor.value
    assertNotNull(resolved)
    val errorMap = resolved.getMap("error")
    assertNotNull(errorMap)
    assertEquals("Failed to configure payment sheet", errorMap!!.getString("message"))
  }

  @Test
  fun handleFlowControllerConfigured_SuccessWithNoPaymentOption_ResolvesEmptyMap() {
    val promise = mock(Promise::class.java)

    handleFlowControllerConfigured(
      success = true,
      error = null,
      promise = promise,
      flowController = null,
    )

    val captor = ArgumentCaptor.forClass(WritableMap::class.java)
    verify(promise).resolve(capture(captor))
    val resolved = captor.value
    assertNotNull(resolved)
    assertTrue(!resolved.hasKey("error"))
  }
}

/** One configure callback per view-model store. Replacing the slot drops the previous callback. */
private class ActivityConfigureSlot {
  var callback: PaymentSheet.FlowController.ConfigCallback? = null
    private set

  var dropped = 0
    private set

  var delivered = 0
    private set

  var onDrop: (() -> Unit)? = null

  private var owner: Any? = null

  fun replace(
    hostActivity: FragmentActivity,
    next: PaymentSheet.FlowController.ConfigCallback,
    hold: Boolean,
  ) {
    val nextOwner = hostActivity.viewModelStore
    val currentOwner = owner
    check(currentOwner == null || currentOwner === nextOwner)
    owner = nextOwner
    if (callback != null) {
      dropped += 1
      onDrop?.invoke()
    }
    callback = next
    if (!hold) {
      callback = null
      delivered += 1
      next.onConfigured(true, null)
    }
  }
}

@Suppress("DEPRECATION")
private class RecordingPromise : Promise {
  private val delegate = FakePromise()
  var settled: ReadableMap? = null

  val resolveCalls get() = delegate.resolveCalls

  override fun resolve(value: Any?) {
    settled = value as? ReadableMap
    delegate.resolve(value)
  }

  override fun reject(code: String?, message: String?) = delegate.reject(code, message)

  override fun reject(code: String?, throwable: Throwable?) = delegate.reject(code, throwable)

  override fun reject(code: String?, message: String?, throwable: Throwable?) =
    delegate.reject(code, message, throwable)

  override fun reject(throwable: Throwable) = delegate.reject(throwable)

  override fun reject(throwable: Throwable, userInfo: WritableMap) = delegate.reject(throwable, userInfo)

  override fun reject(code: String?, userInfo: WritableMap) = delegate.reject(code, userInfo)

  override fun reject(code: String?, throwable: Throwable?, userInfo: WritableMap) =
    delegate.reject(code, throwable, userInfo)

  override fun reject(code: String?, message: String?, userInfo: WritableMap) =
    delegate.reject(code, message, userInfo)

  override fun reject(
    code: String?,
    message: String?,
    throwable: Throwable?,
    userInfo: WritableMap?,
  ) = delegate.reject(code, message, throwable, userInfo)

  @Deprecated("Use reject(code, message) instead.")
  override fun reject(message: String) = delegate.reject(message)
}

private class SheetModuleContext : BridgeReactContext(RuntimeEnvironment.getApplication()) {
  var module: NativeModule? = null

  @Suppress("UNCHECKED_CAST")
  override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? = module as T?
}

private class EmittingSheetContext(
  app: android.content.Context,
) : BridgeReactContext(app) {
  var module: StripePaymentsModule? = null
  val events = mutableListOf<Pair<String, ReadableMap>>()

  override fun hasActiveReactInstance(): Boolean = true

  override fun startActivity(intent: Intent) {
    throw IllegalStateException("custom payment activity is not part of this test")
  }

  override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? {
    if (nativeModuleInterface != StripePaymentsModule::class.java) {
      return null
    }
    return nativeModuleInterface.cast(module)
  }

  override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T {
    if (jsInterface == DeviceEventManagerModule.RCTDeviceEventEmitter::class.java) {
      return jsInterface.cast(emitter)
    }
    return jsInterface.cast(mock(jsInterface))
  }

  private val emitter =
    object : DeviceEventManagerModule.RCTDeviceEventEmitter {
      override fun emit(
        eventName: String,
        data: Any?,
      ) {
        val payload = data as? ReadableMap ?: return
        events.add(eventName to payload)
      }
    }
}

@Suppress("DEPRECATION")
private class GateDrawable : Drawable() {
  var open = false

  fun open() {
    open = true
    invalidateSelf()
  }

  override fun draw(canvas: Canvas) {
    canvas.drawColor(Color.RED)
  }

  override fun getIntrinsicWidth(): Int = if (open) 2 else 1

  override fun getIntrinsicHeight(): Int = if (open) 2 else 1

  override fun setAlpha(alpha: Int) = Unit

  override fun setColorFilter(colorFilter: ColorFilter?) = Unit

  override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}

@Suppress("DEPRECATION")
private class ThrowingDrawable : Drawable() {
  override fun draw(canvas: Canvas): Unit = throw IllegalStateException("image failed")

  override fun getIntrinsicWidth(): Int = 2

  override fun getIntrinsicHeight(): Int = 2

  override fun setAlpha(alpha: Int) = Unit

  override fun setColorFilter(colorFilter: ColorFilter?) = Unit

  override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
