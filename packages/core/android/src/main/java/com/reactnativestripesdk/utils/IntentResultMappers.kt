package com.reactnativestripesdk.utils

import android.annotation.SuppressLint
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.stripe.android.model.BankAccount
import com.stripe.android.model.Card
import com.stripe.android.model.CardBrand
import com.stripe.android.model.MicrodepositType
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.SetupIntent
import com.stripe.android.model.StripeIntent
import com.stripe.android.model.StripeIntent.NextActionData
import com.stripe.android.model.StripeIntent.NextActionType
import com.stripe.android.model.Token

fun createResult(
  key: String,
  value: WritableMap,
  additionalFields: Map<String, Any>? = null,
): WritableMap {
  val map = Arguments.createMap()
  map.putMap(key, value)
  additionalFields?.let { map.merge(it.toReadableMap()) }
  return map
}

fun createCanAddCardResult(
  canAddCard: Boolean,
  status: String? = null,
  token: WritableMap? = null,
): WritableMap {
  val result = Arguments.createMap()
  val details = Arguments.createMap()
  result.putBoolean("canAddCard", canAddCard)
  if (status != null) {
    details.putString("status", status)
  }
  if (token != null) {
    details.putMap("token", token)
  }
  result.putMap("details", details)
  return result
}

internal fun mapIntentStatus(status: StripeIntent.Status?): String =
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

internal fun mapCaptureMethod(captureMethod: PaymentIntent.CaptureMethod?): String =
  when (captureMethod) {
    PaymentIntent.CaptureMethod.Automatic -> "Automatic"
    PaymentIntent.CaptureMethod.Manual -> "Manual"
    else -> "Unknown"
  }

internal fun mapConfirmationMethod(captureMethod: PaymentIntent.ConfirmationMethod?): String =
  when (captureMethod) {
    PaymentIntent.ConfirmationMethod.Automatic -> "Automatic"
    PaymentIntent.ConfirmationMethod.Manual -> "Manual"
    else -> "Unknown"
  }

