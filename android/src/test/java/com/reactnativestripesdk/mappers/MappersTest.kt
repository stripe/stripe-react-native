package com.reactnativestripesdk.mappers

import android.annotation.SuppressLint
import com.facebook.react.bridge.WritableMap
import com.reactnativestripe.core.mapToUICustomization
import com.reactnativestripesdk.utils.createCanAddCardResult
import com.reactnativestripesdk.utils.mapFinancialConnectionsEventErrorCode
import com.reactnativestripesdk.utils.mapFromFinancialConnectionsEvent
import com.reactnativestripesdk.utils.mapToPreCollectedConsent
import com.reactnativestripesdk.utils.parseCustomPaymentMethods
import com.reactnativestripesdk.utils.readableArrayOf
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.financialconnections.analytics.FinancialConnectionsEvent
import org.junit.Assert
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@SuppressLint("RestrictedApi")
@RunWith(RobolectricTestRunner::class)
class MappersTest {
  @Test
  fun mapToPreCollectedConsent_mapsValues() {
    val params =
      readableMapOf(
        "preCollectedConsent" to
          readableMapOf(
            "consent" to "fccons_test",
            "collectedAt" to 1_725_000_123.0,
          ),
      )

    val result = mapToPreCollectedConsent(params).getOrThrow()

    assertEquals("fccons_test", result?.consent)
    assertEquals(1_725_000_123L, result?.collectedAt)
  }

  @Test
  fun mapToPreCollectedConsent_returnsNullWhenAbsent() {
    assertNull(mapToPreCollectedConsent(readableMapOf()).getOrThrow())
  }

  @Test
  fun mapToPreCollectedConsent_failsWhenConsentMissing() {
    val params =
      readableMapOf(
        "preCollectedConsent" to readableMapOf("collectedAt" to 1_725_000_123.0),
      )

    assertTrue(mapToPreCollectedConsent(params).isFailure)
  }

  @Test
  fun mapToPreCollectedConsent_failsWhenCollectedAtIsNotNumeric() {
    val params =
      readableMapOf(
        "preCollectedConsent" to
          readableMapOf(
            "consent" to "fccons_test",
            "collectedAt" to "not-a-number",
          ),
      )

    assertTrue(mapToPreCollectedConsent(params).isFailure)
  }

  @Test
  fun mapFinancialConnectionsEventErrorCode_ReturnsPublicValue() {
    val expectedValues =
      mapOf(
        FinancialConnectionsEvent.ErrorCode.ACCOUNT_NUMBERS_UNAVAILABLE to "account_numbers_unavailable",
        FinancialConnectionsEvent.ErrorCode.ACCOUNTS_UNAVAILABLE to "accounts_unavailable",
        FinancialConnectionsEvent.ErrorCode.NO_ELIGIBLE_ACCOUNTS to "no_eligible_accounts",
        FinancialConnectionsEvent.ErrorCode.NO_DEBITABLE_ACCOUNT to "no_debitable_account",
        FinancialConnectionsEvent.ErrorCode.AUTHORIZATION_FAILED to "authorization_failed",
        FinancialConnectionsEvent.ErrorCode.INSTITUTION_UNAVAILABLE_PLANNED to
          "institution_unavailable_planned",
        FinancialConnectionsEvent.ErrorCode.INSTITUTION_UNAVAILABLE_UNPLANNED to
          "institution_unavailable_unplanned",
        FinancialConnectionsEvent.ErrorCode.INSTITUTION_TIMEOUT to "institution_timeout",
        FinancialConnectionsEvent.ErrorCode.UNEXPECTED_ERROR to "unexpected_error",
        FinancialConnectionsEvent.ErrorCode.SESSION_EXPIRED to "session_expired",
        FinancialConnectionsEvent.ErrorCode.FAILED_BOT_DETECTION to "failed_bot_detection",
        FinancialConnectionsEvent.ErrorCode.WEB_BROWSER_UNAVAILABLE to "web_browser_unavailable",
      )

    assertEquals(FinancialConnectionsEvent.ErrorCode.entries.toSet(), expectedValues.keys)
    expectedValues.forEach { (errorCode, expectedValue) ->
      assertEquals(expectedValue, mapFinancialConnectionsEventErrorCode(errorCode))
    }
    assertNull(mapFinancialConnectionsEventErrorCode(null))
  }

