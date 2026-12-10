package com.reactnativestripesdk

import android.content.Context
import com.facebook.react.bridge.JavaOnlyMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.ProcessClientGuard.CallClient
import com.reactnativestripe.core.ProcessClientGuard.ClientMismatch
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class ProcessClientGuardTest {
  private val context: Context = RuntimeEnvironment.getApplication()
  private var savedStripe: Stripe? = null
  private var savedKey: String? = null
  private var savedAccount: String? = null
  private var savedGeneration = 0
  private var savedCleared = true
  private var savedConfiguration: PaymentConfiguration? = null

  @Before
  fun saveHolder() {
    savedStripe = StripeClientHolder.stripe
    savedKey = StripeClientHolder.publishableKey
    savedAccount = StripeClientHolder.stripeAccountId
    savedGeneration = ReflectionHelpers.getField(StripeClientHolder, "generation")
    savedCleared = StripeClientHolder.cleared
    savedConfiguration = savedPaymentConfiguration(context)
  }

  @After
  fun restoreHolder() {
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    restorePaymentConfiguration(context, savedConfiguration)
  }

  @Test
  fun callClientOrNullIsNullForAbsentArgs() {
    val stripe = Stripe(context, KEY)
    StripeClientHolder.install(context, stripe, KEY, null)
    assertThat(ProcessClientGuard.callClientOrNull(null)).isNull()
    assertThat(ProcessClientGuard.callClientOrNull(JavaOnlyMap())).isNull()
  }

  @Test
  fun callClientOrNullIsNullForTheProcessClient() {
    install(KEY, "acct_process")
    assertThat(ProcessClientGuard.callClientOrNull(args(KEY, "acct_process"))).isNull()
  }

  @Test
  fun passedClientOrNullKeepsAClientEqualToTheProcessClient() {
    install(KEY, "acct_process")
    assertThat(ProcessClientGuard.passedClientOrNull(args(KEY, "acct_process")))
      .isEqualTo(CallClient(KEY, "acct_process"))
    assertThat(ProcessClientGuard.passedClientOrNull(args(KEY, "")))
      .isEqualTo(CallClient(KEY, null))
    assertThat(ProcessClientGuard.passedClientOrNull(null)).isNull()
    assertThat(ProcessClientGuard.passedClientOrNull(JavaOnlyMap())).isNull()
  }

  @Test
  fun callClientOrNullTreatsAMissingAndAnEmptyAccountAsEqual() {
    install(KEY, null)
    assertThat(ProcessClientGuard.callClientOrNull(args(KEY, ""))).isNull()
    install(KEY, "")
    assertThat(ProcessClientGuard.callClientOrNull(args(KEY, null))).isNull()
  }

  @Test
  fun callClientOrNullDropsAnEmptyAccountFromADifferentClient() {
    install(KEY, "acct_process")
    assertThat(ProcessClientGuard.callClientOrNull(args(OTHER_KEY, "")))
      .isEqualTo(CallClient(OTHER_KEY, null))
  }

  @Test
  fun callClientOrNullReturnsADifferentKey() {
    install(KEY, null)
    assertThat(ProcessClientGuard.callClientOrNull(args(OTHER_KEY, null)))
      .isEqualTo(CallClient(OTHER_KEY, null))
  }

  @Test
  fun callClientOrNullReturnsADifferentAccount() {
    install(KEY, "acct_process")
    assertThat(ProcessClientGuard.callClientOrNull(args(KEY, "acct_call")))
      .isEqualTo(CallClient(KEY, "acct_call"))
    assertThat(ProcessClientGuard.callClientOrNull(args(KEY, null)))
      .isEqualTo(CallClient(KEY, null))
  }

  @Test
  fun mismatchIsNullForTheProcessClient() {
    install(KEY, "acct_process")
    assertThat(ProcessClientGuard.mismatch(context, "CustomerSheet", null)).isNull()
    assertThat(ProcessClientGuard.mismatch(context, "CustomerSheet", CallClient(KEY, "acct_process")))
      .isNull()
  }

  @Test
  fun mismatchTreatsAMissingAndAnEmptyAccountAsEqual() {
    install(KEY, "")
    assertThat(ProcessClientGuard.mismatch(context, "Checkout", CallClient(KEY, null))).isNull()
  }

  @Test
  fun mismatchReportsADifferentKey() {
    install(KEY, null)
    assertThat(ProcessClientGuard.mismatch(context, "Checkout", CallClient(OTHER_KEY, null)))
      .isEqualTo(
        ClientMismatch(
          notInitialized = false,
          message =
            "Checkout on Android can only use the installed Stripe client. " +
              "This call's client is pk_test_…9876 (stripeAccountId: none). " +
              "The installed client is pk_test_…1234 (stripeAccountId: none). " +
              "Use the root StripeClientProvider client for this call.",
        ),
      )
  }

  @Test
  fun mismatchReportsAnExpectedClientThatDiffersFromTheHolder() {
    install(KEY, "acct_process")
    assertThat(
      ProcessClientGuard.mismatch(
        context,
        "Google Pay confirm",
        call = null,
        expected = CallClient(KEY, "acct_other"),
      )?.message,
    ).isEqualTo(
      "Google Pay confirm on Android can only use the installed Stripe client. " +
        "This call's client is pk_test_…1234 (stripeAccountId: acct_other). " +
        "The installed client is pk_test_…1234 (stripeAccountId: acct_process). " +
        "Use the root StripeClientProvider client for this call.",
    )
  }

  @Test
  fun mismatchReportsADifferentAccount() {
    install(KEY, "acct_process")
    assertThat(ProcessClientGuard.mismatch(context, "CustomerSheet", CallClient(KEY, "acct_call"))?.message)
      .isEqualTo(
        "CustomerSheet on Android can only use the installed Stripe client. " +
          "This call's client is pk_test_…1234 (stripeAccountId: acct_call). " +
          "The installed client is pk_test_…1234 (stripeAccountId: acct_process). " +
          "Use the root StripeClientProvider client for this call.",
      )
  }

  @Test
  fun mismatchCatchesPaymentConfigurationChangedBehindTheHolder() {
    install(KEY, null)
    PaymentConfiguration.init(context, OTHER_KEY, "acct_onramp")
    assertThat(ProcessClientGuard.mismatch(context, "Onramp", null)?.message)
      .isEqualTo(
        "Onramp on Android can only use the installed Stripe client. " +
          "Native PaymentConfiguration no longer matches it: the installed client is " +
          "pk_test_…1234 (stripeAccountId: none), and PaymentConfiguration holds " +
          "pk_test_…9876 (stripeAccountId: acct_onramp). " +
          "Something outside the Stripe client changed PaymentConfiguration; " +
          "install the client again with installStripeClient.",
      )
  }

  @Test
  fun mismatchEndsWithTheCallersRemedy() {
    install(KEY, null)
    assertThat(ProcessClientGuard.mismatch(context, "Checkout", CallClient(OTHER_KEY, null), "Try again.")?.message)
      .endsWith("The installed client is pk_test_…1234 (stripeAccountId: none). Try again.")
    PaymentConfiguration.init(context, OTHER_KEY)
    assertThat(ProcessClientGuard.mismatch(context, "Checkout", null, "Try again.")?.message)
      .endsWith("PaymentConfiguration holds pk_test_…9876 (stripeAccountId: none). Try again.")
  }

  @Test
  fun mismatchIsNotInitializedBeforeTheFirstInstall() {
    PaymentConfiguration.init(context, KEY)
    setHolderFields(publishableKey = KEY)
    ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
    assertNotInitialized(ProcessClientGuard.mismatch(context, "Checkout", CallClient(OTHER_KEY, null)))
  }

  @Test
  fun mismatchIsNotInitializedWithoutAPaymentConfiguration() {
    val stripe = StripeClientHolder.stripe ?: Stripe(context, KEY)
    StripeClientHolder.install(context, stripe, KEY, StripeClientHolder.stripeAccountId)
    // clearInstance() drops only the in-memory singleton. getInstance reloads the client
    // install() stored, which still matches the holder and is a match, not "not initialized".
    PaymentConfiguration.clearInstance()
    context.applicationContext
      .getSharedPreferences(
        checkNotNull(PaymentConfiguration::class.java.canonicalName),
        Context.MODE_PRIVATE,
      )
      .edit()
      .clear()
      .commit()
    assertThat(runCatching { PaymentConfiguration.getInstance(context) }.exceptionOrNull())
      .isInstanceOf(IllegalStateException::class.java)
    assertNotInitialized(ProcessClientGuard.mismatch(context, "Checkout", null))
  }

  @Test
  fun mismatchTruncatesLiveAndShortKeys() {
    install("pk_live_abcdefgh5678", null)
    assertThat(ProcessClientGuard.mismatch(context, "Checkout", CallClient("pk_x", "acct_short"))?.message)
      .isEqualTo(
        "Checkout on Android can only use the installed Stripe client. " +
          "This call's client is …pk_x (stripeAccountId: acct_short). " +
          "The installed client is pk_live_…5678 (stripeAccountId: none). " +
          "Use the root StripeClientProvider client for this call.",
      )
    assertThat(ProcessClientGuard.mismatch(context, "Checkout", CallClient("pk_test_ab", null))?.message)
      .contains("This call's client is pk_test_…ab (stripeAccountId: none).")
  }

  private fun install(
    publishableKey: String,
    stripeAccountId: String?,
  ) {
    val client = StripeClientHolder.stripe ?: Stripe(context, publishableKey)
    StripeClientHolder.install(context, client, publishableKey, stripeAccountId)
  }

  private fun args(
    publishableKey: String,
    stripeAccountId: String?,
  ): JavaOnlyMap =
    JavaOnlyMap().apply {
      putString("publishableKey", publishableKey)
      stripeAccountId?.let { putString("stripeAccountId", it) }
    }

  private fun assertNotInitialized(mismatch: ClientMismatch?) {
    assertThat(mismatch).isEqualTo(
      ClientMismatch(
        notInitialized = true,
        message =
          "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
      ),
    )
  }

  private companion object {
    const val KEY = "pk_test_process1234"
    const val OTHER_KEY = "pk_test_call9876"
  }
}
