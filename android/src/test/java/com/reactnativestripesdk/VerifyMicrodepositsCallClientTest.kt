package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.ProcessClientGuard.CallClient
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.ApiResultCallback
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.withSettings
import org.mockito.invocation.Invocation
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class VerifyMicrodepositsCallClientTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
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
    bank = StripeSdkModule(context)
  }

  @After
  fun restoreHolder() {
    bank.invalidate()
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    restorePaymentConfiguration(context, savedConfiguration)
  }

  @Test
  fun aDifferentClientRunsEachApiCallOnItsStripe() {
    val amounts = { JavaOnlyMap.of("amounts", JavaOnlyArray.of(32, 45)) }
    val descriptorCode = { JavaOnlyMap.of("descriptorCode", "SM11AA") }
    val cases: List<Pair<String, (ReadableMap, FakePromise) -> Unit>> =
      listOf(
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

    cases.forEachIndexed { offset, (method, call) ->
      val index = offset + 6
      val account = "acct_call_api_$index"
      val invocation = callStripeInvocations("pk_test_call_api_$index", account, call).single()
      assertThat(invocation.method.name).isEqualTo(method)
    }
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
    assertProcessClientUnchanged()
  }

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

  private companion object {
    const val PROCESS_KEY = "pk_test_call_process"
    const val PROCESS_ACCOUNT = "acct_call_process"
  }
}
