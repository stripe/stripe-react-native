package com.reactnativestripe.financialconnections

import android.net.Uri
import com.stripe.android.financialconnections.model.Balance
import com.stripe.android.financialconnections.model.BalanceRefresh
import com.stripe.android.financialconnections.model.CashBalance
import com.stripe.android.financialconnections.model.CreditBalance
import com.stripe.android.financialconnections.model.FinancialConnectionsAccount
import com.stripe.android.financialconnections.model.FinancialConnectionsAccountList
import com.stripe.android.financialconnections.model.FinancialConnectionsSession
import com.reactnativestripe.core.mapFromMicrodepositType
import com.reactnativestripe.core.mapFromPaymentIntentResult
import com.reactnativestripe.core.mapFromSetupIntentResult
import com.reactnativestripe.core.mapIntentStatus
import com.reactnativestripe.core.mapNextAction
import com.stripe.android.model.BankAccount
import com.stripe.android.model.MicrodepositType
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.SetupIntent
import com.stripe.android.model.StripeIntent
import com.stripe.android.model.Token
import java.util.Date
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class FinancialConnectionsMappersTest {
  @Before
  fun installMaps() {
    installReactNativeMaps()
  }

  @Test
  fun sessionMapsAccountFieldsBalancesAndEnumStrings() {
    val balance =
      Balance(
        asOf = 1_700_000_000,
        current = mapOf("usd" to 2500),
        type = Balance.Type.CASH,
        cash = CashBalance(mapOf("usd" to 2400)),
        credit = CreditBalance(mapOf("usd" to 10)),
      )
    val refresh =
      BalanceRefresh(
        status = BalanceRefresh.BalanceRefreshStatus.SUCCEEDED,
        lastAttemptedAt = 1_700_000_100,
      )
    val account =
      FinancialConnectionsAccount(
        category = FinancialConnectionsAccount.Category.CASH,
        created = 1_700_000_000,
        id = "fca_123",
        institutionName = "Bank of Testing",
        livemode = false,
        status = FinancialConnectionsAccount.Status.ACTIVE,
        subcategory = FinancialConnectionsAccount.Subcategory.CHECKING,
        supportedPaymentMethodTypes =
          listOf(FinancialConnectionsAccount.SupportedPaymentMethodTypes.US_BANK_ACCOUNT),
        balance = balance,
        balanceRefresh = refresh,
        displayName = "Checking",
        last4 = "6789",
        permissions = listOf(FinancialConnectionsAccount.Permissions.PAYMENT_METHOD),
      )
    val session = session(accountList(account), id = "fcsess_123", clientSecret = "fcsess_secret")

    val map = FinancialConnectionsMappers.mapSession(session)
    assertEquals("fcsess_123", map.getString("id"))
    assertEquals("fcsess_secret", map.getString("clientSecret"))
    assertEquals(false, map.getBoolean("livemode"))
    val mapped = map.getArray("accounts")!!.getMap(0)!!
    assertEquals("fca_123", mapped.getString("id"))
    assertEquals("Checking", mapped.getString("displayName"))
    assertEquals("active", mapped.getString("status"))
    assertEquals("cash", mapped.getString("category"))
    assertEquals("checking", mapped.getString("subcategory"))
    assertEquals("Bank of Testing", mapped.getString("institutionName"))
    assertEquals("6789", mapped.getString("last4"))
    assertEquals(1_700_000_000_000.0, mapped.getDouble("created"), 0.0)
    assertEquals("paymentMethod", mapped.getArray("permissions")!!.getString(0))
    assertEquals("usBankAccount", mapped.getArray("supportedPaymentMethodTypes")!!.getString(0))
    val mappedBalance = mapped.getMap("balance")!!
    assertEquals(1_700_000_000_000.0, mappedBalance.getDouble("asOf"), 0.0)
    assertEquals("cash", mappedBalance.getString("type"))
    assertEquals(2500, mappedBalance.getMap("current")!!.getInt("usd"))
    assertEquals(2400, mappedBalance.getMap("cash")!!.getMap("available")!!.getInt("usd"))
    assertEquals(10, mappedBalance.getMap("credit")!!.getMap("used")!!.getInt("usd"))
    val mappedRefresh = mapped.getMap("balanceRefresh")!!
    assertEquals("succeeded", mappedRefresh.getString("status"))
    assertEquals(1_700_000_100_000.0, mappedRefresh.getDouble("lastAttemptedAt"), 0.0)
  }

  @Test
  fun sessionOmitsAMissingBalance() {
    val account =
      FinancialConnectionsAccount(
        category = FinancialConnectionsAccount.Category.CREDIT,
        created = 10,
        id = "fca_empty",
        institutionName = "Bank",
        livemode = true,
        status = FinancialConnectionsAccount.Status.INACTIVE,
        subcategory = FinancialConnectionsAccount.Subcategory.CREDIT_CARD,
        supportedPaymentMethodTypes = emptyList(),
        displayName = null,
        last4 = null,
        permissions = null,
      )
    val session = session(accountList(account), id = "fcsess_empty", clientSecret = "secret", livemode = true)
    val mapped = FinancialConnectionsMappers.mapSession(session).getArray("accounts")!!.getMap(0)!!
    assertNull(mapped.getMap("balance"))
    assertNull(mapped.getMap("balanceRefresh"))
    assertEquals("inactive", mapped.getString("status"))
    assertEquals("credit", mapped.getString("category"))
    assertEquals("creditCard", mapped.getString("subcategory"))
    assertEquals(0, mapped.getArray("permissions")!!.size())
    assertEquals(0, mapped.getArray("supportedPaymentMethodTypes")!!.size())
  }

  @Test
  fun accountEnumStringsCoverEveryBranch() {
    val status = FinancialConnectionsMappers::mapAccountStatus
    assertEquals("active", status(FinancialConnectionsAccount.Status.ACTIVE))
    assertEquals("disconnected", status(FinancialConnectionsAccount.Status.DISCONNECTED))
    assertEquals("inactive", status(FinancialConnectionsAccount.Status.INACTIVE))
    assertEquals("unparsable", status(FinancialConnectionsAccount.Status.UNKNOWN))

    assertEquals("cash", FinancialConnectionsMappers.mapAccountCategory(FinancialConnectionsAccount.Category.CASH))
    assertEquals("credit", FinancialConnectionsMappers.mapAccountCategory(FinancialConnectionsAccount.Category.CREDIT))
    assertEquals(
      "investment",
      FinancialConnectionsMappers.mapAccountCategory(FinancialConnectionsAccount.Category.INVESTMENT),
    )
    assertEquals("other", FinancialConnectionsMappers.mapAccountCategory(FinancialConnectionsAccount.Category.OTHER))
    assertEquals(
      "unparsable",
      FinancialConnectionsMappers.mapAccountCategory(FinancialConnectionsAccount.Category.UNKNOWN),
    )

    assertEquals(
      "checking",
      FinancialConnectionsMappers.mapAccountSubcategory(FinancialConnectionsAccount.Subcategory.CHECKING),
    )
    assertEquals(
      "creditCard",
      FinancialConnectionsMappers.mapAccountSubcategory(FinancialConnectionsAccount.Subcategory.CREDIT_CARD),
    )
    assertEquals(
      "lineOfCredit",
      FinancialConnectionsMappers.mapAccountSubcategory(FinancialConnectionsAccount.Subcategory.LINE_OF_CREDIT),
    )
    assertEquals(
      "mortgage",
      FinancialConnectionsMappers.mapAccountSubcategory(FinancialConnectionsAccount.Subcategory.MORTGAGE),
    )
    assertEquals(
      "other",
      FinancialConnectionsMappers.mapAccountSubcategory(FinancialConnectionsAccount.Subcategory.OTHER),
    )
    assertEquals(
      "savings",
      FinancialConnectionsMappers.mapAccountSubcategory(FinancialConnectionsAccount.Subcategory.SAVINGS),
    )
    assertEquals(
      "unparsable",
      FinancialConnectionsMappers.mapAccountSubcategory(FinancialConnectionsAccount.Subcategory.UNKNOWN),
    )

    assertEquals(
      "paymentMethod",
      FinancialConnectionsMappers.mapAccountPermission(FinancialConnectionsAccount.Permissions.PAYMENT_METHOD),
    )
    assertEquals(
      "balances",
      FinancialConnectionsMappers.mapAccountPermission(FinancialConnectionsAccount.Permissions.BALANCES),
    )
    assertEquals(
      "ownership",
      FinancialConnectionsMappers.mapAccountPermission(FinancialConnectionsAccount.Permissions.OWNERSHIP),
    )
    assertEquals(
      "transactions",
      FinancialConnectionsMappers.mapAccountPermission(FinancialConnectionsAccount.Permissions.TRANSACTIONS),
    )
    assertEquals(
      "accountNumbers",
      FinancialConnectionsMappers.mapAccountPermission(FinancialConnectionsAccount.Permissions.ACCOUNT_NUMBERS),
    )
    assertEquals(
      "unparsable",
      FinancialConnectionsMappers.mapAccountPermission(FinancialConnectionsAccount.Permissions.UNKNOWN),
    )

    assertEquals(
      "usBankAccount",
      FinancialConnectionsMappers.mapSupportedPaymentMethod(
        FinancialConnectionsAccount.SupportedPaymentMethodTypes.US_BANK_ACCOUNT,
      ),
    )
    assertEquals(
      "link",
      FinancialConnectionsMappers.mapSupportedPaymentMethod(
        FinancialConnectionsAccount.SupportedPaymentMethodTypes.LINK,
      ),
    )
    assertEquals(
      "unparsable",
      FinancialConnectionsMappers.mapSupportedPaymentMethod(
        FinancialConnectionsAccount.SupportedPaymentMethodTypes.UNKNOWN,
      ),
    )
    assertEquals("cash", FinancialConnectionsMappers.mapBalanceType(Balance.Type.CASH))
    assertEquals("credit", FinancialConnectionsMappers.mapBalanceType(Balance.Type.CREDIT))
    assertEquals("unparsable", FinancialConnectionsMappers.mapBalanceType(Balance.Type.UNKNOWN))
    assertEquals(
      "succeeded",
      FinancialConnectionsMappers.mapBalanceRefreshStatus(BalanceRefresh.BalanceRefreshStatus.SUCCEEDED),
    )
    assertEquals(
      "failed",
      FinancialConnectionsMappers.mapBalanceRefreshStatus(BalanceRefresh.BalanceRefreshStatus.FAILED),
    )
    assertEquals(
      "pending",
      FinancialConnectionsMappers.mapBalanceRefreshStatus(BalanceRefresh.BalanceRefreshStatus.PENDING),
    )
    assertEquals(
      "unparsable",
      FinancialConnectionsMappers.mapBalanceRefreshStatus(BalanceRefresh.BalanceRefreshStatus.UNKNOWN),
    )
    assertEquals("null", FinancialConnectionsMappers.mapBalanceRefreshStatus(null))
  }

  @Test
  fun tokenMapsABankAccountAndAMissingOne() {
    val created = Date(1_700_000_000_000)
    val bank =
      BankAccount(
        id = "ba_123",
        accountHolderName = "Jane Doe",
        accountHolderType = BankAccount.Type.Individual,
        bankName = "Test Bank",
        countryCode = "US",
        currency = "usd",
        fingerprint = "fp_123",
        last4 = "6789",
        routingNumber = "110000000",
        status = BankAccount.Status.Verified,
      )
    val token =
      Token(
        id = "btok_123",
        type = Token.Type.BankAccount,
        created = created,
        livemode = false,
        used = true,
        bankAccount = bank,
      )
    val map = FinancialConnectionsMappers.mapToken(token)
    assertEquals("btok_123", map.getString("id"))
    assertEquals(false, map.getBoolean("livemode"))
    assertEquals(true, map.getBoolean("used"))
    assertEquals("BankAccount", map.getString("type"))
    assertEquals(created.time.toDouble(), map.getDouble("created"), 0.0)
    val mappedBank = map.getMap("bankAccount")!!
    assertEquals("ba_123", mappedBank.getString("id"))
    assertEquals("Jane Doe", mappedBank.getString("accountHolderName"))
    assertEquals("Individual", mappedBank.getString("accountHolderType"))
    assertEquals("Test Bank", mappedBank.getString("bankName"))
    assertEquals("US", mappedBank.getString("country"))
    assertEquals("usd", mappedBank.getString("currency"))
    assertEquals("110000000", mappedBank.getString("routingNumber"))
    assertEquals("fp_123", mappedBank.getString("fingerprint"))
    assertEquals("Verified", mappedBank.getString("status"))
    assertEquals("6789", mappedBank.getString("last4"))

    val empty =
      FinancialConnectionsMappers.mapToken(
        Token(
          id = "btok_empty",
          type = Token.Type.BankAccount,
          created = created,
          livemode = true,
          used = false,
          bankAccount = null,
        ),
      )
    assertEquals(true, empty.isNull("bankAccount"))

    assertEquals("Company", FinancialConnectionsMappers.mapBankHolderType(BankAccount.Type.Company))
    assertEquals("Individual", FinancialConnectionsMappers.mapBankHolderType(BankAccount.Type.Individual))
    assertEquals("Unknown", FinancialConnectionsMappers.mapBankHolderType(null))
    assertEquals("Errored", FinancialConnectionsMappers.mapBankStatus(BankAccount.Status.Errored))
    assertEquals("New", FinancialConnectionsMappers.mapBankStatus(BankAccount.Status.New))
    assertEquals("Validated", FinancialConnectionsMappers.mapBankStatus(BankAccount.Status.Validated))
    assertEquals(
      "VerificationFailed",
      FinancialConnectionsMappers.mapBankStatus(BankAccount.Status.VerificationFailed),
    )
    assertEquals("Verified", FinancialConnectionsMappers.mapBankStatus(BankAccount.Status.Verified))
    assertEquals("Unknown", FinancialConnectionsMappers.mapBankStatus(null))
  }

  @Test
  fun paymentAndSetupIntentsMapStatusAmountAndNextAction() {
    val microdeposits =
      StripeIntent.NextActionData.VerifyWithMicrodeposits(
        arrivalDate = 1_700_000_200L,
        hostedVerificationUrl = "https://stripe.test/verify",
        microdepositType = MicrodepositType.DESCRIPTOR_CODE,
      )
    val payment =
      paymentIntent(
        id = "pi_123",
        clientSecret = "pi_secret",
        status = StripeIntent.Status.RequiresAction,
        description = "Rent",
        receiptEmail = "jane@example.com",
        paymentMethodId = "pm_123",
        paymentMethod = paymentMethod("pm_123"),
        amount = 5000L,
        created = 1_700_000_000L,
        nextActionData = microdeposits,
      )
    val mapped = mapFromPaymentIntentResult(payment)
    assertEquals("pi_123", mapped.getString("id"))
    assertEquals("pi_secret", mapped.getString("clientSecret"))
    assertEquals("usd", mapped.getString("currency"))
    assertEquals("RequiresAction", mapped.getString("status"))
    assertEquals("Rent", mapped.getString("description"))
    assertEquals("jane@example.com", mapped.getString("receiptEmail"))
    assertEquals("pm_123", mapped.getString("paymentMethodId"))
    val method = mapped.getMap("paymentMethod")!!
    assertEquals("pm_123", method.getString("id"))
    assertEquals(false, method.getBoolean("livemode"))
    assertEquals("Card", method.getString("paymentMethodType"))
    assertEquals(false, method.isNull("billingDetails"))
    val bank = method.getMap("USBankAccount")!!
    assertEquals(true, bank.isNull("last4"))
    assertEquals(true, bank.isNull("bankName"))
    assertEquals(true, bank.isNull("routingNumber"))
    assertEquals(5000.0, mapped.getDouble("amount"), 0.0)
    assertEquals("1700000000000", mapped.getString("created"))
    assertEquals("Automatic", mapped.getString("captureMethod"))
    assertEquals("Automatic", mapped.getString("confirmationMethod"))
    val next = mapped.getMap("nextAction")!!
    assertEquals("verifyWithMicrodeposits", next.getString("type"))
    assertEquals("https://stripe.test/verify", next.getString("redirectUrl"))
    assertEquals("descriptorCode", next.getString("microdepositType"))
    assertEquals(1_700_000_200L.toString(), next.getString("arrivalDate"))

    val redirect =
      mapNextAction(
        StripeIntent.NextActionType.RedirectToUrl,
        StripeIntent.NextActionData.RedirectToUrl(
          url = Uri.parse("https://stripe.test/redirect"),
          returnUrl = "example://return",
        ),
      )!!
    assertEquals("urlRedirect", redirect.getString("type"))
    assertEquals("https://stripe.test/redirect", redirect.getString("redirectUrl"))
    val oxxo =
      mapNextAction(
        StripeIntent.NextActionType.DisplayOxxoDetails,
        StripeIntent.NextActionData.DisplayOxxoDetails(
          1_700_000_300,
          "123456",
          "https://stripe.test/oxxo",
        ),
      )!!
    assertEquals("oxxoVoucher", oxxo.getString("type"))
    assertEquals("https://stripe.test/oxxo", oxxo.getString("voucherURL"))
    assertNull(mapNextAction(StripeIntent.NextActionType.CashAppRedirect, null))
    assertNull(mapNextAction(null, null))
    assertEquals("amounts", mapFromMicrodepositType(MicrodepositType.AMOUNTS))
    assertEquals("descriptorCode", mapFromMicrodepositType(MicrodepositType.DESCRIPTOR_CODE))
    assertEquals("unknown", mapFromMicrodepositType(MicrodepositType.UNKNOWN))

    val withoutAmount =
      mapFromPaymentIntentResult(
        paymentIntent(
          id = "pi_none",
          clientSecret = "pi_secret",
          status = StripeIntent.Status.Succeeded,
          created = 1L,
          amount = null,
          paymentMethod = null,
        ),
      )
    assertEquals(true, withoutAmount.isNull("amount"))
    assertEquals(true, withoutAmount.isNull("paymentMethod"))
    assertEquals("Succeeded", withoutAmount.getString("status"))

    val setup =
      mapFromSetupIntentResult(
        setupIntent(
          id = "seti_123",
          clientSecret = "seti_secret",
          isLiveMode = true,
          status = StripeIntent.Status.Processing,
          description = "Save",
          paymentMethodId = "pm_456",
          created = 1_700_000_000L,
          usage = StripeIntent.Usage.OffSession,
          paymentMethodTypes = listOf("us_bank_account"),
        ),
      )
    assertEquals("seti_123", setup.getString("id"))
    assertEquals("seti_secret", setup.getString("clientSecret"))
    assertEquals(true, setup.getBoolean("livemode"))
    assertEquals("Processing", setup.getString("status"))
    assertEquals("Save", setup.getString("description"))
    assertEquals("pm_456", setup.getString("paymentMethodId"))
    assertEquals("1700000000000", setup.getString("created"))
    assertEquals("OffSession", setup.getString("usage"))
    assertEquals("USBankAccount", setup.getArray("paymentMethodTypes")!!.getString(0))
    assertEquals(true, setup.isNull("lastSetupError"))

    val unknownSetup =
      mapFromSetupIntentResult(
        setupIntent(
          id = "seti_unknown",
          status = null,
          created = 0L,
          usage = null,
          paymentMethodTypes = emptyList(),
        ),
      )
    assertEquals(0, FinancialConnectionsMappers.stringArray(null).size())
    assertEquals("Unknown", unknownSetup.getString("status"))
    assertEquals("0", unknownSetup.getString("created"))
    assertEquals("Unknown", unknownSetup.getString("usage"))
    assertEquals(0, unknownSetup.getArray("paymentMethodTypes")!!.size())

    assertEquals("Succeeded", mapIntentStatus(StripeIntent.Status.Succeeded))
    assertEquals(
      "RequiresPaymentMethod",
      mapIntentStatus(StripeIntent.Status.RequiresPaymentMethod),
    )
    assertEquals(
      "RequiresConfirmation",
      mapIntentStatus(StripeIntent.Status.RequiresConfirmation),
    )
    assertEquals("Canceled", mapIntentStatus(StripeIntent.Status.Canceled))
    assertEquals("Processing", mapIntentStatus(StripeIntent.Status.Processing))
    assertEquals("RequiresAction", mapIntentStatus(StripeIntent.Status.RequiresAction))
    assertEquals("RequiresCapture", mapIntentStatus(StripeIntent.Status.RequiresCapture))
    assertEquals("Unknown", mapIntentStatus(null))
  }

  @Test
  fun mapFactoriesStayReadableAndDefaultsCallReactNativeArguments() {
    assertNotNull(ReactMaps.newMap)
    assertNotNull(ReactMaps.newArray)
    assertNotSame(ReactMaps.newMap, defaultMapFactory)
    assertNotSame(ReactMaps.newArray, defaultArrayFactory)
    assertNotNull(defaultMapFactory.invoke())
    assertNotNull(defaultArrayFactory.invoke())
  }
}

