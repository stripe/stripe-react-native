package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.core.AppInfo
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class ConfirmCallClientTest {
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
  fun installConfirmProcessClient() {
    val installed = StripeClientHolder.installed()
    savedStripe = installed.stripe
    savedKey = installed.publishableKey
    savedAccount = installed.stripeAccountId
    val snapshot = StripeClientHolder.snapshot()
    savedGeneration = snapshot.generation
    savedCleared = snapshot.cleared
    savedAppInfo = Stripe.appInfo
    Stripe.appInfo = AppInfo.create("confirm-call-tests", "1.0", null, null)
    processStripe = mock(Stripe::class.java)
    StripeClientHolder.install(context, processStripe, PROCESS_KEY, PROCESS_ACCOUNT)
    module = StripePaymentsModule(context)
  }

  @After
  fun restoreConfirmHolder() {
    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    Stripe.appInfo = savedAppInfo
    val key = savedKey
    if (key != null) {
      PaymentConfiguration.init(context, key, savedAccount)
    }
    context.destroy()
  }

  @Test
  fun aDifferentClientIsTheStripeConfirmUses() {
    val callStripe = seedCallStripe("pk_test_confirm_call", "acct_confirm_call")
    module.confirmPayment(
      "pi_confirm_secret",
      cardTokenParams(),
      JavaOnlyMap(),
      client("pk_test_confirm_call", "acct_confirm_call"),
      FakePromise(),
    )
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(launcherStripe()).isSameInstanceAs(callStripe)
    assertThat(launcherKey()).isEqualTo("pk_test_confirm_call")
    assertThat(launcherAccount()).isEqualTo("acct_confirm_call")
    assertProcessClientUnchanged()
  }

  @Test
  fun anEqualClientIsTheStripeConfirmUses() {
    val callStripe = seedCallStripe(PROCESS_KEY, PROCESS_ACCOUNT)
    module.handleNextAction(
      "pi_confirm_secret",
      null,
      client(PROCESS_KEY, PROCESS_ACCOUNT),
      FakePromise(),
    )
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(launcherStripe()).isSameInstanceAs(callStripe)
    assertThat(launcherStripe()).isNotSameInstanceAs(processStripe)
    assertProcessClientUnchanged()
  }

  @Test
  fun aDifferentClientIsTheStripeHandleNextActionUses() {
    val callStripe = seedCallStripe("pk_test_confirm_call", "acct_confirm_call")
    module.handleNextAction(
      "pi_confirm_secret",
      null,
      client("pk_test_confirm_call", "acct_confirm_call"),
      FakePromise(),
    )
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(launcherStripe()).isSameInstanceAs(callStripe)
    assertThat(launcherKey()).isEqualTo("pk_test_confirm_call")
    assertThat(launcherAccount()).isEqualTo("acct_confirm_call")
    assertProcessClientUnchanged()
  }

  @Test
  fun aDifferentClientIsTheStripeHandleNextActionForSetupUses() {
    val callStripe = seedCallStripe("pk_test_confirm_call", "acct_confirm_call")
    module.handleNextActionForSetup(
      "seti_confirm_secret",
      null,
      client("pk_test_confirm_call", "acct_confirm_call"),
      FakePromise(),
    )
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(launcherStripe()).isSameInstanceAs(callStripe)
    assertThat(launcherKey()).isEqualTo("pk_test_confirm_call")
    assertThat(launcherAccount()).isEqualTo("acct_confirm_call")
    assertProcessClientUnchanged()
  }

  @Test
  fun aRootStyleCallWithNoClientUsesTheInstalledStripe() {
    module.handleNextActionForSetup("seti_confirm_secret", null, null, FakePromise())
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(launcherStripe()).isSameInstanceAs(processStripe)
    assertThat(launcherKey()).isEqualTo(PROCESS_KEY)
    assertThat(launcherAccount()).isEqualTo(PROCESS_ACCOUNT)
  }

  @Test
  fun confirmWithAPassedClientClearsTheRecreationFlag() {
    module.bindInstalledClient()
    module.isRecreatingReactActivity = true

    seedCallStripe("pk_test_confirm_call", "acct_confirm_call")
    module.confirmPayment(
      "pi_confirm_secret",
      cardTokenParams(),
      JavaOnlyMap(),
      client("pk_test_confirm_call", "acct_confirm_call"),
      FakePromise(),
    )
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(module.isRecreatingReactActivity).isFalse()
  }

  @Test
  fun aPassedClientDoesNotRequireAnInstalledClient() {
    setHolderFields(stripe = null, publishableKey = null)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)

    val constructorArgs = mutableListOf<List<Any?>>()
    mockConstruction(Stripe::class.java) { _, construction ->
      constructorArgs += construction.arguments()
    }.use {
      module.confirmSetupIntent(
        "seti_confirm_secret",
        cardTokenParams(),
        JavaOnlyMap(),
        client("pk_test_confirm_init", "acct_confirm_init"),
        FakePromise(),
      )
      shadowOf(Looper.getMainLooper()).idle()
    }

    assertThat(constructorArgs.single().filterIsInstance<String>())
      .containsExactly("pk_test_confirm_init", "acct_confirm_init")
      .inOrder()
    assertThat(launcherKey()).isEqualTo("pk_test_confirm_init")
    assertThat(launcherAccount()).isEqualTo("acct_confirm_init")
  }

  @Test
  fun aPassedClientLeavesALoadedPaymentSheetInPlace() {
    PaymentConfiguration.init(context, PROCESS_KEY)
    val initPromise = FakePromise()
    module.initPaymentSheet(
      JavaOnlyMap.of(
        "merchantDisplayName", "Confirm call",
        "paymentIntentClientSecret", "pi_confirm_secret",
      ),
      initPromise,
    )
    shadowOf(Looper.getMainLooper()).idle()
    assertThat(module.paymentSheetManager).isNotNull()

    seedCallStripe("pk_test_confirm_call", "acct_confirm_call")
    module.handleNextAction(
      "pi_confirm_secret",
      null,
      client("pk_test_confirm_call", "acct_confirm_call"),
      FakePromise(),
    )
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(module.paymentSheetManager).isNotNull()
  }

  @Test
  fun aRootStyleCallWithNoClientDestroysALoadedPaymentSheet() {
    PaymentConfiguration.init(context, PROCESS_KEY)
    val initPromise = FakePromise()
    module.initPaymentSheet(
      JavaOnlyMap.of(
        "merchantDisplayName", "Confirm call",
        "paymentIntentClientSecret", "pi_confirm_secret",
      ),
      initPromise,
    )
    shadowOf(Looper.getMainLooper()).idle()
    assertThat(module.paymentSheetManager).isNotNull()

    module.handleNextAction("pi_confirm_secret", null, null, FakePromise())
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(module.paymentSheetManager).isNull()
  }

  @Test
  fun aRootStyleCallWithNoClientStillRequiresTheInstalledClient() {
    setHolderFields(stripe = null, publishableKey = null)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)

    val promise = FakePromise()
    module.confirmPayment("pi_confirm_secret", cardTokenParams(), JavaOnlyMap(), null, promise)
    val error = (promise.resolveCalls.takeItem().value as ReadableMap).getMap("error")

    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message"))
      .isEqualTo(
        "Stripe has not been initialized. Mount a StripeClientProvider or " +
          "call installStripeClient before this call.",
      )
  }

  private fun seedCallStripe(
    publishableKey: String,
    stripeAccountId: String,
  ): Stripe {
    val callStripe = mock(Stripe::class.java)
    ReflectionHelpers
      .getStaticField<MutableMap<CallStripeInstances.CallClient, Stripe>>(
        CallStripeInstances::class.java,
        "instances",
      )
      .put(CallStripeInstances.CallClient(publishableKey, stripeAccountId), callStripe)
    return callStripe
  }

  private fun launcherStripe(): Stripe =
    ReflectionHelpers.getField(
      requireNotNull(ReflectionHelpers.getField(module, "paymentLauncherManager")),
      "stripe",
    )

  private fun launcherKey(): String =
    ReflectionHelpers.getField(
      requireNotNull(ReflectionHelpers.getField(module, "paymentLauncherManager")),
      "publishableKey",
    )

  private fun launcherAccount(): String? =
    ReflectionHelpers.getField(
      requireNotNull(ReflectionHelpers.getField(module, "paymentLauncherManager")),
      "stripeAccountId",
    )

  private fun cardTokenParams(): JavaOnlyMap =
    JavaOnlyMap.of(
      "paymentMethodType",
      "Card",
      "paymentMethodData",
      JavaOnlyMap.of("token", "tok_visa"),
    )

  private fun client(
    publishableKey: String,
    stripeAccountId: String?,
  ): ReadableMap =
    JavaOnlyMap().apply {
      putString("publishableKey", publishableKey)
      stripeAccountId?.let { putString("stripeAccountId", it) }
    }

  private fun assertProcessClientUnchanged() {
    val installed = StripeClientHolder.installed()
    assertThat(installed.stripe).isSameInstanceAs(processStripe)
    assertThat(installed.publishableKey).isEqualTo(PROCESS_KEY)
    assertThat(installed.stripeAccountId).isEqualTo(PROCESS_ACCOUNT)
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
    const val PROCESS_KEY = "pk_test_confirm_process"
    const val PROCESS_ACCOUNT = "acct_confirm_process"
  }
}
