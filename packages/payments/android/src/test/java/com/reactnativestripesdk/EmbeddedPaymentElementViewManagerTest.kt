package com.reactnativestripesdk

import android.view.ContextThemeWrapper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.DynamicFromObject
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.core.ApiConfiguration
import com.stripe.android.core.ApiConfigurationPreview
import com.stripe.android.paymentelement.EmbeddedPaymentElement
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.channels.Channel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@OptIn(ApiConfigurationPreview::class)
class EmbeddedPaymentElementViewManagerTest {
  // ============================================
  // mapToRowSelectionBehaviorType Tests
  // ============================================

  @Test
  fun mapToRowSelectionBehaviorType_NullMap_DefaultsToDefault() {
    val result = mapToRowSelectionBehaviorType(null)
    assertEquals(RowSelectionBehaviorType.Default, result)
  }

  @Test
  fun mapToRowSelectionBehaviorType_EmptyMap_DefaultsToDefault() {
    val params = readableMapOf()
    val result = mapToRowSelectionBehaviorType(params)
    assertEquals(RowSelectionBehaviorType.Default, result)
  }

  @Test
  fun mapToRowSelectionBehaviorType_NoRowSelectionBehaviorKey_DefaultsToDefault() {
    val params =
      readableMapOf(
        "someOtherKey" to "value",
      )
    val result = mapToRowSelectionBehaviorType(params)
    assertEquals(RowSelectionBehaviorType.Default, result)
  }

  @Test
  fun mapToRowSelectionBehaviorType_TypeDefault() {
    val params =
      readableMapOf(
        "rowSelectionBehavior" to
          readableMapOf(
            "type" to "default",
          ),
      )
    val result = mapToRowSelectionBehaviorType(params)
    assertEquals(RowSelectionBehaviorType.Default, result)
  }

  @Test
  fun mapToRowSelectionBehaviorType_TypeImmediateAction() {
    val params =
      readableMapOf(
        "rowSelectionBehavior" to
          readableMapOf(
            "type" to "immediateAction",
          ),
      )
    val result = mapToRowSelectionBehaviorType(params)
    assertEquals(RowSelectionBehaviorType.ImmediateAction, result)
  }

  @Test
  fun mapToRowSelectionBehaviorType_InvalidType_DefaultsToDefault() {
    val params =
      readableMapOf(
        "rowSelectionBehavior" to
          readableMapOf(
            "type" to "invalid",
          ),
      )
    val result = mapToRowSelectionBehaviorType(params)
    assertEquals(RowSelectionBehaviorType.Default, result)
  }

  @Test
  fun mapToRowSelectionBehaviorType_NullType_DefaultsToDefault() {
    val params =
      readableMapOf(
        "rowSelectionBehavior" to readableMapOf(),
      )
    val result = mapToRowSelectionBehaviorType(params)
    assertEquals(RowSelectionBehaviorType.Default, result)
  }

  // ============================================
  // mapToFormSheetAction Tests
  // ============================================

  @Test
  fun mapToFormSheetAction_NullMap_DefaultsToContinue() {
    val result = mapToFormSheetAction(null)
    assertEquals(EmbeddedPaymentElement.FormSheetAction.Continue, result)
  }

  @Test
  fun mapToFormSheetAction_EmptyMap_DefaultsToContinue() {
    val params = readableMapOf()
    val result = mapToFormSheetAction(params)
    assertEquals(EmbeddedPaymentElement.FormSheetAction.Continue, result)
  }

  @Test
  fun mapToFormSheetAction_NoFormSheetActionKey_DefaultsToContinue() {
    val params =
      readableMapOf(
        "someOtherKey" to "value",
      )
    val result = mapToFormSheetAction(params)
    assertEquals(EmbeddedPaymentElement.FormSheetAction.Continue, result)
  }

  @Test
  fun mapToFormSheetAction_TypeContinue() {
    val params =
      readableMapOf(
        "formSheetAction" to
          readableMapOf(
            "type" to "continue",
          ),
      )
    val result = mapToFormSheetAction(params)
    assertEquals(EmbeddedPaymentElement.FormSheetAction.Continue, result)
  }

