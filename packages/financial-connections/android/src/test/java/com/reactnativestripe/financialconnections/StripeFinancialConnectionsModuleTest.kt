package com.reactnativestripe.financialconnections

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.CatalystInstance
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.ApiResultCallback
import com.stripe.android.Stripe
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.core.reactnative.UnregisterSignal
import com.stripe.android.financialconnections.FinancialConnections
import com.stripe.android.financialconnections.FinancialConnectionsPreCollectedConsent
import com.stripe.android.financialconnections.FinancialConnectionsSheet
import com.stripe.android.financialconnections.FinancialConnectionsSheetForTokenResult
import com.stripe.android.financialconnections.FinancialConnectionsSheetResult
import com.stripe.android.financialconnections.analytics.FinancialConnectionsEvent
import com.stripe.android.financialconnections.model.FinancialConnectionsAccountList
import com.stripe.android.financialconnections.model.FinancialConnectionsSession
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.SetupIntent
import com.stripe.android.model.StripeIntent
import com.stripe.android.model.Token
import com.stripe.android.payments.bankaccount.CollectBankAccountConfiguration
import com.stripe.android.payments.bankaccount.navigation.CollectBankAccountResponse
import com.stripe.android.payments.bankaccount.navigation.CollectBankAccountResult
import java.util.Date
import org.junit.After
import org.junit.Before
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.never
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
@OptIn(ReactNativeSdkInternal::class)
class StripeFinancialConnectionsModuleTest {
  private val presentSession = FinancialConnectionsPresentation.presentSession
  private val presentToken = FinancialConnectionsPresentation.presentToken
  private val collectPayment = FinancialConnectionsPresentation.collectPayment
  private val collectSetup = FinancialConnectionsPresentation.collectSetup

  @Before
  fun installMaps() {
    installReactNativeMaps()
  }

  @After
  fun resetClient() {
    FinancialConnectionsPresentation.presentSession = presentSession
    FinancialConnectionsPresentation.presentToken = presentToken
    FinancialConnectionsPresentation.collectPayment = collectPayment
    FinancialConnectionsPresentation.collectSetup = collectSetup
    FinancialConnections.clearEventListener()
    StripeClientHolder.clear()
  }

  @Test
  fun forceNativeFlowResolvesWithoutAClient() {
    val module = module()
    val forced = RecordingPromise()
    module.setFinancialConnectionsForceNativeFlow(true, forced)
    assertEquals(1, forced.resolveCount)
    assertNull(forced.resolved)

    module.addListener("onFinancialConnectionsEvent")
    module.removeListeners(1.0)
  }

  @Test
  fun readyReadConsentAndActivityResolveTheFailedErrorMap() {
    val module = module()
    val missing = RecordingPromise()
    module.collectFinancialConnectionsAccounts("fcsess_secret", JavaOnlyMap(), null, missing)
    assertFailed(
      missing,
      "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
    )

    installClient("pk_test_123")
    val consent = RecordingPromise()
    module.collectBankAccountToken(
      "fcsess_secret",
      JavaOnlyMap.of("preCollectedConsent", JavaOnlyMap.of("consent", "", "collectedAt", 1.0)),
      null,
      consent,
    )
    assertFailed(
      consent,
      "preCollectedConsent must include a non-empty consent string and a numeric collectedAt timestamp.",
    )

    val inactive = RecordingPromise()
    module.collectFinancialConnectionsAccounts("fcsess_secret", JavaOnlyMap(), null, inactive)
    shadowOf(Looper.getMainLooper()).idle()
    assertFailed(inactive, "Activity doesn't exist yet. You can safely retry this method.")
  }

