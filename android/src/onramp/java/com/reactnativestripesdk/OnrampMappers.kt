@file:OptIn(ExperimentalCryptoOnramp::class, LinkControllerPreview::class)

package com.reactnativestripesdk

import android.annotation.SuppressLint
import androidx.compose.ui.graphics.Color
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.utils.createCanceledError
import com.reactnativestripesdk.utils.getIntegerList
import com.reactnativestripesdk.utils.mapToPaymentSheetAddress
import com.reactnativestripesdk.utils.mapToPreferredNetworks
import com.stripe.android.core.model.CountryCode
import com.stripe.android.crypto.onramp.ExperimentalCryptoOnramp
import com.stripe.android.link.LinkControllerPreview
import com.stripe.android.crypto.onramp.model.CryptoConsumerWallet
import com.stripe.android.crypto.onramp.model.CryptoNetwork
import com.stripe.android.crypto.onramp.exception.SDKVersion
import com.stripe.android.crypto.onramp.model.IdType
import com.stripe.android.crypto.onramp.model.KycInfo
import com.stripe.android.crypto.onramp.model.LinkUserInfo
import com.stripe.android.crypto.onramp.model.OnrampConfiguration
import com.stripe.android.crypto.onramp.model.OnrampKycResult
import com.stripe.android.crypto.onramp.model.OnrampPartnerTermsResult
import com.stripe.android.crypto.onramp.model.PaymentMethodDisplayData
import com.stripe.android.crypto.onramp.model.PaymentMethodSelection
import com.stripe.android.crypto.onramp.model.WalletOwnershipChallenge
import com.stripe.android.crypto.onramp.model.compliance.ComplianceIdentifier
import com.stripe.android.crypto.onramp.model.compliance.ComplianceIdentifierAlternativeGroup
import com.stripe.android.crypto.onramp.model.compliance.ComplianceIdentifierRequirement
import com.stripe.android.crypto.onramp.model.compliance.ComplianceIdentifierRequirements
import com.stripe.android.crypto.onramp.model.compliance.ComplianceIdentifierType
import com.stripe.android.crypto.onramp.model.compliance.SubmitIdentifiersResult
import com.stripe.android.googlepaylauncher.GooglePayEnvironment
import com.stripe.android.googlepaylauncher.GooglePayPaymentMethodLauncher
import com.stripe.android.link.LinkAppearance
import com.stripe.android.link.LinkAppearance.Colors
import com.stripe.android.link.LinkAppearance.PrimaryButton
import com.stripe.android.link.LinkAppearance.Style
import com.stripe.android.model.DateOfBirth
import com.stripe.android.paymentsheet.PaymentSheet

@SuppressLint("RestrictedApi")
internal fun mapConfig(
  configMap: ReadableMap,
  publishableKey: String,
  additionalSdkVersions: List<SDKVersion> = emptyList(),
): OnrampConfiguration {
  val appearanceMap = configMap.getMap("appearance")
  val appearance =
    if (appearanceMap != null) {
      mapAppearance(appearanceMap)
    } else {
      LinkAppearance()
        .style(Style.AUTOMATIC)
    }

  val displayName = configMap.getString("merchantDisplayName") ?: ""
  val cryptoCustomerId = configMap.getString("cryptoCustomerId")
  val countryHint = configMap.getString("countryHint")
  val googlePayConfig = mapGooglePayConfig(configMap.getMap("googlePay"))
  val samsungPayConfig = mapSamsungPayConfig(configMap.getMap("samsungPay"))

  return OnrampConfiguration()
    .merchantDisplayName(displayName)
    .publishableKey(publishableKey)
    .appearance(appearance)
    .cryptoCustomerId(cryptoCustomerId)
    .countryHint(countryHint)
    .linkCardBrandAcceptance(mapToCardBrandAcceptance(configMap, "linkCardBrandAcceptance"))
    .googlePayCardBrandAcceptance(mapToCardBrandAcceptance(configMap, "googlePayCardBrandAcceptance"))
    .apply { googlePayConfig?.let { googlePayConfig(it) } }
    .apply { samsungPayConfig?.let { samsungPayConfig(it) } }
    .apply {
      if (additionalSdkVersions.isNotEmpty()) {
        this.additionalSdkVersions(additionalSdkVersions)
      }
    }
}

