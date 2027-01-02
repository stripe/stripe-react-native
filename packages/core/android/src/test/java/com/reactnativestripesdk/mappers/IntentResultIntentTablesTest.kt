package com.reactnativestripesdk.mappers

import android.annotation.SuppressLint
import android.net.Uri
import com.facebook.react.bridge.Arguments
import com.facebook.testutils.shadows.ShadowArguments
import com.reactnativestripesdk.utils.createResult
import com.reactnativestripesdk.utils.mapFromPaymentIntentLastErrorType
import com.reactnativestripesdk.utils.mapFromPaymentIntentResult
import com.reactnativestripesdk.utils.mapFromPaymentMethod
import com.reactnativestripesdk.utils.mapFromSetupIntentLastErrorType
import com.reactnativestripesdk.utils.mapFromSetupIntentResult
import com.reactnativestripesdk.utils.mapIntentShipping
import com.reactnativestripesdk.utils.mapNextAction
import com.reactnativestripesdk.utils.mapSetupIntentUsage
import com.stripe.android.model.Address
import com.stripe.android.model.MicrodepositType
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.SetupIntent
import com.stripe.android.model.StripeIntent
import com.stripe.android.model.WeChat
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@SuppressLint("RestrictedApi")
@RunWith(RobolectricTestRunner::class)
@Config(shadows = [ShadowArguments::class])
class IntentResultIntentTablesTest {
  @Test
  fun mapFromPaymentMethod_mapsEmptySepaAndBacs() {
    val empty = mapFromPaymentMethod(PaymentMethod.Builder().setId("pm_empty").build())
    assertEquals("Unknown", empty.getString("paymentMethodType"))
    assertEquals("Unknown", empty.getMap("Card")?.getString("brand"))
    assertEquals("Unknown", empty.getMap("USBankAccount")?.getString("accountType"))

    val sepa =
      mapFromPaymentMethod(
        PaymentMethod
          .Builder()
          .setId("pm_sepa")
          .setType(PaymentMethod.Type.SepaDebit)
          .setSepaDebit(
            PaymentMethod.SepaDebit("37040044", "123", "DE", "fp_sepa", "3000"),
          ).build(),
      )
    assertEquals("SepaDebit", sepa.getString("paymentMethodType"))
    assertEquals("37040044", sepa.getMap("SepaDebit")?.getString("bankCode"))
    assertEquals("DE", sepa.getMap("SepaDebit")?.getString("country"))
    assertEquals("fp_sepa", sepa.getMap("SepaDebit")?.getString("fingerprint"))
    assertEquals("3000", sepa.getMap("SepaDebit")?.getString("last4"))

    val bacs =
      mapFromPaymentMethod(
        PaymentMethod
          .Builder()
          .setId("pm_bacs")
          .setType(PaymentMethod.Type.BacsDebit)
          .setBacsDebit(PaymentMethod.BacsDebit("fp_bacs", "4321", "108800"))
          .build(),
      )
    assertEquals("BacsDebit", bacs.getString("paymentMethodType"))
    assertEquals("108800", bacs.getMap("BacsDebit")?.getString("sortCode"))
    assertEquals("4321", bacs.getMap("BacsDebit")?.getString("last4"))
    assertEquals("fp_bacs", bacs.getMap("BacsDebit")?.getString("fingerprint"))
  }

  @Test
  fun mapFromPaymentMethod_mapsAuBecsDebit() {
    val auBecs =
      mapFromPaymentMethod(
        PaymentMethod
          .Builder()
          .setId("pm_aubecs")
          .setType(PaymentMethod.Type.AuBecsDebit)
          .setAuBecsDebit(PaymentMethod.AuBecsDebit("000000", "fp_aubecs", "3456"))
          .setBacsDebit(PaymentMethod.BacsDebit("fp_bacs", "4321", "108800"))
          .build(),
      )
    assertEquals("AuBecsDebit", auBecs.getString("paymentMethodType"))
    assertEquals("000000", auBecs.getMap("AuBecsDebit")?.getString("bsbNumber"))
    assertEquals("fp_aubecs", auBecs.getMap("AuBecsDebit")?.getString("fingerprint"))
    assertEquals("3456", auBecs.getMap("AuBecsDebit")?.getString("last4"))
  }