  @Test
  fun bankAccountAndMicrodepositFailuresResolveTheFailedErrorMap() {
    installClient("pk_test_123")
    val module = module()
    val type = RecordingPromise()
    module.collectBankAccount(
      true,
      "pi_secret",
      JavaOnlyMap.of("paymentMethodType", "Card"),
      null,
      type,
    )
    assertFailed(
      type,
      "collectBankAccount currently only accepts the USBankAccount payment method type.",
    )

    val name = RecordingPromise()
    module.collectBankAccount(
      false,
      "seti_secret",
      JavaOnlyMap.of(
        "paymentMethodType",
        "USBankAccount",
        "paymentMethodData",
        JavaOnlyMap.of("billingDetails", JavaOnlyMap.of("name", "")),
      ),
      null,
      name,
    )
    assertFailed(name, "You must provide a name when collecting US bank account details.")

    StripeClientHolder.clear()
    val uninitialized = RecordingPromise()
    module.verifyMicrodeposits(true, "pi_secret", JavaOnlyMap.of("amounts", JavaOnlyArray.of(32, 45)), null, uninitialized)
    assertFailed(
      uninitialized,
      "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
    )

    val stripe = mock(Stripe::class.java)
    installClient("pk_test_123", stripe = stripe)
    val both = RecordingPromise()
    module.verifyMicrodeposits(
      true,
      "pi_secret",
      JavaOnlyMap.of("amounts", JavaOnlyArray.of(32, 45), "descriptorCode", "SM11AA"),
      null,
      both,
    )
    assertFailed(both, "You must provide either amounts OR descriptorCode, not both.")

    val neither = RecordingPromise()
    module.verifyMicrodeposits(false, "seti_secret", JavaOnlyMap(), null, neither)
    assertFailed(neither, "You must provide either amounts OR descriptorCode, not both.")

    val fraction = RecordingPromise()
    module.verifyMicrodeposits(
      true,
      "pi_secret",
      JavaOnlyMap.of("amounts", JavaOnlyArray.of(32.5, 45.0)),
      null,
      fraction,
    )
    assertFailed(fraction, "Expected 2 integers in the amounts array, but received 2")

    val one = RecordingPromise()
    module.verifyMicrodeposits(
      false,
      "seti_secret",
      JavaOnlyMap.of("amounts", JavaOnlyArray.of(32.0)),
      null,
      one,
    )
    assertFailed(one, "Expected 2 integers in the amounts array, but received 1")

    val text = RecordingPromise()
    module.verifyMicrodeposits(
      true,
      "pi_secret",
      JavaOnlyMap.of("amounts", JavaOnlyArray.of("32", "45")),
      null,
      text,
    )
    assertFailed(text, "Expected 2 integers in the amounts array, but received 2")
    assertTrue(module.amountsAreIntegers(null))
    assertTrue(module.amountsAreIntegers(JavaOnlyArray.of(32.0, 45.0)))
    assertFalse(module.amountsAreIntegers(JavaOnlyArray.of(32.5, 45.0)))
  }