@SuppressLint("RestrictedApi")
internal fun mapSamsungPayConfig(params: ReadableMap?): OnrampConfiguration.SamsungPayConfig? {
  if (params == null) return null

  val serviceId = params.getString("serviceId")?.takeIf { it.isNotBlank() } ?: return null
  val merchantId = params.getString("merchantId")
  val merchantName = params.getString("merchantName")
  val allowedCardBrands = params.getIntegerList("allowedCardBrands")

  val config = if (allowedCardBrands.isNullOrEmpty()) {
    OnrampConfiguration.SamsungPayConfig(
      serviceId = serviceId,
      merchantId = merchantId,
      merchantName = merchantName,
    )
  } else {
    OnrampConfiguration.SamsungPayConfig(
      serviceId = serviceId,
      merchantId = merchantId,
      merchantName = merchantName,
      allowedCardBrands = mapToPreferredNetworks(allowedCardBrands),
    )
  }
  return config.collectContactInformation(
    params.hasKey("collectContactInformation") && params.getBoolean("collectContactInformation"),
  )
}

@SuppressLint("RestrictedApi")
internal fun mapOnrampPaymentMethodSelection(
  paymentMethod: String,
  platformPayParams: ReadableMap,
): PaymentMethodSelection =
  when (paymentMethod) {
    "Card" -> PaymentMethodSelection.Card()
    "BankAccount" -> PaymentMethodSelection.BankAccount()
    "CardAndBankAccount" -> PaymentMethodSelection.CardAndBankAccount()
    "PlatformPay" -> {
      val googlePayParams =
        platformPayParams.getMap("googlePay")
          ?: throw IllegalArgumentException("Missing googlePay params in platformPayParams")

      PaymentMethodSelection.GooglePay(
        currencyCode = googlePayParams.getString("currencyCode") ?: "",
        amount = googlePayParams.getDouble("amount").toLong(),
        transactionId = googlePayParams.getString("transactionId"),
        label = googlePayParams.getString("label"),
      )
    }
    "SamsungPay" -> {
      val samsungPayParams =
        platformPayParams.getMap("samsungPay")
          ?: throw IllegalArgumentException("Missing samsungPay params in platformPayParams")
      val currencyCode =
        samsungPayParams.getString("currencyCode")?.takeIf { it.isNotBlank() }
          ?: throw IllegalArgumentException("Missing currencyCode in samsungPay params")
      val orderNumber =
        samsungPayParams.getString("orderNumber")?.takeIf { it.isNotBlank() }
          ?: throw IllegalArgumentException("Missing orderNumber in samsungPay params")

      PaymentMethodSelection.SamsungPay(
        currencyCode = currencyCode,
        amount = samsungPayParams.getDouble("amount").toLong(),
        orderNumber = orderNumber,
      )
    }
    else -> throw IllegalArgumentException("Unsupported payment method: $paymentMethod")
  }

@SuppressLint("RestrictedApi")
internal fun mapGooglePayConfig(params: ReadableMap?): GooglePayPaymentMethodLauncher.Config? {
  if (params == null) return null

  val testEnv = params.hasKey("testEnv") && params.getBoolean("testEnv")
  val merchantCountryCode = params.getString("merchantCountryCode") ?: return null
  val merchantName = params.getString("merchantName") ?: return null
  val existingPaymentMethodRequired =
    params.hasKey("existingPaymentMethodRequired") && params.getBoolean("existingPaymentMethodRequired")
  val isEmailRequired = if (params.hasKey("isEmailRequired")) params.getBoolean("isEmailRequired") else false
  val allowCreditCards = if (params.hasKey("allowCreditCards")) params.getBoolean("allowCreditCards") else true

  val billingAddressConfig =
    mapGooglePayBillingAddressConfig(params.getMap("billingAddressConfig"))

  return GooglePayPaymentMethodLauncher.Config(
    environment = if (testEnv) GooglePayEnvironment.Test else GooglePayEnvironment.Production,
    merchantCountryCode = merchantCountryCode,
    merchantName = merchantName,
    isEmailRequired = isEmailRequired,
    allowCreditCards = allowCreditCards,
    billingAddressConfig = billingAddressConfig,
    existingPaymentMethodRequired = existingPaymentMethodRequired,
  )
}