  @Test
  fun mapToFormSheetAction_TypeConfirm() {
    val params =
      readableMapOf(
        "formSheetAction" to
          readableMapOf(
            "type" to "confirm",
          ),
      )
    val result = mapToFormSheetAction(params)
    assertEquals(EmbeddedPaymentElement.FormSheetAction.Confirm, result)
  }

  @Test
  fun mapToFormSheetAction_InvalidType_DefaultsToContinue() {
    val params =
      readableMapOf(
        "formSheetAction" to
          readableMapOf(
            "type" to "invalid",
          ),
      )
    val result = mapToFormSheetAction(params)
    assertEquals(EmbeddedPaymentElement.FormSheetAction.Continue, result)
  }

  @Test
  fun mapToFormSheetAction_NullType_DefaultsToContinue() {
    val params =
      readableMapOf(
        "formSheetAction" to readableMapOf(),
      )
    val result = mapToFormSheetAction(params)
    assertEquals(EmbeddedPaymentElement.FormSheetAction.Continue, result)
  }

  // ============================================
  // Configuration prop setters surface loading errors
  // ============================================

  @Test
  fun setConfiguration_InvalidAppearanceFont_EmitsLoadingFailed() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      fixture.view.adoptConfirmSurface("embedded-a")
      val config =
        readableMapOf(
          "merchantDisplayName" to "Test Merchant",
          "appearance" to
            readableMapOf(
              "font" to readableMapOf("family" to "missing_font"),
            ),
        )
      manager.setConfiguration(fixture.view, DynamicFromObject(config))
      assertNull(fixture.view.latestElementConfig)
      assertEquals(
        LoadingFailure(
          "Encountered an error when setting a custom font: Failed to find font: missing_font",
          confirmSurfaceId = "embedded-a",
          failureKind = "configure",
        ),
        fixture.loadingFailures.single(),
      )
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setConfiguration_InvalidCustomerConfiguration_EmitsLoadingFailed() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      val config =
        readableMapOf(
          "merchantDisplayName" to "Test Merchant",
          "customerId" to "cus_123",
          "customerEphemeralKeySecret" to "ek_test",
          "customerSessionClientSecret" to "cuss_test",
        )
      manager.setConfiguration(fixture.view, DynamicFromObject(config))
      assertNull(fixture.view.latestElementConfig)
      assertEquals(1, fixture.loadingFailedMessages.size)
      assertEquals(
        "`customerEphemeralKeySecret` and `customerSessionClientSecret` cannot both be set",
        fixture.loadingFailedMessages.single(),
      )
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setIntentConfiguration_MissingMode_EmitsLoadingFailed() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      val intentConfig = readableMapOf()
      manager.setIntentConfiguration(fixture.view, DynamicFromObject(intentConfig))
      assertNull(fixture.view.latestIntentConfig)
      assertEquals(
        LoadingFailure(MISSING_MODE_MESSAGE, confirmSurfaceId = null, failureKind = "configure"),
        fixture.loadingFailures.single(),
      )
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setIntentConfiguration_MissingModeWithSurface_EmitsLoadingFailedForThatSurface() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      val intentConfig = readableMapOf("confirmSurfaceId" to "embedded-intent")
      manager.setIntentConfiguration(fixture.view, DynamicFromObject(intentConfig))
      assertNull(fixture.view.latestIntentConfig)
      assertEquals("embedded-intent", fixture.view.confirmSurfaceId)
      assertEquals(
        LoadingFailure(MISSING_MODE_MESSAGE, confirmSurfaceId = "embedded-intent", failureKind = "configure"),
        fixture.loadingFailures.single(),
      )
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setConfiguration_ValidThenInvalid_ClearsLatestElementConfig() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      manager.setConfiguration(fixture.view, DynamicFromObject(validConfiguration()))
      assertNotNull(fixture.view.latestElementConfig)

      manager.setConfiguration(fixture.view, DynamicFromObject(invalidConfiguration()))