  @Test
  fun sessionTokenAndBankAccountHandlersResolveBridgeFields() {
    val module = module()
    val session = session()
    val canceled = RecordingPromise()
    module.onSession(FinancialConnectionsSheetResult.Canceled, canceled)
    assertFailed(canceled, "The flow has been canceled.", "Canceled")

    val failed = RecordingPromise()
    module.onSession(FinancialConnectionsSheetResult.Failed(IllegalStateException("sheet down")), failed)
    assertFailed(failed, "sheet down")

    val failedWithoutMessage = RecordingPromise()
    module.onSession(FinancialConnectionsSheetResult.Failed(IllegalStateException()), failedWithoutMessage)
    assertUnderlyingError(failedWithoutMessage)

    val completed = RecordingPromise()
    module.onSession(FinancialConnectionsSheetResult.Completed(session), completed)
    val completedMap = completed.resolved as ReadableMap
    assertEquals("fcsess_123", completedMap.getMap("session")!!.getString("id"))

    val tokenCanceled = RecordingPromise()
    module.onToken(FinancialConnectionsSheetForTokenResult.Canceled, tokenCanceled)
    assertFailed(tokenCanceled, "The flow has been canceled.", "Canceled")

    val tokenFailed = RecordingPromise()
    module.onToken(FinancialConnectionsSheetForTokenResult.Failed(IllegalStateException()), tokenFailed)
    assertUnderlyingError(tokenFailed)

    val token =
      Token(
        id = "btok_123",
        type = Token.Type.BankAccount,
        created = Date(10),
        livemode = false,
        used = false,
        bankAccount = null,
      )
    val tokenCompleted = RecordingPromise()
    module.onToken(FinancialConnectionsSheetForTokenResult.Completed(session, token), tokenCompleted)
    val tokenMap = tokenCompleted.resolved as ReadableMap
    assertEquals("fcsess_123", tokenMap.getMap("session")!!.getString("id"))
    assertEquals("btok_123", tokenMap.getMap("token")!!.getString("id"))

    val bankCanceled = RecordingPromise()
    module.onBankAccount(CollectBankAccountResult.Cancelled, true, bankCanceled)
    assertFailed(bankCanceled, "Bank account collection was canceled.", "Canceled")

    val bankFailed = RecordingPromise()
    module.onBankAccount(CollectBankAccountResult.Failed(IllegalStateException("bank down")), false, bankFailed)
    assertFailed(bankFailed, "bank down")

    val requiresMethod = RecordingPromise()
    module.onBankAccount(
      CollectBankAccountResult.Completed(
        CollectBankAccountResponse(
          paymentIntent(id = "pi_canceled", status = StripeIntent.Status.RequiresPaymentMethod),
          session,
        ),
      ),
      true,
      requiresMethod,
    )
    assertFailed(requiresMethod, "Bank account collection was canceled.", "Canceled")

    val payment = RecordingPromise()
    module.onBankAccount(
      CollectBankAccountResult.Completed(
        CollectBankAccountResponse(
          paymentIntent(
            id = "pi_123",
            clientSecret = "pi_secret",
            status = StripeIntent.Status.RequiresConfirmation,
          ),
          session,
        ),
      ),
      true,
      payment,
    )
    assertEquals("pi_123", (payment.resolved as ReadableMap).getMap("paymentIntent")!!.getString("id"))
    assertEquals(
      "RequiresConfirmation",
      (payment.resolved as ReadableMap).getMap("paymentIntent")!!.getString("status"),
    )

    val setup = RecordingPromise()
    module.onBankAccount(
      CollectBankAccountResult.Completed(
        CollectBankAccountResponse(
          setupIntent(
            id = "seti_123",
            clientSecret = "seti_secret",
            status = StripeIntent.Status.Succeeded,
          ),
          session,
        ),
      ),
      false,
      setup,
    )
    assertEquals("seti_123", (setup.resolved as ReadableMap).getMap("setupIntent")!!.getString("id"))
    assertEquals("Succeeded", (setup.resolved as ReadableMap).getMap("setupIntent")!!.getString("status"))
  }

  @Test
  fun microdepositCallbacksResolveTheIntentOrTheFailedErrorMap() {
    val module = module()
    val paymentFailed = RecordingPromise()
    module.paymentCallback(paymentFailed).onError(IllegalStateException("verify failed"))
    assertFailed(paymentFailed, "verify failed")

    val paymentEmpty = RecordingPromise()
    module.paymentCallback(paymentEmpty).onError(IllegalStateException())
    assertUnderlyingError(paymentEmpty)

    val payment = RecordingPromise()
    module.paymentCallback(payment).onSuccess(
      paymentIntent(id = "pi_verified", clientSecret = "pi_secret", status = StripeIntent.Status.Succeeded),
    )
    assertEquals("pi_verified", (payment.resolved as ReadableMap).getMap("paymentIntent")!!.getString("id"))

    val setupFailed = RecordingPromise()
    module.setupCallback(setupFailed).onError(IllegalStateException("setup failed"))
    assertFailed(setupFailed, "setup failed")

    val setup = RecordingPromise()
    module.setupCallback(setup).onSuccess(
      setupIntent(id = "seti_verified", clientSecret = "seti_secret", status = StripeIntent.Status.Succeeded),
    )
    assertEquals("seti_verified", (setup.resolved as ReadableMap).getMap("setupIntent")!!.getString("id"))
  }

  @Test
  fun emitSkipsADestroyedInstanceAndForwardsMetadataWhenTheInstanceIsActive() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeFinancialConnectionsModule(context)
    val skipped = financialConnectionsEvent(FinancialConnectionsEvent.Name.CANCEL, "fcsess_skip")
    module.emit(skipped)