private fun mapGooglePayBillingAddressConfig(params: ReadableMap?): GooglePayPaymentMethodLauncher.BillingAddressConfig {
  if (params == null) return GooglePayPaymentMethodLauncher.BillingAddressConfig()

  val isRequired = params.hasKey("isRequired") && params.getBoolean("isRequired")
  val format =
    when (params.getString("format")) {
      "Full" -> GooglePayPaymentMethodLauncher.BillingAddressConfig.Format.Full
      else -> GooglePayPaymentMethodLauncher.BillingAddressConfig.Format.Min
    }
  val isPhoneNumberRequired =
    params.hasKey("isPhoneNumberRequired") && params.getBoolean("isPhoneNumberRequired")

  return GooglePayPaymentMethodLauncher.BillingAddressConfig(
    isRequired = isRequired,
    format = format,
    isPhoneNumberRequired = isPhoneNumberRequired,
  )
}

@SuppressLint("RestrictedApi")
internal fun mapAppearance(appearanceMap: ReadableMap): LinkAppearance {
  val lightColorsMap = appearanceMap.getMap("lightColors")
  val darkColorsMap = appearanceMap.getMap("darkColors")
  val styleStr = appearanceMap.getString("style")
  val primaryButtonMap = appearanceMap.getMap("primaryButton")

  val lightColors =
    if (lightColorsMap != null) {
      val primaryColorStr = lightColorsMap.getString("primary")
      val contentColorStr = lightColorsMap.getString("contentOnPrimary")
      val borderSelectedColorStr = lightColorsMap.getString("borderSelected")

      Colors()
        .primary(Color(android.graphics.Color.parseColor(primaryColorStr)))
        .contentOnPrimary(Color(android.graphics.Color.parseColor(contentColorStr)))
        .borderSelected(Color(android.graphics.Color.parseColor(borderSelectedColorStr)))
    } else {
      Colors()
    }

  val darkColors =
    if (darkColorsMap != null) {
      val primaryColorStr = darkColorsMap.getString("primary")
      val contentColorStr = darkColorsMap.getString("contentOnPrimary")
      val borderSelectedColorStr = darkColorsMap.getString("borderSelected")

      Colors()
        .primary(Color(android.graphics.Color.parseColor(primaryColorStr)))
        .contentOnPrimary(Color(android.graphics.Color.parseColor(contentColorStr)))
        .borderSelected(Color(android.graphics.Color.parseColor(borderSelectedColorStr)))
    } else {
      Colors()
    }

  val style =
    when (styleStr) {
      "ALWAYS_LIGHT" -> Style.ALWAYS_LIGHT
      "ALWAYS_DARK" -> Style.ALWAYS_DARK
      else -> Style.AUTOMATIC
    }

  val primaryButton =
    if (primaryButtonMap != null) {
      PrimaryButton()
        .cornerRadiusDp(
          if (primaryButtonMap.hasKey("cornerRadius")) {
            primaryButtonMap.getDouble("cornerRadius").toFloat()
          } else {
            null
          },
        ).heightDp(
          if (primaryButtonMap.hasKey("height")) {
            primaryButtonMap.getDouble("height").toFloat()
          } else {
            null
          },
        )
    } else {
      PrimaryButton()
    }

  return LinkAppearance()
    .lightColors(lightColors)
    .darkColors(darkColors)
    .style(style)
    .primaryButton(primaryButton)
}

@OptIn(ExperimentalCryptoOnramp::class)
@SuppressLint("RestrictedApi")
internal fun mapPaymentDetailsType(type: PaymentMethodDisplayData.Type): String =
  when (type) {
    PaymentMethodDisplayData.Type.Card -> "Card"
    PaymentMethodDisplayData.Type.BankAccount -> "BankAccount"
    PaymentMethodDisplayData.Type.GooglePay -> "GooglePay"
    PaymentMethodDisplayData.Type.SamsungPay -> "SamsungPay"
  }