  @Test
  fun mapFromFinancialConnectionsEvent_PreservesSessionIdWithoutMetadata() {
    val eventNames =
      listOf(
        FinancialConnectionsEvent.Name.OPEN,
        FinancialConnectionsEvent.Name.CANCEL,
        FinancialConnectionsEvent.Name.FLOW_LAUNCHED_IN_BROWSER,
      )

    eventNames.forEach { name ->
      val event =
        FinancialConnectionsEventFactory.create(name, null, "fcsess_test")

      val result = mapFromFinancialConnectionsEvent(event)

      assertEquals(name.value, result.getString("name"))
      assertEquals("fcsess_test", result.getString("financialConnectionsSessionId"))
      assertEquals(setOf("name", "financialConnectionsSessionId", "metadata"), result.toHashMap().keys)
      assertEquals(
        mapOf("institutionName" to null, "manualEntry" to null, "errorCode" to null),
        result.getMap("metadata")?.toHashMap(),
      )
    }
  }

  @Test
  fun mapFromFinancialConnectionsEvent_PreservesSessionIdAndErrorMetadata() {
    val event =
      FinancialConnectionsEventFactory.create(
        FinancialConnectionsEvent.Name.ERROR,
        FinancialConnectionsEvent.ErrorCode.NO_ELIGIBLE_ACCOUNTS,
        "fcsess_test",
      )

    val result = mapFromFinancialConnectionsEvent(event)

    assertEquals("error", result.getString("name"))
    assertEquals("fcsess_test", result.getString("financialConnectionsSessionId"))
    assertEquals(
      mapOf("institutionName" to null, "manualEntry" to null, "errorCode" to "no_eligible_accounts"),
      result.getMap("metadata")?.toHashMap(),
    )
  }

  @Test
  fun createCanAddCardResult_NoStatus() {
    val result =
      createCanAddCardResult(
        true,
        null,
        null,
      )
    Assert.assertNotNull(result.getMap("details"))
    Assert.assertNull(result.getMap("details")?.getString("status"))
    Assert.assertNull(result.getMap("details")?.getMap("token"))
    Assert.assertTrue(result.getBoolean("canAddCard"))
  }

  @Test
  fun createCanAddCardResult_WithToken() {
    val tokenMap = readableMapOf("key" to "value") as WritableMap
    val result =
      createCanAddCardResult(
        true,
        "CARD_ALREADY_EXISTS",
        tokenMap,
      )
    Assert.assertTrue(result.getBoolean("canAddCard"))
    val details = result.getMap("details")
    Assert.assertEquals(details?.getString("status"), "CARD_ALREADY_EXISTS")
    Assert.assertEquals(details?.getMap("token")?.getString("key"), "value")
  }

  @Test
  fun createCanAddCardResult_UnsupportedDevice() {
    val result =
      createCanAddCardResult(
        false,
        "UNSUPPORTED_DEVICE",
        null,
      )
    Assert.assertFalse(result.getBoolean("canAddCard"))
    val details = result.getMap("details")
    Assert.assertEquals(details?.getString("status"), "UNSUPPORTED_DEVICE")
    Assert.assertNull(details?.getMap("token"))
  }

  @Test
  fun createCanAddCardResult_MissingConfiguration() {
    val result =
      createCanAddCardResult(
        false,
        "MISSING_CONFIGURATION",
        null,
      )
    Assert.assertFalse(result.getBoolean("canAddCard"))
    val details = result.getMap("details")
    Assert.assertEquals(details?.getString("status"), "MISSING_CONFIGURATION")
    Assert.assertNull(details?.getMap("token"))
  }

  // ============================================
  // parseCustomPaymentMethods Tests
  // ============================================

  @Test
  fun parseCustomPaymentMethods_NullConfig_ReturnsEmptyList() {
    val result = parseCustomPaymentMethods(null)
    assertTrue(result.isEmpty())
  }

  @Test
  fun parseCustomPaymentMethods_EmptyMap_ReturnsEmptyList() {
    val params = readableMapOf()
    val result = parseCustomPaymentMethods(params)
    assertTrue(result.isEmpty())
  }

  @Test
  fun parseCustomPaymentMethods_NoCustomPaymentMethodsKey_ReturnsEmptyList() {
    val params =
      readableMapOf(
        "someOtherKey" to "value",
      )
    val result = parseCustomPaymentMethods(params)
    assertTrue(result.isEmpty())
  }

  @Test
  fun parseCustomPaymentMethods_EmptyArray_ReturnsEmptyList() {
    val params =
      readableMapOf(
        "customPaymentMethods" to readableArrayOf(),
      )
    val result = parseCustomPaymentMethods(params)
    assertTrue(result.isEmpty())
  }

  @Test
  fun parseCustomPaymentMethods_SingleValidMethod_ReturnsSingleItem() {
    val params =
      readableMapOf(
        "customPaymentMethods" to
          readableArrayOf(
            readableMapOf(
              "id" to "cpmt_test123",
            ),
          ),
      )

    val result = parseCustomPaymentMethods(params)
    assertEquals(1, result.size)
    assertEquals("cpmt_test123", result[0].id)
  }

