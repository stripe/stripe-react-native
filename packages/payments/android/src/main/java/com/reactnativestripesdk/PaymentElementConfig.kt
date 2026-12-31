package com.reactnativestripesdk

import com.facebook.react.bridge.ReadableMap
import com.reactnativestripesdk.utils.PaymentSheetException
import com.reactnativestripesdk.utils.forEachKey
import com.reactnativestripesdk.utils.getBooleanOr
import com.reactnativestripesdk.utils.getIntOr
import com.reactnativestripesdk.utils.getLongOrNull
import com.reactnativestripesdk.utils.getStringList
import com.reactnativestripesdk.utils.isEmpty
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentelement.PaymentMethodOptionsSetupFutureUsagePreview
import com.stripe.android.paymentsheet.CardFundingFilteringPrivatePreview
import com.stripe.android.paymentsheet.PaymentSheet

@Throws(PaymentSheetException::class)
fun buildIntentConfiguration(intentConfigurationParams: ReadableMap?): PaymentSheet.IntentConfiguration? {
  if (intentConfigurationParams == null) {
    return null
  }
  val modeParams =
    intentConfigurationParams.getMap("mode")
      ?: throw PaymentSheetException(
        "If `intentConfiguration` is provided, `intentConfiguration.mode` is required",
      )

  return PaymentSheet
    .IntentConfiguration(buildIntentConfigurationMode(modeParams))
    .paymentMethodTypes(
      intentConfigurationParams.getStringList("paymentMethodTypes")?.toList() ?: emptyList(),
    ).allowedPaymentMethodTypes(
      intentConfigurationParams.getStringList("allowedPaymentMethodTypes")?.toList() ?: emptyList(),
    ).excludedPaymentMethodTypes(
      intentConfigurationParams.getStringList("excludedPaymentMethodTypes")?.toList() ?: emptyList(),
    ).onBehalfOf(intentConfigurationParams.getString("onBehalfOf"))
}

@OptIn(PaymentMethodOptionsSetupFutureUsagePreview::class)
private fun buildIntentConfigurationMode(modeParams: ReadableMap): PaymentSheet.IntentConfiguration.Mode =
  when (val type = modeParams.getString("type")) {
    "payment" -> {
      val currencyCode =
        modeParams.getString("currencyCode")
          ?: throw PaymentSheetException(
            "You must provide a value to intentConfiguration.mode.currencyCode",
          )
      val amount =
        modeParams.getLongOrNull("amount")
          ?: throw PaymentSheetException(
            "You must provide a value to intentConfiguration.mode.amount",
          )
      PaymentSheet.IntentConfiguration.Mode.Payment(
        amount = amount,
        currency = currencyCode,
        setupFutureUse = mapToSetupFutureUse(modeParams.getString("setupFutureUsage")),
        captureMethod = mapToCaptureMethod(modeParams.getString("captureMethod")),
        paymentMethodOptions = mapToPaymentMethodOptions(modeParams.getMap("paymentMethodOptions")),
      )
    }
    "setup" -> {
      val setupFutureUsage =
        mapToSetupFutureUse(modeParams.getString("setupFutureUsage"))
          ?: throw PaymentSheetException(
            "You must provide a value to intentConfiguration.mode.setupFutureUsage",
          )
      PaymentSheet.IntentConfiguration.Mode.Setup(
        currency = modeParams.getString("currencyCode"),
        setupFutureUse = setupFutureUsage,
      )
    }
    else ->
      throw PaymentSheetException(
        "intentConfiguration.mode.type must be either 'payment' or 'setup', but was '$type'",
      )
  }

fun buildLinkConfig(params: ReadableMap?): PaymentSheet.LinkConfiguration {
  if (params == null) {
    return PaymentSheet.LinkConfiguration()
  }

  val display = mapStringToLinkDisplay(params.getString("display"))

  return PaymentSheet.LinkConfiguration(
    display = display,
  )
}

private fun mapStringToLinkDisplay(value: String?): PaymentSheet.LinkConfiguration.Display =
  when (value) {
    "automatic" -> PaymentSheet.LinkConfiguration.Display.Automatic
    "never" -> PaymentSheet.LinkConfiguration.Display.Never
    else -> PaymentSheet.LinkConfiguration.Display.Automatic
  }

fun mapToTermsDisplay(params: ReadableMap?): Map<PaymentMethod.Type, PaymentSheet.TermsDisplay>? {
  val termsDisplayMap = params?.getMap("termsDisplay") ?: return null
  val result = mutableMapOf<PaymentMethod.Type, PaymentSheet.TermsDisplay>()
  termsDisplayMap.forEachKey { code ->
    val paymentMethodType = PaymentMethod.Type.fromCode(code)
    val termsDisplay =
      when (termsDisplayMap.getString(code)) {
        "never" -> PaymentSheet.TermsDisplay.NEVER
        "automatic" -> PaymentSheet.TermsDisplay.AUTOMATIC
        else -> null
      }
    if (paymentMethodType != null && termsDisplay != null) {
      result[paymentMethodType] = termsDisplay
    }
  }
  return result.ifEmpty { null }
}

