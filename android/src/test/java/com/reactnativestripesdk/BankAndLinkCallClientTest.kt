@file:OptIn(LinkControllerPreview::class)

package com.reactnativestripesdk

import android.os.Looper
import androidx.activity.ComponentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.financialconnections.FinancialConnectionsSheet
import com.stripe.android.link.LinkController
import com.stripe.android.link.LinkControllerPreview
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.invocation.Invocation
import org.mockito.invocation.InvocationOnMock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers
import kotlin.coroutines.Continuation
import kotlin.coroutines.intrinsics.COROUTINE_SUSPENDED
import kotlin.coroutines.resume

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
      val created = payments.createLinkControllerManager
      lateinit var manager: LinkControllerManager
      payments.createLinkControllerManager = { publishableKey, stripeAccountId ->
        created(publishableKey, stripeAccountId).also { manager = it }
      }
      payments.initLinkController(readableMapOf(), client, FakePromise())
      return ReflectionHelpers.getField<String>(manager, "publishableKey") to
        ReflectionHelpers.getField<String?>(manager, "stripeAccountId")
    }

    assertThat(linkClient(null)).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(linkClient(client(PROCESS_KEY, PROCESS_ACCOUNT))).isEqualTo(PROCESS_KEY to PROCESS_ACCOUNT)
    assertThat(linkClient(client(CALL_KEY, CALL_ACCOUNT))).isEqualTo(CALL_KEY to CALL_ACCOUNT)
  }

  @Test
  fun initLinkControllerKeepsThePreviousManagerWhenTheNextInitFails() = runBlocking {
    val host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(host.get())
    try {
      val first = scriptedLinkManager()
      val second = scriptedLinkManager()
      var built = 0
      payments.createLinkControllerManager = { _, _ ->
        built += 1
        if (built == 1) first.manager else second.manager
      }
      val params = readableMapOf("merchantDisplayName" to "Example Ltd.")
      val initA = FakePromise()
      payments.initLinkController(params, null, initA)
      idle()
      first.continuation.resume(Result.success(Unit))
      idle()
      val initB = FakePromise()
      payments.initLinkController(params, null, initB)
      idle()
      second.continuation.resume(Result.failure(IllegalStateException("link failed")))
      idle()

      assertThat((initA.resolveCalls.awaitItem().value as ReadableMap).getMap("error")).isNull()
      assertThat((initB.resolveCalls.awaitItem().value as ReadableMap).getMap("error")?.getString("code"))
        .isEqualTo("Failed")
      initA.ensureAllEventsConsumed()
      initB.ensureAllEventsConsumed()
      assertThat(ReflectionHelpers.getField<LinkControllerManager>(payments, "linkControllerManager"))
        .isSameInstanceAs(first.manager)

      val present = FakePromise()
      payments.presentLinkController(present)
      idle()
      verify(first.presenter).present()
      present.resolveCalls.expectNoEvents()
      present.ensureAllEventsConsumed()
    } finally {
      context.onHostPause()
      context.onHostDestroy()
      if (!host.get().isDestroyed) {
        host.pause().stop().destroy()
      }
      idle()
    }
  }

  @Test
  fun initLinkControllerPromotesTheInitThatStartedLast() = runBlocking {
    val host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(host.get())
    try {
      val first = scriptedLinkManager()
      val second = scriptedLinkManager()
      var built = 0
      payments.createLinkControllerManager = { _, _ ->
        built += 1
        if (built == 1) first.manager else second.manager
      }
      val params = readableMapOf("merchantDisplayName" to "Example Ltd.")
      val initA = FakePromise()
      val initB = FakePromise()
      payments.initLinkController(params, null, initA)
      idle()
      payments.initLinkController(params, null, initB)
      idle()

      assertThat(ReflectionHelpers.getField<LinkControllerManager?>(payments, "linkControllerManager")).isNull()
      assertThat(ReflectionHelpers.getField<LinkControllerManager?>(payments, "pendingLinkControllerManager"))
        .isSameInstanceAs(second.manager)
      second.continuation.resume(Result.success(Unit))
      idle()
      first.continuation.resume(Result.success(Unit))
      idle()

      assertThat((initB.resolveCalls.awaitItem().value as ReadableMap).getMap("error")).isNull()
      assertThat((initA.resolveCalls.awaitItem().value as ReadableMap).getMap("error")?.getString("message"))
        .isEqualTo("LinkController was destroyed.")
      initA.ensureAllEventsConsumed()
      initB.ensureAllEventsConsumed()
      assertThat(ReflectionHelpers.getField<LinkControllerManager>(payments, "linkControllerManager"))
        .isSameInstanceAs(second.manager)
    } finally {
      context.onHostPause()
      context.onHostDestroy()
      if (!host.get().isDestroyed) {
        host.pause().stop().destroy()
      }
      idle()
    }
  }

  private fun scriptedLinkManager(): ScriptedLinkController {
    val manager = LinkControllerManager(context, PROCESS_KEY, PROCESS_ACCOUNT)
    val presenter = mock(LinkController.Presenter::class.java)
    val script = ScriptedLinkController(manager, presenter)
    val controller =
      mock(LinkController::class.java) { invocation ->
        when {
          invocation.method.name.startsWith("configure") -> {
            script.continuation = configureContinuation(invocation)
            COROUTINE_SUSPENDED
          }
          invocation.method.name == "createPresenter" -> presenter
          else -> RETURNS_DEFAULTS.answer(invocation)
        }
      }
    ReflectionHelpers.setField(manager, "linkController", controller)
    return script
  }

  @Suppress("UNCHECKED_CAST")
  private fun configureContinuation(invocation: InvocationOnMock): Continuation<Result<Unit>> {
    val raw = (invocation as? Invocation)?.rawArguments?.asList().orEmpty()
    val continuation = (invocation.arguments.asList() + raw).lastOrNull { it is Continuation<*> }
    checkNotNull(continuation) { "configure did not receive a continuation." }
    return continuation as Continuation<Result<Unit>>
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

private class ScriptedLinkController(
  val manager: LinkControllerManager,
  val presenter: LinkController.Presenter,
) {
  lateinit var continuation: Continuation<Result<Unit>>
}