    val emitter = mock(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
    val catalyst = mock(CatalystInstance::class.java)
    `when`(catalyst.isDestroyed).thenReturn(true)
    ReflectionHelpers.setField(context, "mCatalystInstance", catalyst)
    module.emit(skipped)
    verify(emitter, never()).emit(anyArg(), anyArg())

    `when`(catalyst.isDestroyed).thenReturn(false)
    `when`(catalyst.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)).thenReturn(emitter)
    val event =
      financialConnectionsEvent(
        FinancialConnectionsEvent.Name.INSTITUTION_SELECTED,
        "fcsess_123",
        institutionName = "Bank of Testing",
        manualEntry = false,
        errorCode = FinancialConnectionsEvent.ErrorCode.NO_ELIGIBLE_ACCOUNTS,
      )
    module.emit(event)
    val captor = org.mockito.ArgumentCaptor.forClass(Any::class.java)
    verify(emitter).emit(eqArg("onFinancialConnectionsEvent"), captor.capture())
    val body = captor.value as ReadableMap
    assertEquals("institution_selected", body.getString("name"))
    assertEquals("fcsess_123", body.getString("financialConnectionsSessionId"))
    val metadata = body.getMap("metadata")!!
    assertEquals("Bank of Testing", metadata.getString("institutionName"))
    assertEquals(false, metadata.getBoolean("manualEntry"))
    assertEquals("no_eligible_accounts", metadata.getString("errorCode"))
  }

  @Test
  fun invalidateClearsTheProcessGlobalListenerBeforeALaterEvent() {
    val module = module()
    module.listen()
    assertEquals(
      true,
      ReflectionHelpers.getStaticField<Any?>(FinancialConnections::class.java, "eventListener") != null,
    )
    module.invalidate()
    assertNull(ReflectionHelpers.getStaticField(FinancialConnections::class.java, "eventListener"))
  }

  @Test
  fun activityReturnsTheHostAndResolvesFailedWhenTheHostIsMissing() {
    val (module, activity) = hostedModule()
    val ready = RecordingPromise()
    assertEquals(activity, module.activity(ready))
    assertNull(ready.resolved)

    val missing = RecordingPromise()
    assertNull(module().activity(missing))
    assertFailed(missing, "Activity doesn't exist yet. You can safely retry this method.")
  }

  @Test
  fun verifyMicrodepositsDispatchesAmountsAndDescriptorsToTheMatchingIntent() {
    val module = module()
    val stripe = mock(Stripe::class.java)
    installClient("pk_test_123", stripe = stripe)

    val paymentAmounts = RecordingPromise()
    module.verifyMicrodeposits(true, "pi_secret", JavaOnlyMap.of("amounts", JavaOnlyArray.of(32, 45)), null, paymentAmounts)
    var call = mockingDetails(stripe).invocations.last()
    assertEquals("verifyPaymentIntentWithMicrodeposits", call.method.name)
    assertEquals(listOf<Any>("pi_secret", 32, 45), call.arguments.take(3))
    @Suppress("UNCHECKED_CAST")
    (call.arguments[3] as ApiResultCallback<PaymentIntent>).onSuccess(
      paymentIntent(id = "pi_amounts", status = StripeIntent.Status.Succeeded),
    )
    assertEquals("pi_amounts", (paymentAmounts.resolved as ReadableMap).getMap("paymentIntent")!!.getString("id"))

    val setupAmounts = RecordingPromise()
    module.verifyMicrodeposits(false, "seti_secret", JavaOnlyMap.of("amounts", JavaOnlyArray.of(12, 34)), null, setupAmounts)
    call = mockingDetails(stripe).invocations.last()
    assertEquals("verifySetupIntentWithMicrodeposits", call.method.name)
    assertEquals(listOf<Any>("seti_secret", 12, 34), call.arguments.take(3))
    @Suppress("UNCHECKED_CAST")
    (call.arguments[3] as ApiResultCallback<SetupIntent>).onSuccess(
      setupIntent(id = "seti_amounts", clientSecret = "seti_secret", status = StripeIntent.Status.Succeeded),
    )
    assertEquals("seti_amounts", (setupAmounts.resolved as ReadableMap).getMap("setupIntent")!!.getString("id"))

    val paymentCode = RecordingPromise()
    module.verifyMicrodeposits(true, "pi_secret", JavaOnlyMap.of("descriptorCode", "SM11AA"), null, paymentCode)
    call = mockingDetails(stripe).invocations.last()
    assertEquals("verifyPaymentIntentWithMicrodeposits", call.method.name)
    assertEquals(listOf<Any>("pi_secret", "SM11AA"), call.arguments.take(2))
    @Suppress("UNCHECKED_CAST")
    (call.arguments[2] as ApiResultCallback<PaymentIntent>).onError(IllegalStateException("code rejected"))
    assertFailed(paymentCode, "code rejected")

    val setupCode = RecordingPromise()
    module.verifyMicrodeposits(false, "seti_secret", JavaOnlyMap.of("descriptorCode", "SM22BB"), null, setupCode)
    call = mockingDetails(stripe).invocations.last()
    assertEquals("verifySetupIntentWithMicrodeposits", call.method.name)
    assertEquals(listOf<Any>("seti_secret", "SM22BB"), call.arguments.take(2))
    @Suppress("UNCHECKED_CAST")
    (call.arguments[2] as ApiResultCallback<SetupIntent>).onSuccess(
      setupIntent(id = "seti_code", clientSecret = "seti_secret", status = StripeIntent.Status.Succeeded),
    )
    assertEquals("seti_code", (setupCode.resolved as ReadableMap).getMap("setupIntent")!!.getString("id"))
    assertEquals(4, mockingDetails(stripe).invocations.size)
  }

  @Test
  fun collectFinancialConnectionsAccountsPresentsTheSessionSheetForTheConnectedAccount() {
    installClient("pk_test_123", "acct_platform")
    val (module, activity) = hostedModule()
    val hosts = mutableListOf<FragmentActivity>()
    val signals = mutableListOf<UnregisterSignal>()
    val configurations = mutableListOf<FinancialConnectionsSheet.Configuration>()
    val consents = mutableListOf<FinancialConnectionsPreCollectedConsent?>()
    val callbacks = mutableListOf<(FinancialConnectionsSheetResult) -> Unit>()
    FinancialConnectionsPresentation.presentSession = { host, signal, configuration, consent, callback ->
      hosts.add(host)
      signals.add(signal)
      configurations.add(configuration)
      consents.add(consent)
      callbacks.add(callback)
    }
    FinancialConnectionsPresentation.presentToken = { _, _, _, _, _ -> throw AssertionError("token sheet presented") }

    val promise = RecordingPromise()
    module.collectFinancialConnectionsAccounts(
      "fcsess_secret",
      JavaOnlyMap.of(
        "connectedAccountId",
        "acct_connected",
        "preCollectedConsent",
        JavaOnlyMap.of("consent", "agreed", "collectedAt", 1_700_000_000.0),
      ),
      null,
      promise,
    )
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(listOf(activity), hosts)
    assertEquals(
      FinancialConnectionsSheet.Configuration("fcsess_secret", "pk_test_123", "acct_connected"),
      configurations.single(),
    )
    assertEquals("agreed", consents.single()!!.consent)
    assertEquals(1_700_000_000L, consents.single()!!.collectedAt)
    assertNotNull(ReflectionHelpers.getStaticField<Any?>(FinancialConnections::class.java, "eventListener"))
    assertEquals(0, promise.resolveCount)
    callbacks.single()(FinancialConnectionsSheetResult.Completed(session()))
    assertEquals("fcsess_123", (promise.resolved as ReadableMap).getMap("session")!!.getString("id"))

    var firstUnregistered = false
    signals.single().addListener { firstUnregistered = true }
    module.collectFinancialConnectionsAccounts("fcsess_secret", JavaOnlyMap(), null, RecordingPromise())
    shadowOf(Looper.getMainLooper()).idle()
    assertTrue(firstUnregistered)
    assertNotSame(signals[0], signals[1])
    assertEquals("acct_platform", configurations[1].stripeAccountId)
    assertNull(consents[1])
  }

  @Test
  fun collectBankAccountTokenPresentsTheTokenSheetWithThePlatformAccount() {
    installClient("pk_test_123", "acct_platform")
    val (module, activity) = hostedModule()
    var host: FragmentActivity? = null
    var configuration: FinancialConnectionsSheet.Configuration? = null
    var consent: FinancialConnectionsPreCollectedConsent? = null
    var complete: ((FinancialConnectionsSheetForTokenResult) -> Unit)? = null
    FinancialConnectionsPresentation.presentToken = { from, _, sheetConfiguration, preCollected, callback ->
      host = from
      configuration = sheetConfiguration
      consent = preCollected
      complete = callback
    }
    FinancialConnectionsPresentation.presentSession = { _, _, _, _, _ -> throw AssertionError("session sheet presented") }

    val promise = RecordingPromise()
    module.collectBankAccountToken(
      "fcsess_token_secret",
      JavaOnlyMap.of("preCollectedConsent", JavaOnlyMap.of("consent", "agreed", "collectedAt", 12.0)),
      null,
      promise,
    )
    shadowOf(Looper.getMainLooper()).idle()
    assertSame(activity, host)
    assertEquals(
      FinancialConnectionsSheet.Configuration("fcsess_token_secret", "pk_test_123", "acct_platform"),
      configuration,
    )
    assertEquals(12L, consent!!.collectedAt)
    val token =
      Token(
        id = "btok_sheet",
        type = Token.Type.BankAccount,
        created = Date(10),
        livemode = false,
        used = false,
        bankAccount = null,
      )
    complete!!(FinancialConnectionsSheetForTokenResult.Completed(session(), token))
    assertEquals("btok_sheet", (promise.resolved as ReadableMap).getMap("token")!!.getString("id"))
  }

  @Test
  fun collectBankAccountLaunchesThePaymentOrSetupCollectorWithTheClientKeys() {
    installClient("pk_test_123", "acct_platform")
    val (module, activity) = hostedModule()
    val calls = mutableListOf<List<Any?>>()
    val callbacks = mutableListOf<(CollectBankAccountResult) -> Unit>()
    FinancialConnectionsPresentation.collectPayment = { host, _, key, account, secret, configuration, consent, callback ->
      val us = configuration as CollectBankAccountConfiguration.USBankAccount
      calls.add(listOf("payment", host, key, account, secret, us.name, us.email, consent?.consent))
      callbacks.add(callback)
    }
    FinancialConnectionsPresentation.collectSetup = { host, _, key, account, secret, configuration, consent, callback ->
      val us = configuration as CollectBankAccountConfiguration.USBankAccount
      calls.add(listOf("setup", host, key, account, secret, us.name, us.email, consent?.consent))
      callbacks.add(callback)
    }
    val params =
      JavaOnlyMap.of(
        "paymentMethodType",
        "USBankAccount",
        "paymentMethodData",
        JavaOnlyMap.of("billingDetails", JavaOnlyMap.of("name", "Jane Doe", "email", "jane@example.com")),
        "preCollectedConsent",
        JavaOnlyMap.of("consent", "agreed", "collectedAt", 99.0),
      )

    val payment = RecordingPromise()
    module.collectBankAccount(true, "pi_secret", params, null, payment)
    shadowOf(Looper.getMainLooper()).idle()
    assertNotNull(ReflectionHelpers.getStaticField<Any?>(FinancialConnections::class.java, "eventListener"))
    callbacks[0](
      CollectBankAccountResult.Completed(
        CollectBankAccountResponse(
          paymentIntent(id = "pi_collected", status = StripeIntent.Status.RequiresConfirmation),
          session(),
        ),
      ),
    )
    assertEquals("pi_collected", (payment.resolved as ReadableMap).getMap("paymentIntent")!!.getString("id"))

    val setup = RecordingPromise()
    module.collectBankAccount(false, "seti_secret", params, null, setup)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(
      listOf(
        listOf("payment", activity, "pk_test_123", "acct_platform", "pi_secret", "Jane Doe", "jane@example.com", "agreed"),
        listOf("setup", activity, "pk_test_123", "acct_platform", "seti_secret", "Jane Doe", "jane@example.com", "agreed"),
      ),
      calls,
    )
    assertEquals(1, payment.resolveCount)
    callbacks[1](
      CollectBankAccountResult.Completed(
        CollectBankAccountResponse(
          setupIntent(id = "seti_collected", clientSecret = "seti_secret", status = StripeIntent.Status.Succeeded),
          session(),
        ),
      ),
    )
    assertEquals("seti_collected", (setup.resolved as ReadableMap).getMap("setupIntent")!!.getString("id"))
  }

  @Test
  fun anOverlappingPresentSettlesTheEarlierPromiseAsCanceled() {
    installClient("pk_test_123")
    val (module, _) = hostedModule()
    val sessionCallbacks = mutableListOf<(FinancialConnectionsSheetResult) -> Unit>()
    val tokenCallbacks = mutableListOf<(FinancialConnectionsSheetForTokenResult) -> Unit>()
    val bankCallbacks = mutableListOf<(CollectBankAccountResult) -> Unit>()
    FinancialConnectionsPresentation.presentSession = { _, _, _, _, callback -> sessionCallbacks.add(callback) }
    FinancialConnectionsPresentation.presentToken = { _, _, _, _, callback -> tokenCallbacks.add(callback) }
    FinancialConnectionsPresentation.collectPayment = { _, _, _, _, _, _, _, callback -> bankCallbacks.add(callback) }
    val bankParams =
      JavaOnlyMap.of(
        "paymentMethodType",
        "USBankAccount",
        "paymentMethodData",
        JavaOnlyMap.of("billingDetails", JavaOnlyMap.of("name", "Jane Doe")),
      )

    val first = RecordingPromise()
    module.collectFinancialConnectionsAccounts("fcsess_first", JavaOnlyMap(), null, first)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(0, first.resolveCount)

    val second = RecordingPromise()
    module.collectBankAccountToken("fcsess_second", JavaOnlyMap(), null, second)
    shadowOf(Looper.getMainLooper()).idle()
    assertFailed(first, "The flow has been canceled.", code = "Canceled")
    assertEquals(0, second.resolveCount)

    val third = RecordingPromise()
    module.collectBankAccount(true, "pi_secret", bankParams, null, third)
    shadowOf(Looper.getMainLooper()).idle()
    assertFailed(second, "The flow has been canceled.", code = "Canceled")

    val fourth = RecordingPromise()
    module.collectFinancialConnectionsAccounts("fcsess_fourth", JavaOnlyMap(), null, fourth)
    shadowOf(Looper.getMainLooper()).idle()
    assertFailed(third, "Bank account collection was canceled.", code = "Canceled")

    sessionCallbacks[0](FinancialConnectionsSheetResult.Completed(session()))
    tokenCallbacks[0](FinancialConnectionsSheetForTokenResult.Canceled)
    bankCallbacks[0](CollectBankAccountResult.Cancelled)
    assertEquals(1, first.resolveCount)
    assertEquals(1, second.resolveCount)
    assertEquals(1, third.resolveCount)
    assertEquals(0, fourth.resolveCount)

    sessionCallbacks[1](FinancialConnectionsSheetResult.Completed(session()))
    assertEquals("fcsess_123", (fourth.resolved as ReadableMap).getMap("session")!!.getString("id"))
    assertEquals(1, fourth.resolveCount)
  }

  @Test
  fun invalidateSettlesThePendingPromiseAsCanceled() {
    installClient("pk_test_123")
    val (module, _) = hostedModule()
    var complete: ((FinancialConnectionsSheetForTokenResult) -> Unit)? = null
    FinancialConnectionsPresentation.presentToken = { _, _, _, _, callback -> complete = callback }

    val promise = RecordingPromise()
    module.collectBankAccountToken("fcsess_secret", JavaOnlyMap(), null, promise)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(0, promise.resolveCount)

    module.invalidate()
    assertFailed(promise, "The flow has been canceled.", code = "Canceled")
    assertNull(ReflectionHelpers.getStaticField(FinancialConnections::class.java, "eventListener"))

    complete!!(FinancialConnectionsSheetForTokenResult.Canceled)
    assertEquals(1, promise.resolveCount)

    module.invalidate()
    assertEquals(1, promise.resolveCount)
  }

  @Test
  fun collectBankAccountResolvesConsentAndActivityFailuresBeforePresenting() {
    installClient("pk_test_123")
    FinancialConnectionsPresentation.collectPayment = { _, _, _, _, _, _, _, _ -> throw AssertionError("collector launched") }
    val module = module()
    val named =
      JavaOnlyMap.of(
        "paymentMethodType",
        "USBankAccount",
        "paymentMethodData",
        JavaOnlyMap.of("billingDetails", JavaOnlyMap.of("name", "Jane Doe")),
      )

    val consent = RecordingPromise()
    module.collectBankAccount(
      true,
      "pi_secret",
      JavaOnlyMap().apply {
        merge(named)
        putMap("preCollectedConsent", JavaOnlyMap.of("consent", "agreed", "collectedAt", "yesterday"))
      },
      null,
      consent,
    )
    assertFailed(
      consent,
      "preCollectedConsent must include a non-empty consent string and a numeric collectedAt timestamp.",
    )

    val inactive = RecordingPromise()
    module.collectBankAccount(true, "pi_secret", named, null, inactive)
    shadowOf(Looper.getMainLooper()).idle()
    assertFailed(inactive, "Activity doesn't exist yet. You can safely retry this method.")
    assertEquals(1, inactive.resolveCount)
  }

  private fun installClient(
    publishableKey: String,
    stripeAccountId: String? = null,
    stripe: Stripe = mock(Stripe::class.java),
  ) {
    StripeClientHolder.install(
      RuntimeEnvironment.getApplication(),
      stripe,
      publishableKey,
      stripeAccountId,
    )
  }

  private fun hostedModule(): Pair<StripeFinancialConnectionsModule, FragmentActivity> {
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup().get()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activity)
    return StripeFinancialConnectionsModule(context) to activity
  }

  private fun module(): StripeFinancialConnectionsModule {
    return StripeFinancialConnectionsModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
  }

  private fun session(): FinancialConnectionsSession {
    val accounts =
      FinancialConnectionsAccountList(
        data = emptyList(),
        hasMore = false,
        url = "https://stripe.test/accounts",
        count = 0,
        totalCount = 0,
      )
    return FinancialConnectionsSession(
      clientSecret = "fcsess_secret",
      id = "fcsess_123",
      accountsOld = accounts,
      accountsNew = accounts,
      livemode = false,
    )
  }

  private fun paymentIntent(
    id: String,
    clientSecret: String? = "pi_secret",
    status: StripeIntent.Status?,
  ) =
    PaymentIntent(
      id = id,
      paymentMethodTypes = emptyList(),
      clientSecret = clientSecret,
      countryCode = "US",
      created = 1_700_000_000L,
      amount = null,
      currency = "usd",
      isLiveMode = false,
      status = status,
      unactivatedPaymentMethods = emptyList(),
      linkFundingSources = emptyList(),
      nextActionData = null,
    )

  private fun setupIntent(
    id: String,
    clientSecret: String?,
    status: StripeIntent.Status?,
  ) =
    SetupIntent(
      id = id,
      cancellationReason = null,
      created = 1_700_000_000L,
      countryCode = "US",
      clientSecret = clientSecret,
      description = null,
      isLiveMode = false,
      paymentMethodId = null,
      paymentMethodTypes = emptyList(),
      status = status,
      usage = null,
      unactivatedPaymentMethods = emptyList(),
      linkFundingSources = emptyList(),
      nextActionData = null,
    )

  private fun financialConnectionsEvent(
    name: FinancialConnectionsEvent.Name,
    sessionId: String,
    institutionName: String? = null,
    manualEntry: Boolean? = null,
    errorCode: FinancialConnectionsEvent.ErrorCode? = null,
  ): FinancialConnectionsEvent {
    val metadataCtor =
      FinancialConnectionsEvent.Metadata::class.java.getDeclaredConstructor(
        String::class.java,
        java.lang.Boolean::class.java,
        FinancialConnectionsEvent.ErrorCode::class.java,
      )
    metadataCtor.isAccessible = true
    val metadata = metadataCtor.newInstance(institutionName, manualEntry, errorCode)
    val ctor =
      FinancialConnectionsEvent::class.java.getDeclaredConstructor(
        FinancialConnectionsEvent.Name::class.java,
        FinancialConnectionsEvent.Metadata::class.java,
        String::class.java,
      )
    ctor.isAccessible = true
    return ctor.newInstance(name, metadata, sessionId) as FinancialConnectionsEvent
  }

  private fun assertFailed(
    promise: RecordingPromise,
    message: String,
    code: String = "Failed",
  ) {
    val error = (promise.resolved as WritableMap).getMap("error")!!
    assertEquals(code, error.getString("code"))
    assertEquals(message, error.getString("message"))
    assertEquals(message, error.getString("localizedMessage"))
    assertEquals(true, error.isNull("stripeErrorCode"))
    assertEquals(true, error.isNull("declineCode"))
    assertEquals(true, error.isNull("type"))
  }

  private fun assertUnderlyingError(promise: RecordingPromise) {
    val error = (promise.resolved as WritableMap).getMap("error")!!
    assertEquals("Failed", error.getString("code"))
    assertEquals(true, error.isNull("message"))
    assertEquals("", error.getString("localizedMessage"))
    assertEquals(true, error.hasKey("stripeErrorCode"))
    assertEquals(true, error.hasKey("declineCode"))
    assertEquals(true, error.hasKey("type"))
  }
}
