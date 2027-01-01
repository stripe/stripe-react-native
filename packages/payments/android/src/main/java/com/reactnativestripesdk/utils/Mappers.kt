package com.reactnativestripesdk.utils

import android.annotation.SuppressLint
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.bridge.WritableNativeMap
import com.stripe.android.model.Address
import com.stripe.android.model.BankAccountTokenParams
import com.stripe.android.model.CardBrand
import com.stripe.android.model.ConfirmPaymentIntentParams
import com.stripe.android.model.ConfirmationToken
import com.stripe.android.model.GooglePayResult
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentsheet.PaymentSheet
import java.lang.IllegalArgumentException

fun createEmptyResult(): WritableMap = WritableNativeMap()

internal fun mapFromPaymentSheetBillingDetails(
  billing: com.stripe.android.paymentsheet.PaymentSheet.BillingDetails?
): WritableMap {
  val details = Arguments.createMap()
  details.putString("name", billing?.name)
  details.putString("email", billing?.email)
  details.putString("phone", billing?.phone)

  // map the nested address
  val addrMap = Arguments.createMap()
  billing?.address?.let { a ->
    addrMap.putString("city", a.city)
    addrMap.putString("country", a.country)
    addrMap.putString("line1", a.line1)
    addrMap.putString("line2", a.line2)
    addrMap.putString("postalCode", a.postalCode)
    addrMap.putString("state", a.state)
  }
  details.putMap("address", addrMap)

  return details
}

fun mapToBankAccountType(type: String?): BankAccountTokenParams.Type =
  when (type) {
    "Company" -> BankAccountTokenParams.Type.Company
    "Individual" -> BankAccountTokenParams.Type.Individual
    else -> BankAccountTokenParams.Type.Individual
  }

fun mapToUSBankAccountHolderType(type: String?): PaymentMethod.USBankAccount.USBankAccountHolderType =
  when (type) {
    "Company" -> PaymentMethod.USBankAccount.USBankAccountHolderType.COMPANY
    "Individual" -> PaymentMethod.USBankAccount.USBankAccountHolderType.INDIVIDUAL
    else -> PaymentMethod.USBankAccount.USBankAccountHolderType.INDIVIDUAL
  }

fun mapToUSBankAccountType(type: String?): PaymentMethod.USBankAccount.USBankAccountType =
  when (type) {
    "Savings" -> PaymentMethod.USBankAccount.USBankAccountType.SAVINGS
    "Checking" -> PaymentMethod.USBankAccount.USBankAccountType.CHECKING
    else -> PaymentMethod.USBankAccount.USBankAccountType.CHECKING
  }

fun mapToAddress(
  addressMap: ReadableMap?,
  cardAddress: Address?,
): Address {
  val address = Address.Builder()

  addressMap?.let {
    address
      .setPostalCode(getValOr(it, "postalCode"))
      .setCity(getValOr(it, "city"))
      .setCountry(getValOr(it, "country"))
      .setLine1(getValOr(it, "line1"))
      .setLine2(getValOr(it, "line2"))
      .setState(getValOr(it, "state"))
  }

  cardAddress?.let {
    if (!it.postalCode.isNullOrEmpty()) {
      address.setPostalCode(it.postalCode)
    }
    if (!it.country.isNullOrEmpty()) {
      address.setCountry(it.country)
    }
  }

  return address.build()
}

fun mapToPaymentSheetAddress(addressMap: ReadableMap?): PaymentSheet.Address? {
  if (addressMap == null) {
    return null
  }

  return PaymentSheet.Address(
    city = addressMap.getString("city"),
    country = addressMap.getString("country"),
    line1 = addressMap.getString("line1"),
    line2 = addressMap.getString("line2"),
    postalCode = addressMap.getString("postalCode"),
    state = addressMap.getString("state"),
  )
}

fun mapToBillingDetails(
  billingDetails: ReadableMap?,
  cardAddress: Address?,
): PaymentMethod.BillingDetails? {
  if (billingDetails == null && cardAddress == null) {
    return null
  }
  val address = mapToAddress(billingDetails?.getMap("address"), cardAddress)
  val paymentMethodBillingDetailsBuilder = PaymentMethod.BillingDetails.Builder()

  if (billingDetails != null) {
    paymentMethodBillingDetailsBuilder
      .setName(getValOr(billingDetails, "name"))
      .setPhone(getValOr(billingDetails, "phone"))
      .setEmail(getValOr(billingDetails, "email"))
  }

  paymentMethodBillingDetailsBuilder.setAddress(address)
  return paymentMethodBillingDetailsBuilder.build()
}

fun mapToMetadata(metadata: ReadableMap?): Map<String, String>? =
  metadata?.toHashMap()?.mapValues {
    it.value.toString()
  }