      assertNull(fixture.view.latestElementConfig)
      assertEquals(1, fixture.loadingFailedMessages.size)
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setIntentConfiguration_ValidThenInvalid_ClearsLatestIntentConfig() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      manager.setIntentConfiguration(fixture.view, DynamicFromObject(validIntentConfiguration()))
      assertNotNull(fixture.view.latestIntentConfig)

      manager.setIntentConfiguration(fixture.view, DynamicFromObject(invalidIntentConfiguration()))

      assertNull(fixture.view.latestIntentConfig)
      assertEquals(1, fixture.loadingFailedMessages.size)
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setConfiguration_ValidThenInvalidThenIntent_DoesNotReuseOldConfiguration() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      manager.setConfiguration(fixture.view, DynamicFromObject(validConfiguration()))
      manager.setConfiguration(fixture.view, DynamicFromObject(invalidConfiguration()))

      manager.setIntentConfiguration(fixture.view, DynamicFromObject(validIntentConfiguration()))

      assertNull(fixture.view.latestElementConfig)
      assertNotNull(fixture.view.latestIntentConfig)
      assertEquals(1, fixture.loadingFailedMessages.size)
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setIntentConfiguration_ValidThenInvalidThenConfiguration_DoesNotReuseOldIntent() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      manager.setIntentConfiguration(fixture.view, DynamicFromObject(validIntentConfiguration()))
      manager.setIntentConfiguration(fixture.view, DynamicFromObject(invalidIntentConfiguration()))

      manager.setConfiguration(fixture.view, DynamicFromObject(validConfiguration()))