  @Test
  fun mapFromPaymentMethod_mapsIdealAndFpx() {
    val ideal =
      mapFromPaymentMethod(
        PaymentMethod.fromJson(
          JSONObject(
            """
            {
              "id": "pm_ideal",
              "object": "payment_method",
              "type": "ideal",
              "ideal": { "bank": "ING", "bic": "INGBNL2A" }
            }
            """.trimIndent(),
          ),
        )!!,
      )
    assertEquals("ING", ideal.getMap("Ideal")?.getString("bankName"))
    assertEquals("INGBNL2A", ideal.getMap("Ideal")?.getString("bankIdentifierCode"))

    val fpx =
      mapFromPaymentMethod(
        PaymentMethod.fromJson(
          JSONObject(
            """
            {
              "id": "pm_fpx",
              "object": "payment_method",
              "type": "fpx",
              "fpx": { "bank": "maybank", "account_holder_type": "individual" }
            }
            """.trimIndent(),
          ),
        )!!,
      )
    assertEquals("maybank", fpx.getMap("Fpx")?.getString("bank"))
    assertEquals("individual", fpx.getMap("Fpx")?.getString("accountHolderType"))
  }

  @Test
  fun createResult_mergesNestedAdditionalFields() {
    val value = Arguments.createMap().apply { putString("id", "pi_1") }
    val result =
      createResult(
        "paymentIntent",
        value,
        mapOf(
          "flag" to true,
          "count" to 2,
          "ratio" to 1.5,
          "note" to "ok",
          "missing" to null,
          "nested" to mapOf("city" to "Austin"),
          "list" to listOf("a", 1, null, true, mapOf("k" to "v"), listOf("z")),
          "other" to StringBuilder("x"),
        ) as Map<String, Any>,
      )
    assertEquals("pi_1", result.getMap("paymentIntent")?.getString("id"))
    assertEquals(true, result.getBoolean("flag"))
    assertEquals(2, result.getInt("count"))
    assertEquals("ok", result.getString("note"))
    assertTrue(result.isNull("missing"))
    assertEquals("Austin", result.getMap("nested")?.getString("city"))
    assertEquals("a", result.getArray("list")?.getString(0))
    assertEquals("x", result.getString("other"))
  }

  @Test
  fun shippingAndErrorTypeMappers_coverKnownAndUnknown() {
    val shipping =
      PaymentIntent.Shipping(
        Address("Austin", "US", "1 Main", "Apt 2", "78701", "TX"),
        "UPS",
        "Jane",
        "555",
        "1Z",
      )
    val mapped = mapIntentShipping(shipping)
    assertEquals("Austin", mapped.getMap("address")?.getString("city"))
    assertEquals("Jane", mapped.getString("name"))
    assertEquals("UPS", mapped.getString("carrier"))
    assertEquals("1Z", mapped.getString("trackingNumber"))

    val piTypes =
      listOf(
        PaymentIntent.Error.Type.ApiConnectionError to "api_connection_error",
        PaymentIntent.Error.Type.AuthenticationError to "authentication_error",
        PaymentIntent.Error.Type.ApiError to "api_error",
        PaymentIntent.Error.Type.CardError to "card_error",
        PaymentIntent.Error.Type.IdempotencyError to "idempotency_error",
        PaymentIntent.Error.Type.InvalidRequestError to "invalid_request_error",
        PaymentIntent.Error.Type.RateLimitError to "rate_limit_error",
        null to null,
      )
    for ((type, expected) in piTypes) {
      assertEquals(expected, mapFromPaymentIntentLastErrorType(type))
    }

    val siTypes =
      listOf(
        SetupIntent.Error.Type.ApiConnectionError to "api_connection_error",
        SetupIntent.Error.Type.CardError to "card_error",
        null to null,
      )
    for ((type, expected) in siTypes) {
      assertEquals(expected, mapFromSetupIntentLastErrorType(type))
    }

    assertEquals("OffSession", mapSetupIntentUsage(StripeIntent.Usage.OffSession))
    assertEquals("OnSession", mapSetupIntentUsage(StripeIntent.Usage.OnSession))
    assertEquals("OneTime", mapSetupIntentUsage(StripeIntent.Usage.OneTime))
    assertEquals("Unknown", mapSetupIntentUsage(null))
  }

