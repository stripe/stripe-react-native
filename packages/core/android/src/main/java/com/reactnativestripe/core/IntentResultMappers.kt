package com.reactnativestripe.core

import android.annotation.SuppressLint
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.stripe.android.model.CardBrand
import com.stripe.android.model.MicrodepositType
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.SetupIntent
import com.stripe.android.model.StripeIntent
import com.stripe.android.model.StripeIntent.NextActionData
import com.stripe.android.model.StripeIntent.NextActionType

/**
 * PaymentIntent and SetupIntent dictionaries in the shape the payments package
 * returns. Financial connections calls these. The payments package keeps its
 * own copy so its mappers are unchanged.
 */
private const val SECONDS_TO_MILLIS = 1000

fun mapIntentStatus(status: StripeIntent.Status?): String =
  when (status) {
    StripeIntent.Status.Succeeded -> "Succeeded"
    StripeIntent.Status.RequiresPaymentMethod -> "RequiresPaymentMethod"
    StripeIntent.Status.RequiresConfirmation -> "RequiresConfirmation"
    StripeIntent.Status.Canceled -> "Canceled"
    StripeIntent.Status.Processing -> "Processing"
    StripeIntent.Status.RequiresAction -> "RequiresAction"
    StripeIntent.Status.RequiresCapture -> "RequiresCapture"
    else -> "Unknown"
  }

fun mapCaptureMethod(captureMethod: PaymentIntent.CaptureMethod?): String =
  when (captureMethod) {
    PaymentIntent.CaptureMethod.Automatic -> "Automatic"
    PaymentIntent.CaptureMethod.Manual -> "Manual"
    else -> "Unknown"
  }

fun mapConfirmationMethod(confirmationMethod: PaymentIntent.ConfirmationMethod?): String =
  when (confirmationMethod) {
    PaymentIntent.ConfirmationMethod.Automatic -> "Automatic"
    PaymentIntent.ConfirmationMethod.Manual -> "Manual"
    else -> "Unknown"
  }

fun mapIntentShipping(shipping: PaymentIntent.Shipping): WritableMap {
  val map: WritableMap = Arguments.createMap()
  val address: WritableMap = Arguments.createMap()
  address.putString("city", shipping.address.city)
  address.putString("country", shipping.address.country)
  address.putString("line1", shipping.address.line1)
  address.putString("line2", shipping.address.line2)
  address.putString("postalCode", shipping.address.postalCode)
  address.putString("state", shipping.address.state)
  map.putMap("address", address)
  map.putString("name", shipping.name)
  map.putString("carrier", shipping.carrier)
  map.putString("phone", shipping.phone)
  map.putString("trackingNumber", shipping.trackingNumber)
  return map
}

fun mapCardBrand(brand: CardBrand?): String =
  when (brand) {
    CardBrand.AmericanExpress -> "AmericanExpress"
    CardBrand.DinersClub -> "DinersClub"
    CardBrand.Discover -> "Discover"
    CardBrand.JCB -> "JCB"
    CardBrand.MasterCard -> "MasterCard"
    CardBrand.UnionPay -> "UnionPay"
    CardBrand.Visa -> "Visa"
    CardBrand.Unknown -> "Unknown"
    else -> "Unknown"
  }

