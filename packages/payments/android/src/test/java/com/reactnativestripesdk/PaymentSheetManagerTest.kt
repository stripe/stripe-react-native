package com.reactnativestripesdk

import android.app.Activity
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.utils.readableArrayOf
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.paymentsheet.PaymentSheet
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentCaptor
import org.mockito.ArgumentMatchers.any
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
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
  fun runWhenActivityAvailable_KeepsWaitingWhenHostIsDestroyed() {
    val context = mock(ReactApplicationContext::class.java)
    var activity: Activity? = null
    `when`(context.currentActivity).thenAnswer { activity }
    var didRun = false

    runWhenActivityAvailable(context) {
      didRun = true
    }

    assertFalse(didRun)
    val listener = captureLifecycleEventListener(context)
    listener.onHostDestroy()
    assertFalse(didRun)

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

  private fun captureLifecycleEventListener(
    context: ReactApplicationContext,
  ): LifecycleEventListener {
    val captor = ArgumentCaptor.forClass(LifecycleEventListener::class.java)
    verify(context).addLifecycleEventListener(captor.capture())
    return captor.value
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
  // handleFlowControllerConfigured Tests
  // ============================================

  @Test
  fun handleFlowControllerConfigured_Failure_ResolvesWithError() {
    val promise = mock(Promise::class.java)
    val errorMessage = "Configuration failed: invalid API key"

    handleFlowControllerConfigured(
      success = false,
      error = IllegalArgumentException(errorMessage),
      promises = listOf(promise),
      flowController = null,
    )

    val captor = ArgumentCaptor.forClass(WritableMap::class.java)
    verify(promise).resolve(captor.capture())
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
      promises = listOf(promise),
      flowController = null,
    )

    val captor = ArgumentCaptor.forClass(WritableMap::class.java)
    verify(promise).resolve(captor.capture())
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
      promises = listOf(promise),
      flowController = null,
    )

    val captor = ArgumentCaptor.forClass(WritableMap::class.java)
    verify(promise).resolve(captor.capture())
    val resolved = captor.value
    assertNotNull(resolved)
    assertTrue(!resolved.hasKey("error"))
  }
}
