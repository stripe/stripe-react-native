package com.reactnativestripesdk.mappers

import android.annotation.SuppressLint
import com.facebook.testutils.shadows.ShadowArguments
import com.reactnativestripesdk.utils.mapCardBrand
import com.reactnativestripesdk.utils.mapFromBankAccount
import com.reactnativestripesdk.utils.mapFromBankAccountStatus
import com.reactnativestripesdk.utils.mapFromBankAccountType
import com.reactnativestripesdk.utils.mapFromCard
import com.reactnativestripesdk.utils.mapFromToken
import com.reactnativestripesdk.utils.mapFromUSBankAccountHolderType
import com.reactnativestripesdk.utils.mapFromUSBankAccountType
import com.reactnativestripesdk.utils.mapPaymentMethodType
import com.reactnativestripesdk.utils.mapToPaymentMethodType
import com.reactnativestripesdk.utils.mapTokenType
import com.stripe.android.model.BankAccount
import com.stripe.android.model.Card
import com.stripe.android.model.CardBrand
import com.stripe.android.model.CardFunding
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.Token
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.Date

@SuppressLint("RestrictedApi")
@RunWith(RobolectricTestRunner::class)
@Config(shadows = [ShadowArguments::class])
class IntentResultMapperTablesTest {
  @Test
  fun mapCardBrand_returnsTheBridgeNameOrUnknown() {
    val cases =
      listOf(
        CardBrand.AmericanExpress to "AmericanExpress",
        CardBrand.DinersClub to "DinersClub",
        CardBrand.Discover to "Discover",
        CardBrand.JCB to "JCB",
        CardBrand.MasterCard to "MasterCard",
        CardBrand.UnionPay to "UnionPay",
        CardBrand.Visa to "Visa",
        CardBrand.Unknown to "Unknown",
        null to "Unknown",
      )
    for ((brand, expected) in cases) {
      assertEquals(expected, mapCardBrand(brand))
    }
  }

  @Test
  fun paymentMethodTypeMappers_coverKnownUnknownAndNull() {
    val toString =
      listOf(
        PaymentMethod.Type.AfterpayClearpay to "AfterpayClearpay",
        PaymentMethod.Type.Alipay to "Alipay",
        PaymentMethod.Type.Card to "Card",
        PaymentMethod.Type.USBankAccount to "USBankAccount",
        PaymentMethod.Type.CashAppPay to "CashApp",
        PaymentMethod.Type.Link to "Link",
        null to "Unknown",
      )
    for ((type, expected) in toString) {
      assertEquals(expected, mapPaymentMethodType(type))
    }

    val fromString =
      listOf(
        "Card" to PaymentMethod.Type.Card,
        "CashApp" to PaymentMethod.Type.CashAppPay,
        "Link" to PaymentMethod.Type.Link,
        "not-a-type" to null,
        null to null,
      )
    for ((type, expected) in fromString) {
      assertEquals(expected, mapToPaymentMethodType(type))
    }
  }

  @Test
  fun tokenAndBankAccountMappers_coverEachBranchAndNull() {
    assertEquals("Account", mapTokenType(Token.Type.Account))
    assertEquals("BankAccount", mapTokenType(Token.Type.BankAccount))
    assertEquals("Card", mapTokenType(Token.Type.Card))
    assertEquals("CvcUpdate", mapTokenType(Token.Type.CvcUpdate))
    assertEquals("Person", mapTokenType(Token.Type.Person))
    assertEquals("Pii", mapTokenType(Token.Type.Pii))

    assertEquals("Company", mapFromBankAccountType(BankAccount.Type.Company))
    assertEquals("Individual", mapFromBankAccountType(BankAccount.Type.Individual))
    assertEquals("Unknown", mapFromBankAccountType(null))

    assertEquals("Errored", mapFromBankAccountStatus(BankAccount.Status.Errored))
    assertEquals("New", mapFromBankAccountStatus(BankAccount.Status.New))
    assertEquals("Validated", mapFromBankAccountStatus(BankAccount.Status.Validated))
    assertEquals("VerificationFailed", mapFromBankAccountStatus(BankAccount.Status.VerificationFailed))
    assertEquals("Verified", mapFromBankAccountStatus(BankAccount.Status.Verified))
    assertEquals("Unknown", mapFromBankAccountStatus(null))

    assertNull(mapFromBankAccount(null))
    val bank =
      BankAccount(
        "ba_123",
        "Jane Holder",
        BankAccount.Type.Individual,
        "Stripe Bank",
        "US",
        "usd",
        "fp_bank",
        "6789",
        "110000000",
        BankAccount.Status.Verified,
      )
    val mappedBank = mapFromBankAccount(bank)!!
    assertEquals("ba_123", mappedBank.getString("id"))
    assertEquals("Stripe Bank", mappedBank.getString("bankName"))
    assertEquals("Jane Holder", mappedBank.getString("accountHolderName"))
    assertEquals("Individual", mappedBank.getString("accountHolderType"))
    assertEquals("Verified", mappedBank.getString("status"))
    assertEquals("6789", mappedBank.getString("last4"))
  }