internal fun mapIntentShipping(shipping: PaymentIntent.Shipping): WritableMap {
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

fun mapToPaymentMethodType(type: String?): PaymentMethod.Type? =
  when (type) {
    "Card" -> PaymentMethod.Type.Card
    "Ideal" -> PaymentMethod.Type.Ideal
    "Alipay" -> PaymentMethod.Type.Alipay
    "Alma" -> PaymentMethod.Type.Alma
    "AuBecsDebit" -> PaymentMethod.Type.AuBecsDebit
    "BacsDebit" -> PaymentMethod.Type.BacsDebit
    "Bancontact" -> PaymentMethod.Type.Bancontact
    "Billie" -> PaymentMethod.Type.Billie
    "AfterpayClearpay" -> PaymentMethod.Type.AfterpayClearpay
    "CardPresent" -> PaymentMethod.Type.CardPresent
    "Eps" -> PaymentMethod.Type.Eps
    "Fpx" -> PaymentMethod.Type.Fpx
    "GrabPay" -> PaymentMethod.Type.GrabPay
    "Netbanking" -> PaymentMethod.Type.Netbanking
    "Multibanco" -> PaymentMethod.Type.Multibanco
    "Oxxo" -> PaymentMethod.Type.Oxxo
    "P24" -> PaymentMethod.Type.P24
    "SepaDebit" -> PaymentMethod.Type.SepaDebit
    "WeChatPay" -> PaymentMethod.Type.WeChatPay
    "Klarna" -> PaymentMethod.Type.Klarna
    "USBankAccount" -> PaymentMethod.Type.USBankAccount
    "PayPal" -> PaymentMethod.Type.PayPal
    "Affirm" -> PaymentMethod.Type.Affirm
    "CashApp" -> PaymentMethod.Type.CashAppPay
    "RevolutPay" -> PaymentMethod.Type.RevolutPay
    "PayByBank" -> PaymentMethod.Type.PayByBank
    "Twint" -> PaymentMethod.Type.Twint
    "Link" -> PaymentMethod.Type.Link
    else -> null
  }

fun mapFromBillingDetails(billingDatails: PaymentMethod.BillingDetails?): WritableMap {
  val details: WritableMap = Arguments.createMap()
  val address: WritableMap = Arguments.createMap()

  address.putString("country", billingDatails?.address?.country)
  address.putString("city", billingDatails?.address?.city)
  address.putString("line1", billingDatails?.address?.line1)
  address.putString("line2", billingDatails?.address?.line2)
  address.putString("postalCode", billingDatails?.address?.postalCode)
  address.putString("state", billingDatails?.address?.state)

  details.putString("email", billingDatails?.email)
  details.putString("phone", billingDatails?.phone)
  details.putString("name", billingDatails?.name)
  details.putMap("address", address)

  return details
}

internal fun mapTokenType(type: Token.Type): String =
  when (type) {
    Token.Type.Account -> "Account"
    Token.Type.BankAccount -> "BankAccount"
    Token.Type.Card -> "Card"
    Token.Type.CvcUpdate -> "CvcUpdate"
    Token.Type.Person -> "Person"
    Token.Type.Pii -> "Pii"
  }

internal fun mapFromBankAccountType(type: BankAccount.Type?): String =
  when (type) {
    BankAccount.Type.Company -> "Company"
    BankAccount.Type.Individual -> "Individual"
    else -> "Unknown"
  }

internal fun mapFromBankAccountStatus(status: BankAccount.Status?): String =
  when (status) {
    BankAccount.Status.Errored -> "Errored"
    BankAccount.Status.New -> "New"
    BankAccount.Status.Validated -> "Validated"
    BankAccount.Status.VerificationFailed -> "VerificationFailed"
    BankAccount.Status.Verified -> "Verified"
    else -> "Unknown"
  }

internal fun mapFromBankAccount(bankAccount: BankAccount?): WritableMap? {
  if (bankAccount == null) {
    return null
  }

  val bankAccountMap: WritableMap = Arguments.createMap()
  bankAccountMap.putString("id", bankAccount.id)
  bankAccountMap.putString("bankName", bankAccount.bankName)
  bankAccountMap.putString("accountHolderName", bankAccount.accountHolderName)
  bankAccountMap.putString(
    "accountHolderType",
    mapFromBankAccountType(bankAccount.accountHolderType),
  )
  bankAccountMap.putString("currency", bankAccount.currency)
  bankAccountMap.putString("country", bankAccount.countryCode)
  bankAccountMap.putString("routingNumber", bankAccount.routingNumber)
  bankAccountMap.putString("status", mapFromBankAccountStatus(bankAccount.status))
  bankAccountMap.putString("fingerprint", bankAccount.fingerprint)
  bankAccountMap.putString("last4", bankAccount.last4)

  return bankAccountMap
}

internal fun mapFromUSBankAccountHolderType(type: PaymentMethod.USBankAccount.USBankAccountHolderType?): String =
  when (type) {
    PaymentMethod.USBankAccount.USBankAccountHolderType.COMPANY -> "Company"
    PaymentMethod.USBankAccount.USBankAccountHolderType.INDIVIDUAL -> "Individual"
    else -> "Unknown"
  }

internal fun mapFromUSBankAccountType(type: PaymentMethod.USBankAccount.USBankAccountType?): String =
  when (type) {
    PaymentMethod.USBankAccount.USBankAccountType.CHECKING -> "Checking"
    PaymentMethod.USBankAccount.USBankAccountType.SAVINGS -> "Savings"
    else -> "Unknown"
  }

internal fun mapFromCard(card: Card?): WritableMap? {
  val cardMap: WritableMap = Arguments.createMap()

  if (card == null) {
    return null
  }

  val address: WritableMap = Arguments.createMap()

  cardMap.putString("country", card.country)
  cardMap.putString("brand", mapCardBrand(card.brand))
  cardMap.putString("currency", card.currency)

  (card.expMonth)?.let { cardMap.putInt("expMonth", it) } ?: run { cardMap.putNull("expMonth") }

  (card.expYear)?.let { cardMap.putInt("expYear", it) } ?: run { cardMap.putNull("expYear") }

  cardMap.putString("id", card.id)
  cardMap.putString("last4", card.last4)
  cardMap.putString("funding", card.funding?.name)
  cardMap.putString("name", card.name)

  address.putString("city", card.addressCity)
  address.putString("country", card.addressCountry)
  address.putString("line1", card.addressLine1)
  address.putString("line2", card.addressLine2)
  address.putString("state", card.addressState)
  address.putString("postalCode", card.addressZip)

  cardMap.putMap("address", address)

  return cardMap
}

fun mapFromToken(token: Token): WritableMap {
  val tokenMap: WritableMap = Arguments.createMap()
  tokenMap.putString("id", token.id)
  tokenMap.putString("created", token.created.time.toString())
  tokenMap.putString("type", mapTokenType(token.type))
  tokenMap.putBoolean("livemode", token.livemode)
  tokenMap.putMap("bankAccount", mapFromBankAccount(token.bankAccount))
  tokenMap.putMap("card", mapFromCard(token.card))
  tokenMap.putBoolean("used", token.used)

  return tokenMap
}

private fun mapFromStringList(list: Collection<String>?): WritableArray? =
  list?.let { networks ->
    Arguments.createArray().also { arr -> networks.forEach { arr.pushString(it) } }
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
      it.putString("last4", paymentMethod.sepaDebit?.last4)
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
      it.putString("bsbNumber", paymentMethod.auBecsDebit?.bsbNumber)
      it.putString("fingerprint", paymentMethod.auBecsDebit?.fingerprint)
      it.putString("last4", paymentMethod.auBecsDebit?.last4)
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
  if (paymentIntent.canceledAt != 0L) {
    map.putString("canceledAt", convertToUnixTimestamp(paymentIntent.canceledAt))
  }
  return map
}

@SuppressLint("RestrictedApi")
internal fun mapFromMicrodepositType(type: MicrodepositType): String =
  when (type) {
    MicrodepositType.AMOUNTS -> "amounts"
    MicrodepositType.DESCRIPTOR_CODE -> "descriptorCode"
    else -> "unknown"
  }

@SuppressLint("RestrictedApi")
internal fun mapNextAction(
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
    NextActionType.AlipayRedirect -> { // TODO: Can't access, private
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
    NextActionType.DisplayPayNowDetails -> {
      (data as? NextActionData.DisplayPayNowDetails)?.let {
        nextActionMap.putString("type", "paynow")
        nextActionMap.putString("qrCodeUrl", it.qrCodeUrl)
      }
    }
  }
  return nextActionMap
}

internal fun mapFromPaymentIntentLastErrorType(errorType: PaymentIntent.Error.Type?): String? =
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

internal fun mapFromSetupIntentLastErrorType(errorType: SetupIntent.Error.Type?): String? =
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

fun getValOr(
  map: ReadableMap?,
  key: String,
  default: String? = "",
): String? =
  map?.let {
    if (it.hasKey(key)) it.getString(key) else default
  } ?: default

private fun convertToUnixTimestamp(timestamp: Long): String = (timestamp * SECONDS_TO_MILLIS).toString()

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

internal fun mapSetupIntentUsage(type: StripeIntent.Usage?): String =
  when (type) {
    StripeIntent.Usage.OffSession -> "OffSession"
    StripeIntent.Usage.OnSession -> "OnSession"
    StripeIntent.Usage.OneTime -> "OneTime"
    else -> "Unknown"
  }

private fun List<Any?>.toWritableArray(): WritableArray {
  val writableArray = Arguments.createArray()

  forEach { value ->
    @Suppress("UNCHECKED_CAST")
    when (value) {
      null -> writableArray.pushNull()
      is Boolean -> writableArray.pushBoolean(value)
      is Int -> writableArray.pushInt(value)
      is Double -> writableArray.pushDouble(value)
      is String -> writableArray.pushString(value)
      is Map<*, *> -> writableArray.pushMap((value as Map<String, Any?>).toReadableMap())
      is List<*> -> writableArray.pushArray(value.toWritableArray())
      else -> writableArray.pushString(value.toString())
    }
  }

  return writableArray
}

private fun Map<String, Any?>.toReadableMap(): ReadableMap {
  val writableMap = Arguments.createMap()

  forEach { (key, value) ->
    @Suppress("UNCHECKED_CAST")
    when (value) {
      null -> writableMap.putNull(key)
      is Boolean -> writableMap.putBoolean(key, value)
      is Int -> writableMap.putInt(key, value)
      is Double -> writableMap.putDouble(key, value)
      is String -> writableMap.putString(key, value)
      is Map<*, *> -> writableMap.putMap(key, (value as Map<String, Any?>).toReadableMap())
      is List<*> -> writableMap.putArray(key, value.toWritableArray())
      else -> writableMap.putString(key, value.toString())
    }
  }

  return writableMap
}

private const val SECONDS_TO_MILLIS = 1000
