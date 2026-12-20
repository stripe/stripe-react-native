@file:OptIn(ExperimentalCryptoOnramp::class, LinkControllerPreview::class)

package com.reactnativestripesdk.mappers

import android.annotation.SuppressLint
import androidx.compose.ui.graphics.toArgb
import com.reactnativestripesdk.ComplianceIdentifierFieldException
import com.reactnativestripesdk.InvalidIdentifiersArrayException
import com.reactnativestripesdk.KycInfoFieldException
import com.reactnativestripesdk.mapAppearance
import com.reactnativestripesdk.mapConfig
import com.reactnativestripesdk.mapFromCryptoConsumerWallet
import com.reactnativestripesdk.mapFromKycInfo
import com.reactnativestripesdk.mapFromOnrampKycResult
import com.reactnativestripesdk.mapFromOnrampPartnerTermsResult
import com.reactnativestripesdk.mapFromWalletOwnershipChallenge
import com.reactnativestripesdk.mapGooglePayConfig
import com.reactnativestripesdk.mapOnrampPaymentMethodSelection
import com.reactnativestripesdk.mapPaymentDetailsType
import com.reactnativestripesdk.mapSamsungPayConfig
import com.reactnativestripesdk.mapToComplianceIdentifiers
import com.reactnativestripesdk.mapToIdType
import com.reactnativestripesdk.mapToKycInfo
import com.reactnativestripesdk.mapToLinkUserInfo
import com.reactnativestripesdk.utils.readableArrayOf
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.core.model.CountryCode
import com.stripe.android.crypto.onramp.ExperimentalCryptoOnramp
import com.stripe.android.crypto.onramp.model.CryptoNetwork
import com.stripe.android.crypto.onramp.model.IdType
import com.stripe.android.crypto.onramp.model.KycInfo
import com.stripe.android.crypto.onramp.model.OnrampKycResult
import com.stripe.android.crypto.onramp.model.OnrampPartnerTermsResult
import com.stripe.android.crypto.onramp.model.PaymentMethodDisplayData
import com.stripe.android.crypto.onramp.model.PaymentMethodSelection
import com.stripe.android.googlepaylauncher.GooglePayEnvironment
import com.stripe.android.googlepaylauncher.GooglePayPaymentMethodLauncher
import com.stripe.android.link.LinkAppearance.Style
import com.stripe.android.link.LinkControllerPreview
import com.stripe.android.model.CardBrand
import com.stripe.android.model.DateOfBirth
import com.stripe.android.paymentsheet.PaymentSheet
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@SuppressLint("RestrictedApi")
@Suppress("LargeClass")
@RunWith(RobolectricTestRunner::class)
class OnrampMappersTest {
  @Test
  fun mapGooglePayConfig_NullMap_ReturnsNull() {
    val result = mapGooglePayConfig(null)
    assertNull(result)
  }

  @Test
  fun mapGooglePayConfig_MissingMerchantCountryCode_ReturnsNull() {
    val params =
      readableMapOf(
        "merchantName" to "Test Merchant",
      )
    val result = mapGooglePayConfig(params)
    assertNull(result)
  }

  @Test
  fun mapGooglePayConfig_Defaults() {
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertEquals(GooglePayEnvironment.Production, result!!.environment)
    assertFalse(result.isEmailRequired)
    assertTrue(result.allowCreditCards)
    assertFalse(result.existingPaymentMethodRequired)
  }

  @Test
  fun mapGooglePayConfig_TestEnv() {
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
        "testEnv" to true,
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertEquals(GooglePayEnvironment.Test, result!!.environment)
  }

  @Test
  fun mapGooglePayConfig_IsEmailRequired_True() {
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
        "isEmailRequired" to true,
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertTrue(result!!.isEmailRequired)
  }

  @Test
  fun mapGooglePayConfig_AllowCreditCards_False() {
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
        "allowCreditCards" to false,
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertFalse(result!!.allowCreditCards)
  }

