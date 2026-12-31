package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.ApiResultCallback
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.core.AppInfo
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.withSettings
import org.mockito.invocation.Invocation
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class CallStripeInstancesTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private lateinit var module: StripePaymentsModule
  private lateinit var processStripe: Stripe
  private var savedStripe: Stripe? = null
  private var savedKey: String? = null
  private var savedAccount: String? = null
  private var savedGeneration = 0
  private var savedCleared = true
  private var savedAppInfo: AppInfo? = null

  @Before
  fun installProcessClient() {
    val installed = StripeClientHolder.installed()
    savedStripe = installed.stripe
    savedKey = installed.publishableKey
    savedAccount = installed.stripeAccountId
    val snapshot = StripeClientHolder.snapshot()
    savedGeneration = snapshot.generation
    savedCleared = snapshot.cleared
    savedAppInfo = Stripe.appInfo
    Stripe.appInfo = AppInfo.create("call-stripe-tests", "1.0", null, null)
    processStripe = mock(Stripe::class.java, withSettings().defaultAnswer { failCallback(it.arguments) })
    StripeClientHolder.install(context, processStripe, PROCESS_KEY, PROCESS_ACCOUNT)
    module = StripePaymentsModule(context)
  }

  @After
  fun restoreHolder() {
    module.invalidate()
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    Stripe.appInfo = savedAppInfo
    val key = savedKey
    if (key != null) {
      PaymentConfiguration.init(context, key, savedAccount)
    }
  }

  @Test
  fun returnsOneInstancePerKeyAndAccount() {
    val call = CallStripeInstances.CallClient("pk_test_call_cache", "acct_cache_a")
    val first = CallStripeInstances.stripe(context, call)

    assertThat(CallStripeInstances.stripe(context, call.copy())).isSameInstanceAs(first)
    assertThat(CallStripeInstances.stripe(context, call.copy(stripeAccountId = "acct_cache_b")))
      .isNotSameInstanceAs(first)
    assertThat(first).isNotSameInstanceAs(processStripe)
    assertProcessClientUnchanged()
  }

  @Test
  fun anAbsentClientUsesTheHolderStripe() {
    val constructed =
      mockConstruction(Stripe::class.java).use { construction ->
        module.createTokenForCVCUpdate("123", null, FakePromise())
        construction.constructed().size
      }

    assertThat(constructed).isEqualTo(0)
    assertThat(mockingDetails(processStripe).invocations.map { it.arguments[0] }).containsExactly("123")
  }

  @Test
  fun anEqualClientUsesOneCachedStripeWithItsKeyAndAccount() {
    val constructorArgs = mutableListOf<List<Any?>>()
    val callStripes =
      mockConstruction(
        Stripe::class.java,
        withSettings().defaultAnswer { failCallback(it.arguments) },
      ) { _, construction -> constructorArgs += construction.arguments() }.use { construction ->
        module.createTokenForCVCUpdate("123", client(PROCESS_KEY, PROCESS_ACCOUNT), FakePromise())
        module.createTokenForCVCUpdate("456", client(PROCESS_KEY, PROCESS_ACCOUNT), FakePromise())
        construction.constructed().toList()
      }

    assertThat(callStripes).hasSize(1)
    assertThat(constructorArgs.single().filterIsInstance<String>())
      .containsExactly(PROCESS_KEY, PROCESS_ACCOUNT)
      .inOrder()
    assertThat(mockingDetails(callStripes.single()).invocations.map { it.arguments[0] })
      .containsExactly("123", "456")
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
    assertProcessClientUnchanged()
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
  fun aDifferentClientRunsEachApiCallOnItsStripe() {
    module.cardFieldView =
      mock(CardFieldView::class.java).also {
        org.mockito.Mockito.`when`(it.cardParams).thenReturn(
          com.stripe.android.model.PaymentMethodCreateParams.Card
            .Builder()
            .setNumber("4242424242424242")
            .setExpiryMonth(12)
            .setExpiryYear(2030)
            .setCvc("123")
            .build(),
        )
      }
    val cardPaymentMethod = JavaOnlyMap.of("paymentMethodType", "Card", "paymentMethodData", cardToken())
    val cases: List<Pair<String, (ReadableMap, FakePromise) -> Unit>> =
      listOf(
        "createPaymentMethod" to { c, p -> module.createPaymentMethod(cardPaymentMethod, JavaOnlyMap(), c, p) },
        "retrievePaymentIntentSynchronous" to { c, p -> module.retrievePaymentIntent("pi_call_secret", c, p) },
        "retrieveSetupIntentSynchronous" to { c, p -> module.retrieveSetupIntent("seti_call_secret", c, p) },
        "createCvcUpdateToken" to { c, p -> module.createTokenForCVCUpdate("123", c, p) },
      )

    cases.forEachIndexed { index, (method, call) ->
      val account = "acct_call_api_$index"
      val key = "pk_test_call_api_$index"
      val invocation = callStripeInvocations(key, account, call).single()
      assertThat(invocation.method.name).isEqualTo(method)
    }
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
    assertProcessClientUnchanged()
  }

  @Test
  fun aCallClientWithoutAnInstalledClientDoesNotResolveMissingInit() {
    setHolderFields(stripe = null, publishableKey = null)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)

    val constructorArgs = mutableListOf<List<Any?>>()
    val promise = FakePromise()
    mockConstruction(
      Stripe::class.java,
      withSettings().defaultAnswer { failCallback(it.arguments) },
    ) { _, construction -> constructorArgs += construction.arguments() }.use {
      module.createTokenForCVCUpdate("123", client("pk_test_call_init", "acct_call_init"), promise)
    }

    val resolved = promise.resolveCalls.takeItem().value as ReadableMap
    val error = resolved.getMap("error")
    assertThat(error?.getString("message")).isNotEqualTo(
      "Stripe has not been initialized. Mount a StripeClientProvider or " +
        "call installStripeClient before this call.",
    )
    assertThat(constructorArgs.single().filterIsInstance<String>())
      .containsExactly("pk_test_call_init", "acct_call_init")
      .inOrder()
  }

  @Test
  fun aPassedClientWithAnEmptyKeyResolvesFailedAndDoesNotUseTheInstalledClient() {
    val promise = FakePromise()
    module.createTokenForCVCUpdate("123", client("", PROCESS_ACCOUNT), promise)
    val error = (promise.resolveCalls.takeItem().value as ReadableMap).getMap("error")

    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message")).isEqualTo("You must provide publishableKey")
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
    assertProcessClientUnchanged()
  }

  @Test
  fun aPassedClientWithAMissingKeyResolvesFailedAndDoesNotUseTheInstalledClient() {
    val promise = FakePromise()
    module.retrievePaymentIntent("pi_secret", JavaOnlyMap.of("stripeAccountId", PROCESS_ACCOUNT), promise)
    val error = (promise.resolveCalls.takeItem().value as ReadableMap).getMap("error")

    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message")).isEqualTo("You must provide publishableKey")
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
    assertProcessClientUnchanged()
  }

  @Test
  fun anInvalidPassedKeyResolvesFailed() {
    val promise = FakePromise()
    module.createTokenForCVCUpdate("123", client("sk_test_not_publishable", null), promise)
    val error = (promise.resolveCalls.takeItem().value as ReadableMap).getMap("error")

    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message")).contains("Invalid Publishable Key")
    assertThat(mockingDetails(processStripe).invocations).isEmpty()
  }

  @Test
  fun aStripeBuiltBeforeAppInfoIsNotCached() {
    Stripe.appInfo = null
    val call = CallStripeInstances.CallClient("pk_test_call_appinfo", "acct_call_appinfo")
    val beforeInit = CallStripeInstances.stripe(context, call)

    Stripe.appInfo = AppInfo.create("call-stripe-tests", "1.0", null, null)
    val afterInit = CallStripeInstances.stripe(context, call)

    assertThat(afterInit).isNotSameInstanceAs(beforeInit)
    assertThat(CallStripeInstances.stripe(context, call)).isSameInstanceAs(afterInit)
  }

  @Test
  fun anAbsentClientWithoutAnInstalledClientResolvesMissingInit() {
    setHolderFields(stripe = null, publishableKey = null)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)

    val promise = FakePromise()
    module.retrievePaymentIntent("pi_secret", null, promise)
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
      .getStaticField<MutableMap<CallStripeInstances.CallClient, Stripe>>(
        CallStripeInstances::class.java,
        "instances",
      )
      .put(CallStripeInstances.CallClient(publishableKey, stripeAccountId), callStripe)
    val promise = FakePromise()
    call(client(publishableKey, stripeAccountId), promise)
    runBlocking { promise.resolveCalls.awaitItem() }
    return mockingDetails(callStripe).invocations
  }

  private fun cardToken() = JavaOnlyMap.of("token", "tok_visa")

  private fun assertProcessClientUnchanged() {
    val installed = StripeClientHolder.installed()
    assertThat(installed.stripe).isSameInstanceAs(processStripe)
    assertThat(installed.publishableKey).isEqualTo(PROCESS_KEY)
    assertThat(installed.stripeAccountId).isEqualTo(PROCESS_ACCOUNT)
    val configuration = PaymentConfiguration.getInstance(context)
    assertThat(configuration.publishableKey).isEqualTo(PROCESS_KEY)
    assertThat(configuration.stripeAccountId).isEqualTo(PROCESS_ACCOUNT)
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

  private fun setHolderFields(
    stripe: Stripe?,
    publishableKey: String?,
    stripeAccountId: String? = savedAccount,
  ) {
    ReflectionHelpers.setField(StripeClientHolder, "stripe", stripe)
    ReflectionHelpers.setField(StripeClientHolder, "publishableKey", publishableKey)
    ReflectionHelpers.setField(StripeClientHolder, "stripeAccountId", stripeAccountId)
  }

  private companion object {
    const val PROCESS_KEY = "pk_test_call_process"
    const val PROCESS_ACCOUNT = "acct_call_process"
  }
}
