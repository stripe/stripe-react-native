package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.financialconnections.FinancialConnectionsSheet
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class BankAndLinkCallClientTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private lateinit var module: StripeSdkModule
  private lateinit var payments: StripePaymentsModule
  private var savedStripe: Stripe? = null
  private var savedKey: String? = null
  private var savedAccount: String? = null
  private var savedGeneration = 0
  private var savedCleared = true
  private var savedConfiguration: PaymentConfiguration? = null

  @Before
  fun installProcessClient() {
    savedStripe = StripeClientHolder.stripe
    savedKey = StripeClientHolder.publishableKey
    savedAccount = StripeClientHolder.stripeAccountId
    savedGeneration = StripeClientHolder.generation
    savedCleared = StripeClientHolder.cleared
    savedConfiguration = savedPaymentConfiguration(context)
    StripeClientHolder.install(context, mock(Stripe::class.java), PROCESS_KEY, PROCESS_ACCOUNT)
    module = StripeSdkModule(context)
    payments = StripePaymentsModule(context)
  }

  @After
  fun restoreHolder() {
    module.invalidate()
    payments.invalidate()
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    restorePaymentConfiguration(context, savedConfiguration)
  }

  @Test
  fun collectBankAccountUsesTheCallClientOnlyWhenItDiffers() {
    fun launcherClient(client: ReadableMap?): Pair<String?, String?> {
      module.collectBankAccount(true, "pi_secret", bankAccountParams(), client, FakePromise())
      idle()
      val manager =
        ReflectionHelpers.getField<CollectBankAccountLauncherManager>(module, "collectBankAccountLauncherManager")
      return ReflectionHelpers.getField<String>(manager, "publishableKey") to
        ReflectionHelpers.getField<String?>(manager, "stripeAccountId")
    }

    assertThat(launcherClient(null)).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(launcherClient(client(PROCESS_KEY, PROCESS_ACCOUNT))).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(launcherClient(client(CALL_KEY, CALL_ACCOUNT))).isEqualTo(CALL_KEY to CALL_ACCOUNT)
  }

  @Test
  fun collectBankAccountTokenUsesTheCallClientOnlyWhenItDiffers() {
    fun sheetClient(
      client: ReadableMap?,
      params: ReadableMap = readableMapOf(),
    ): Pair<String, String?> {
      module.collectBankAccountToken("fcsess_secret", params, client, FakePromise())
      idle()
      return financialConnectionsClient()
    }

    assertThat(sheetClient(null)).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(sheetClient(client(PROCESS_KEY, PROCESS_ACCOUNT))).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(sheetClient(client(CALL_KEY, CALL_ACCOUNT))).isEqualTo(CALL_KEY to CALL_ACCOUNT)
    assertThat(sheetClient(client(CALL_KEY, null))).isEqualTo(CALL_KEY to null)
    assertThat(sheetClient(client(CALL_KEY, CALL_ACCOUNT), readableMapOf("connectedAccountId" to "acct_connected")))
      .isEqualTo(CALL_KEY to "acct_connected")
  }

  @Test
  fun collectFinancialConnectionsAccountsUsesTheCallClientOnlyWhenItDiffers() {
    fun sheetClient(client: ReadableMap?): Pair<String, String?> {
      module.collectFinancialConnectionsAccounts("fcsess_secret", readableMapOf(), client, FakePromise())
      idle()
      return financialConnectionsClient()
    }

    assertThat(sheetClient(null)).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(sheetClient(client(PROCESS_KEY, PROCESS_ACCOUNT))).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(sheetClient(client(CALL_KEY, CALL_ACCOUNT))).isEqualTo(CALL_KEY to CALL_ACCOUNT)
  }

  @Test
  fun initLinkControllerUsesTheCallClientOnlyWhenItDiffers() {
    fun linkClient(client: ReadableMap?): Pair<String, String?> {
      payments.initLinkController(readableMapOf(), client, FakePromise())
      val manager = ReflectionHelpers.getField<LinkControllerManager>(payments, "linkControllerManager")
      return ReflectionHelpers.getField<String>(manager, "publishableKey") to
        ReflectionHelpers.getField<String?>(manager, "stripeAccountId")
    }

    assertThat(linkClient(null)).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(linkClient(client(PROCESS_KEY, PROCESS_ACCOUNT))).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(linkClient(client(CALL_KEY, CALL_ACCOUNT))).isEqualTo(CALL_KEY to CALL_ACCOUNT)
  }

  private fun financialConnectionsClient(): Pair<String, String?> {
    val manager =
      ReflectionHelpers.getField<FinancialConnectionsSheetManager>(module, "financialConnectionsSheetManager")
    val configuration = ReflectionHelpers.getField<FinancialConnectionsSheet.Configuration>(manager, "configuration")
    return configuration.publishableKey to configuration.stripeAccountId
  }

  private fun bankAccountParams(): ReadableMap =
    readableMapOf(
      "paymentMethodType" to "USBankAccount",
      "paymentMethodData" to readableMapOf("billingDetails" to readableMapOf("name" to "Jenny Rosen")),
    )

  private fun client(
    publishableKey: String,
    stripeAccountId: String?,
  ): ReadableMap =
    if (stripeAccountId == null) {
      readableMapOf("publishableKey" to publishableKey)
    } else {
      readableMapOf("publishableKey" to publishableKey, "stripeAccountId" to stripeAccountId)
    }

  private fun idle() = shadowOf(Looper.getMainLooper()).idle()

  private companion object {
    const val PROCESS_KEY = "pk_test_bank_process"
    const val PROCESS_ACCOUNT = "acct_bank_process"
    const val CALL_KEY = "pk_test_bank_call"
    const val CALL_ACCOUNT = "acct_bank_call"
  }
}