fun mapPaymentMethodType(type: PaymentMethod.Type?): String =
  when (type) {
    PaymentMethod.Type.AfterpayClearpay -> "AfterpayClearpay"
    PaymentMethod.Type.Alipay -> "Alipay"
    PaymentMethod.Type.Alma -> "Alma"
    PaymentMethod.Type.AuBecsDebit -> "AuBecsDebit"
    PaymentMethod.Type.BacsDebit -> "BacsDebit"
    PaymentMethod.Type.Bancontact -> "Bancontact"
    PaymentMethod.Type.Billie -> "Billie"
    PaymentMethod.Type.Card -> "Card"
    PaymentMethod.Type.CardPresent -> "CardPresent"
    PaymentMethod.Type.Eps -> "Eps"
    PaymentMethod.Type.Fpx -> "Fpx"
    PaymentMethod.Type.GrabPay -> "GrabPay"
    PaymentMethod.Type.Ideal -> "Ideal"
    PaymentMethod.Type.Netbanking -> "Netbanking"
    PaymentMethod.Type.Multibanco -> "Multibanco"
    PaymentMethod.Type.Oxxo -> "Oxxo"
    PaymentMethod.Type.P24 -> "P24"
    PaymentMethod.Type.SepaDebit -> "SepaDebit"
    PaymentMethod.Type.WeChatPay -> "WeChatPay"
    PaymentMethod.Type.Klarna -> "Klarna"
    PaymentMethod.Type.USBankAccount -> "USBankAccount"
    PaymentMethod.Type.PayPal -> "PayPal"
    PaymentMethod.Type.Affirm -> "Affirm"
    PaymentMethod.Type.CashAppPay -> "CashApp"
    PaymentMethod.Type.RevolutPay -> "RevolutPay"
    PaymentMethod.Type.PayByBank -> "PayByBank"
    PaymentMethod.Type.Twint -> "Twint"
    PaymentMethod.Type.Link -> "Link"
    else -> "Unknown"
  }

fun mapFromBillingDetails(billingDetails: PaymentMethod.BillingDetails?): WritableMap {
  val details: WritableMap = Arguments.createMap()
  val address: WritableMap = Arguments.createMap()
  address.putString("country", billingDetails?.address?.country)
  address.putString("city", billingDetails?.address?.city)
  address.putString("line1", billingDetails?.address?.line1)
  address.putString("line2", billingDetails?.address?.line2)
  address.putString("postalCode", billingDetails?.address?.postalCode)
  address.putString("state", billingDetails?.address?.state)
  details.putString("email", billingDetails?.email)
  details.putString("phone", billingDetails?.phone)
  details.putString("name", billingDetails?.name)
  details.putMap("address", address)
  return details
}

fun mapFromUSBankAccountHolderType(type: PaymentMethod.USBankAccount.USBankAccountHolderType?): String =
  when (type) {
    PaymentMethod.USBankAccount.USBankAccountHolderType.COMPANY -> "Company"
    PaymentMethod.USBankAccount.USBankAccountHolderType.INDIVIDUAL -> "Individual"
    else -> "Unknown"
  }

fun mapFromUSBankAccountType(type: PaymentMethod.USBankAccount.USBankAccountType?): String =
  when (type) {
    PaymentMethod.USBankAccount.USBankAccountType.CHECKING -> "Checking"
    PaymentMethod.USBankAccount.USBankAccountType.SAVINGS -> "Savings"
    else -> "Unknown"
  }