internal fun mapToLinkUserInfo(info: ReadableMap): LinkUserInfo =
  LinkUserInfo(
    email = info.optionalString("email") ?: "",
    phone = info.optionalString("phone") ?: "",
    country = info.optionalString("country") ?: "",
    fullName = info.optionalString("fullName"),
  )

internal fun mapToKycInfo(kycInfo: ReadableMap): KycInfo {
  val dateOfBirthMap = kycInfo.optionalMap("dateOfBirth")
  val dob =
    dateOfBirthMap?.let {
      DateOfBirth(
        day = it.requiredInt("day", "dateOfBirth"),
        month = it.requiredInt("month", "dateOfBirth"),
        year = it.requiredInt("year", "dateOfBirth"),
      )
    }

  return KycInfo(
    firstName = kycInfo.optionalString("firstName"),
    lastName = kycInfo.optionalString("lastName"),
    idNumber = kycInfo.optionalString("idNumber"),
    idType = mapToIdType(kycInfo.optionalString("idType")),
    dateOfBirth = dob,
    address = mapToPaymentSheetAddress(kycInfo.optionalMap("address")),
    birthCountry = kycInfo.optionalString("birthCountry")?.let(CountryCode::create),
    birthCity = kycInfo.optionalString("birthCity"),
    nationalities = mapOptionalKycNationalities(kycInfo),
  )
}

internal fun mapToIdType(idType: String?): IdType =
  when (idType) {
    "ca_sin" -> IdType.CanadianSocialInsuranceNumber
    "co_nit" -> IdType.ColombianTaxIdentificationNumber
    "ph_tin" -> IdType.PhilippinesTaxpayerIdentificationNumber
    else -> IdType.SocialSecurityNumber
  }

internal fun mapFromIdType(idType: IdType): String =
  when (idType) {
    IdType.SocialSecurityNumber -> "social_security_number"
    IdType.CanadianSocialInsuranceNumber -> "ca_sin"
    IdType.ColombianTaxIdentificationNumber -> "co_nit"
    IdType.PhilippinesTaxpayerIdentificationNumber -> "ph_tin"
  }

@OptIn(ExperimentalCryptoOnramp::class)
@SuppressLint("RestrictedApi")
internal fun mapFromKycInfo(kycInfo: KycInfo): ReadableMap {
  val result = Arguments.createMap()

  kycInfo.email?.let { result.putString("email", it) }
  kycInfo.phone?.let { result.putString("phone", it) }
  kycInfo.rawPhone?.let { result.putString("rawPhone", it) }

  kycInfo.firstName?.let { result.putString("firstName", it) }
  kycInfo.lastName?.let { result.putString("lastName", it) }
  kycInfo.idNumber?.let { result.putString("idNumber", it) }
  result.putString("idType", mapFromIdType(kycInfo.idType))
  kycInfo.address?.let { result.putMap("address", mapFromKycAddress(it)) }
  kycInfo.dateOfBirth?.let { result.putMap("dateOfBirth", mapFromDateOfBirth(it)) }
  kycInfo.birthCountry?.let { result.putString("birthCountry", it.value) }
  kycInfo.birthCity?.let { result.putString("birthCity", it) }
  kycInfo.nationalities?.let {
    result.putArray("nationalities", mapFromCountryCodes(it))
  }

  return result
}

internal fun mapFromWalletOwnershipChallenge(challenge: WalletOwnershipChallenge) =
  mapFromWalletOwnershipChallenge(
    challengeId = challenge.challengeId,
    walletAddress = challenge.walletAddress,
    network = challenge.network,
    message = challenge.message,
    expiresAt = challenge.expiresAt,
  )

internal fun mapFromWalletOwnershipChallenge(
  challengeId: String,
  walletAddress: String,
  network: CryptoNetwork,
  message: String,
  expiresAt: String,
) =
  Arguments.createMap().apply {
    putString("challengeId", challengeId)
    putString("walletAddress", walletAddress)
    putString("network", network.value)
    putString("message", message)
    putString("expiresAt", expiresAt)
  }

