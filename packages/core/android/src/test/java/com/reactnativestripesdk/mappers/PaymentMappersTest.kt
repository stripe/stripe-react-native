package com.reactnativestripesdk.mappers

import android.annotation.SuppressLint
import com.facebook.react.bridge.Arguments
import com.facebook.testutils.shadows.ShadowArguments
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.utils.createCanAddCardResult
import com.reactnativestripesdk.utils.mapCaptureMethod
import com.reactnativestripesdk.utils.mapConfirmationMethod
import com.reactnativestripesdk.utils.mapIntentStatus
import com.reactnativestripesdk.utils.mapNextAction
import com.reactnativestripesdk.utils.mapPaymentMethodType
import com.reactnativestripesdk.utils.mapToPaymentMethodType
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.StripeIntent
import org.junit.Assert
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@SuppressLint("RestrictedApi")
@RunWith(RobolectricTestRunner::class)
@Config(shadows = [ShadowArguments::class])
class PaymentMappersTest {
  @Test
  fun mapPaymentMethodType_Multibanco_ReturnsString() {
    assertEquals("Multibanco", mapPaymentMethodType(PaymentMethod.Type.Multibanco))
  }

  @Test
  fun mapToPaymentMethodType_Multibanco_ReturnsType() {
    assertEquals(PaymentMethod.Type.Multibanco, mapToPaymentMethodType("Multibanco"))
  }

  @Test
  fun mapPaymentMethodType_PayByBank_ReturnsString() {
    assertEquals("PayByBank", mapPaymentMethodType(PaymentMethod.Type.PayByBank))
  }

  @Test
  fun mapToPaymentMethodType_PayByBank_ReturnsType() {
    assertEquals(PaymentMethod.Type.PayByBank, mapToPaymentMethodType("PayByBank"))
  }

  @Test
  fun mapNextAction_DisplayMultibancoDetails_ReturnsVoucherUrl() {
    val result =
      mapNextAction(
        StripeIntent.NextActionType.DisplayMultibancoDetails,
        StripeIntent.NextActionData.DisplayMultibancoDetails(
          hostedVoucherUrl = "https://payments.stripe.com/multibanco/voucher",
        ),
      )

    assertNotNull(result)
    assertEquals("multibanco", result?.getString("type"))
    assertEquals(
      "https://payments.stripe.com/multibanco/voucher",
      result?.getString("voucherURL"),
    )
  }

  @Test
  fun mapNextAction_AwaitAuthorization_ReturnsNull() {
    val result =
      mapNextAction(
        StripeIntent.NextActionType.AwaitAuthorization,
        StripeIntent.NextActionData.AwaitAuthorization,
      )

    assertNull(result)
  }

  @Test
  fun mapNextAction_MbWayAwaitAuthorization_ReturnsNull() {
    val result =
      mapNextAction(
        StripeIntent.NextActionType.MbWayAwaitAuthorization,
        StripeIntent.NextActionData.MbWayAwaitAuthorization,
      )

    assertNull(result)
  }

  @Test
  fun mapNextAction_DisplayPixDetails_ReturnsNull() {
    val result =
      mapNextAction(
        StripeIntent.NextActionType.DisplayPixDetails,
        StripeIntent.NextActionData.DisplayPixDetails(
          data = "pix-qr-code-data",
          imageUrlPng = "https://payments.stripe.com/pix/qr.png",
          imageUrlSvg = "https://payments.stripe.com/pix/qr.svg",
          expiresAt = 1_800_000_000L,
          hostedInstructionsUrl = "https://payments.stripe.com/pix/instructions",
        ),
      )

    assertNull(result)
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
    val tokenMap =
      Arguments.createMap().apply {
        putString("key", "value")
      }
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
}

@RunWith(RobolectricTestRunner::class)
@Config(shadows = [ShadowArguments::class])
class IntentStatusMappersTest {
  @Test
  fun intentAndCaptureMappersCoverEachBranch() {
    assertThat(mapIntentStatus(StripeIntent.Status.Succeeded)).isEqualTo("Succeeded")
    assertThat(mapIntentStatus(StripeIntent.Status.RequiresPaymentMethod)).isEqualTo("RequiresPaymentMethod")
    assertThat(mapIntentStatus(StripeIntent.Status.RequiresConfirmation)).isEqualTo("RequiresConfirmation")
    assertThat(mapIntentStatus(StripeIntent.Status.Canceled)).isEqualTo("Canceled")
    assertThat(mapIntentStatus(StripeIntent.Status.Processing)).isEqualTo("Processing")
    assertThat(mapIntentStatus(StripeIntent.Status.RequiresAction)).isEqualTo("RequiresAction")
    assertThat(mapIntentStatus(StripeIntent.Status.RequiresCapture)).isEqualTo("RequiresCapture")
    assertThat(mapIntentStatus(null)).isEqualTo("Unknown")
    assertThat(mapCaptureMethod(PaymentIntent.CaptureMethod.Automatic)).isEqualTo("Automatic")
    assertThat(mapCaptureMethod(PaymentIntent.CaptureMethod.Manual)).isEqualTo("Manual")
    assertThat(mapCaptureMethod(null)).isEqualTo("Unknown")
    assertThat(mapConfirmationMethod(PaymentIntent.ConfirmationMethod.Automatic)).isEqualTo("Automatic")
    assertThat(mapConfirmationMethod(PaymentIntent.ConfirmationMethod.Manual)).isEqualTo("Manual")
    assertThat(mapConfirmationMethod(null)).isEqualTo("Unknown")
  }
}