  @Test
  fun usBankAccountTypeMappers_coverKnownAndUnknown() {
    assertEquals(
      "Company",
      mapFromUSBankAccountHolderType(PaymentMethod.USBankAccount.USBankAccountHolderType.COMPANY),
    )
    assertEquals("Unknown", mapFromUSBankAccountHolderType(null))
    assertEquals(
      "Savings",
      mapFromUSBankAccountType(PaymentMethod.USBankAccount.USBankAccountType.SAVINGS),
    )
    assertEquals("Unknown", mapFromUSBankAccountType(null))
  }

  @Test
  fun mapFromCard_returnsNullOrTheCardFields() {
    assertNull(mapFromCard(null))
    val card =
      Card(
        12,
        2030,
        "Jane Doe",
        "1 Main",
        null,
        "Apt 2",
        "Austin",
        "TX",
        "78701",
        null,
        "US",
        "4242",
        CardBrand.Visa,
        CardFunding.Credit,
        "fp_card",
        "US",
        "usd",
        null,
        null,
        null,
        null,
      )
    val mapped = mapFromCard(card)!!
    assertEquals("Visa", mapped.getString("brand"))
    assertEquals(12, mapped.getInt("expMonth"))
    assertEquals(2030, mapped.getInt("expYear"))
    assertEquals("4242", mapped.getString("last4"))
    assertEquals("Austin", mapped.getMap("address")?.getString("city"))

    val missingExpiry =
      Card(
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        "1111",
        CardBrand.Unknown,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      )
    val mappedMissing = mapFromCard(missingExpiry)!!
    assertTrue(mappedMissing.isNull("expMonth"))
    assertTrue(mappedMissing.isNull("expYear"))
  }

  @Test
  fun mapFromToken_mapsACardToken() {
    val created = Date(1_700_000_000_000L)
    val cardToken =
      Token(
        "tok_card",
        Token.Type.Card,
        created,
        false,
        false,
        null,
        Card(
          1, 2031, null, null, null, null, null, null, null, null, null,
          "4242", CardBrand.Visa, CardFunding.Debit, null, "US", null, null, null, null, null,
        ),
      )
    val mappedCard = mapFromToken(cardToken)
    assertEquals("tok_card", mappedCard.getString("id"))
    assertEquals("Card", mappedCard.getString("type"))
    assertEquals("1700000000000", mappedCard.getString("created"))
    assertEquals("4242", mappedCard.getMap("card")?.getString("last4"))
    assertNull(mappedCard.getMap("bankAccount"))
  }

  @Test
  fun mapFromToken_mapsABankAccountToken() {
    val created = Date(1_700_000_000_000L)
    val bankToken =
      Token(
        "tok_bank",
        Token.Type.BankAccount,
        created,
        true,
        true,
        BankAccount(
          "ba_tok",
          null,
          BankAccount.Type.Company,
          "Bank",
          "US",
          "usd",
          null,
          "1111",
          "000111222",
          BankAccount.Status.New,
        ),
        null,
      )
    val mappedBank = mapFromToken(bankToken)
    assertEquals("BankAccount", mappedBank.getString("type"))
    assertEquals("ba_tok", mappedBank.getMap("bankAccount")?.getString("id"))
    assertTrue(mappedBank.getBoolean("livemode"))
    assertTrue(mappedBank.getBoolean("used"))
  }
}