  @Test
  fun parseCustomPaymentMethods_WithSubtitle_ReturnsWithSubtitle() {
    val params =
      readableMapOf(
        "customPaymentMethods" to
          readableArrayOf(
            readableMapOf(
              "id" to "cpmt_test123",
              "subtitle" to "Pay later with installments",
            ),
          ),
      )

    val result = parseCustomPaymentMethods(params)
    assertEquals(1, result.size)
    assertEquals("cpmt_test123", result[0].id)
    // subtitle and disableBillingDetailCollection are internal properties
    // we verify the function doesn't crash and returns the correct object
  }

  @Test
  fun parseCustomPaymentMethods_WithDisableBillingDetailCollectionTrue_ReturnsValidObject() {
    val params =
      readableMapOf(
        "customPaymentMethods" to
          readableArrayOf(
            readableMapOf(
              "id" to "cpmt_test123",
              "disableBillingDetailCollection" to true,
            ),
          ),
      )

    val result = parseCustomPaymentMethods(params)
    assertEquals(1, result.size)
    assertEquals("cpmt_test123", result[0].id)
  }

  @Test
  fun parseCustomPaymentMethods_WithDisableBillingDetailCollectionFalse_ReturnsValidObject() {
    val params =
      readableMapOf(
        "customPaymentMethods" to
          readableArrayOf(
            readableMapOf(
              "id" to "cpmt_test123",
              "disableBillingDetailCollection" to false,
            ),
          ),
      )

    val result = parseCustomPaymentMethods(params)
    assertEquals(1, result.size)
    assertEquals("cpmt_test123", result[0].id)
  }

  @Test
  fun parseCustomPaymentMethods_MultipleValidMethods_ReturnsAll() {
    val params =
      readableMapOf(
        "customPaymentMethods" to
          readableArrayOf(
            readableMapOf(
              "id" to "cpmt_test1",
              "subtitle" to "Method 1",
            ),
            readableMapOf(
              "id" to "cpmt_test2",
              "subtitle" to "Method 2",
              "disableBillingDetailCollection" to true,
            ),
            readableMapOf(
              "id" to "cpmt_test3",
            ),
          ),
      )

    val result = parseCustomPaymentMethods(params)
    assertEquals(3, result.size)
    assertEquals("cpmt_test1", result[0].id)
    assertEquals("cpmt_test2", result[1].id)
    assertEquals("cpmt_test3", result[2].id)
  }

  @Test
  fun parseCustomPaymentMethods_MissingIdField_SkipsThatMethod() {
    val params =
      readableMapOf(
        "customPaymentMethods" to
          readableArrayOf(
            readableMapOf(
              "id" to "cpmt_valid",
            ),
            readableMapOf(
              "subtitle" to "No ID here",
            ),
            readableMapOf(
              "id" to "cpmt_valid2",
            ),
          ),
      )

    val result = parseCustomPaymentMethods(params)
    // Only methods with id should be included
    assertEquals(2, result.size)
    assertEquals("cpmt_valid", result[0].id)
    assertEquals("cpmt_valid2", result[1].id)
  }

  @Test
  fun parseCustomPaymentMethods_NullIdField_SkipsThatMethod() {
    val params =
      readableMapOf(
        "customPaymentMethods" to
          readableArrayOf(
            readableMapOf(
              "id" to "cpmt_valid",
            ),
            readableMapOf(
              "id" to null,
              "subtitle" to "Null ID",
            ),
          ),
      )

    val result = parseCustomPaymentMethods(params)
    assertEquals(1, result.size)
    assertEquals("cpmt_valid", result[0].id)
  }

  @Test
  fun mapToUICustomization_appliesTextBoxCustomization() {
    val result =
      mapToUICustomization(
        readableMapOf(
          "textField" to
            readableMapOf(
              "borderColor" to "#FF0000",
              "textColor" to "#00FF00",
              "borderWidth" to 2,
              "borderRadius" to 4,
              "textFontSize" to 16,
            ),
        ),
      )

    // StripeUiCustomization lives in stripe-3ds2-android and is not on the unit-test
    // compile classpath, so assert through reflection without naming that type.
    val stripeUi = result.javaClass.getMethod("getUiCustomization").invoke(result)
    assertNotNull(stripeUi)
    val textBox =
      stripeUi!!.javaClass.getMethod("getTextBoxCustomization").invoke(stripeUi)
    assertNotNull(textBox)
    assertEquals("#FF0000", textBox!!.javaClass.getMethod("getBorderColor").invoke(textBox))
    assertEquals("#00FF00", textBox.javaClass.getMethod("getTextColor").invoke(textBox))
    assertEquals(2, textBox.javaClass.getMethod("getBorderWidth").invoke(textBox))
    assertEquals(4, textBox.javaClass.getMethod("getCornerRadius").invoke(textBox))
    assertEquals(16, textBox.javaClass.getMethod("getTextFontSize").invoke(textBox))
  }
}