  @Test
  fun mapGooglePayConfig_MissingMerchantName_ReturnsNull() {
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
      )
    val result = mapGooglePayConfig(params)
    assertNull(result)
  }

  @Test
  fun mapGooglePayConfig_ExistingPaymentMethodRequired_False() {
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
        "existingPaymentMethodRequired" to false,
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertFalse(result!!.existingPaymentMethodRequired)
  }

  @Test
  fun mapGooglePayConfig_WithBillingAddressConfig_IsRequired() {
    val billingAddressConfig =
      readableMapOf(
        "isRequired" to true,
      )
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
        "billingAddressConfig" to billingAddressConfig,
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertTrue(result!!.billingAddressConfig.isRequired)
  }

  @Test
  fun mapGooglePayConfig_WithBillingAddressConfig_FullFormat() {
    val billingAddressConfig =
      readableMapOf(
        "format" to "Full",
      )
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
        "billingAddressConfig" to billingAddressConfig,
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertEquals(
      GooglePayPaymentMethodLauncher.BillingAddressConfig.Format.Full,
      result!!.billingAddressConfig.format,
    )
  }

  @Test
  fun mapGooglePayConfig_WithBillingAddressConfig_UnknownFormat_DefaultsToMin() {
    val billingAddressConfig =
      readableMapOf(
        "format" to "Unknown",
      )
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
        "billingAddressConfig" to billingAddressConfig,
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertEquals(
      GooglePayPaymentMethodLauncher.BillingAddressConfig.Format.Min,
      result!!.billingAddressConfig.format,
    )
  }

  @Test
  fun mapGooglePayConfig_WithBillingAddressConfig_IsPhoneNumberRequired() {
    val billingAddressConfig =
      readableMapOf(
        "isPhoneNumberRequired" to true,
      )
    val params =
      readableMapOf(
        "merchantCountryCode" to "US",
        "merchantName" to "Test Merchant",
        "billingAddressConfig" to billingAddressConfig,
      )
    val result = mapGooglePayConfig(params)

    assertNotNull(result)
    assertTrue(result!!.billingAddressConfig.isPhoneNumberRequired)
  }

  @Test
  fun mapSamsungPayConfig_NullMap_ReturnsNull() {
    assertNull(mapSamsungPayConfig(null))
  }

  @Test
  fun mapSamsungPayConfig_MissingServiceId_ReturnsNull() {
    assertNull(mapSamsungPayConfig(readableMapOf("merchantName" to "Test Merchant")))
  }

  @Test
  fun mapSamsungPayConfig_DefaultsCardBrands() {
    val result =
      mapSamsungPayConfig(
        readableMapOf(
          "serviceId" to "service-id",
          "merchantId" to "merchant-id",
          "merchantName" to "Test Merchant",
        ),
    )

    assertNotNull(result)
    assertEquals("service-id", result!!.privateField("serviceId"))
    assertEquals("merchant-id", result.privateField("merchantId"))
    assertEquals("Test Merchant", result.privateField("merchantName"))
    assertEquals(
      listOf(CardBrand.Visa, CardBrand.MasterCard, CardBrand.AmericanExpress, CardBrand.Discover),
      result.privateField("allowedCardBrands"),
    )
  }

  @Test
  fun mapSamsungPayConfig_EmptyAllowedCardBrands_DefaultsCardBrands() {
    val result =
      mapSamsungPayConfig(
        readableMapOf(
          "serviceId" to "service-id",
          "allowedCardBrands" to readableArrayOf(),
        ),
      )

    assertEquals(
      listOf(CardBrand.Visa, CardBrand.MasterCard, CardBrand.AmericanExpress, CardBrand.Discover),
      result!!.privateField("allowedCardBrands"),
    )
  }

  @Test
  fun mapSamsungPayConfig_MapsAllowedCardBrands() {
    val result =
      mapSamsungPayConfig(
        readableMapOf(
          "serviceId" to "service-id",
          "allowedCardBrands" to readableArrayOf(7, 5),
        ),
      )

    assertEquals(
      listOf(CardBrand.Visa, CardBrand.MasterCard),
      result!!.privateField("allowedCardBrands"),
    )
  }

  @Test
  fun mapSamsungPayConfig_ContactCollectionOptIn() {
    for (enabled in listOf(false, true)) {
      for (brands in listOf(readableArrayOf(), readableArrayOf(7, 5))) {
        val result =
          mapSamsungPayConfig(
            readableMapOf(
              "serviceId" to "service-id",
              "allowedCardBrands" to brands,
              "collectContactInformation" to enabled,
            ),
          )
        assertEquals(enabled, result!!.privateField("collectContactInformation"))
      }
    }
    val defaults = mapSamsungPayConfig(readableMapOf("serviceId" to "service-id"))
    assertEquals(false, defaults!!.privateField("collectContactInformation"))
  }

  @Test
  fun mapConfig_WithSamsungPayConfig() {
    val config =
      readableMapOf(
        "merchantDisplayName" to "Test",
        "samsungPay" to readableMapOf("serviceId" to "service-id"),
      )

    val result = mapConfig(config, "pk_test_123")
    val samsungPayConfig = result.privateField("samsungPayConfig")!!

    assertEquals("service-id", samsungPayConfig.privateField("serviceId"))
  }

  @Test
  fun mapConfig_WithCountryHint() {
    val config =
      readableMapOf(
        "merchantDisplayName" to "Test",
        "countryHint" to "DE",
      )

    val result = mapConfig(config, "pk_test_123")

    assertEquals("DE", result.privateField("countryHint"))
  }

  @Test
  fun mapConfig_WithoutCountryHint() {
    val config = readableMapOf("merchantDisplayName" to "Test")

    val result = mapConfig(config, "pk_test_123")

    assertNull(result.privateField("countryHint"))
  }

  @Test
  fun mapConfig_CardBrandAcceptanceDefaultsToAll() {
    val result = mapConfig(readableMapOf("merchantDisplayName" to "Test"), "pk_test_123")

    assertEquals(PaymentSheet.CardBrandAcceptance.all(), result.privateField("linkCardBrandAcceptance"))
    assertEquals(PaymentSheet.CardBrandAcceptance.all(), result.privateField("googlePayCardBrandAcceptance"))
  }

  @Test
  fun mapConfig_NullCardBrandAcceptanceDefaultsToAll() {
    val result = mapConfig(
      readableMapOf(
        "merchantDisplayName" to "Test",
        "linkCardBrandAcceptance" to null,
        "googlePayCardBrandAcceptance" to null,
      ),
      "pk_test_123",
    )

    assertEquals(PaymentSheet.CardBrandAcceptance.all(), result.privateField("linkCardBrandAcceptance"))
    assertEquals(PaymentSheet.CardBrandAcceptance.all(), result.privateField("googlePayCardBrandAcceptance"))
  }

  @Test
  fun mapConfig_ExplicitAllCardBrandAcceptance() {
    val result = mapConfig(
      readableMapOf(
        "merchantDisplayName" to "Test",
        "linkCardBrandAcceptance" to readableMapOf("filter" to "all"),
        "googlePayCardBrandAcceptance" to readableMapOf("filter" to "all"),
      ),
      "pk_test_123",
    )

    assertEquals(PaymentSheet.CardBrandAcceptance.all(), result.privateField("linkCardBrandAcceptance"))
    assertEquals(PaymentSheet.CardBrandAcceptance.all(), result.privateField("googlePayCardBrandAcceptance"))
  }

  @Test
  fun mapConfig_MapsIndependentCardBrandFilters() {
    val result = mapConfig(
      readableMapOf(
        "merchantDisplayName" to "Test",
        "linkCardBrandAcceptance" to readableMapOf(
          "filter" to "allowed",
          "brands" to readableArrayOf("visa", "mastercard", "amex", "discover"),
        ),
        "googlePayCardBrandAcceptance" to readableMapOf(
          "filter" to "disallowed",
          "brands" to readableArrayOf("amex", "discover"),
        ),
        "cardBrandAcceptance" to readableMapOf("filter" to "all"),
      ),
      "pk_test_123",
    )

    assertEquals(
      PaymentSheet.CardBrandAcceptance.allowed(
        listOf(
          PaymentSheet.CardBrandAcceptance.BrandCategory.Visa,
          PaymentSheet.CardBrandAcceptance.BrandCategory.Mastercard,
          PaymentSheet.CardBrandAcceptance.BrandCategory.Amex,
          PaymentSheet.CardBrandAcceptance.BrandCategory.Discover,
        ),
      ),
      result.privateField("linkCardBrandAcceptance"),
    )
    assertEquals(
      PaymentSheet.CardBrandAcceptance.disallowed(
        listOf(
          PaymentSheet.CardBrandAcceptance.BrandCategory.Amex,
          PaymentSheet.CardBrandAcceptance.BrandCategory.Discover,
        ),
      ),
      result.privateField("googlePayCardBrandAcceptance"),
    )
  }

  @Test
  fun mapConfig_LinkCardBrandFilterDoesNotAffectGooglePay() {
    val result = mapConfig(
      readableMapOf(
        "merchantDisplayName" to "Test",
        "linkCardBrandAcceptance" to readableMapOf(
          "filter" to "allowed",
          "brands" to readableArrayOf("visa"),
        ),
      ),
      "pk_test_123",
    )

    assertEquals(
      PaymentSheet.CardBrandAcceptance.allowed(listOf(PaymentSheet.CardBrandAcceptance.BrandCategory.Visa)),
      result.privateField("linkCardBrandAcceptance"),
    )
    assertEquals(PaymentSheet.CardBrandAcceptance.all(), result.privateField("googlePayCardBrandAcceptance"))
  }

  @Test
  fun mapConfig_GooglePayCardBrandFilterDoesNotAffectLink() {
    val result = mapConfig(
      readableMapOf(
        "merchantDisplayName" to "Test",
        "googlePayCardBrandAcceptance" to readableMapOf(
          "filter" to "allowed",
          "brands" to readableArrayOf("visa"),
        ),
      ),
      "pk_test_123",
    )

    assertEquals(
      PaymentSheet.CardBrandAcceptance.allowed(listOf(PaymentSheet.CardBrandAcceptance.BrandCategory.Visa)),
      result.privateField("googlePayCardBrandAcceptance"),
    )
    assertEquals(PaymentSheet.CardBrandAcceptance.all(), result.privateField("linkCardBrandAcceptance"))
  }

  @Test
  fun mapConfig_WithAppearance() {
    val appearance =
      readableMapOf(
        "style" to "ALWAYS_DARK",
      )
    val config =
      readableMapOf(
        "merchantDisplayName" to "Test",
        "appearance" to appearance,
        "cryptoCustomerId" to "cust_abc",
      )
    val result = mapConfig(config, "pk_test_123")

    assertNotNull(result)
  }

  @Test
  fun mapAppearance_EmptyMap_ReturnsDefaultValue() {
    val appearanceMap = readableMapOf()
    val result = mapAppearance(appearanceMap).build()

    assertEquals(Style.AUTOMATIC, result.style)
  }

  @Test
  fun mapAppearance_StyleAlwaysLight() {
    val appearanceMap =
      readableMapOf(
        "style" to "ALWAYS_LIGHT",
      )
    val result = mapAppearance(appearanceMap).build()

    assertEquals(Style.ALWAYS_LIGHT, result.style)
  }

  @Test
  fun mapAppearance_StyleAlwaysDark() {
    val appearanceMap =
      readableMapOf(
        "style" to "ALWAYS_DARK",
      )
    val result = mapAppearance(appearanceMap).build()

    assertEquals(Style.ALWAYS_DARK, result.style)
  }

  @Test
  fun mapAppearance_StyleUnknown_DefaultsToAutomatic() {
    val appearanceMap =
      readableMapOf(
        "style" to "SOMETHING_UNKNOWN",
      )
    val result = mapAppearance(appearanceMap).build()

    assertEquals(Style.AUTOMATIC, result.style)
  }

  @Test
  fun mapAppearance_WithLightColors() {
    val lightColors =
      readableMapOf(
        "primary" to "#FF0000",
        "contentOnPrimary" to "#FFFFFF",
        "borderSelected" to "#00FF00",
      )
    val appearanceMap =
      readableMapOf(
        "lightColors" to lightColors,
      )
    val state = mapAppearance(appearanceMap).build()

    assertEquals(0xFFFF0000.toInt(), state.lightColors.primary.toArgb())
    assertEquals(0xFFFFFFFF.toInt(), state.lightColors.contentOnPrimary.toArgb())
    assertEquals(0xFF00FF00.toInt(), state.lightColors.borderSelected.toArgb())
  }

  @Test
  fun mapAppearance_WithDarkColors() {
    val darkColors =
      readableMapOf(
        "primary" to "#0000FF",
        "contentOnPrimary" to "#000000",
        "borderSelected" to "#FF00FF",
      )
    val appearanceMap =
      readableMapOf(
        "darkColors" to darkColors,
      )
    val state = mapAppearance(appearanceMap).build()

    assertEquals(0xFF0000FF.toInt(), state.darkColors.primary.toArgb())
    assertEquals(0xFF000000.toInt(), state.darkColors.contentOnPrimary.toArgb())
    assertEquals(0xFFFF00FF.toInt(), state.darkColors.borderSelected.toArgb())
  }

  @Test
  fun mapAppearance_WithLightAndDarkColors() {
    val lightColors =
      readableMapOf(
        "primary" to "#FF0000",
        "contentOnPrimary" to "#FFFFFF",
        "borderSelected" to "#00FF00",
      )
    val darkColors =
      readableMapOf(
        "primary" to "#0000FF",
        "contentOnPrimary" to "#000000",
        "borderSelected" to "#FF00FF",
      )
    val appearanceMap =
      readableMapOf(
        "lightColors" to lightColors,
        "darkColors" to darkColors,
      )
    val state = mapAppearance(appearanceMap).build()

    assertEquals(0xFFFF0000.toInt(), state.lightColors.primary.toArgb())
    assertEquals(0xFFFFFFFF.toInt(), state.lightColors.contentOnPrimary.toArgb())
    assertEquals(0xFF00FF00.toInt(), state.lightColors.borderSelected.toArgb())

    assertEquals(0xFF0000FF.toInt(), state.darkColors.primary.toArgb())
    assertEquals(0xFF000000.toInt(), state.darkColors.contentOnPrimary.toArgb())
    assertEquals(0xFFFF00FF.toInt(), state.darkColors.borderSelected.toArgb())
  }

  @Test
  fun mapAppearance_WithPrimaryButton() {
    val primaryButton =
      readableMapOf(
        "cornerRadius" to 8.0,
        "height" to 48.0,
      )
    val appearanceMap =
      readableMapOf(
        "primaryButton" to primaryButton,
      )
    val state = mapAppearance(appearanceMap).build()

    assertEquals(8f, state.primaryButton.cornerRadiusDp)
    assertEquals(48f, state.primaryButton.heightDp)
  }

  @Test
  fun mapAppearance_WithPrimaryButtonPartialFields() {
    val primaryButton =
      readableMapOf(
        "cornerRadius" to 12.0,
      )
    val appearanceMap =
      readableMapOf(
        "primaryButton" to primaryButton,
      )
    val state = mapAppearance(appearanceMap).build()

    assertEquals(12f, state.primaryButton.cornerRadiusDp)
    assertNull(state.primaryButton.heightDp)
  }

  @Test
  fun mapAppearance_WithPrimaryButton_HeightOnly() {
    val primaryButton =
      readableMapOf(
        "height" to 48.0,
      )
    val appearanceMap =
      readableMapOf(
        "primaryButton" to primaryButton,
      )
    val state = mapAppearance(appearanceMap).build()

    assertNull(state.primaryButton.cornerRadiusDp)
    assertEquals(48f, state.primaryButton.heightDp)
  }

  @Test
  fun mapAppearance_WithPrimaryButton_EmptyMap() {
    val primaryButton = readableMapOf()
    val appearanceMap =
      readableMapOf(
        "primaryButton" to primaryButton,
      )
    val state = mapAppearance(appearanceMap).build()

    assertNull(state.primaryButton.cornerRadiusDp)
    assertNull(state.primaryButton.heightDp)
  }

  @Test
  fun mapAppearance_FullConfig() {
    val lightColors =
      readableMapOf(
        "primary" to "#FF0000",
        "contentOnPrimary" to "#FFFFFF",
        "borderSelected" to "#00FF00",
      )
    val darkColors =
      readableMapOf(
        "primary" to "#0000FF",
        "contentOnPrimary" to "#000000",
        "borderSelected" to "#FF00FF",
      )
    val primaryButton =
      readableMapOf(
        "cornerRadius" to 8.0,
        "height" to 48.0,
      )
    val appearanceMap =
      readableMapOf(
        "style" to "ALWAYS_LIGHT",
        "lightColors" to lightColors,
        "darkColors" to darkColors,
        "primaryButton" to primaryButton,
      )
    val state = mapAppearance(appearanceMap).build()

    assertEquals(Style.ALWAYS_LIGHT, state.style)

    assertEquals(0xFFFF0000.toInt(), state.lightColors.primary.toArgb())
    assertEquals(0xFFFFFFFF.toInt(), state.lightColors.contentOnPrimary.toArgb())
    assertEquals(0xFF00FF00.toInt(), state.lightColors.borderSelected.toArgb())

    assertEquals(0xFF0000FF.toInt(), state.darkColors.primary.toArgb())
    assertEquals(0xFF000000.toInt(), state.darkColors.contentOnPrimary.toArgb())
    assertEquals(0xFFFF00FF.toInt(), state.darkColors.borderSelected.toArgb())

    assertEquals(8f, state.primaryButton.cornerRadiusDp)
    assertEquals(48f, state.primaryButton.heightDp)
  }

  @Test
  fun mapPaymentDetailsType_MapsAllSupportedTypes() {
    assertEquals("Card", mapPaymentDetailsType(PaymentMethodDisplayData.Type.Card))
    assertEquals("BankAccount", mapPaymentDetailsType(PaymentMethodDisplayData.Type.BankAccount))
    assertEquals("GooglePay", mapPaymentDetailsType(PaymentMethodDisplayData.Type.GooglePay))
    assertEquals("SamsungPay", mapPaymentDetailsType(PaymentMethodDisplayData.Type.SamsungPay))
  }

  @Test
  fun mapOnrampPaymentMethodSelection_MapsSamsungPayParams() {
    val params =
      readableMapOf(
        "samsungPay" to
          readableMapOf(
            "currencyCode" to "USD",
            "amount" to 100,
            "orderNumber" to "order-123",
          ),
      )

    val result = mapOnrampPaymentMethodSelection("SamsungPay", params)

    assertTrue(result is PaymentMethodSelection.SamsungPay)
    assertEquals("USD", result.privateField("currencyCode"))
    assertEquals(100L, result.privateField("amount"))
    assertEquals("order-123", result.privateField("orderNumber"))
  }

  private fun Any.privateField(name: String): Any? =
    javaClass.getDeclaredField(name).let { field ->
      field.isAccessible = true
      field.get(this)
    }

  @Test
  fun mapOnrampPaymentMethodSelection_SamsungPayRequiresParams() {
    val error =
      assertThrows(IllegalArgumentException::class.java) {
        mapOnrampPaymentMethodSelection("SamsungPay", readableMapOf())
      }

    assertEquals("Missing samsungPay params in platformPayParams", error.message)
  }

  @Test
  fun kycInfo_PreservesIdTypes() {
    val cases =
      mapOf(
        "social_security_number" to IdType.SocialSecurityNumber,
        "ca_sin" to IdType.CanadianSocialInsuranceNumber,
        "co_nit" to IdType.ColombianTaxIdentificationNumber,
        "ph_tin" to IdType.PhilippinesTaxpayerIdentificationNumber,
      )

    for ((value, expectedType) in cases) {
      val kycInfo =
        KycInfo(
          firstName = null,
          lastName = null,
          idNumber = "123456789",
          idType = mapToIdType(value),
          dateOfBirth = null,
          address = null,
        )

      assertEquals(expectedType, kycInfo.idType)
      val result = mapFromKycInfo(kycInfo)
      assertEquals("123456789", result.getString("idNumber"))
      assertEquals(value, result.getString("idType"))
    }
  }

  @Test
  fun mapToIdType_NullOrUnknown_UsesDefault() {
    assertEquals(IdType.SocialSecurityNumber, mapToIdType(null))
    assertEquals(IdType.SocialSecurityNumber, mapToIdType("unknown"))
  }

  @Test
  fun mapToKycInfo_assignsIdTypeBirthPlaceAndNationalities() {
    val kycInfo =
      mapToKycInfo(
        readableMapOf(
          "idType" to "ca_sin",
          "birthCountry" to "fr",
          "birthCity" to "Paris",
          "nationalities" to readableArrayOf("us", "de"),
        ),
      )

    assertEquals(IdType.CanadianSocialInsuranceNumber, kycInfo.idType)
    assertEquals(CountryCode.create("FR"), kycInfo.birthCountry)
    assertEquals("Paris", kycInfo.birthCity)
    assertEquals(
      listOf(CountryCode.create("US"), CountryCode.create("DE")),
      kycInfo.nationalities,
    )
  }

  @Test
  fun mapToKycInfo_mapsDateOfBirthAndAddressAndDropsEmptyNationalities() {
    val kycInfo =
      mapToKycInfo(
        readableMapOf(
          "firstName" to "Jane",
          "lastName" to "Doe",
          "idNumber" to "123456789",
          "dateOfBirth" to readableMapOf("day" to 15, "month" to 6, "year" to 1990),
          "address" to
            readableMapOf(
              "city" to "San Francisco",
              "country" to "US",
              "line1" to "123 Main St",
              "line2" to "Apt 4",
              "postalCode" to "94105",
              "state" to "CA",
            ),
          "nationalities" to readableArrayOf(),
        ),
      )

    assertEquals("Jane", kycInfo.firstName)
    assertEquals("Doe", kycInfo.lastName)
    assertEquals("123456789", kycInfo.idNumber)
    assertEquals(DateOfBirth(day = 15, month = 6, year = 1990), kycInfo.dateOfBirth)
    val address = kycInfo.address
    assertNotNull(address)
    assertEquals("San Francisco", address!!.city)
    assertEquals("US", address.country)
    assertEquals("123 Main St", address.line1)
    assertEquals("Apt 4", address.line2)
    assertEquals("94105", address.postalCode)
    assertEquals("CA", address.state)
    assertNull(kycInfo.birthCountry)
    assertNull(kycInfo.birthCity)
    assertNull(kycInfo.nationalities)
  }

  @Test
  fun mapToKycInfo_nullScalarFieldsStayNull() {
    val kycInfo =
      mapToKycInfo(
        readableMapOf(
          "firstName" to null,
          "lastName" to null,
          "idNumber" to null,
          "birthCountry" to null,
          "birthCity" to null,
        ),
      )

    assertNull(kycInfo.firstName)
    assertNull(kycInfo.lastName)
    assertNull(kycInfo.idNumber)
    assertNull(kycInfo.birthCountry)
    assertNull(kycInfo.birthCity)
  }

  @Test
  fun mapToKycInfo_throwsWhenAddressIsNull() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(readableMapOf("address" to null))
      }

    assertEquals("Invalid format for field: address", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenDateOfBirthIsNull() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(readableMapOf("dateOfBirth" to null))
      }

    assertEquals("Invalid format for field: dateOfBirth", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenDateOfBirthSubfieldIsMissing() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(
          readableMapOf(
            "dateOfBirth" to readableMapOf("month" to 6, "year" to 1990),
          ),
        )
      }

    assertEquals("Invalid format for field: dateOfBirth", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenNationalitiesIsNull() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(readableMapOf("nationalities" to null))
      }

    assertEquals("Invalid format for field: nationalities", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenAddressIsNotAMap() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(readableMapOf("address" to "not-a-map"))
      }

    assertEquals("Invalid format for field: address", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenDateOfBirthIsNotAMap() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(readableMapOf("dateOfBirth" to "1990-06-15"))
      }

    assertEquals("Invalid format for field: dateOfBirth", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenDateOfBirthDayIsNotANumber() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(
          readableMapOf(
            "dateOfBirth" to readableMapOf("day" to "15", "month" to 6, "year" to 1990),
          ),
        )
      }

    assertEquals("Invalid format for field: dateOfBirth", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenNationalitiesIsNotAnArray() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(readableMapOf("nationalities" to "US"))
      }

    assertEquals("Invalid format for field: nationalities", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenNationalitiesHasNonStringElement() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(readableMapOf("nationalities" to readableArrayOf("FR", 123)))
      }

    assertEquals("Invalid format for field: nationalities", error.message)
  }

  @Test
  fun mapToKycInfo_throwsWhenNationalitiesHasNullElement() {
    val error =
      assertThrows(KycInfoFieldException::class.java) {
        mapToKycInfo(readableMapOf("nationalities" to readableArrayOf("FR", null)))
      }

    assertEquals("Invalid format for field: nationalities", error.message)
  }

  @Test
  fun mapFromKycInfo_AllFields() {
    val kycInfo =
      KycInfo(
        firstName = "Jane",
        lastName = "Doe",
        idNumber = "123456789",
        idType = IdType.SocialSecurityNumber,
        email = "jane@example.com",
        phone = "+14155552671",
        rawPhone = "(415) 555-2671",
        address =
          PaymentSheet.Address(
            city = "San Francisco",
            country = "US",
            line1 = "123 Main St",
            line2 = "Apt 4",
            postalCode = "94105",
            state = "CA",
          ),
        dateOfBirth = DateOfBirth(day = 15, month = 6, year = 1990),
        birthCountry = CountryCode.create("FR"),
        birthCity = "Paris",
        nationalities =
          listOf(
            CountryCode.create("FR"),
            CountryCode.create("DE"),
          ),
      )
    val result = mapFromKycInfo(kycInfo)

    assertEquals("jane@example.com", result.getString("email"))
    assertEquals("+14155552671", result.getString("phone"))
    assertEquals("(415) 555-2671", result.getString("rawPhone"))
    assertEquals("Jane", result.getString("firstName"))
    assertEquals("Doe", result.getString("lastName"))
    assertEquals("123456789", result.getString("idNumber"))
    assertEquals("social_security_number", result.getString("idType"))

    val address = result.getMap("address")
    assertNotNull(address)
    assertEquals("San Francisco", address!!.getString("city"))
    assertEquals("US", address.getString("country"))
    assertEquals("123 Main St", address.getString("line1"))
    assertEquals("Apt 4", address.getString("line2"))
    assertEquals("94105", address.getString("postalCode"))
    assertEquals("CA", address.getString("state"))

    val dob = result.getMap("dateOfBirth")
    assertNotNull(dob)
    assertEquals(15, dob!!.getInt("day"))
    assertEquals(6, dob.getInt("month"))
    assertEquals(1990, dob.getInt("year"))

    assertEquals("FR", result.getString("birthCountry"))
    assertEquals("Paris", result.getString("birthCity"))

    val nationalities = result.getArray("nationalities")
    assertNotNull(nationalities)
    assertEquals("FR", nationalities!!.getString(0))
    assertEquals("DE", nationalities.getString(1))
  }

  @Test
  fun mapFromKycInfo_AllNullFields() {
    val kycInfo =
      KycInfo(
        firstName = null,
        lastName = null,
        idNumber = null,
        address = null,
        dateOfBirth = null,
        birthCountry = null,
        birthCity = null,
        nationalities = null,
      )
    val result = mapFromKycInfo(kycInfo)

    assertFalse(result.hasKey("firstName"))
    assertFalse(result.hasKey("lastName"))
    assertFalse(result.hasKey("idNumber"))
    assertEquals("social_security_number", result.getString("idType"))
    assertFalse(result.hasKey("address"))
    assertFalse(result.hasKey("dateOfBirth"))
    assertFalse(result.hasKey("birthCountry"))
    assertFalse(result.hasKey("birthCity"))
    assertFalse(result.hasKey("nationalities"))
    assertFalse(result.hasKey("email"))
    assertFalse(result.hasKey("phone"))
    assertFalse(result.hasKey("rawPhone"))
  }

  @Test
  fun mapFromKycInfo_RawPhoneWithoutNormalizedPhone() {
    val result = mapFromKycInfo(
      KycInfo(
        firstName = null,
        lastName = null,
        idNumber = null,
        idType = IdType.SocialSecurityNumber,
        dateOfBirth = null,
        address = null,
        email = "jane@example.com",
        rawPhone = "555-2671",
      ),
    )
    assertEquals("jane@example.com", result.getString("email"))
    assertEquals("555-2671", result.getString("rawPhone"))
    assertFalse(result.hasKey("phone"))
  }

  @Test
  fun mapFromKycInfo_PartialFields() {
    val kycInfo =
      KycInfo(
        firstName = "Jane",
        lastName = null,
        idNumber = null,
        address = null,
        dateOfBirth = DateOfBirth(day = 1, month = 1, year = 2000),
        birthCountry = CountryCode.create("IT"),
        birthCity = "Rome",
        nationalities = listOf(CountryCode.create("IT")),
      )
    val result = mapFromKycInfo(kycInfo)

    assertEquals("Jane", result.getString("firstName"))
    assertFalse(result.hasKey("lastName"))
    assertFalse(result.hasKey("idNumber"))
    assertFalse(result.hasKey("address"))

    val dob = result.getMap("dateOfBirth")
    assertNotNull(dob)
    assertEquals(1, dob!!.getInt("day"))
    assertEquals(1, dob.getInt("month"))
    assertEquals(2000, dob.getInt("year"))
    assertEquals("IT", result.getString("birthCountry"))
    assertEquals("Rome", result.getString("birthCity"))
    assertEquals("IT", result.getArray("nationalities")!!.getString(0))
  }

  @Test
  fun mapFromKycInfo_AddressWithPartialFields() {
    val kycInfo =
      KycInfo(
        firstName = null,
        lastName = null,
        idNumber = null,
        address =
          PaymentSheet.Address(
            city = "New York",
            country = "US",
            line1 = null,
            line2 = null,
            postalCode = null,
            state = null,
          ),
        dateOfBirth = null,
        birthCountry = null,
        birthCity = null,
        nationalities = null,
      )
    val result = mapFromKycInfo(kycInfo)

    val address = result.getMap("address")
    assertNotNull(address)
    assertEquals("New York", address!!.getString("city"))
    assertEquals("US", address.getString("country"))
    assertFalse(address.hasKey("line1"))
    assertFalse(address.hasKey("line2"))
    assertFalse(address.hasKey("postalCode"))
    assertFalse(address.hasKey("state"))
  }

  @Test
  fun mapFromWalletOwnershipChallenge_MapsAllFields() {
    val result =
      mapFromWalletOwnershipChallenge(
        challengeId = "cwoc_123",
        walletAddress = "0x1234",
        network = CryptoNetwork.Solana,
        message = "Sign this exact message",
        expiresAt = "2026-07-15T16:00:00Z",
      )

    assertEquals("cwoc_123", result.getString("challengeId"))
    assertEquals("0x1234", result.getString("walletAddress"))
    assertEquals("solana", result.getString("network"))
    assertEquals("Sign this exact message", result.getString("message"))
    assertEquals("2026-07-15T16:00:00Z", result.getString("expiresAt"))
  }

  @Test
  fun mapFromCryptoConsumerWallet_MapsAllFields() {
    val result =
      mapFromCryptoConsumerWallet(
        id = "ccw_123",
        network = CryptoNetwork.Ethereum,
        walletAddress = "0xabcd",
        verifiedOwnership = true,
      )

    assertEquals("ccw_123", result.getString("id"))
    assertEquals("0xabcd", result.getString("walletAddress"))
    assertEquals("ethereum", result.getString("network"))
    assertTrue(result.getBoolean("verifiedOwnership"))
  }

  @Test
  fun mapToComplianceIdentifiers_ValidIdentifiers_ReturnsIdentifiers() {
    val identifiers =
      readableArrayOf(
        readableMapOf(
          "type" to " AT_STN ",
          "value" to " 123456789 ",
        ),
        readableMapOf(
          "type" to "DE_STN",
          "value" to "987654321",
        ),
      )

    val result = mapToComplianceIdentifiers(identifiers)

    assertEquals(2, result.size)
  }

  @Test
  fun mapToComplianceIdentifiers_BlankType_ThrowsFieldException() {
    val identifiers =
      readableArrayOf(
        readableMapOf(
          "type" to "   ",
          "value" to "123456789",
        ),
      )

    val error =
      assertThrows(ComplianceIdentifierFieldException::class.java) {
        mapToComplianceIdentifiers(identifiers)
      }

    assertEquals("Invalid format for field: type", error.message)
  }

  @Test
  fun mapToComplianceIdentifiers_BlankValue_ThrowsFieldException() {
    val identifiers =
      readableArrayOf(
        readableMapOf(
          "type" to "AT_STN",
          "value" to "   ",
        ),
      )

    val error =
      assertThrows(ComplianceIdentifierFieldException::class.java) {
        mapToComplianceIdentifiers(identifiers)
      }

    assertEquals("Invalid format for field: value", error.message)
  }

  @Test
  fun mapToComplianceIdentifiers_NonMapEntry_ThrowsInvalidArrayException() {
    val identifiers = readableArrayOf("AT_STN")

    val error =
      assertThrows(InvalidIdentifiersArrayException::class.java) {
        mapToComplianceIdentifiers(identifiers)
      }

    assertEquals(
      "Unexpected format of identifiers array. Expected dictionaries with String keys.",
      error.message,
    )
  }

  @Test
  fun mapFromOnrampKycResult_preservesOutcomes() {
    val submitted = mapFromOnrampKycResult(nativeResult(OnrampKycResult.Submitted::class.java))
    assertEquals("Submitted", submitted.getString("status"))
    assertFalse(submitted.hasKey("error"))

    val pendingVerification = mapFromOnrampKycResult(
      nativeResult(OnrampKycResult.PendingVerification::class.java),
    )
    assertEquals("PendingVerification", pendingVerification.getString("status"))
    assertFalse(pendingVerification.hasKey("error"))

    val notRequired = mapFromOnrampKycResult(nativeResult(OnrampKycResult.NotRequired::class.java))
    assertEquals("NotRequired", notRequired.getString("status"))
    assertFalse(notRequired.hasKey("error"))

    val canceled = mapFromOnrampKycResult(nativeResult(OnrampKycResult.Cancelled::class.java))
    assertEquals("Canceled", canceled.getMap("error")!!.getString("code"))
    assertFalse(canceled.hasKey("status"))

    val failed = mapFromOnrampKycResult(
      nativeResult(OnrampKycResult.Failed::class.java, IllegalStateException("Upload failed")),
    )
    assertEquals("Failed", failed.getMap("error")!!.getString("code"))
    assertEquals("Upload failed", failed.getMap("error")!!.getString("message"))
    assertFalse(failed.hasKey("status"))
  }

  @Test
  fun mapFromOnrampPartnerTermsResult_preservesOutcomes() {
    val accepted = mapFromOnrampPartnerTermsResult(nativeResult(OnrampPartnerTermsResult.Accepted::class.java))
    assertEquals("Accepted", accepted.getString("status"))
    assertFalse(accepted.hasKey("error"))

    val notRequired = mapFromOnrampPartnerTermsResult(
      nativeResult(OnrampPartnerTermsResult.NotRequired::class.java),
    )
    assertEquals("NotRequired", notRequired.getString("status"))
    assertFalse(notRequired.hasKey("error"))

    val canceled = mapFromOnrampPartnerTermsResult(nativeResult(OnrampPartnerTermsResult.Cancelled::class.java))
    assertEquals("Canceled", canceled.getMap("error")!!.getString("code"))
    assertFalse(canceled.hasKey("status"))

    val failed = mapFromOnrampPartnerTermsResult(
      nativeResult(OnrampPartnerTermsResult.Failed::class.java, IllegalStateException("Acceptance failed")),
    )
    assertEquals("Failed", failed.getMap("error")!!.getString("code"))
    assertEquals("Acceptance failed", failed.getMap("error")!!.getString("message"))
    assertFalse(failed.hasKey("status"))
  }

  @Test
  fun mapToLinkUserInfo_usesEmptyDefaultsWhenFieldsAreOmitted() {
    val result = mapToLinkUserInfo(readableMapOf())

    assertEquals("", result.email)
    assertEquals("", result.phone)
    assertEquals("", result.country)
    assertNull(result.fullName)
  }

  @Test
  fun mapToLinkUserInfo_usesEmptyDefaultsWhenFieldsAreNull() {
    val result =
      mapToLinkUserInfo(
        readableMapOf(
          "email" to null,
          "phone" to null,
          "country" to null,
          "fullName" to null,
        ),
      )

    assertEquals("", result.email)
    assertEquals("", result.phone)
    assertEquals("", result.country)
    assertNull(result.fullName)
  }

  @Test
  fun mapToLinkUserInfo_usesEmptyDefaultsWhenFieldsAreMalformed() {
    val result =
      mapToLinkUserInfo(
        readableMapOf(
          "email" to 12,
          "phone" to true,
          "country" to readableArrayOf("US"),
          "fullName" to 7,
        ),
      )

    assertEquals("", result.email)
    assertEquals("", result.phone)
    assertEquals("", result.country)
    assertNull(result.fullName)
  }

  @Suppress("UNCHECKED_CAST")
  private fun <T> nativeResult(type: Class<T>, vararg arguments: Any): T =
    type.declaredConstructors.single { !it.isSynthetic && it.parameterCount == arguments.size }
      .apply { isAccessible = true }
      .newInstance(*arguments) as T
}