private val mapIntToButtonType =
  mapOf(
    1 to PaymentSheet.GooglePayConfiguration.ButtonType.Buy,
    6 to PaymentSheet.GooglePayConfiguration.ButtonType.Book,
    5 to PaymentSheet.GooglePayConfiguration.ButtonType.Checkout,
    4 to PaymentSheet.GooglePayConfiguration.ButtonType.Donate,
    11 to PaymentSheet.GooglePayConfiguration.ButtonType.Order,
    1000 to PaymentSheet.GooglePayConfiguration.ButtonType.Pay,
    7 to PaymentSheet.GooglePayConfiguration.ButtonType.Subscribe,
    1001 to PaymentSheet.GooglePayConfiguration.ButtonType.Plain,
  )

fun buildGooglePayConfig(params: ReadableMap?): PaymentSheet.GooglePayConfiguration? {
  if (params == null || params.isEmpty()) {
    return null
  }

  val countryCode = params.getString("merchantCountryCode").orEmpty()
  val currencyCode = params.getString("currencyCode").orEmpty()
  val testEnv = params.getBooleanOr("testEnv", false)
  val amount = params.getString("amount")?.toLongOrNull()
  val label = params.getString("label")
  val buttonType =
    mapIntToButtonType[params.getIntOr("buttonType", 0)]
      ?: PaymentSheet.GooglePayConfiguration.ButtonType.Pay

  return PaymentSheet.GooglePayConfiguration(
    environment =
      if (testEnv) {
        PaymentSheet.GooglePayConfiguration.Environment.Test
      } else {
        PaymentSheet.GooglePayConfiguration.Environment.Production
      },
    countryCode = countryCode,
    currencyCode = currencyCode,
    amount = amount,
    label = label,
    buttonType = buttonType,
  )
}

@Throws(PaymentSheetException::class)
fun buildCustomerConfiguration(map: ReadableMap?): PaymentSheet.CustomerConfiguration? {
  val customerId = map?.getString("customerId").orEmpty()
  val customerEphemeralKeySecret = map?.getString("customerEphemeralKeySecret").orEmpty()
  val customerSessionClientSecret = map?.getString("customerSessionClientSecret").orEmpty()
  return if (customerSessionClientSecret.isNotEmpty() &&
    customerEphemeralKeySecret.isNotEmpty()
  ) {
    throw PaymentSheetException(
      "`customerEphemeralKeySecret` and `customerSessionClientSecret` cannot both be set",
    )
  } else if (customerId.isNotEmpty() && customerSessionClientSecret.isNotEmpty()) {
    PaymentSheet.CustomerConfiguration.createWithCustomerSession(
      id = customerId,
      clientSecret = customerSessionClientSecret,
    )
  } else if (customerId.isNotEmpty() && customerEphemeralKeySecret.isNotEmpty()) {
    PaymentSheet.CustomerConfiguration(
      id = customerId,
      ephemeralKeySecret = customerEphemeralKeySecret,
    )
  } else {
    null
  }
}

fun buildBillingDetails(map: ReadableMap?): PaymentSheet.BillingDetails? {
  if (map == null) {
    return null
  }
  val addressMap = map.getMap("address")
  val address =
    PaymentSheet.Address(
      addressMap?.getString("city"),
      addressMap?.getString("country"),
      addressMap?.getString("line1"),
      addressMap?.getString("line2"),
      addressMap?.getString("postalCode"),
      addressMap?.getString("state"),
    )
  return PaymentSheet.BillingDetails(
    address,
    map.getString("email"),
    map.getString("name"),
    map.getString("phone"),
  )
}

fun buildBillingDetailsCollectionConfiguration(
  map: ReadableMap?
): PaymentSheet.BillingDetailsCollectionConfiguration =
  PaymentSheet.BillingDetailsCollectionConfiguration(
    name = mapToCollectionMode(map?.getString("name")),
    phone = mapToCollectionMode(map?.getString("phone")),
    email = mapToCollectionMode(map?.getString("email")),
    address = mapToAddressCollectionMode(map?.getString("address")),
    attachDefaultsToPaymentMethod = map.getBooleanOr("attachDefaultsToPaymentMethod", false),
  )

internal fun mapToCollectionMode(str: String?): PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode =
  when (str) {
    "automatic" -> PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Automatic
    "never" -> PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Never
    "always" -> PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Always
    else -> PaymentSheet.BillingDetailsCollectionConfiguration.CollectionMode.Automatic
  }

internal fun mapToAddressCollectionMode(
  str: String?
): PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode =
  when (str) {
    "automatic" ->
      PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Automatic

    "never" -> PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Never
    "full" -> PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Full
    else -> PaymentSheet.BillingDetailsCollectionConfiguration.AddressCollectionMode.Automatic
  }