fun mapToShippingDetails(shippingDetails: ReadableMap?): ConfirmPaymentIntentParams.Shipping? {
  if (shippingDetails == null) {
    return null
  }

  val address = mapToAddress(shippingDetails.getMap("address"), null)

  return ConfirmPaymentIntentParams.Shipping(
    name = getValOr(shippingDetails, "name") ?: "",
    address = address,
  )
}

fun mapToPaymentIntentFutureUsage(type: String?): ConfirmPaymentIntentParams.SetupFutureUsage? =
  when (type) {
    "OffSession" -> ConfirmPaymentIntentParams.SetupFutureUsage.OffSession
    "OnSession" -> ConfirmPaymentIntentParams.SetupFutureUsage.OnSession
    else -> null
  }

fun mapFromShippingContact(googlePayResult: GooglePayResult): WritableMap {
  val map = Arguments.createMap()
  map.putString("emailAddress", googlePayResult.email)
  val name = Arguments.createMap()
  googlePayResult.name
  name.putString("givenName", googlePayResult.shippingInformation?.name)
  map.putMap("name", name)
  googlePayResult.shippingInformation?.phone?.let { map.putString("phoneNumber", it) }
    ?: run { map.putString("phoneNumber", googlePayResult.phoneNumber) }
  val postalAddress = Arguments.createMap()
  postalAddress.putString("city", googlePayResult.shippingInformation?.address?.city)
  postalAddress.putString("country", googlePayResult.shippingInformation?.address?.country)
  postalAddress.putString("postalCode", googlePayResult.shippingInformation?.address?.postalCode)
  postalAddress.putString("state", googlePayResult.shippingInformation?.address?.state)
  val line1: String? = googlePayResult.shippingInformation?.address?.line1
  val line2: String? = googlePayResult.shippingInformation?.address?.line2
  val street = (line1 ?: "") + (if (line2 != null) "\n$line2" else "")
  postalAddress.putString("street", street)
  postalAddress.putString("isoCountryCode", googlePayResult.shippingInformation?.address?.country)
  map.putMap("postalAddress", postalAddress)
  return map
}

fun mapToPreferredNetworks(networksAsInts: List<Int>?): List<CardBrand> {
  if (networksAsInts == null) {
    return emptyList()
  }

  val intToCardBrand =
    mapOf(
      CARD_BRAND_JCB to CardBrand.JCB,
      CARD_BRAND_AMEX to CardBrand.AmericanExpress,
      CARD_BRAND_CARTES_BANCAIRES to CardBrand.CartesBancaires,
      CARD_BRAND_DINERS_CLUB to CardBrand.DinersClub,
      CARD_BRAND_DISCOVER to CardBrand.Discover,
      CARD_BRAND_MASTERCARD to CardBrand.MasterCard,
      CARD_BRAND_UNION_PAY to CardBrand.UnionPay,
      CARD_BRAND_VISA to CardBrand.Visa,
      CARD_BRAND_UNKNOWN to CardBrand.Unknown,
    )

  return networksAsInts.mapNotNull { intToCardBrand[it] }
}

@SuppressLint("RestrictedApi")
fun parseCustomPaymentMethods(
  customPaymentMethodConfig: ReadableMap?
): List<PaymentSheet.CustomPaymentMethod> {
  if (customPaymentMethodConfig == null) {
    return emptyList()
  }

  val customPaymentMethods = customPaymentMethodConfig.getArray("customPaymentMethods")
  if (customPaymentMethods != null) {
    val result = mutableListOf<PaymentSheet.CustomPaymentMethod>()

    customPaymentMethods.forEachMap { customPaymentMethodMap ->
      val id = customPaymentMethodMap.getString("id")
      if (id != null) {
        val subtitle = customPaymentMethodMap.getString("subtitle")
        val disableBillingDetailCollection = customPaymentMethodMap
          .getBooleanOr("disableBillingDetailCollection", false)
        result.add(
          PaymentSheet.CustomPaymentMethod(
            id = id,
            subtitle = subtitle,
            disableBillingDetailCollection = disableBillingDetailCollection,
          ),
        )
      }
    }

    return result
  }

  return emptyList()
}

@SuppressLint("RestrictedApi")
fun mapFromCustomPaymentMethod(
  customPaymentMethod: PaymentSheet.CustomPaymentMethod,
  billingDetails: PaymentMethod.BillingDetails,
): WritableMap =
  Arguments.createMap().apply {
    putMap(
      "customPaymentMethod",
      Arguments.createMap().apply {
        putString("id", customPaymentMethod.id)
      },
    )
    putMap("billingDetails", mapFromBillingDetails(billingDetails))
  }

