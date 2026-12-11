@file:OptIn(PaymentMethodMessagingElementPreview::class)

package com.reactnativestripesdk

import androidx.appcompat.view.ContextThemeWrapper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.DynamicFromObject
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.EventDispatcher
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.PaymentMethodMessagingElementConfigurationException
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.PaymentConfiguration
import com.stripe.android.paymentmethodmessaging.element.PaymentMethodMessagingElement
import com.stripe.android.paymentmethodmessaging.element.PaymentMethodMessagingElementPreview
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentCaptor
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.atLeastOnce
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoInteractions
import org.mockito.Mockito.withSettings
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class PaymentMethodMessagingElementViewManagerTest {
  @Test
  fun setConfiguration_MissingCurrency_DoesNotSetLatestElementConfig() {
    val manager = PaymentMethodMessagingElementViewManager()
    val fixture = messagingElementFixture(viewTag = 301)
    try {
      val dispatcher = fixture.dispatcher
      val config =
        readableMapOf(
          "amount" to 1000,
        )
      manager.setConfiguration(fixture.view, DynamicFromObject(config))
      assertNull(fixture.view.latestElementConfig)

      val result = requireNotNull(captureConfigureResult(dispatcher))
      assertEquals("failed", result.getString("status"))
      assertEquals("`currency` is required", result.getString("message"))
      assertEquals("InvalidConfiguration", result.getString("code"))
      assertEquals(301, result.getInt("viewTag"))
    } finally {
      fixture.close()
    }
  }

  @Test
  fun configureFailurePayload_MapsThrowableMessageCodeAndViewTag() {
    val error =
      PaymentMethodMessagingElementConfigurationException("`currency` is required")
    val payload = configureFailurePayload(error, viewTag = 301)
    val result = requireNotNull(payload.getMap("result"))

    assertEquals("failed", result.getString("status"))
    assertEquals("`currency` is required", result.getString("message"))
    assertEquals("InvalidConfiguration", result.getString("code"))
    assertEquals(301, result.getInt("viewTag"))
  }

  @Test
  fun setAppearance_InvalidTextColorHex_DispatchesFailedAndDoesNotCrash() {
    val manager = PaymentMethodMessagingElementViewManager()
    val fixture = messagingElementFixture(viewTag = 302)
    try {
      val dispatcher = fixture.dispatcher
      val appearance =
        readableMapOf(
          "textColor" to "#FF",
        )
      manager.setAppearance(fixture.view, DynamicFromObject(appearance))
      assertNull(fixture.view.latestElementConfig)

      val result = requireNotNull(captureConfigureResult(dispatcher))
      assertEquals("failed", result.getString("status"))
      assertEquals(
        "Failed to set appearance. Expected hex string of length 3, 6, or 8, but received: FF",
        result.getString("message"),
      )
      assertEquals("InvalidConfiguration", result.getString("code"))
      assertEquals(302, result.getInt("viewTag"))
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setAppearance_Invalid_AfterQueuedConfigure_ClearsConfigAndSupersedesGeneration() = withInstalledClient(KEY) {
    val manager = PaymentMethodMessagingElementViewManager()
    val fixture = messagingElementFixture(viewTag = 304)
    try {
      val dispatcher = fixture.dispatcher
      manager.setClient(fixture.view, DynamicFromObject(null as Any?))
      val validConfig =
        readableMapOf(
          "amount" to 1000,
          "currency" to "usd",
        )
      manager.setConfiguration(fixture.view, DynamicFromObject(validConfig))
      assertTrue(fixture.view.latestElementConfig != null)
      val queuedGeneration = fixture.view.currentConfigureGeneration()
      assertTrue(fixture.view.isConfigureGenerationCurrent(queuedGeneration))

      manager.setAppearance(
        fixture.view,
        DynamicFromObject(readableMapOf("textColor" to "#FF")),
      )

      assertNull(fixture.view.latestElementConfig)
      assertFalse(fixture.view.isConfigureGenerationCurrent(queuedGeneration))

      val result = requireNotNull(captureConfigureResult(dispatcher))
      assertEquals("failed", result.getString("status"))
      assertEquals("InvalidConfiguration", result.getString("code"))
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setConfiguration_Invalid_AfterQueuedConfigure_ClearsConfigAndSupersedesGeneration() = withInstalledClient(KEY) {
    val manager = PaymentMethodMessagingElementViewManager()
    val fixture = messagingElementFixture(viewTag = 305)
    try {
      val dispatcher = fixture.dispatcher
      manager.setClient(fixture.view, DynamicFromObject(null as Any?))
      manager.setConfiguration(
        fixture.view,
        DynamicFromObject(
          readableMapOf(
            "amount" to 1000,
            "currency" to "usd",
          ),
        ),
      )
      val queuedGeneration = fixture.view.currentConfigureGeneration()
      assertTrue(fixture.view.latestElementConfig != null)

      manager.setConfiguration(
        fixture.view,
        DynamicFromObject(readableMapOf("amount" to 1000)),
      )

      assertNull(fixture.view.latestElementConfig)
      assertFalse(fixture.view.isConfigureGenerationCurrent(queuedGeneration))

      val result = requireNotNull(captureConfigureResult(dispatcher))
      assertEquals("failed", result.getString("status"))
      assertEquals("`currency` is required", result.getString("message"))
      assertEquals("InvalidConfiguration", result.getString("code"))
    } finally {
      fixture.close()
    }
  }

  @Test
  fun queuedConfigure_ForTheInstalledClient_ReportsLoadingThenLoaded() =
    withInstalledClient(KEY) {
      val fixture = messagingElementFixture(viewTag = 306)
      try {
        val element = configuredElement(PaymentMethodMessagingElement.ConfigureResult.Succeeded::class.java)
        PaymentMethodMessagingElementViewManager()
          .setConfiguration(fixture.view, DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")))
        val configuration = requireNotNull(fixture.view.latestElementConfig)

        runBlocking { fixture.view.runConfigure(element, configuration, fixture.view.currentConfigureGeneration()) }

        assertEquals(listOf("loading", "loaded"), configureResults(fixture.dispatcher).map { it.getString("status") })
      } finally {
        fixture.close()
      }
    }

  @Test
  fun setConfiguration_WhenPaymentConfigurationChangedBehindTheInstalledClient_ReportsClientMismatch() =
    withInstalledClient(KEY) {
      PaymentConfiguration.init(RuntimeEnvironment.getApplication(), OTHER_KEY)
      val fixture = messagingElementFixture(viewTag = 307)
      try {
        val manager = PaymentMethodMessagingElementViewManager()
        manager.setClient(fixture.view, DynamicFromObject(null as Any?))
        manager
          .setConfiguration(fixture.view, DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")))

        assertNull(fixture.view.latestElementConfig)
        assertConfigurationDriftMismatch(requireNotNull(captureConfigureResult(fixture.dispatcher)), viewTag = 307)
      } finally {
        fixture.close()
      }
    }

  @Test
  fun setConfiguration_WhenCallClientDiffers_ReportsClientMismatchBeforeConfigure() =
    withInstalledClient(KEY) {
      val fixture = messagingElementFixture(viewTag = 310)
      try {
        val manager = PaymentMethodMessagingElementViewManager()
        manager.setClient(fixture.view, DynamicFromObject(readableMapOf("publishableKey" to OTHER_KEY)))
        assertEquals(OTHER_KEY, fixture.view.callClient?.publishableKey)
        manager.setConfiguration(
          fixture.view,
          DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")),
        )

        assertNull(fixture.view.latestElementConfig)
        assertCallClientMismatch(requireNotNull(captureConfigureResult(fixture.dispatcher)), viewTag = 310)
      } finally {
        fixture.close()
      }
    }

  @Test
  fun setConfiguration_WhenCallClientMatchesInstalled_Configures() =
    withInstalledClient(KEY) {
      val fixture = messagingElementFixture(viewTag = 311)
      try {
        val manager = PaymentMethodMessagingElementViewManager()
        manager.setClient(fixture.view, DynamicFromObject(readableMapOf("publishableKey" to KEY)))
        manager.setConfiguration(
          fixture.view,
          DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")),
        )

        assertTrue(fixture.view.latestElementConfig != null)
      } finally {
        fixture.close()
      }
    }

  @Test
  fun setClient_AfterSuccessfulConfiguration_WhenCallClientDiffers_ReportsClientMismatch() =
    withInstalledClient(KEY) {
      val fixture = messagingElementFixture(viewTag = 312)
      try {
        val manager = PaymentMethodMessagingElementViewManager()
        manager.setClient(fixture.view, DynamicFromObject(null as Any?))
        manager.setConfiguration(
          fixture.view,
          DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")),
        )
        assertTrue(fixture.view.latestElementConfig != null)

        manager.setClient(fixture.view, DynamicFromObject(readableMapOf("publishableKey" to OTHER_KEY)))

        assertNull(fixture.view.latestElementConfig)
        assertCallClientMismatch(requireNotNull(captureConfigureResult(fixture.dispatcher)), viewTag = 312)
      } finally {
        fixture.close()
      }
    }

  @Test
  fun setClient_AfterSuccessfulConfiguration_WhenCallClientMatches_Configures() =
    withInstalledClient(KEY) {
      val fixture = messagingElementFixture(viewTag = 313)
      try {
        val manager = PaymentMethodMessagingElementViewManager()
        manager.setClient(fixture.view, DynamicFromObject(null as Any?))
        manager.setConfiguration(
          fixture.view,
          DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")),
        )
        assertTrue(fixture.view.latestElementConfig != null)

        manager.setClient(fixture.view, DynamicFromObject(readableMapOf("publishableKey" to KEY)))

        assertTrue(fixture.view.latestElementConfig != null)
      } finally {
        fixture.close()
      }
    }

  @Test
  fun queuedConfigure_WhenPaymentConfigurationChangesBeforeItRuns_ReportsClientMismatchWithoutConfiguring() =
    withInstalledClient(KEY) {
      val fixture = messagingElementFixture(viewTag = 308)
      try {
        val element = mock(PaymentMethodMessagingElement::class.java)
        PaymentMethodMessagingElementViewManager()
          .setConfiguration(fixture.view, DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")))
        val configuration = requireNotNull(fixture.view.latestElementConfig)
        val generation = fixture.view.currentConfigureGeneration()
        PaymentConfiguration.init(RuntimeEnvironment.getApplication(), OTHER_KEY)

        runBlocking { fixture.view.runConfigure(element, configuration, generation) }

        verifyNoInteractions(element)
        assertNull(fixture.view.latestElementConfig)
        assertConfigurationDriftMismatch(requireNotNull(captureConfigureResult(fixture.dispatcher)), viewTag = 308)
      } finally {
        fixture.close()
      }
    }

  @Test
  fun setConfiguration_BeforeTheFirstInstall_ReportsNotInitialized() =
    withInstalledClient(KEY) {
      ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
      val fixture = messagingElementFixture(viewTag = 309)
      try {
        val manager = PaymentMethodMessagingElementViewManager()
        manager.setClient(fixture.view, DynamicFromObject(null as Any?))
        manager
          .setConfiguration(fixture.view, DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")))

        val result = requireNotNull(captureConfigureResult(fixture.dispatcher))
        assertEquals("failed", result.getString("status"))
        assertEquals("Failed", result.getString("code"))
        assertTrue(result.getString("message")!!.startsWith("Stripe has not been initialized."))
        assertFalse(result.hasKey("stripeErrorCode"))
      } finally {
        fixture.close()
      }
    }

  @Test
  fun setConfiguration_BeforeTheClientProp_WaitsUntilTheClientPropIsApplied() =
    withInstalledClient(KEY) {
      val fixture = messagingElementFixture(viewTag = 314)
      try {
        val manager = PaymentMethodMessagingElementViewManager()
        val before = fixture.view.currentConfigureGeneration()
        manager.setConfiguration(
          fixture.view,
          DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")),
        )
        assertEquals(before, fixture.view.currentConfigureGeneration())
        assertTrue(fixture.view.latestElementConfig != null)

        manager.setClient(fixture.view, DynamicFromObject(null as Any?))

        assertEquals(before + 1, fixture.view.currentConfigureGeneration())
        verifyNoInteractions(fixture.dispatcher)
      } finally {
        fixture.close()
      }
    }

  @Test
  fun setConfiguration_AfterAnotherInstall_ReportsClientMismatchForAClientThatMatchedAtFirst() =
    withInstalledClient(KEY) {
      val fixture = messagingElementFixture(viewTag = 315)
      try {
        val manager = PaymentMethodMessagingElementViewManager()
        manager.setClient(fixture.view, DynamicFromObject(readableMapOf("publishableKey" to KEY)))
        manager.setConfiguration(
          fixture.view,
          DynamicFromObject(readableMapOf("amount" to 1000, "currency" to "usd")),
        )
        assertTrue(fixture.view.latestElementConfig != null)

        withInstalledClient(OTHER_KEY) {
          manager.setConfiguration(
            fixture.view,
            DynamicFromObject(readableMapOf("amount" to 2000, "currency" to "usd")),
          )
        }

        assertNull(fixture.view.latestElementConfig)
        val result = requireNotNull(captureConfigureResult(fixture.dispatcher))
        assertEquals("client_mismatch", result.getString("stripeErrorCode"))
        assertEquals(
          "PaymentMethodMessagingElement on Android can only use the installed Stripe client. " +
            "This call's client is pk_test_…1234 (stripeAccountId: none). " +
            "The installed client is pk_test_…9876 (stripeAccountId: none). " +
            "Use the root StripeClientProvider client for this call.",
          result.getString("message"),
        )
      } finally {
        fixture.close()
      }
    }

  private fun assertConfigurationDriftMismatch(
    result: com.facebook.react.bridge.ReadableMap,
    viewTag: Int,
  ) {
    assertEquals("failed", result.getString("status"))
    assertEquals("Failed", result.getString("code"))
    assertEquals("client_mismatch", result.getString("stripeErrorCode"))
    assertEquals(
      "PaymentMethodMessagingElement on Android can only use the installed Stripe client. " +
        "Native PaymentConfiguration no longer matches it: the installed client is " +
        "pk_test_…1234 (stripeAccountId: none), and PaymentConfiguration holds " +
        "pk_test_…9876 (stripeAccountId: none). " +
        "Something outside the Stripe client changed PaymentConfiguration; " +
        "install the client again with installStripeClient.",
      result.getString("message"),
    )
    assertEquals(viewTag, result.getInt("viewTag"))
  }

  private fun assertCallClientMismatch(
    result: com.facebook.react.bridge.ReadableMap,
    viewTag: Int,
  ) {
    assertEquals("failed", result.getString("status"))
    assertEquals("Failed", result.getString("code"))
    assertEquals("client_mismatch", result.getString("stripeErrorCode"))
    assertEquals(
      "PaymentMethodMessagingElement on Android can only use the installed Stripe client. " +
        "This call's client is pk_test_…9876 (stripeAccountId: none). " +
        "The installed client is pk_test_…1234 (stripeAccountId: none). " +
        "Use the root StripeClientProvider client for this call.",
      result.getString("message"),
    )
    assertEquals(viewTag, result.getInt("viewTag"))
  }

  private fun configuredElement(resultClass: Class<out PaymentMethodMessagingElement.ConfigureResult>) =
    mock(
      PaymentMethodMessagingElement::class.java,
      withSettings().defaultAnswer { invocation ->
        if (invocation.method.name == "configure") {
          resultClass.getDeclaredConstructor().newInstance()
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      },
    )

  private fun configureResults(dispatcher: EventDispatcher): List<com.facebook.react.bridge.ReadableMap> {
    @Suppress("UNCHECKED_CAST")
    val captor = ArgumentCaptor.forClass(Event::class.java) as ArgumentCaptor<Event<*>>
    verify(dispatcher, atLeastOnce()).dispatchEvent(uncheckedCapture(captor))
    return captor.allValues.filterIsInstance<PaymentMethodMessagingElementConfigureEvent>().map {
      requireNotNull(it.resultMap())
    }
  }

  @Test
  fun getExportedCustomDirectEventTypeConstants_RegistersConfigureAndHeightEvents() {
    val manager = PaymentMethodMessagingElementViewManager()

    val eventTypes = manager.getExportedCustomDirectEventTypeConstants()

    assertEquals(
      "onConfigureResult",
      (eventTypes["topConfigureResult"] as Map<*, *>)["registrationName"],
    )
    assertEquals(
      "onHeightChanged",
      (eventTypes["topHeightChanged"] as Map<*, *>)["registrationName"],
    )
  }

  @Test
  fun configureEvent_DoesNotCoalesce() {
    val event =
      PaymentMethodMessagingElementConfigureEvent(
        surfaceId = 1,
        viewId = 303,
        payload = Arguments.createMap(),
      )

    assertFalse(event.canCoalesce())
  }

  /**
   * Test-only subclass: overrides [PaymentMethodMessagingElementView.dispatchEvent] so unit
   * tests can observe events without a mutable injection field on the release view.
   */
  private class RecordingPaymentMethodMessagingElementView(
    context: android.content.Context,
    private val recordingDispatcher: EventDispatcher,
  ) : PaymentMethodMessagingElementView(context) {
    override fun dispatchEvent(eventFactory: () -> Event<*>) {
      recordingDispatcher.dispatchEvent(eventFactory())
    }
  }

  private class MessagingElementFixture(
    val view: RecordingPaymentMethodMessagingElementView,
    val dispatcher: EventDispatcher,
    private val bridgeContext: BridgeReactContext,
  ) {
    fun close() {
      bridgeContext.destroy()
    }
  }

  private fun messagingElementFixture(viewTag: Int): MessagingElementFixture {
    val app = RuntimeEnvironment.getApplication()
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(app)
    val bridgeContext = EventDispatcherBridgeReactContext(app)
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val themedContext = ThemedReactContext(bridgeContext, themed, null, -1)
    val dispatcher = mock(EventDispatcher::class.java)
    val view = RecordingPaymentMethodMessagingElementView(themedContext, dispatcher)
    view.id = viewTag
    return MessagingElementFixture(view, dispatcher, bridgeContext)
  }

  private fun captureConfigureResult(dispatcher: EventDispatcher): com.facebook.react.bridge.ReadableMap? {
    @Suppress("UNCHECKED_CAST")
    val captor = ArgumentCaptor.forClass(Event::class.java) as ArgumentCaptor<Event<*>>
    // Mockito's capture() returns null during verification; cast avoids Kotlin NPE checks.
    verify(dispatcher, atLeastOnce()).dispatchEvent(uncheckedCapture(captor))
    val configureEvents =
      captor.allValues.filterIsInstance<PaymentMethodMessagingElementConfigureEvent>()
    assertEquals(1, configureEvents.size)
    return configureEvents[0].resultMap()
  }

  @Suppress("UNCHECKED_CAST")
  private fun <T> uncheckedCapture(captor: ArgumentCaptor<T>): T = captor.capture() as T

  private companion object {
    const val KEY = "pk_test_messaging1234"
    const val OTHER_KEY = "pk_test_messaging9876"
  }
}
