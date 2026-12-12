package com.reactnativestripesdk.utils

import com.stripe.android.model.PaymentIntent
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class PaymentIntentErrorTest {
  @Test
  fun createError_mapsPaymentIntentError() {
    val error = paymentIntentError()
    val details = createError("Failed", error).getMap("error")!!

    assertEquals("Failed", details.getString("code"))
    assertEquals("Your card was declined.", details.getString("message"))
    assertEquals("Your card was declined.", details.getString("localizedMessage"))
    assertEquals("insufficient_funds", details.getString("declineCode"))
    assertEquals(PaymentIntent.Error.Type.CardError.code, details.getString("type"))
    assertEquals("card_declined", details.getString("stripeErrorCode"))
  }

  // The Error constructor is internal in stripe-android.
  private fun paymentIntentError(): PaymentIntent.Error {
    val constructor =
      PaymentIntent.Error::class.java.declaredConstructors.first { candidate ->
        candidate.parameterCount == 8
      }
    constructor.isAccessible = true
    val result =
      constructor.newInstance(
        null,
        "card_declined",
        "insufficient_funds",
        null,
        "Your card was declined.",
        null,
        null,
        PaymentIntent.Error.Type.CardError,
      )
    check(result is PaymentIntent.Error) {
      "Reflective ${result.javaClass.name} is not PaymentIntent.Error."
    }
    return result
  }
}