fun mapFromPaymentMethod(paymentMethod: PaymentMethod): WritableMap {
  val pm: WritableMap = Arguments.createMap()
  pm.putString("id", paymentMethod.id)
  pm.putString("paymentMethodType", mapPaymentMethodType(paymentMethod.type))
  pm.putBoolean("livemode", paymentMethod.liveMode)
  pm.putString("customerId", paymentMethod.customerId)
  pm.putMap("billingDetails", mapFromBillingDetails(paymentMethod.billingDetails))
  pm.putMap(
    "Card",
    Arguments.createMap().also {
      it.putString("brand", mapCardBrand(paymentMethod.card?.brand))
      it.putString("country", paymentMethod.card?.country)
      paymentMethod.card?.expiryYear?.let { year -> it.putInt("expYear", year) }
      paymentMethod.card?.expiryMonth?.let { month -> it.putInt("expMonth", month) }
      it.putString("funding", paymentMethod.card?.funding)
      it.putString("last4", paymentMethod.card?.last4)
      it.putString("fingerprint", paymentMethod.card?.fingerprint)
      it.putString("preferredNetwork", paymentMethod.card?.networks?.preferred)
      it.putArray("availableNetworks", mapFromStringList(paymentMethod.card?.networks?.available))
      it.putMap(
        "threeDSecureUsage",
        Arguments.createMap().also { threeDSecureUsageMap ->
          threeDSecureUsageMap.putBoolean(
            "isSupported",
            paymentMethod.card?.threeDSecureUsage?.isSupported ?: false,
          )
        },
      )
    },
  )
  pm.putMap(
    "SepaDebit",
    Arguments.createMap().also {
      it.putString("bankCode", paymentMethod.sepaDebit?.bankCode)
      it.putString("country", paymentMethod.sepaDebit?.country)
      it.putString("fingerprint", paymentMethod.sepaDebit?.fingerprint)
      it.putString("last4", paymentMethod.sepaDebit?.branchCode)
    },
  )
  pm.putMap(
    "BacsDebit",
    Arguments.createMap().also {
      it.putString("fingerprint", paymentMethod.bacsDebit?.fingerprint)
      it.putString("last4", paymentMethod.bacsDebit?.last4)
      it.putString("sortCode", paymentMethod.bacsDebit?.sortCode)
    },
  )
  pm.putMap(
    "AuBecsDebit",
    Arguments.createMap().also {
      it.putString("bsbNumber", paymentMethod.bacsDebit?.sortCode)
      it.putString("fingerprint", paymentMethod.bacsDebit?.fingerprint)
      it.putString("last4", paymentMethod.bacsDebit?.last4)
    },
  )
  pm.putMap(
    "Ideal",
    Arguments.createMap().also {
      it.putString("bankName", paymentMethod.ideal?.bank)
      it.putString("bankIdentifierCode", paymentMethod.ideal?.bankIdentifierCode)
    },
  )
  pm.putMap(
    "Fpx",
    Arguments.createMap().also {
      it.putString("accountHolderType", paymentMethod.fpx?.accountHolderType)
      it.putString("bank", paymentMethod.fpx?.bank)
    },
  )
  pm.putMap(
    "USBankAccount",
    Arguments.createMap().also {
      it.putString("routingNumber", paymentMethod.usBankAccount?.routingNumber)
      it.putString(
        "accountType",
        mapFromUSBankAccountType(paymentMethod.usBankAccount?.accountType),
      )
      it.putString(
        "accountHolderType",
        mapFromUSBankAccountHolderType(paymentMethod.usBankAccount?.accountHolderType),
      )
      it.putString("last4", paymentMethod.usBankAccount?.last4)
      it.putString("bankName", paymentMethod.usBankAccount?.bankName)
      it.putString("linkedAccount", paymentMethod.usBankAccount?.financialConnectionsAccount)
      it.putString("fingerprint", paymentMethod.usBankAccount?.fingerprint)
      it.putString("preferredNetworks", paymentMethod.usBankAccount?.networks?.preferred)
      it.putArray(
        "supportedNetworks",
        mapFromStringList(paymentMethod.usBankAccount?.networks?.supported),
      )
    },
  )
  return pm
}

fun mapFromPaymentIntentResult(paymentIntent: PaymentIntent): WritableMap {
  val map: WritableMap = Arguments.createMap()
  map.putString("id", paymentIntent.id)
  map.putString("clientSecret", paymentIntent.clientSecret)
  map.putBoolean("livemode", paymentIntent.isLiveMode)
  map.putString("paymentMethodId", paymentIntent.paymentMethodId)
  map.putMap(
    "paymentMethod",
    paymentIntent.paymentMethod?.let { mapFromPaymentMethod(it) } ?: run { null },
  )
  map.putString("receiptEmail", paymentIntent.receiptEmail)
  map.putString("currency", paymentIntent.currency)
  map.putString("status", mapIntentStatus(paymentIntent.status))
  map.putString("description", paymentIntent.description)
  map.putString("receiptEmail", paymentIntent.receiptEmail)
  map.putString("created", convertToUnixTimestamp(paymentIntent.created))
  map.putString("captureMethod", mapCaptureMethod(paymentIntent.captureMethod))
  map.putString("confirmationMethod", mapConfirmationMethod(paymentIntent.confirmationMethod))
  map.putMap(
    "nextAction",
    mapNextAction(paymentIntent.nextActionType, paymentIntent.nextActionData),
  )
  map.putNull("lastPaymentError")
  map.putNull("shipping")
  map.putNull("amount")
  map.putNull("canceledAt")

  paymentIntent.lastPaymentError?.let {
    val paymentError: WritableMap = Arguments.createMap()
    paymentError.putString("code", it.code)
    paymentError.putString("message", it.message)
    paymentError.putString("type", mapFromPaymentIntentLastErrorType(it.type))
    paymentError.putString("declineCode", it.declineCode)
    paymentIntent.lastPaymentError?.paymentMethod?.let { paymentMethod ->
      paymentError.putMap("paymentMethod", mapFromPaymentMethod(paymentMethod))
    }
    map.putMap("lastPaymentError", paymentError)
  }

  paymentIntent.shipping?.let { map.putMap("shipping", mapIntentShipping(it)) }
  paymentIntent.amount?.let { map.putDouble("amount", it.toDouble()) }
  map.putString("canceledAt", convertToUnixTimestamp(paymentIntent.canceledAt))
  return map
}