fun mapToCardBrandAcceptance(
  params: ReadableMap?,
  key: String = "cardBrandAcceptance",
): PaymentSheet.CardBrandAcceptance {
  val cardBrandAcceptanceParams = params?.getMap(key) ?: return PaymentSheet.CardBrandAcceptance.all()
  val filter = cardBrandAcceptanceParams.getString("filter") ?: return PaymentSheet.CardBrandAcceptance.all()

  return when (filter) {
    "all" -> PaymentSheet.CardBrandAcceptance.all()
    "allowed" -> {
      val brands = cardBrandAcceptanceParams.getStringList("brands") ?: return PaymentSheet.CardBrandAcceptance.all()
      val brandCategories = brands.mapNotNull { mapToCardBrandCategory(it) }
      if (brandCategories.isEmpty()) {
        return PaymentSheet.CardBrandAcceptance.all()
      }
      PaymentSheet.CardBrandAcceptance.allowed(brandCategories)
    }
    "disallowed" -> {
      val brands = cardBrandAcceptanceParams.getStringList("brands") ?: return PaymentSheet.CardBrandAcceptance.all()
      val brandCategories = brands.mapNotNull { mapToCardBrandCategory(it) }
      if (brandCategories.isEmpty()) {
        return PaymentSheet.CardBrandAcceptance.all()
      }
      PaymentSheet.CardBrandAcceptance.disallowed(brandCategories)
    }
    else -> PaymentSheet.CardBrandAcceptance.all()
  }
}

internal fun mapToCardBrandCategory(brand: String): PaymentSheet.CardBrandAcceptance.BrandCategory? =
  when (brand) {
    "visa" -> PaymentSheet.CardBrandAcceptance.BrandCategory.Visa
    "mastercard" -> PaymentSheet.CardBrandAcceptance.BrandCategory.Mastercard
    "amex" -> PaymentSheet.CardBrandAcceptance.BrandCategory.Amex
    "discover" -> PaymentSheet.CardBrandAcceptance.BrandCategory.Discover
    else -> null
  }

@OptIn(CardFundingFilteringPrivatePreview::class)
fun mapToAllowedCardFundingTypes(params: ReadableMap?): List<PaymentSheet.CardFundingType>? {
  val cardFundingFiltering = params?.getMap("cardFundingFiltering") ?: return null
  val allowedTypes = cardFundingFiltering.getStringList("allowedCardFundingTypes") ?: return null

  return allowedTypes
    .mapNotNull { type ->
      when (type) {
        "debit" -> PaymentSheet.CardFundingType.Debit
        "credit" -> PaymentSheet.CardFundingType.Credit
        "prepaid" -> PaymentSheet.CardFundingType.Prepaid
        "unknown" -> PaymentSheet.CardFundingType.Unknown
        else -> null
      }
    }.ifEmpty { null }
}

internal fun mapToSetupFutureUse(type: String?): PaymentSheet.IntentConfiguration.SetupFutureUse? =
  when (type) {
    "OffSession" -> PaymentSheet.IntentConfiguration.SetupFutureUse.OffSession
    "OnSession" -> PaymentSheet.IntentConfiguration.SetupFutureUse.OnSession
    "None" -> PaymentSheet.IntentConfiguration.SetupFutureUse.None
    else -> null
  }

internal fun mapToCaptureMethod(type: String?): PaymentSheet.IntentConfiguration.CaptureMethod =
  when (type) {
    "Automatic" -> PaymentSheet.IntentConfiguration.CaptureMethod.Automatic
    "Manual" -> PaymentSheet.IntentConfiguration.CaptureMethod.Manual
    "AutomaticAsync" -> PaymentSheet.IntentConfiguration.CaptureMethod.AutomaticAsync
    else -> PaymentSheet.IntentConfiguration.CaptureMethod.Automatic
  }

@OptIn(PaymentMethodOptionsSetupFutureUsagePreview::class)
internal fun mapToPaymentMethodOptions(
  options: ReadableMap?,
): PaymentSheet.IntentConfiguration.Mode.Payment.PaymentMethodOptions? {
  val sfuMap = options?.getMap("setupFutureUsageValues")
  val paymentMethodToSfuMap =
    mutableMapOf<PaymentMethod.Type, PaymentSheet.IntentConfiguration.SetupFutureUse>()
  sfuMap?.forEachKey { code ->
    val sfuValue = mapToSetupFutureUse(sfuMap.getString(code))
    val paymentMethodType = PaymentMethod.Type.fromCode(code)
    if (paymentMethodType != null && sfuValue != null) {
      paymentMethodToSfuMap[paymentMethodType] = sfuValue
    }
  }
  return if (paymentMethodToSfuMap.isNotEmpty()) {
    PaymentSheet.IntentConfiguration.Mode.Payment.PaymentMethodOptions(
      setupFutureUsageValues = paymentMethodToSfuMap,
    )
  } else {
    null
  }
}