@SuppressLint("RestrictedApi")
fun mapFromConfirmationToken(confirmationToken: ConfirmationToken): WritableMap {
  val token: WritableMap = Arguments.createMap()

  token.putString("id", confirmationToken.id)
  token.putDouble("created", confirmationToken.created.toDouble())
  token.putDouble("expiresAt", confirmationToken.expiresAt?.toDouble() ?: 0.0)
  token.putBoolean("liveMode", confirmationToken.liveMode)
  token.putString("paymentIntentId", confirmationToken.paymentIntentId)
  token.putString("setupIntentId", confirmationToken.setupIntentId)
  token.putString("returnURL", confirmationToken.returnUrl)
  token.putString("setupFutureUsage", mapFromSetupFutureUsage(confirmationToken.setupFutureUsage))

  // PaymentMethodPreview
  confirmationToken.paymentMethodPreview?.let { preview ->
    val paymentMethodPreview = Arguments.createMap()
    paymentMethodPreview.putString("type", mapPaymentMethodType(preview.type))
    paymentMethodPreview.putMap("billingDetails", mapFromBillingDetails(preview.billingDetails))
    paymentMethodPreview.putString("allowRedisplay", mapFromAllowRedisplay(preview.allowRedisplay))
    paymentMethodPreview.putString("customerId", preview.customerId)
    token.putMap("paymentMethodPreview", paymentMethodPreview)
  } ?: run {
    token.putNull("paymentMethodPreview")
  }

  // Shipping details
  confirmationToken.shipping?.let { shippingDetails ->
    val shipping = Arguments.createMap()
    shipping.putString("name", shippingDetails.name)
    shipping.putString("phone", shippingDetails.phone)

    shippingDetails.address?.let { address ->
      val addressMap = Arguments.createMap()
      addressMap.putString("city", address.city)
      addressMap.putString("country", address.country)
      addressMap.putString("line1", address.line1)
      addressMap.putString("line2", address.line2)
      addressMap.putString("postalCode", address.postalCode)
      addressMap.putString("state", address.state)
      shipping.putMap("address", addressMap)
    } ?: run {
      shipping.putMap("address", Arguments.createMap())
    }

    token.putMap("shipping", shipping)
  } ?: run {
    token.putNull("shipping")
  }

  return token
}

@SuppressLint("RestrictedApi")
private fun mapFromSetupFutureUsage(setupFutureUsage: ConfirmPaymentIntentParams.SetupFutureUsage?): String? =
  when (setupFutureUsage) {
    ConfirmPaymentIntentParams.SetupFutureUsage.OnSession -> "OnSession"
    ConfirmPaymentIntentParams.SetupFutureUsage.OffSession -> "OffSession"
    ConfirmPaymentIntentParams.SetupFutureUsage.Blank -> null
    ConfirmPaymentIntentParams.SetupFutureUsage.None -> "None"
    null -> null
  }

private fun mapFromAllowRedisplay(allowRedisplay: PaymentMethod.AllowRedisplay?): String? =
  when (allowRedisplay) {
    PaymentMethod.AllowRedisplay.ALWAYS -> "always"
    PaymentMethod.AllowRedisplay.LIMITED -> "limited"
    PaymentMethod.AllowRedisplay.UNSPECIFIED -> "unspecified"
    null -> null
  }

fun readableMapOf(vararg pairs: Pair<String, Any?>): ReadableMap =
  Arguments.createMap().apply {
    for ((key, value) in pairs) {
      when (value) {
        null -> putNull(key)
        is String -> putString(key, value)
        is Boolean -> putBoolean(key, value)
        is Double -> putDouble(key, value)
        is Float -> putDouble(key, value.toDouble())
        is Int -> putInt(key, value)
        is Long -> putLong(key, value)
        is ReadableMap -> putMap(key, value)
        is ReadableArray -> putArray(key, value)
        else -> {
          val valueType = value.javaClass.canonicalName
          throw IllegalArgumentException("Illegal value type $valueType for key \"$key\"")
        }
      }
    }
  }

fun readableArrayOf(vararg elements: Any?): ReadableArray =
  Arguments.createArray().apply {
    for (element in elements) {
      when (element) {
        null -> pushNull()
        is String -> pushString(element)
        is Boolean -> pushBoolean(element)
        is Double -> pushDouble(element)
        is Float -> pushDouble(element.toDouble())
        is Int -> pushInt(element)
        is Long -> pushInt(element.toInt())
        is ReadableMap -> pushMap(element)
        is ReadableArray -> pushArray(element)
        else -> {
          val valueType = element.javaClass.canonicalName
          throw IllegalArgumentException("Illegal value type $valueType for array element")
        }
      }
    }
  }

private const val CARD_BRAND_JCB = 0
private const val CARD_BRAND_AMEX = 1
private const val CARD_BRAND_CARTES_BANCAIRES = 2
private const val CARD_BRAND_DINERS_CLUB = 3
private const val CARD_BRAND_DISCOVER = 4
private const val CARD_BRAND_MASTERCARD = 5
private const val CARD_BRAND_UNION_PAY = 6
private const val CARD_BRAND_VISA = 7
private const val CARD_BRAND_UNKNOWN = 8