@SuppressLint("RestrictedApi")
fun mapFromMicrodepositType(type: MicrodepositType): String =
  when (type) {
    MicrodepositType.AMOUNTS -> "amounts"
    MicrodepositType.DESCRIPTOR_CODE -> "descriptorCode"
    else -> "unknown"
  }

@SuppressLint("RestrictedApi")
fun mapNextAction(
  type: NextActionType?,
  data: NextActionData?,
): WritableMap? {
  val nextActionMap = Arguments.createMap()
  when (type) {
    NextActionType.RedirectToUrl -> {
      (data as? NextActionData.RedirectToUrl)?.let {
        nextActionMap.putString("type", "urlRedirect")
        nextActionMap.putString("redirectUrl", it.url.toString())
      }
    }
    NextActionType.VerifyWithMicrodeposits -> {
      (data as? NextActionData.VerifyWithMicrodeposits)?.let {
        nextActionMap.putString("type", "verifyWithMicrodeposits")
        // Unix seconds. Matches payments, which stringifies this Long.
        nextActionMap.putString("arrivalDate", it.arrivalDate.toString())
        nextActionMap.putString("redirectUrl", it.hostedVerificationUrl)
        nextActionMap.putString("microdepositType", mapFromMicrodepositType(it.microdepositType))
      }
    }
    NextActionType.DisplayOxxoDetails -> {
      (data as? NextActionData.DisplayOxxoDetails)?.let {
        nextActionMap.putString("type", "oxxoVoucher")
        nextActionMap.putInt("expiration", it.expiresAfter)
        nextActionMap.putString("voucherURL", it.hostedVoucherUrl)
        nextActionMap.putString("voucherNumber", it.number)
      }
    }
    NextActionType.WeChatPayRedirect -> {
      (data as? NextActionData.WeChatPayRedirect)?.let {
        nextActionMap.putString("type", "weChatRedirect")
        nextActionMap.putString("redirectUrl", it.weChat.qrCodeUrl)
      }
    }
    NextActionType.AlipayRedirect -> {
      return null
    }
    NextActionType.CashAppRedirect,
    NextActionType.BlikAuthorize,
    NextActionType.UseStripeSdk,
    NextActionType.AwaitAuthorization,
    NextActionType.MbWayAwaitAuthorization,
    NextActionType.DisplayPayNowDetails,
    NextActionType.DisplayPromptPayDetails,
    NextActionType.DisplayPixDetails,
    null,
    -> {
      return null
    }
    NextActionType.DisplayBoletoDetails -> {
      (data as? NextActionData.DisplayBoletoDetails)?.let {
        nextActionMap.putString("type", "boletoVoucher")
        nextActionMap.putString("voucherURL", it.hostedVoucherUrl)
      }
    }
    NextActionType.DisplayKonbiniDetails -> {
      (data as? NextActionData.DisplayKonbiniDetails)?.let {
        nextActionMap.putString("type", "konbiniVoucher")
        nextActionMap.putString("voucherURL", it.hostedVoucherUrl)
      }
    }
    NextActionType.SwishRedirect -> {
      (data as? NextActionData.SwishRedirect)?.let {
        nextActionMap.putString("type", "swishRedirect")
        nextActionMap.putString("mobileAuthUrl", it.mobileAuthUrl)
      }
    }
    NextActionType.DisplayMultibancoDetails -> {
      (data as? NextActionData.DisplayMultibancoDetails)?.let {
        nextActionMap.putString("type", "multibanco")
        nextActionMap.putString("voucherURL", it.hostedVoucherUrl)
      }
    }
  }
  return nextActionMap
}