internal fun mapFromCryptoConsumerWallet(wallet: CryptoConsumerWallet) =
  mapFromCryptoConsumerWallet(
    id = wallet.id,
    network = wallet.network,
    walletAddress = wallet.walletAddress,
    verifiedOwnership = wallet.verifiedOwnership,
  )

internal fun mapFromCryptoConsumerWallet(
  id: String,
  network: CryptoNetwork,
  walletAddress: String,
  verifiedOwnership: Boolean,
) =
  Arguments.createMap().apply {
    putString("id", id)
    putString("walletAddress", walletAddress)
    putString("network", network.value)
    putBoolean("verifiedOwnership", verifiedOwnership)
  }

internal fun mapToComplianceIdentifiers(identifiers: ReadableArray): List<ComplianceIdentifier> {
  val complianceIdentifiers = mutableListOf<ComplianceIdentifier>()

  for (index in 0 until identifiers.size()) {
    val identifierMap =
      runCatching { identifiers.getMap(index) }
        .getOrNull()
        ?: throw InvalidIdentifiersArrayException()
    val type = identifierMap.getRequiredNormalizedString("type")
    val value = identifierMap.getRequiredNormalizedString("value")

    complianceIdentifiers.add(
      ComplianceIdentifier()
        .type(ComplianceIdentifierType(type))
        .value(value),
    )
  }

  return complianceIdentifiers
}

internal fun mapFromComplianceIdentifierRequirements(
  requirements: ComplianceIdentifierRequirements,
) = Arguments.createMap().apply {
  putArray("identifiers", mapFromComplianceIdentifierRequirementsList(requirements.identifiers))
  putArray("alternatives", mapFromComplianceIdentifierAlternativeGroups(requirements.alternatives))
  putBoolean("carfTinRequired", requirements.carfTinRequired)
}

internal fun mapFromSubmitIdentifiersResult(
  result: SubmitIdentifiersResult,
) = Arguments.createMap().apply {
  putBoolean("completed", result.completed)
  putArray("identifiers", mapFromComplianceIdentifierRequirementsList(result.identifiers))
  putArray("alternatives", mapFromComplianceIdentifierAlternativeGroups(result.alternatives))
  putBoolean("carfTinRequired", result.carfTinRequired)
  putArray("invalidIdentifiers", mapFromComplianceIdentifierTypes(result.invalidIdentifiers))
}

@SuppressLint("RestrictedApi")
internal fun mapFromOnrampKycResult(result: OnrampKycResult): WritableMap =
  when (result) {
    is OnrampKycResult.Submitted -> Arguments.createMap().apply { putString("status", "Submitted") }
    is OnrampKycResult.PendingVerification -> Arguments.createMap().apply { putString("status", "PendingVerification") }
    is OnrampKycResult.NotRequired -> Arguments.createMap().apply { putString("status", "NotRequired") }
    is OnrampKycResult.Cancelled -> createCanceledError("KYC collection was canceled")
    is OnrampKycResult.Failed -> createOnrampFailedError(result.error)
  }

internal fun mapFromOnrampPartnerTermsResult(result: OnrampPartnerTermsResult): WritableMap =
  when (result) {
    is OnrampPartnerTermsResult.Accepted -> Arguments.createMap().apply { putString("status", "Accepted") }
    is OnrampPartnerTermsResult.NotRequired -> Arguments.createMap().apply { putString("status", "NotRequired") }
    is OnrampPartnerTermsResult.Cancelled -> createCanceledError("Partner terms were canceled")
    is OnrampPartnerTermsResult.Failed -> createOnrampFailedError(result.error)
  }

private fun mapFromComplianceIdentifierRequirementsList(
  requirements: List<ComplianceIdentifierRequirement>,
): WritableArray =
  Arguments.createArray().apply {
    requirements.forEach { requirement ->
      pushMap(
        Arguments.createMap().apply {
          putString("type", requirement.type.value)
          putString("regulation", requirement.regulation.value)
        },
      )
    }
  }