      assertNotNull(fixture.view.latestElementConfig)
      assertNull(fixture.view.latestIntentConfig)
      assertEquals(1, fixture.loadingFailedMessages.size)
    } finally {
      fixture.close()
    }
  }

  @Test
  fun setClient_TwoViews_KeepTheirOwnKeysRegardlessOfOrder() {
    withInstalledKey("pk_test_installed") {
      val manager = EmbeddedPaymentElementViewManager()
      val first = embeddedElementFixture()
      val second = embeddedElementFixture()
      val laterFirst = embeddedElementFixture()
      val laterSecond = embeddedElementFixture()
      try {
        val keyA = readableMapOf("publishableKey" to "pk_test_view_a", "stripeAccountId" to "acct_a")
        val keyB = readableMapOf("publishableKey" to "pk_test_view_b", "stripeAccountId" to "acct_b")
        val config = validConfiguration()

        manager.setClient(first.view, DynamicFromObject(keyA))
        manager.setConfiguration(first.view, DynamicFromObject(config))
        manager.setClient(second.view, DynamicFromObject(keyB))
        manager.setConfiguration(second.view, DynamicFromObject(config))

        assertEquals("pk_test_view_a", apiKey(first.view))
        assertEquals("acct_a", apiAccount(first.view))
        assertEquals("pk_test_view_b", apiKey(second.view))
        assertEquals("acct_b", apiAccount(second.view))

        manager.setConfiguration(laterSecond.view, DynamicFromObject(config))
        manager.setClient(laterSecond.view, DynamicFromObject(keyB))
        manager.setConfiguration(laterFirst.view, DynamicFromObject(config))
        manager.setClient(laterFirst.view, DynamicFromObject(keyA))

        assertEquals("pk_test_view_b", apiKey(laterSecond.view))
        assertEquals("pk_test_view_a", apiKey(laterFirst.view))
        assertEquals("acct_a", apiAccount(laterFirst.view))
      } finally {
        first.close()
        second.close()
        laterFirst.close()
        laterSecond.close()
      }
    }
  }

  @Test
  fun setClient_LaterNullView_DoesNotClearTheFirst() {
    withInstalledKey("pk_test_installed") {
      val manager = EmbeddedPaymentElementViewManager()
      val first = embeddedElementFixture()
      val second = embeddedElementFixture()
      try {
        val keyA = readableMapOf("publishableKey" to "pk_test_view_a", "stripeAccountId" to "acct_a")
        val config = validConfiguration()

        manager.setClient(first.view, DynamicFromObject(keyA))
        manager.setConfiguration(first.view, DynamicFromObject(config))
        manager.setClient(second.view, DynamicFromObject(null as Any?))
        manager.setConfiguration(second.view, DynamicFromObject(config))

        assertEquals("pk_test_view_a", apiKey(first.view))
        assertEquals("acct_a", apiAccount(first.view))
        assertNull(apiConfiguration(second.view.latestElementConfig))
      } finally {
        first.close()
        second.close()
      }
    }
  }

  @Test
  fun configurationBeforeClient_WaitsForTheClientProp_AndANullClientConfiguresOnTheProcessClient() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      manager.setConfiguration(fixture.view, DynamicFromObject(validConfiguration()))
      manager.setIntentConfiguration(fixture.view, DynamicFromObject(validIntentConfiguration()))
      assertEquals(emptyList<EmbeddedPaymentElement.Configuration>(), dispatchedConfigures(fixture.view))

      manager.setClient(fixture.view, DynamicFromObject(null as Any?))

      val configured = dispatchedConfigures(fixture.view).single()
      assertNull(apiConfiguration(configured))
    } finally {
      fixture.close()
    }
  }

  @Test
  fun clientBeforeConfiguration_ConfiguresOnceOnTheViewsClient() {
    withInstalledKey("pk_test_installed") {
      val manager = EmbeddedPaymentElementViewManager()
      val fixture = embeddedElementFixture()
      try {
        manager.setClient(fixture.view, DynamicFromObject(readableMapOf("publishableKey" to "pk_test_view_a")))
        manager.setConfiguration(fixture.view, DynamicFromObject(validConfiguration()))
        assertEquals(emptyList<EmbeddedPaymentElement.Configuration>(), dispatchedConfigures(fixture.view))
        manager.setIntentConfiguration(fixture.view, DynamicFromObject(validIntentConfiguration()))

        val configured = dispatchedConfigures(fixture.view).single()
        assertEquals("pk_test_view_a", requireNotNull(apiConfiguration(configured)).publishableKey)
      } finally {
        fixture.close()
      }
    }
  }

  @Test
  fun setClient_EqualToTheInstalledClient_StillSetsApiConfiguration() {
    withInstalledKey("pk_test_installed") {
      val manager = EmbeddedPaymentElementViewManager()
      val fixture = embeddedElementFixture()
      try {
        manager.setClient(fixture.view, DynamicFromObject(readableMapOf("publishableKey" to "pk_test_installed")))
        manager.setConfiguration(fixture.view, DynamicFromObject(validConfiguration()))

        assertEquals("pk_test_installed", apiKey(fixture.view))
        assertNull(apiAccount(fixture.view))
      } finally {
        fixture.close()
      }
    }
  }

  @Test
  fun update_InvalidIntentConfiguration_ClearsLatestIntentConfigAndCompletesWithFailure() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    val other = embeddedElementFixture()
    try {
      fixture.view.adoptConfirmSurface("embedded-update")
      other.view.adoptConfirmSurface("embedded-other")
      manager.setIntentConfiguration(fixture.view, DynamicFromObject(validIntentConfiguration()))
      assertNotNull(fixture.view.latestIntentConfig)

      manager.update(fixture.view, "{}")

      assertNull(fixture.view.latestIntentConfig)
      assertEquals(
        LoadingFailure(MISSING_MODE_MESSAGE, confirmSurfaceId = "embedded-update", failureKind = "update"),
        fixture.loadingFailures.single(),
      )
      val update = fixture.updateCompletions.single()
      assertEquals("failed", update.status)
      assertEquals(MISSING_MODE_MESSAGE, update.message)
      assertEquals("embedded-update", update.confirmSurfaceId)
      assertEquals(emptyList<LoadingFailure>(), other.loadingFailures)
      assertEquals(emptyList<CompletionEvent>(), other.updateCompletions)
      assertNull(update.updateRequestId)

      manager.update(fixture.view, """{"updateRequestId":""}""")
      manager.update(fixture.view, """{"updateRequestId":null}""")

      assertEquals(3, fixture.updateCompletions.size)
      assertEquals("failed", fixture.updateCompletions[1].status)
      assertNull(fixture.updateCompletions[1].updateRequestId)
      assertEquals("failed", fixture.updateCompletions[2].status)
      assertNull(fixture.updateCompletions[2].updateRequestId)
      assertEquals(
        listOf(false, false, false),
        fixture.updateCompletePayloads.map { (it as ReadableMap).hasKey("updateRequestId") },
      )
    } finally {
      fixture.close()
      other.close()
    }
  }

  @Test
  fun update_InvalidIntentWithUpdateRequestId_CompletesThatUpdate() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      fixture.view.adoptConfirmSurface("embedded-update")

      manager.update(fixture.view, """{"updateRequestId":"update-bad"}""")

      val update = fixture.updateCompletions.single()
      assertEquals("failed", update.status)
      assertEquals(MISSING_MODE_MESSAGE, update.message)
      assertEquals("embedded-update", update.confirmSurfaceId)
      assertEquals("update-bad", update.updateRequestId)
    } finally {
      fixture.close()
    }
  }

  @Test
  fun update_ValidIntentWithUpdateRequestId_QueuesTheIdOutsideTheIntent() {
    val manager = EmbeddedPaymentElementViewManager()
    val fixture = embeddedElementFixture()
    try {
      fixture.view.adoptConfirmSurface("embedded-update")

      manager.update(
        fixture.view,
        """{"mode":{"type":"payment","amount":1234,"currencyCode":"usd"},"updateRequestId":"update-9"}""",
      )

      val queued = dispatchedUpdates(fixture.view).single()
      assertEquals("update-9", ReflectionHelpers.getField<String>(queued, "updateRequestId"))
      assertEquals("embedded-update", ReflectionHelpers.getField<String>(queued, "confirmSurfaceId"))
      val intent = ReflectionHelpers.getField<PaymentSheet.IntentConfiguration>(queued, "intentConfiguration")
      val mode = ReflectionHelpers.getField<PaymentSheet.IntentConfiguration.Mode.Payment>(intent, "mode")
      assertEquals(1234L, ReflectionHelpers.getField<Long>(mode, "amount"))
      assertEquals(emptyList<CompletionEvent>(), fixture.updateCompletions)
    } finally {
      fixture.close()
    }
  }

  @Test
  fun updateAndConfirm_UninstalledCallClient_EmitsFailedCompletionsWithSurfaceId() {
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    setHolderFields(publishableKey = null, stripeAccountId = null)
    try {
      val manager = EmbeddedPaymentElementViewManager()
      val fixture = embeddedElementFixture()
      try {
        fixture.view.callClient = ProcessClientGuard.CallClient("pk_test_uninstalled", null)
        fixture.view.confirmSurfaceId = "embedded-surface-1"

        manager.update(
          fixture.view,
          """{"mode":{"type":"payment","amount":1000,"currencyCode":"usd"}}""",
        )
        manager.confirm(fixture.view)

        assertNull(fixture.view.latestElementConfig)
        assertEquals(emptyList<String>(), pendingEventNames(fixture.view))
        assertEquals(
          listOf(
            LoadingFailure(MISSING_INIT_MESSAGE, confirmSurfaceId = "embedded-surface-1", failureKind = "update"),
            LoadingFailure(MISSING_INIT_MESSAGE, confirmSurfaceId = "embedded-surface-1", failureKind = "configure"),
          ),
          fixture.loadingFailures,
        )

        val update = fixture.updateCompletions.single()
        assertEquals("failed", update.status)
        assertEquals(MISSING_INIT_MESSAGE, update.message)
        assertEquals("embedded-surface-1", update.confirmSurfaceId)

        val confirm = fixture.confirmCompletions.single()
        assertEquals("failed", confirm.status)
        assertEquals(MISSING_INIT_MESSAGE, confirm.error)
        assertEquals("embedded-surface-1", confirm.confirmSurfaceId)
      } finally {
        fixture.close()
      }
    } finally {
      setHolderFields(publishableKey = savedKey, stripeAccountId = savedAccount)
    }
  }

  @Test
  fun update_UninstalledCallClient_CompletesWithTheUpdateRequestId() {
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    setHolderFields(publishableKey = null, stripeAccountId = null)
    try {
      val manager = EmbeddedPaymentElementViewManager()
      val fixture = embeddedElementFixture()
      try {
        fixture.view.callClient = ProcessClientGuard.CallClient("pk_test_uninstalled", null)
        fixture.view.confirmSurfaceId = "embedded-surface-1"

        manager.update(
          fixture.view,
          """{"mode":{"type":"payment","amount":1000,"currencyCode":"usd"},"updateRequestId":"update-u"}""",
        )

        assertEquals(emptyList<String>(), pendingEventNames(fixture.view))
        assertEquals(
          LoadingFailure(MISSING_INIT_MESSAGE, confirmSurfaceId = "embedded-surface-1", failureKind = "update"),
          fixture.loadingFailures.single(),
        )
        val update = fixture.updateCompletions.single()
        assertEquals("failed", update.status)
        assertEquals(MISSING_INIT_MESSAGE, update.message)
        assertEquals("embedded-surface-1", update.confirmSurfaceId)
        assertEquals("update-u", update.updateRequestId)
      } finally {
        fixture.close()
      }
    } finally {
      setHolderFields(publishableKey = savedKey, stripeAccountId = savedAccount)
    }
  }

  private class EmbeddedElementFixture(
    val view: EmbeddedPaymentElementView,
    val loadingFailedMessages: MutableList<String>,
    val loadingFailures: MutableList<LoadingFailure>,
    val updateCompletePayloads: MutableList<Any?>,
    val updateCompletions: MutableList<CompletionEvent>,
    val confirmCompletions: MutableList<CompletionEvent>,
    private val bridgeContext: BridgeReactContext,
  ) {
    fun close() {
      bridgeContext.destroy()
    }
  }

  private fun embeddedElementFixture(): EmbeddedElementFixture {
    val app = RuntimeEnvironment.getApplication()
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(app)
    val loadingFailedMessages = mutableListOf<String>()
    val loadingFailures = mutableListOf<LoadingFailure>()
    val updateCompletePayloads = mutableListOf<Any?>()
    val updateCompletions = mutableListOf<CompletionEvent>()
    val confirmCompletions = mutableListOf<CompletionEvent>()
    val bridgeContext =
      object : BridgeReactContext(app) {
        private val stripeSdkModule by lazy { StripePaymentsModule(this).also { it.initialize() } }

        override fun hasActiveReactInstance(): Boolean = true

        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          nativeModuleInterface.cast(stripeSdkModule)

        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
          requireNotNull(
            jsInterface.cast(
              object : DeviceEventManagerModule.RCTDeviceEventEmitter {
                override fun emit(
                  eventName: String,
                  data: Any?,
                ) {
                  if (eventName == "embeddedPaymentElementLoadingFailed") {
                    val map = data as ReadableMap
                    loadingFailedMessages.add(map.getString("message")!!)
                    loadingFailures.add(
                      LoadingFailure(
                        map.getString("message"),
                        confirmSurfaceId = map.optionalString("confirmSurfaceId"),
                        failureKind = map.optionalString("failureKind"),
                      ),
                    )
                  } else if (eventName == "embeddedPaymentElementUpdateComplete") {
                    updateCompletePayloads.add(data)
                    if (data is ReadableMap) {
                      updateCompletions.add(completionEvent(data))
                    }
                  } else if (eventName == "embeddedPaymentElementFormSheetConfirmComplete") {
                    if (data is ReadableMap) {
                      confirmCompletions.add(completionEvent(data))
                    }
                  }
                }
              },
            ),
          )
      }
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val themedContext = ThemedReactContext(bridgeContext, themed, null, -1)
    val view = EmbeddedPaymentElementView(themedContext)
    return EmbeddedElementFixture(
      view,
      loadingFailedMessages,
      loadingFailures,
      updateCompletePayloads,
      updateCompletions,
      confirmCompletions,
      bridgeContext,
    )
  }

  private fun validConfiguration(): ReadableMap =
    readableMapOf(
      "merchantDisplayName" to "Test Merchant",
    )

  private fun invalidConfiguration(): ReadableMap =
    readableMapOf(
      "merchantDisplayName" to "Test Merchant",
      "customerId" to "cus_123",
      "customerEphemeralKeySecret" to "ek_test",
      "customerSessionClientSecret" to "cuss_test",
    )

  private fun validIntentConfiguration(): ReadableMap =
    readableMapOf(
      "mode" to
        readableMapOf(
          "type" to "payment",
          "amount" to 1000,
          "currencyCode" to "usd",
        ),
    )

  private fun invalidIntentConfiguration(): ReadableMap = readableMapOf()

  @OptIn(ApiConfigurationPreview::class)
  private fun apiConfiguration(configuration: EmbeddedPaymentElement.Configuration?): ApiConfiguration.State? =
    configuration?.let { ReflectionHelpers.getField(it, "apiConfiguration") }

  /** Drains the view's event channel and returns the name of each event it queued. */
  private fun pendingEventNames(view: EmbeddedPaymentElementView): List<String> {
    val events: Channel<*> = ReflectionHelpers.getField(view, "events")
    return generateSequence { events.tryReceive().getOrNull() }
      .map { it.javaClass.simpleName }
      .toList()
  }

  /** Drains the view's event channel and returns the configuration of each configure it queued. */
  private fun dispatchedConfigures(view: EmbeddedPaymentElementView): List<EmbeddedPaymentElement.Configuration> {
    val events: Channel<*> = ReflectionHelpers.getField(view, "events")
    return generateSequence { events.tryReceive().getOrNull() }
      .filter { it.javaClass.simpleName == "Configure" }
      .map { ReflectionHelpers.getField<EmbeddedPaymentElement.Configuration>(it, "configuration") }
      .toList()
  }

  /** Drains the view's event channel and returns each update it queued. */
  private fun dispatchedUpdates(view: EmbeddedPaymentElementView): List<Any> {
    val events: Channel<*> = ReflectionHelpers.getField(view, "events")
    return generateSequence { events.tryReceive().getOrNull() }
      .filter { it.javaClass.simpleName == "Update" }
      .toList()
  }

  private fun apiKey(view: EmbeddedPaymentElementView): String? =
    requireNotNull(apiConfiguration(view.latestElementConfig)).publishableKey

  private fun apiAccount(view: EmbeddedPaymentElementView): String? =
    requireNotNull(apiConfiguration(view.latestElementConfig)).stripeAccountId

  private data class LoadingFailure(
    val message: String?,
    val confirmSurfaceId: String?,
    val failureKind: String?,
  )

  private data class CompletionEvent(
    val status: String?,
    val message: String?,
    val error: String?,
    val confirmSurfaceId: String?,
    val updateRequestId: String?,
  )

  private fun completionEvent(data: Any?): CompletionEvent {
    val map = data as ReadableMap
    return CompletionEvent(
      status = map.getString("status"),
      message = map.optionalString("message"),
      error = map.optionalString("error"),
      confirmSurfaceId = map.optionalString("confirmSurfaceId"),
      updateRequestId = map.optionalString("updateRequestId"),
    )
  }

  private fun ReadableMap.optionalString(key: String): String? =
    if (hasKey(key) && !isNull(key)) getString(key) else null

  private fun withInstalledKey(
    publishableKey: String,
    block: () -> Unit,
  ) {
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    setHolderFields(publishableKey = publishableKey, stripeAccountId = null)
    try {
      block()
    } finally {
      setHolderFields(publishableKey = savedKey, stripeAccountId = savedAccount)
    }
  }

  private companion object {
    const val MISSING_MODE_MESSAGE =
      "If `intentConfiguration` is provided, `intentConfiguration.mode` is required"
    const val MISSING_INIT_MESSAGE =
      "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
  }
}