fun mapFromPaymentIntentLastErrorType(errorType: PaymentIntent.Error.Type?): String? =
  when (errorType) {
    PaymentIntent.Error.Type.ApiConnectionError -> "api_connection_error"
    PaymentIntent.Error.Type.AuthenticationError -> "authentication_error"
    PaymentIntent.Error.Type.ApiError -> "api_error"
    PaymentIntent.Error.Type.CardError -> "card_error"
    PaymentIntent.Error.Type.IdempotencyError -> "idempotency_error"
    PaymentIntent.Error.Type.InvalidRequestError -> "invalid_request_error"
    PaymentIntent.Error.Type.RateLimitError -> "rate_limit_error"
    else -> null
  }

fun mapFromSetupIntentLastErrorType(errorType: SetupIntent.Error.Type?): String? =
  when (errorType) {
    SetupIntent.Error.Type.ApiConnectionError -> "api_connection_error"
    SetupIntent.Error.Type.AuthenticationError -> "authentication_error"
    SetupIntent.Error.Type.ApiError -> "api_error"
    SetupIntent.Error.Type.CardError -> "card_error"
    SetupIntent.Error.Type.IdempotencyError -> "idempotency_error"
    SetupIntent.Error.Type.InvalidRequestError -> "invalid_request_error"
    SetupIntent.Error.Type.RateLimitError -> "rate_limit_error"
    else -> null
  }

fun mapFromSetupIntentResult(setupIntent: SetupIntent): WritableMap {
  val map: WritableMap = Arguments.createMap()
  val paymentMethodTypes: WritableArray = Arguments.createArray()
  map.putString("id", setupIntent.id)
  map.putString("status", mapIntentStatus(setupIntent.status))
  map.putString("description", setupIntent.description)
  map.putBoolean("livemode", setupIntent.isLiveMode)
  map.putString("clientSecret", setupIntent.clientSecret)
  map.putString("paymentMethodId", setupIntent.paymentMethodId)
  map.putMap(
    "paymentMethod",
    setupIntent.paymentMethod?.let { mapFromPaymentMethod(it) } ?: run { null },
  )
  map.putString("usage", mapSetupIntentUsage(setupIntent.usage))
  map.putString("created", convertToUnixTimestamp(setupIntent.created))
  map.putMap("nextAction", mapNextAction(setupIntent.nextActionType, setupIntent.nextActionData))
  setupIntent.lastSetupError?.let {
    val setupError: WritableMap = Arguments.createMap()
    setupError.putString("code", it.code)
    setupError.putString("message", it.message)
    setupError.putString("type", mapFromSetupIntentLastErrorType(it.type))
    setupError.putString("declineCode", it.declineCode)
    setupIntent.lastSetupError?.paymentMethod?.let { paymentMethod ->
      setupError.putMap("paymentMethod", mapFromPaymentMethod(paymentMethod))
    }
    map.putMap("lastSetupError", setupError)
  }
  for (code in setupIntent.paymentMethodTypes) {
    PaymentMethod.Type.fromCode(code)?.let {
      paymentMethodTypes.pushString(mapPaymentMethodType(it))
    }
  }
  map.putArray("paymentMethodTypes", paymentMethodTypes)
  return map
}

fun mapSetupIntentUsage(type: StripeIntent.Usage?): String =
  when (type) {
    StripeIntent.Usage.OffSession -> "OffSession"
    StripeIntent.Usage.OnSession -> "OnSession"
    StripeIntent.Usage.OneTime -> "OneTime"
    else -> "Unknown"
  }

private fun convertToUnixTimestamp(timestamp: Long): String = (timestamp * SECONDS_TO_MILLIS).toString()

private fun mapFromStringList(list: Collection<String>?): WritableArray? =
  list?.let { networks ->
    Arguments.createArray().also { arr -> networks.forEach { arr.pushString(it) } }
  }