private fun mapFromComplianceIdentifierAlternativeGroups(
  groups: List<ComplianceIdentifierAlternativeGroup>,
): WritableArray =
  Arguments.createArray().apply {
    groups.forEach { group ->
      pushMap(
        Arguments.createMap().apply {
          putArray(
            "originalMissingIdentifiers",
            mapFromComplianceIdentifierTypes(group.originalMissingIdentifiers),
          )
          putArray(
            "alternativeMissingIdentifiers",
            mapFromComplianceIdentifierTypes(group.alternativeMissingIdentifiers),
          )
        },
      )
    }
  }

private fun mapFromComplianceIdentifierTypes(
  identifierTypes: List<ComplianceIdentifierType>,
): WritableArray =
  Arguments.createArray().apply {
    identifierTypes.forEach { identifierType ->
      pushString(identifierType.value)
    }
  }

@SuppressLint("RestrictedApi")
private fun mapFromCountryCodes(
  countryCodes: List<CountryCode>,
): WritableArray =
  Arguments.createArray().apply {
    countryCodes.forEach { countryCode ->
      pushString(countryCode.value)
    }
  }

private fun ReadableMap.getRequiredNormalizedString(key: String): String =
  getString(key)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: throw ComplianceIdentifierFieldException(key)

private fun ReadableMap.optionalString(key: String): String? {
  if (!hasKey(key) || isNull(key) || getType(key) != ReadableType.String) {
    return null
  }
  return getString(key)
}

private fun ReadableMap.optionalMap(key: String): ReadableMap? {
  if (!hasKey(key)) {
    return null
  }
  if (isNull(key) || getType(key) != ReadableType.Map) {
    throw KycInfoFieldException(key)
  }
  return getMap(key) ?: throw KycInfoFieldException(key)
}

private fun ReadableMap.requiredInt(
  key: String,
  field: String,
): Int {
  if (!hasKey(key) || isNull(key) || getType(key) != ReadableType.Number) {
    throw KycInfoFieldException(field)
  }
  return getInt(key)
}

private fun mapOptionalKycNationalities(kycInfo: ReadableMap): List<CountryCode>? {
  if (!kycInfo.hasKey("nationalities")) {
    return null
  }
  if (kycInfo.isNull("nationalities") || kycInfo.getType("nationalities") != ReadableType.Array) {
    throw KycInfoFieldException("nationalities")
  }
  val array = kycInfo.getArray("nationalities") ?: throw KycInfoFieldException("nationalities")
  val values = mutableListOf<CountryCode>()
  for (index in 0 until array.size()) {
    if (array.getType(index) != ReadableType.String) {
      throw KycInfoFieldException("nationalities")
    }
    val value = array.getString(index) ?: throw KycInfoFieldException("nationalities")
    values.add(CountryCode.create(value))
  }
  return values.takeIf { it.isNotEmpty() }
}

private fun mapFromKycAddress(address: PaymentSheet.Address): ReadableMap {
  val result = Arguments.createMap()

  address.city?.let { result.putString("city", it) }
  address.country?.let { result.putString("country", it) }
  address.line1?.let { result.putString("line1", it) }
  address.line2?.let { result.putString("line2", it) }
  address.postalCode?.let { result.putString("postalCode", it) }
  address.state?.let { result.putString("state", it) }

  return result
}

private fun mapFromDateOfBirth(dateOfBirth: DateOfBirth): ReadableMap {
  val result = Arguments.createMap()
  result.putInt("day", dateOfBirth.day)
  result.putInt("month", dateOfBirth.month)
  result.putInt("year", dateOfBirth.year)
  return result
}

internal class KycInfoFieldException(
  field: String,
) : IllegalArgumentException("Invalid format for field: $field")

internal class ComplianceIdentifierFieldException(
  field: String,
) : IllegalArgumentException("Invalid format for field: $field")

internal class InvalidIdentifiersArrayException :
  IllegalArgumentException("Unexpected format of identifiers array. Expected dictionaries with String keys.")
