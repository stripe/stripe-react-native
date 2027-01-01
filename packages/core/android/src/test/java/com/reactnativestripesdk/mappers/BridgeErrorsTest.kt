package com.reactnativestripesdk.mappers

import com.facebook.testutils.shadows.ShadowArguments
import com.reactnativestripesdk.utils.createCanceledError
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.createMissingInitError
import com.stripe.android.core.StripeError
import com.stripe.android.core.exception.APIException
import com.stripe.android.core.exception.AuthenticationException
import com.stripe.android.core.exception.InvalidRequestException
import com.stripe.android.exception.CardException
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.SetupIntent
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(shadows = [ShadowArguments::class])
class BridgeErrorsTest {
  @Test
  fun createError_paymentIntentError_mapsPresentAndMissingFields() {
    val intent =
      PaymentIntent.fromJson(
        JSONObject(
          """
          {
            "id": "pi_err",
            "object": "payment_intent",
            "client_secret": "pi_err_secret_abc",
            "status": "requires_payment_method",
            "last_payment_error": {
              "code": "card_declined",
              "decline_code": "generic_decline",
              "message": "Your card was declined.",
              "type": "card_error"
            }
          }
          """.trimIndent(),
        ),
      )
    val mapped = createError("Failed", intent!!.lastPaymentError).getMap("error")!!
    assertEquals("Failed", mapped.getString("code"))
    assertEquals("Your card was declined.", mapped.getString("message"))
    assertEquals("generic_decline", mapped.getString("declineCode"))
    assertEquals("card_error", mapped.getString("type"))
    assertEquals("card_declined", mapped.getString("stripeErrorCode"))

    val missing = createError("Failed", null as PaymentIntent.Error?).getMap("error")!!
    assertNull(missing.getString("message"))
    assertNull(missing.getString("type"))
  }

  @Test
  fun createError_setupIntentError_mapsPresentAndMissingFields() {
    val intent =
      SetupIntent.fromJson(
        JSONObject(
          """
          {
            "id": "seti_err",
            "object": "setup_intent",
            "client_secret": "seti_err_secret_abc",
            "created": 1,
            "livemode": false,
            "payment_method_types": ["card"],
            "status": "requires_payment_method",
            "last_setup_error": {
              "code": "setup_intent_authentication_failure",
              "message": "Authentication failed.",
              "type": "authentication_error",
              "payment_method": { "id": "pm_setup", "object": "payment_method", "type": "card" }
            }
          }
          """.trimIndent(),
        ),
      )
    val mapped = createError("Failed", intent!!.lastSetupError).getMap("error")!!
    assertEquals("Authentication failed.", mapped.getString("message"))
    assertEquals("authentication_error", mapped.getString("type"))
    assertEquals("setup_intent_authentication_failure", mapped.getString("stripeErrorCode"))
    assertNull(mapped.getString("declineCode"))

    val missing = createError("Failed", null as SetupIntent.Error?).getMap("error")!!
    assertNull(missing.getString("message"))
    assertNull(missing.getString("type"))
  }

  @Test
  fun createError_exceptions_mapStripeFieldsAndUnknownTypes() {
    val stripeError =
      StripeError(
        type = "card_error",
        message = "declined",
        code = "card_declined",
        param = null,
        declineCode = "insufficient_funds",
        charge = null,
        docUrl = null,
        extraFields = emptyMap(),
      )
    val cases =
      listOf(
        CardException(stripeError, "req_card"),
        InvalidRequestException(stripeError, "req_invalid", 400, null, null),
        AuthenticationException(stripeError, "req_auth"),
        APIException(stripeError, "req_api", 500, null, null),
      )
    for (error in cases) {
      val mapped = createError("Failed", error).getMap("error")!!
      assertEquals("insufficient_funds", mapped.getString("declineCode"))
      assertEquals("card_error", mapped.getString("type"))
      assertEquals("card_declined", mapped.getString("stripeErrorCode"))
    }

    val unknown = createError("Failed", IllegalStateException("plain failure")).getMap("error")!!
    assertEquals("plain failure", unknown.getString("message"))
    assertNull(unknown.getString("declineCode"))
    assertNull(unknown.getString("type"))
    assertNull(unknown.getString("stripeErrorCode"))
  }

  @Test
  fun createError_throwable_mapsExceptionAndNonException() {
    val fromException = createError("Failed", IllegalArgumentException("bad arg")).getMap("error")!!
    assertEquals("bad arg", fromException.getString("message"))

    val fromThrowable = createError("Failed", object : Throwable("native boom") {}).getMap("error")!!
    assertEquals("native boom", fromThrowable.getString("message"))
    assertNull(fromThrowable.getString("type"))
  }

  @Test
  fun createCanceledAndMissingInit_returnTheirCodesAndMessages() {
    val canceled = createCanceledError().getMap("error")!!
    assertEquals("Canceled", canceled.getString("code"))
    assertNull(canceled.getString("message"))

    val canceledWithMessage = createCanceledError("user canceled").getMap("error")!!
    assertEquals("user canceled", canceledWithMessage.getString("message"))

    val missing = createMissingInitError().getMap("error")!!
    assertEquals("Failed", missing.getString("code"))
    assertTrue(missing.getString("message")!!.contains("not been initialized"))
  }
}
