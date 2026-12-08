package com.reactnativestripesdk

import android.app.Activity
import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.android.gms.common.api.Status
import com.google.android.gms.tasks.Task
import com.google.android.gms.wallet.PaymentData
import com.google.android.gms.wallet.PaymentDataRequest
import com.google.android.gms.wallet.PaymentsClient
import com.google.android.gms.wallet.Wallet
import com.google.android.gms.wallet.contract.ApiTaskResult
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.ProcessClientGuard.CallClient
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.ApiResultCallback
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.model.PaymentMethodCreateParams
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentCaptor
import org.mockito.ArgumentMatchers.any
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.mockito.Mockito.withSettings
import org.mockito.invocation.Invocation
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class CallStripeInstancesTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private lateinit var module: StripePaymentsModule
  private lateinit var bank: StripeSdkModule
  private lateinit var processStripe: Stripe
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
    processStripe = mock(Stripe::class.java, withSettings().defaultAnswer { failCallback(it.arguments) })
    StripeClientHolder.install(context, processStripe, PROCESS_KEY, PROCESS_ACCOUNT)
    module = StripePaymentsModule(context)
    bank = StripeSdkModule(context)
  }

  @After
  fun restoreHolder() {
    module.invalidate()
    bank.invalidate()
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    restorePaymentConfiguration(context, savedConfiguration)
  }

  @Test
  fun returnsOneInstancePerKeyAndAccount() {
    val call = CallClient("pk_test_call_cache", "acct_cache_a")
    val first = CallStripeInstances.stripe(context, call)

    assertThat(CallStripeInstances.stripe(context, call.copy())).isSameInstanceAs(first)
    assertThat(CallStripeInstances.stripe(context, call.copy(stripeAccountId = "acct_cache_b")))
      .isNotSameInstanceAs(first)
    assertThat(first).isNotSameInstanceAs(processStripe)
    assertProcessClientUnchanged()
  }

  @Test
  fun absentAndEqualClientsUseTheHolderStripe() {
    val constructed =
      mockConstruction(Stripe::class.java).use { construction ->
        module.createTokenForCVCUpdate("123", null, FakePromise())
        module.createTokenForCVCUpdate("123", client(PROCESS_KEY, PROCESS_ACCOUNT), FakePromise())
        construction.constructed().size
      }

    assertThat(constructed).isEqualTo(0)
    assertThat(mockingDetails(processStripe).invocations.map { it.arguments[0] }).containsExactly("123", "123")
  }

  @Test
  fun aDifferentClientUsesOneCachedStripeWithItsKeyAndAccount() {
    val constructorArgs = mutableListOf<List<Any?>>()
    val callStripes =
      mockConstruction(
        Stripe::class.java,
        withSettings().defaultAnswer { failCallback(it.arguments) },
      ) { _, construction -> constructorArgs += construction.arguments() }.use { construction ->
        module.createTokenForCVCUpdate("123", client("pk_test_call_cvc", "acct_call_cvc"), FakePromise())
        module.createTokenForCVCUpdate("456", client("pk_test_call_cvc", "acct_call_cvc"), FakePromise())
        construction.constructed().toList()
      }

    assertThat(callStripes).hasSize(1)
    assertThat(constructorArgs.single().filterIsInstance<String>())
      .containsExactly("pk_test_call_cvc", "acct_call_cvc")
      .inOrder()
    assertThat(mockingDetails(callStripes.single()).invocations.map { it.arguments[0] })
      .containsExactly("123", "456")
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
    assertProcessClientUnchanged()
  }

  @Test
  fun aDifferentClientConfirmsWithItsKeyAndAccount() {
    val callStripe =
      mockConstruction(Stripe::class.java).use { construction ->
        module.handleNextAction("pi_secret_call", null, client("pk_test_call_next", "acct_call_next"), FakePromise())
        shadowOf(Looper.getMainLooper()).idle()
        construction.constructed().single()
      }

    val launcher = ReflectionHelpers.getField<PaymentLauncherManager>(module, "paymentLauncherManager")
    assertThat(ReflectionHelpers.getField<Stripe>(launcher, "stripe")).isSameInstanceAs(callStripe)
    assertThat(ReflectionHelpers.getField<String>(launcher, "publishableKey")).isEqualTo("pk_test_call_next")
    assertThat(ReflectionHelpers.getField<String?>(launcher, "stripeAccountId")).isEqualTo("acct_call_next")
    assertProcessClientUnchanged()
  }

  @Test
  fun anAbsentClientConfirmsWithTheInstalledClient() {
    module.handleNextActionForSetup("seti_secret", null, null, FakePromise())
    shadowOf(Looper.getMainLooper()).idle()

    val launcher = ReflectionHelpers.getField<PaymentLauncherManager>(module, "paymentLauncherManager")
    assertThat(ReflectionHelpers.getField<Stripe>(launcher, "stripe")).isSameInstanceAs(processStripe)
    assertThat(ReflectionHelpers.getField<String>(launcher, "publishableKey")).isEqualTo(PROCESS_KEY)
    assertThat(ReflectionHelpers.getField<String?>(launcher, "stripeAccountId")).isEqualTo(PROCESS_ACCOUNT)
  }

  @Test
  fun aDifferentClientCreatesTheGooglePayPaymentMethodWithItsStripeAndKey() {
    val (callStripes, request) = createGooglePayPaymentMethod(client("pk_test_call_gpay", "acct_call_gpay"))

    assertThat(request.gatewayKey()).isEqualTo("pk_test_call_gpay/acct_call_gpay")
    val created = mockingDetails(callStripes.single()).invocations.map { it.arguments[0] as PaymentMethodCreateParams }
    assertThat(created.map { it.toParamMap() })
      .containsExactly(PaymentMethodCreateParams.createFromGooglePay(googlePayResult()).toParamMap())
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
    assertProcessClientUnchanged()
  }

  @Test
  fun anAbsentOrEqualClientTokenizesGooglePayWithTheInstalledKey() {
    for (call in listOf(null, client(PROCESS_KEY, PROCESS_ACCOUNT))) {
      val (callStripes, request) = createGooglePayPaymentMethod(call)

      assertThat(request.gatewayKey()).isEqualTo("$PROCESS_KEY/$PROCESS_ACCOUNT")
      assertThat(callStripes).isEmpty()
    }
  }

  @Test
  fun aDifferentClientRunsEachApiCallOnItsStripe() {
    module.cardFieldView =
      mock(CardFieldView::class.java).also {
        `when`(it.cardParams).thenReturn(
          PaymentMethodCreateParams.Card
            .Builder()
            .setNumber("4242424242424242")
            .setExpiryMonth(12)
            .setExpiryYear(2030)
            .setCvc("123")
            .build(),
        )
      }
    val cardPaymentMethod = JavaOnlyMap.of("paymentMethodType", "Card", "paymentMethodData", cardToken())
    val amounts = { JavaOnlyMap.of("amounts", JavaOnlyArray.of(32, 45)) }
    val descriptorCode = { JavaOnlyMap.of("descriptorCode", "SM11AA") }
    val cases: List<Pair<String, (ReadableMap, FakePromise) -> Unit>> =
      listOf(
        "createPaymentMethod" to { c, p -> module.createPaymentMethod(cardPaymentMethod, JavaOnlyMap(), c, p) },
        "createPiiTokenSynchronous" to { c, p ->
          module.createToken(JavaOnlyMap.of("type", "Pii", "personalId", "000000000"), c, p)
        },
        "createBankAccountTokenSynchronous" to { c, p -> module.createToken(bankAccountTokenParams(), c, p) },
        "createCardTokenSynchronous" to { c, p -> module.createToken(JavaOnlyMap.of("type", "Card"), c, p) },
        "retrievePaymentIntentSynchronous" to { c, p -> module.retrievePaymentIntent("pi_call_secret", c, p) },
        "retrieveSetupIntentSynchronous" to { c, p -> module.retrieveSetupIntent("seti_call_secret", c, p) },
        "verifyPaymentIntentWithMicrodeposits" to { c, p ->
          bank.verifyMicrodeposits(true, "pi_secret", amounts(), c, p)
        },
        "verifyPaymentIntentWithMicrodeposits" to { c, p ->
          bank.verifyMicrodeposits(true, "pi_secret", descriptorCode(), c, p)
        },
        "verifySetupIntentWithMicrodeposits" to { c, p ->
          bank.verifyMicrodeposits(false, "seti_secret", amounts(), c, p)
        },
        "verifySetupIntentWithMicrodeposits" to { c, p ->
          bank.verifyMicrodeposits(false, "seti_secret", descriptorCode(), c, p)
        },
      )

    cases.forEachIndexed { index, (method, call) ->
      val account = "acct_call_api_$index"
      val invocation = callStripeInvocations("pk_test_call_api_$index", account, call).single()
      assertThat(invocation.method.name).isEqualTo(method)
      if (method.endsWith("TokenSynchronous")) {
        assertThat(invocation.arguments.last()).isEqualTo(account)
      }
    }
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
    assertProcessClientUnchanged()
  }

  @Test
  fun aDifferentClientConfirmsPaymentsAndSetupsWithItsKeyAndAccount() {
    val params = { JavaOnlyMap.of("paymentMethodType", "Card", "paymentMethodData", cardToken()) }
    val confirms: List<(ReadableMap) -> Unit> =
      listOf(
        { c -> module.confirmPayment("pi_call_secret_confirm", params(), JavaOnlyMap(), c, FakePromise()) },
        { c -> module.confirmSetupIntent("seti_call_secret_confirm", params(), JavaOnlyMap(), c, FakePromise()) },
      )

    confirms.forEachIndexed { index, confirm ->
      val callStripe =
        mockConstruction(Stripe::class.java).use { construction ->
          confirm(client("pk_test_call_confirm_$index", "acct_call_confirm_$index"))
          shadowOf(Looper.getMainLooper()).idle()
          construction.constructed().single()
        }
      val launcher = ReflectionHelpers.getField<PaymentLauncherManager>(module, "paymentLauncherManager")
      assertThat(ReflectionHelpers.getField<Stripe>(launcher, "stripe")).isSameInstanceAs(callStripe)
      assertThat(ReflectionHelpers.getField<String>(launcher, "publishableKey"))
        .isEqualTo("pk_test_call_confirm_$index")
      assertThat(ReflectionHelpers.getField<String?>(launcher, "stripeAccountId"))
        .isEqualTo("acct_call_confirm_$index")
    }
    assertProcessClientUnchanged()
  }

  @Test
  fun aCallClientWithoutAnInstalledClientKeepsTheNotInitializedError() {
    setHolderFields(stripe = null, publishableKey = null)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)

    val promise = FakePromise()
    module.createTokenForCVCUpdate("123", client("pk_test_call_init", null), promise)
    val error = (promise.resolveCalls.takeItem().value as ReadableMap).getMap("error")

    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message"))
      .isEqualTo(
        "Stripe has not been initialized. Mount a StripeClientProvider or " +
          "call installStripeClient before this call.",
      )
  }

  /**
   * Calls with a different client and returns what its cached `Stripe` received. The cache is
   * seeded because some calls build their `Stripe` on an IO thread, where construction mocks do not reach.
   */
  private fun callStripeInvocations(
    publishableKey: String,
    stripeAccountId: String,
    call: (ReadableMap, FakePromise) -> Unit,
  ): Collection<Invocation> {
    val callStripe = mock(Stripe::class.java, withSettings().defaultAnswer { failCallback(it.arguments) })
    ReflectionHelpers
      .getStaticField<MutableMap<CallClient, Stripe>>(CallStripeInstances::class.java, "instances")
      .put(CallClient(publishableKey, stripeAccountId), callStripe)
    val promise = FakePromise()
    call(client(publishableKey, stripeAccountId), promise)
    runBlocking { promise.resolveCalls.awaitItem() }
    return mockingDetails(callStripe).invocations
  }

  /** Starts a Google Pay payment method request and returns the `Stripe` instances built for it and the request. */
  private fun createGooglePayPaymentMethod(call: ReadableMap?): Pair<List<Stripe>, PaymentDataRequest> {
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup().get()
    context.onHostResume(host)
    var deliver: ((ApiTaskResult<PaymentData>) -> Unit)? = null
    val paymentsClient = mock(PaymentsClient::class.java)

    @Suppress("UNCHECKED_CAST")
    val task = mock(Task::class.java) as Task<PaymentData>
    `when`(paymentsClient.loadPaymentData(any(PaymentDataRequest::class.java))).thenReturn(task)

    val callStripes =
      mockStatic(Wallet::class.java).use { wallet ->
        wallet
          .`when`<PaymentsClient> {
            Wallet.getPaymentsClient(any(Activity::class.java), any(Wallet.WalletOptions::class.java))
          }.thenReturn(paymentsClient)
        mockConstruction(GooglePayRequestLauncher::class.java) { _, construction ->
          @Suppress("UNCHECKED_CAST")
          deliver = construction.arguments()[1] as (ApiTaskResult<PaymentData>) -> Unit
        }.use {
          mockConstruction(Stripe::class.java).use { construction ->
            module.createPlatformPayPaymentMethod(
              JavaOnlyMap.of("googlePay", googlePayParams()),
              false,
              call,
              FakePromise(),
            )
            shadowOf(Looper.getMainLooper()).idle()
            val result = PaymentData.fromJson(googlePayResult().toString())
            requireNotNull(deliver)(ApiTaskResult(result, Status.RESULT_SUCCESS))
            construction.constructed().toList()
          }
        }
      }
    context.onHostPause()
    val request = ArgumentCaptor.forClass(PaymentDataRequest::class.java)
    verify(paymentsClient).loadPaymentData(request.capture())
    return callStripes to request.value
  }

  private fun PaymentDataRequest.gatewayKey(): String =
    JSONObject(toJson())
      .getJSONArray("allowedPaymentMethods")
      .getJSONObject(0)
      .getJSONObject("tokenizationSpecification")
      .getJSONObject("parameters")
      .getString("stripe:publishableKey")

  private fun cardToken() = JavaOnlyMap.of("token", "tok_visa")

  private fun bankAccountTokenParams() =
    JavaOnlyMap.of(
      "type",
      "BankAccount",
      "country",
      "US",
      "currency",
      "usd",
      "accountNumber",
      "000123456789",
      "routingNumber",
      "110000000",
    )

  private fun assertProcessClientUnchanged() {
    assertThat(StripeClientHolder.stripe).isSameInstanceAs(processStripe)
    assertThat(StripeClientHolder.publishableKey).isEqualTo(PROCESS_KEY)
    assertThat(StripeClientHolder.stripeAccountId).isEqualTo(PROCESS_ACCOUNT)
    val installed = PaymentConfiguration.getInstance(context)
    assertThat(installed.publishableKey).isEqualTo(PROCESS_KEY)
    assertThat(installed.stripeAccountId).isEqualTo(PROCESS_ACCOUNT)
  }

  private fun failCallback(arguments: Array<out Any?>): Any? {
    arguments.filterIsInstance<ApiResultCallback<*>>().singleOrNull()?.onError(IllegalStateException("stub"))
    return null
  }

  private fun client(
    publishableKey: String,
    stripeAccountId: String?,
  ): ReadableMap =
    JavaOnlyMap().apply {
      putString("publishableKey", publishableKey)
      stripeAccountId?.let { putString("stripeAccountId", it) }
    }

  private fun googlePayParams() =
    JavaOnlyMap.of(
      "testEnv",
      true,
      "merchantCountryCode",
      "US",
      "currencyCode",
      "USD",
      "merchantName",
      "Example",
      "amount",
      1250,
    )

  private fun googlePayResult(): JSONObject {
    val token =
      JSONObject()
        .put("id", "tok_google_pay")
        .put("type", "card")
        .put("created", 1234567890)
        .put("card", JSONObject().put("object", "card").put("last4", "4242").put("brand", "Visa"))
    return JSONObject().put(
      "paymentMethodData",
      JSONObject()
        .put("info", JSONObject())
        .put("tokenizationData", JSONObject().put("token", token.toString())),
    )
  }

  private companion object {
    const val PROCESS_KEY = "pk_test_call_process"
    const val PROCESS_ACCOUNT = "acct_call_process"
  }
}