  @Test
  fun mapNextAction_returnsMappedFieldsOrNull() {
    val redirect =
      mapNextAction(
        StripeIntent.NextActionType.RedirectToUrl,
        StripeIntent.NextActionData.RedirectToUrl(Uri.parse("https://stripe.com/redirect"), null),
      )!!
    assertEquals("urlRedirect", redirect.getString("type"))
    assertEquals("https://stripe.com/redirect", redirect.getString("redirectUrl"))

    val micro =
      mapNextAction(
        StripeIntent.NextActionType.VerifyWithMicrodeposits,
        StripeIntent.NextActionData.VerifyWithMicrodeposits(
          1_700_000_000L,
          "https://stripe.com/verify",
          MicrodepositType.DESCRIPTOR_CODE,
        ),
      )!!
    assertEquals("verifyWithMicrodeposits", micro.getString("type"))
    assertEquals("descriptorCode", micro.getString("microdepositType"))
    assertEquals("https://stripe.com/verify", micro.getString("redirectUrl"))
    assertEquals("1700000000", micro.getString("arrivalDate"))

    val oxxo =
      mapNextAction(
        StripeIntent.NextActionType.DisplayOxxoDetails,
        StripeIntent.NextActionData.DisplayOxxoDetails(99, "123", "https://stripe.com/oxxo"),
      )!!
    assertEquals("oxxoVoucher", oxxo.getString("type"))
    assertEquals(99, oxxo.getInt("expiration"))
    assertEquals("https://stripe.com/oxxo", oxxo.getString("voucherURL"))
    assertEquals("123", oxxo.getString("voucherNumber"))

    val wechat =
      mapNextAction(
        StripeIntent.NextActionType.WeChatPayRedirect,
        StripeIntent.NextActionData.WeChatPayRedirect(
          WeChat(null, null, null, null, null, null, null, null, "https://stripe.com/wechat"),
        ),
      )!!
    assertEquals("weChatRedirect", wechat.getString("type"))
    assertEquals("https://stripe.com/wechat", wechat.getString("redirectUrl"))

    assertNull(mapNextAction(null, null))
  }

  @Test
  fun mapNextAction_mapsVouchersAndReturnsNullForUnsupportedTypes() {
    val boleto =
      mapNextAction(
        StripeIntent.NextActionType.DisplayBoletoDetails,
        StripeIntent.NextActionData.DisplayBoletoDetails("https://stripe.com/boleto"),
      )!!
    assertEquals("boletoVoucher", boleto.getString("type"))
    assertEquals("https://stripe.com/boleto", boleto.getString("voucherURL"))

    val konbini =
      mapNextAction(
        StripeIntent.NextActionType.DisplayKonbiniDetails,
        StripeIntent.NextActionData.DisplayKonbiniDetails("https://stripe.com/konbini"),
      )!!
    assertEquals("konbiniVoucher", konbini.getString("type"))
    assertEquals("https://stripe.com/konbini", konbini.getString("voucherURL"))

    val swish =
      mapNextAction(
        StripeIntent.NextActionType.SwishRedirect,
        StripeIntent.NextActionData.SwishRedirect("swish://pay"),
      )!!
    assertEquals("swishRedirect", swish.getString("type"))
    assertEquals("swish://pay", swish.getString("mobileAuthUrl"))

    assertNull(
      mapNextAction(
        StripeIntent.NextActionType.AlipayRedirect,
        null,
      ),
    )
    assertEquals("amounts", mapFromMicrodepositTypeName(MicrodepositType.AMOUNTS))
    assertEquals("unknown", mapFromMicrodepositTypeName(MicrodepositType.UNKNOWN))
  }