private fun accountList(account: FinancialConnectionsAccount) =
  FinancialConnectionsAccountList(
    data = listOf(account),
    hasMore = false,
    url = "https://stripe.test/accounts",
    count = 1,
    totalCount = 1,
  )

private fun session(
  accounts: FinancialConnectionsAccountList,
  id: String,
  clientSecret: String,
  livemode: Boolean = false,
) =
  FinancialConnectionsSession(
    clientSecret = clientSecret,
    id = id,
    accountsOld = accounts,
    accountsNew = accounts,
    livemode = livemode,
  )

private fun paymentMethod(id: String) =
  PaymentMethod(
    id = id,
    created = 1L,
    liveMode = false,
    code = "card",
    type = PaymentMethod.Type.Card,
  )

private fun paymentIntent(
  id: String,
  clientSecret: String? = "pi_secret",
  status: StripeIntent.Status? = null,
  description: String? = null,
  receiptEmail: String? = null,
  paymentMethodId: String? = null,
  paymentMethod: PaymentMethod? = null,
  amount: Long? = null,
  created: Long = 1_700_000_000L,
  nextActionData: StripeIntent.NextActionData? = null,
) =
  PaymentIntent(
    id = id,
    paymentMethodTypes = emptyList(),
    amount = amount,
    clientSecret = clientSecret,
    countryCode = "US",
    created = created,
    currency = "usd",
    description = description,
    isLiveMode = false,
    paymentMethod = paymentMethod,
    paymentMethodId = paymentMethodId,
    receiptEmail = receiptEmail,
    status = status,
    unactivatedPaymentMethods = emptyList(),
    linkFundingSources = emptyList(),
    nextActionData = nextActionData,
  )

private fun setupIntent(
  id: String,
  clientSecret: String? = "seti_secret",
  isLiveMode: Boolean = false,
  status: StripeIntent.Status? = null,
  description: String? = null,
  paymentMethodId: String? = null,
  created: Long = 0L,
  usage: StripeIntent.Usage? = null,
  paymentMethodTypes: List<String> = emptyList(),
) =
  SetupIntent(
    id = id,
    cancellationReason = null,
    created = created,
    countryCode = "US",
    clientSecret = clientSecret,
    description = description,
    isLiveMode = isLiveMode,
    paymentMethodId = paymentMethodId,
    paymentMethodTypes = paymentMethodTypes,
    status = status,
    usage = usage,
    unactivatedPaymentMethods = emptyList(),
    linkFundingSources = emptyList(),
    nextActionData = null,
  )
