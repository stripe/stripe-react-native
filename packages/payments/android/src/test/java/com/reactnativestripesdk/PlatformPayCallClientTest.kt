package com.reactnativestripesdk

import android.app.Activity
import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.android.gms.wallet.PaymentData
import com.google.android.gms.wallet.PaymentDataRequest
import com.google.android.gms.wallet.PaymentsClient
import com.google.android.gms.wallet.Wallet
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.ApiResultCallback
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import org.json.JSONObject
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentCaptor
import org.mockito.ArgumentMatchers.any
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockStatic
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class PlatformPayCallClientTest {
  private val processKey = "pk_test_platform_pay_process"
  private val processAccount = "acct_platform_pay_process"
  private lateinit var context: BridgeReactContext
  private lateinit var module: StripePaymentsModule
  private lateinit var processStripe: Stripe

  @Before
  fun installPlatformPayProcessClient() {
    val application = RuntimeEnvironment.getApplication()
    processStripe =
      mock(
        Stripe::class.java,
        org.mockito.Mockito.withSettings().defaultAnswer { invocation ->
          invocation.arguments.filterIsInstance<ApiResultCallback<*>>().singleOrNull()
            ?.onError(IllegalStateException("stub"))
          null
        },
      )
    StripeClientHolder.install(application, processStripe, processKey, processAccount)
    PaymentConfiguration.init(application, processKey, processAccount)
    context = BridgeReactContext(application)
    module = StripePaymentsModule(context)
    module.bindInstalledClient()
  }

  @After
  fun tearDownPlatformPayCallClient() {
    module.invalidate()
    StripeClientHolder.clear()
    ReflectionHelpers
      .getStaticField<MutableMap<CallStripeInstances.CallClient, Stripe>>(
        CallStripeInstances::class.java,
        "instances",
      ).clear()
  }

  @Test
  fun passedClient_googlePayRequestAndPaymentMethodUseItsKeyAndAccount() {
    val callKey = "pk_test_platform_pay_call"
    val callAccount = "acct_platform_pay_call"
    val constructorArgs = mutableListOf<List<Any?>>()
    org.mockito.Mockito.mockConstruction(
      Stripe::class.java,
      org.mockito.Mockito.withSettings().defaultAnswer { invocation ->
        invocation.arguments.filterIsInstance<ApiResultCallback<*>>().singleOrNull()
          ?.onError(IllegalStateException("stub"))
        null
      },
    ) { _, construction -> constructorArgs += construction.arguments() }.use { construction ->
      val requestJson = launchAndReadRequest(client(callKey, callAccount))
      val tokenization =
        requestJson
          .getJSONArray("allowedPaymentMethods")
          .getJSONObject(0)
          .getJSONObject("tokenizationSpecification")
          .getJSONObject("parameters")
      assertThat(tokenization.getString("stripe:publishableKey")).isEqualTo("$callKey/$callAccount")
      assertThat(constructorArgs.single().filterIsInstance<String>())
        .containsExactly(callKey, callAccount)
        .inOrder()

      val callStripe = construction.constructed().single()

      deliverGooglePaySuccess()
      assertThat(org.mockito.Mockito.mockingDetails(callStripe).invocations.map { it.method.name })
        .contains("createPaymentMethod")
    }
    assertThat(PaymentConfiguration.getInstance(context).publishableKey).isEqualTo(processKey)
    assertThat(PaymentConfiguration.getInstance(context).stripeAccountId).isEqualTo(processAccount)
  }

  @Test
  fun absentClient_googlePayRequestAndPaymentMethodUseTheInstalledClient() {
    val requestJson = launchAndReadRequest(null)
    val tokenization =
      requestJson
        .getJSONArray("allowedPaymentMethods")
        .getJSONObject(0)
        .getJSONObject("tokenizationSpecification")
        .getJSONObject("parameters")
    assertThat(tokenization.getString("stripe:publishableKey")).isEqualTo("$processKey/$processAccount")

    deliverGooglePaySuccess()
    assertThat(org.mockito.Mockito.mockingDetails(processStripe).invocations.map { it.method.name })
      .contains("createPaymentMethod")
  }

  @Test
  fun passedClientWithEmptyKey_failsBeforeTheSheetOpens() {
    val promise = FakePromise()
    module.createPlatformPayPaymentMethod(
      googlePayParams(),
      false,
      JavaOnlyMap.of("publishableKey", ""),
      promise,
    )
    val result = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
    assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(result.getMap("error")?.getString("message")).isEqualTo("You must provide publishableKey")
    assertThat(ReflectionHelpers.getField<Any?>(module, "createPlatformPayPaymentMethodPromise")).isNull()
    assertThat(ReflectionHelpers.getField<Any?>(module, "platformPayLauncher")).isNull()
  }

  private fun launchAndReadRequest(client: ReadableMap?): JSONObject {
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    context.onHostResume(host.get())
    val paymentsClient = mock(PaymentsClient::class.java)
    `when`(paymentsClient.loadPaymentData(any(PaymentDataRequest::class.java)))
      .thenReturn(com.google.android.gms.tasks.TaskCompletionSource<PaymentData>().task)
    val request = ArgumentCaptor.forClass(PaymentDataRequest::class.java)
    val promise = FakePromise()

    mockStatic(Wallet::class.java).use { wallet ->
      wallet
        .`when`<PaymentsClient> {
          Wallet.getPaymentsClient(any(Activity::class.java), any(Wallet.WalletOptions::class.java))
        }.thenReturn(paymentsClient)
      module.createPlatformPayPaymentMethod(googlePayParams(), false, client, promise)
      shadowOf(Looper.getMainLooper()).idle()
      verify(paymentsClient).loadPaymentData(request.capture())
    }
    return JSONObject(request.value.toJson())
  }

  private fun deliverGooglePaySuccess() {
    shadowOf(Looper.getMainLooper()).idle()
    val launcher =
      checkNotNull(ReflectionHelpers.getField<GooglePayRequestLauncher?>(module, "platformPayLauncher"))
    val callback =
      ReflectionHelpers.getField<(com.google.android.gms.wallet.contract.ApiTaskResult<PaymentData>) -> Unit>(
        launcher,
        "callback",
      )
    val paymentData =
      PaymentData.fromJson(
        JSONObject()
          .put(
            "paymentMethodData",
            JSONObject()
              .put("info", JSONObject())
              .put(
                "tokenizationData",
                JSONObject().put(
                  "token",
                  JSONObject()
                    .put("id", "tok_google_pay")
                    .put("type", "card")
                    .put("card", JSONObject().put("object", "card").put("last4", "4242"))
                    .toString(),
                ),
              ),
          ).toString(),
      )
    callback(
      com.google.android.gms.wallet.contract.ApiTaskResult(
        paymentData,
        com.google.android.gms.common.api.Status.RESULT_SUCCESS,
      ),
    )
    shadowOf(Looper.getMainLooper()).idle()
  }

  private fun googlePayParams(): ReadableMap =
    JavaOnlyMap.of(
      "googlePay",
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
        0,
      ),
    )

  private fun client(
    publishableKey: String,
    stripeAccountId: String,
  ): ReadableMap =
    JavaOnlyMap.of(
      "publishableKey",
      publishableKey,
      "stripeAccountId",
      stripeAccountId,
    )
}