  @Test
  fun mapFromPaymentIntentResult_mapsFilledAndEmptyIntents() {
    val filled =
      PaymentIntent.fromJson(
        JSONObject(
          """
          {
            "id": "pi_filled",
            "object": "payment_intent",
            "client_secret": "pi_filled_secret_abc",
            "amount": 2500,
            "currency": "usd",
            "status": "requires_action",
            "livemode": false,
            "created": 1700000000,
            "canceled_at": 1700000100,
            "payment_method_types": ["card"],
            "capture_method": "manual",
            "confirmation_method": "manual",
            "description": "order 9",
            "receipt_email": "jane@example.com",
            "payment_method": { "id": "pm_filled", "object": "payment_method", "type": "card" },
            "shipping": {
              "name": "Jane",
              "address": { "city": "Austin", "country": "US", "line1": "1 Main", "postal_code": "78701", "state": "TX" }
            },
            "last_payment_error": {
              "type": "card_error",
              "code": "card_declined",
              "decline_code": "generic_decline",
              "message": "declined",
              "payment_method": { "id": "pm_err", "object": "payment_method", "type": "card" }
            },
            "next_action": {
              "type": "redirect_to_url",
              "redirect_to_url": { "url": "https://stripe.com/next" }
            }
          }
          """.trimIndent(),
        ),
      )!!
    val mapped = mapFromPaymentIntentResult(filled)
    assertEquals("pi_filled", mapped.getString("id"))
    assertEquals("RequiresAction", mapped.getString("status"))
    assertEquals("Manual", mapped.getString("captureMethod"))
    assertEquals("Manual", mapped.getString("confirmationMethod"))
    assertEquals(2500.0, mapped.getDouble("amount"), 0.0)
    assertEquals("1700000000000", mapped.getString("created"))
    assertEquals("1700000100000", mapped.getString("canceledAt"))
    assertEquals("Austin", mapped.getMap("shipping")?.getMap("address")?.getString("city"))
    assertEquals("card_error", mapped.getMap("lastPaymentError")?.getString("type"))
    assertEquals("pm_err", mapped.getMap("lastPaymentError")?.getMap("paymentMethod")?.getString("id"))
    assertEquals("urlRedirect", mapped.getMap("nextAction")?.getString("type"))
    assertEquals("pm_filled", mapped.getMap("paymentMethod")?.getString("id"))
  }

  @Test
  fun mapFromPaymentIntentResult_mapsAnIntentWithNoOptionalFields() {
    val empty =
      PaymentIntent.fromJson(
        JSONObject(
          """
          {
            "id": "pi_empty",
            "object": "payment_intent",
            "client_secret": "pi_empty_secret_abc",
            "amount": 100,
            "currency": "usd",
            "status": "requires_payment_method",
            "livemode": false,
            "created": 10,
            "payment_method_types": ["card"]
          }
          """.trimIndent(),
        ),
      )!!
    val mappedEmpty = mapFromPaymentIntentResult(empty)
    assertEquals("RequiresPaymentMethod", mappedEmpty.getString("status"))
    assertEquals(100.0, mappedEmpty.getDouble("amount"), 0.0)
    assertTrue(mappedEmpty.isNull("lastPaymentError"))
    assertTrue(mappedEmpty.isNull("shipping"))
    assertNull(mappedEmpty.getMap("paymentMethod"))
    assertNull(mappedEmpty.getString("canceledAt"))
    assertTrue(mappedEmpty.isNull("canceledAt"))
  }

  @Test
  fun mapFromSetupIntentResult_mapsTypesErrorAndUsage() {
    val setup =
      SetupIntent.fromJson(
        JSONObject(
          """
          {
            "id": "seti_1",
            "object": "setup_intent",
            "client_secret": "seti_1_secret_abc",
            "created": 1700000000,
            "livemode": false,
            "payment_method_types": ["card", "not-a-real-type"],
            "status": "succeeded",
            "usage": "off_session",
            "description": "save card",
            "payment_method": { "id": "pm_seti", "object": "payment_method", "type": "card" },
            "last_setup_error": {
              "type": "card_error",
              "code": "card_declined",
              "decline_code": "generic_decline",
              "message": "declined",
              "payment_method": { "id": "pm_seti_err", "object": "payment_method", "type": "card" }
            }
          }
          """.trimIndent(),
        ),
      )!!
    val mapped = mapFromSetupIntentResult(setup)
    assertEquals("seti_1", mapped.getString("id"))
    assertEquals("Succeeded", mapped.getString("status"))
    assertEquals("OffSession", mapped.getString("usage"))
    assertEquals("1700000000000", mapped.getString("created"))
    assertEquals("Card", mapped.getArray("paymentMethodTypes")?.getString(0))
    assertEquals(1, mapped.getArray("paymentMethodTypes")?.size())
    assertEquals("card_error", mapped.getMap("lastSetupError")?.getString("type"))
    assertEquals("pm_seti_err", mapped.getMap("lastSetupError")?.getMap("paymentMethod")?.getString("id"))
  }

  private fun mapFromMicrodepositTypeName(type: MicrodepositType): String =
    com.reactnativestripesdk.utils.mapFromMicrodepositType(type)
}
