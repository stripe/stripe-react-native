package com.reactnativestripe.financialconnections

import android.annotation.SuppressLint
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.reactnativestripe.core.MISSING_INIT_MESSAGE
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripe.core.createError
import com.reactnativestripe.core.mapFromPaymentIntentResult
import com.reactnativestripe.core.mapFromSetupIntentResult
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
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.SetupIntent
import com.stripe.android.model.StripeIntent
import com.stripe.android.payments.bankaccount.CollectBankAccountConfiguration
import com.stripe.android.payments.bankaccount.CollectBankAccountLauncher
import com.stripe.android.payments.bankaccount.navigation.CollectBankAccountResult

private const val MISSING_INIT = MISSING_INIT_MESSAGE
private const val MISSING_ACTIVITY =
  "Activity doesn't exist yet. You can safely retry this method."
private const val CANCELED_FLOW = "The flow has been canceled."
private const val CANCELED_BANK = "Bank account collection was canceled."

@ReactModule(name = StripeFinancialConnectionsModule.NAME)
@OptIn(ReactNativeSdkInternal::class)
class StripeFinancialConnectionsModule(
  reactContext: ReactApplicationContext,
) : NativeStripeFinancialConnectionsModuleSpec(reactContext) {
  private var signal = UnregisterSignal()
  private var pending: PendingCall? = null

  override fun addListener(eventType: String) = Unit

  override fun removeListeners(count: Double) = Unit

  @Suppress("UNUSED_PARAMETER")
  override fun setFinancialConnectionsForceNativeFlow(
    enabled: Boolean,
    promise: Promise,
  ) {
    promise.resolve(null)
  }

  override fun collectFinancialConnectionsAccounts(
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    if (!ready(client, promise)) {
      return
    }
    val consent = readConsent(params, promise) ?: return
    presentSession(clientSecret, params, client, consent.value, promise, forToken = false)
  }

  override fun collectBankAccountToken(
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    if (!ready(client, promise)) {
      return
    }
    val consent = readConsent(params, promise) ?: return
    presentSession(clientSecret, params, client, consent.value, promise, forToken = true)
  }

  override fun collectBankAccount(
    isPaymentIntent: Boolean,
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val keys = callKeys(client)
    if (keys == null) {
      promise.resolve(errorMap("Failed", MISSING_INIT))
      return
    }
    val billingDetails = params.getMap("paymentMethodData")?.getMap("billingDetails")
    val failure =
      RequestChecks.bankAccountError(
        params.getString("paymentMethodType"),
        billingDetails?.getString("name"),
      )
    if (failure != null) {
      promise.resolve(errorMap("Failed", failure))
      return
    }
    val consent = readConsent(params, promise) ?: return
    val collectParams =
      CollectBankAccountConfiguration.USBankAccount(
        billingDetails?.getString("name") ?: "",
        billingDetails?.getString("email"),
      )
    UiThreadUtil.runOnUiThread {
      val activity = activity(promise) ?: return@runOnUiThread
      val call = begin(promise, CANCELED_BANK)
      val collect =
        if (isPaymentIntent) {
          FinancialConnectionsPresentation.collectPayment
        } else {
          FinancialConnectionsPresentation.collectSetup
        }
      collect(
        activity,
        signal,
        keys.publishableKey,
        keys.stripeAccountId,
        clientSecret,
        collectParams,
        consent.value,
      ) { result ->
        if (finish(call)) {
          onBankAccount(result, isPaymentIntent, promise)
        }
      }
    }
  }

  override fun verifyMicrodeposits(
    isPaymentIntent: Boolean,
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val stripe = callStripe(client)
    if (stripe == null) {
      promise.resolve(errorMap("Failed", MISSING_INIT))
      return
    }
    val amounts = params.getArray("amounts")
    val descriptorCode = params.getString("descriptorCode")
    val failure =
      RequestChecks.microdepositError(
        amounts != null,
        amounts?.size() ?: 0,
        amountsAreIntegers(amounts),
        descriptorCode,
      )
    if (failure != null) {
      promise.resolve(errorMap("Failed", failure))
      return
    }
    if (amounts != null) {
      val first = amounts.getInt(0)
      val second = amounts.getInt(1)
      if (isPaymentIntent) {
        stripe.verifyPaymentIntentWithMicrodeposits(
          clientSecret,
          first,
          second,
          paymentCallback(promise),
        )
      } else {
        stripe.verifySetupIntentWithMicrodeposits(
          clientSecret,
          first,
          second,
          setupCallback(promise),
        )
      }
      return
    }
    val code = descriptorCode ?: ""
    if (isPaymentIntent) {
      stripe.verifyPaymentIntentWithMicrodeposits(clientSecret, code, paymentCallback(promise))
    } else {
      stripe.verifySetupIntentWithMicrodeposits(clientSecret, code, setupCallback(promise))
    }
  }

  private fun presentSession(
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    consent: FinancialConnectionsPreCollectedConsent?,
    promise: Promise,
    forToken: Boolean,
  ) {
    val keys = callKeys(client) ?: return
    UiThreadUtil.runOnUiThread {
      val activity = activity(promise) ?: return@runOnUiThread
      val call = begin(promise, CANCELED_FLOW)
      val accountId = params.getString("connectedAccountId") ?: keys.stripeAccountId
      val configuration =
        FinancialConnectionsSheet.Configuration(
          clientSecret,
          keys.publishableKey,
          accountId,
        )
      if (forToken) {
        FinancialConnectionsPresentation.presentToken(activity, signal, configuration, consent) { result ->
          if (finish(call)) {
            onToken(result, promise)
          }
        }
      } else {
        FinancialConnectionsPresentation.presentSession(activity, signal, configuration, consent) { result ->
          if (finish(call)) {
            onSession(result, promise)
          }
        }
      }
    }
  }

  override fun invalidate() {
    cancelPending()
    resetSignal()
    super.invalidate()
  }

  /**
   * One sheet runs at a time: a new call unregisters the previous launcher, so the
   * previous promise is settled as Canceled here because its callback will not run.
   */
  private fun begin(
    promise: Promise,
    canceledMessage: String,
  ): PendingCall {
    cancelPending()
    resetSignal()
    listen()
    val call = PendingCall(promise, canceledMessage)
    synchronized(this) { pending = call }
    return call
  }

  private fun finish(call: PendingCall): Boolean =
    synchronized(this) {
      if (pending !== call) {
        return false
      }
      pending = null
      true
    }

  private fun cancelPending() {
    val previous =
      synchronized(this) {
        val current = pending
        pending = null
        current
      } ?: return
    previous.promise.resolve(errorMap("Canceled", previous.canceledMessage))
  }

  internal fun onSession(
    result: FinancialConnectionsSheetResult,
    promise: Promise,
  ) {
    when (result) {
      is FinancialConnectionsSheetResult.Canceled ->
        promise.resolve(errorMap("Canceled", CANCELED_FLOW))
      is FinancialConnectionsSheetResult.Failed ->
        promise.resolve(createError("Failed", result.error))
      is FinancialConnectionsSheetResult.Completed -> {
        val map = ReactMaps.map()
        map.putMap("session", FinancialConnectionsMappers.mapSession(result.financialConnectionsSession))
        promise.resolve(map)
      }
    }
  }

  internal fun onToken(
    result: FinancialConnectionsSheetForTokenResult,
    promise: Promise,
  ) {
    when (result) {
      is FinancialConnectionsSheetForTokenResult.Canceled ->
        promise.resolve(errorMap("Canceled", CANCELED_FLOW))
      is FinancialConnectionsSheetForTokenResult.Failed ->
        promise.resolve(createError("Failed", result.error))
      is FinancialConnectionsSheetForTokenResult.Completed -> {
        val map = ReactMaps.map()
        map.putMap("session", FinancialConnectionsMappers.mapSession(result.financialConnectionsSession))
        map.putMap("token", FinancialConnectionsMappers.mapToken(result.token))
        promise.resolve(map)
      }
    }
  }

  internal fun onBankAccount(
    result: CollectBankAccountResult,
    isPaymentIntent: Boolean,
    promise: Promise,
  ) {
    when (result) {
      is CollectBankAccountResult.Cancelled ->
        promise.resolve(errorMap("Canceled", CANCELED_BANK))
      is CollectBankAccountResult.Failed ->
        promise.resolve(createError("Failed", result.error))
      is CollectBankAccountResult.Completed -> {
        val intent = result.response.intent
        if (intent.status == StripeIntent.Status.RequiresPaymentMethod) {
          promise.resolve(errorMap("Canceled", CANCELED_BANK))
          return
        }
        val map = ReactMaps.map()
        if (isPaymentIntent) {
          map.putMap("paymentIntent", mapFromPaymentIntentResult(intent as PaymentIntent))
        } else {
          map.putMap("setupIntent", mapFromSetupIntentResult(intent as SetupIntent))
        }
        promise.resolve(map)
      }
    }
  }

  internal fun paymentCallback(promise: Promise) =
    object : ApiResultCallback<PaymentIntent> {
      override fun onError(e: Exception) {
        promise.resolve(createError("Failed", e))
      }

      override fun onSuccess(result: PaymentIntent) {
        val map = ReactMaps.map()
        map.putMap("paymentIntent", mapFromPaymentIntentResult(result))
        promise.resolve(map)
      }
    }

  internal fun setupCallback(promise: Promise) =
    object : ApiResultCallback<SetupIntent> {
      override fun onError(e: Exception) {
        promise.resolve(createError("Failed", e))
      }

      override fun onSuccess(result: SetupIntent) {
        val map = ReactMaps.map()
        map.putMap("setupIntent", mapFromSetupIntentResult(result))
        promise.resolve(map)
      }
    }

  private data class CallKeys(
    val publishableKey: String,
    val stripeAccountId: String?,
  )

  private fun callKeys(client: ReadableMap?): CallKeys? {
    val passed = ProcessClientGuard.passedClientOrNull(client)
    if (passed != null) {
      return CallKeys(passed.publishableKey, passed.stripeAccountId)
    }
    val key = StripeClientHolder.publishableKey
    if (key.isNullOrEmpty()) {
      return null
    }
    return CallKeys(key, StripeClientHolder.stripeAccountId)
  }

  private fun callStripe(client: ReadableMap?): Stripe? {
    val passed = ProcessClientGuard.passedClientOrNull(client)
    if (passed != null) {
      return Stripe(reactApplicationContext, passed.publishableKey, passed.stripeAccountId)
    }
    return StripeClientHolder.stripe
  }

  private fun ready(
    client: ReadableMap?,
    promise: Promise,
  ): Boolean {
    if (callKeys(client) == null) {
      promise.resolve(errorMap("Failed", MISSING_INIT))
      return false
    }
    return true
  }

  internal fun readConsent(
    params: ReadableMap,
    promise: Promise,
  ): ConsentRead? {
    val consentMap = params.getMap("preCollectedConsent")
    val collectedAt =
      if (consentMap != null &&
        consentMap.hasKey("collectedAt") &&
        consentMap.getType("collectedAt") == ReadableType.Number
      ) {
        consentMap.getDouble("collectedAt")
      } else {
        null
      }
    val failure =
      RequestChecks.consentError(
        consentMap != null,
        consentMap?.getString("consent"),
        collectedAt,
      )
    if (failure != null) {
      promise.resolve(errorMap("Failed", failure))
      return null
    }
    if (consentMap == null || collectedAt == null) {
      return ConsentRead(null)
    }
    return ConsentRead(
      FinancialConnectionsPreCollectedConsent(
        consentMap.getString("consent") ?: "",
        collectedAt.toLong(),
      ),
    )
  }

  internal fun activity(promise: Promise): FragmentActivity? {
    val current = reactApplicationContext.currentActivity as? FragmentActivity
    if (current == null) {
      promise.resolve(errorMap("Failed", MISSING_ACTIVITY))
    }
    return current
  }

  private fun resetSignal() {
    signal.unregister()
    signal = UnregisterSignal()
    FinancialConnections.clearEventListener()
  }

  internal fun listen() {
    FinancialConnections.setEventListener { event ->
      emit(event)
    }
  }

  internal fun emit(event: FinancialConnectionsEvent) {
    if (!reactApplicationContext.hasActiveReactInstance()) {
      return
    }
    val body = ReactMaps.map()
    body.putString("name", event.name.value)
    body.putString("financialConnectionsSessionId", event.financialConnectionsSessionId)
    val metadata = ReactMaps.map()
    event.metadata.institutionName?.let { metadata.putString("institutionName", it) }
    event.metadata.manualEntry?.let { metadata.putBoolean("manualEntry", it) }
    event.metadata.errorCode?.value?.let { metadata.putString("errorCode", it) }
    body.putMap("metadata", metadata)
    reactApplicationContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("onFinancialConnectionsEvent", body)
  }

  internal fun amountsAreIntegers(amounts: ReadableArray?): Boolean {
    if (amounts == null) {
      return true
    }
    for (index in 0 until amounts.size()) {
      if (amounts.getType(index) != ReadableType.Number) {
        return false
      }
      val value = amounts.getDouble(index)
      if (value % 1.0 != 0.0) {
        return false
      }
    }
    return true
  }

  companion object {
    const val NAME = NativeStripeFinancialConnectionsModuleSpec.NAME
  }
}

internal class ConsentRead(
  val value: FinancialConnectionsPreCollectedConsent?,
)

private class PendingCall(
  val promise: Promise,
  val canceledMessage: String,
)

@OptIn(ReactNativeSdkInternal::class)
internal object FinancialConnectionsPresentation {
  var presentSession: (
    FragmentActivity,
    UnregisterSignal,
    FinancialConnectionsSheet.Configuration,
    FinancialConnectionsPreCollectedConsent?,
    (FinancialConnectionsSheetResult) -> Unit,
  ) -> Unit = { activity, signal, configuration, consent, callback ->
    @SuppressLint("RestrictedApi")
    FinancialConnectionsSheet
      .create(activity, signal) { result -> callback(result) }
      .present(configuration, consent)
  }

  var presentToken: (
    FragmentActivity,
    UnregisterSignal,
    FinancialConnectionsSheet.Configuration,
    FinancialConnectionsPreCollectedConsent?,
    (FinancialConnectionsSheetForTokenResult) -> Unit,
  ) -> Unit = { activity, signal, configuration, consent, callback ->
    @SuppressLint("RestrictedApi")
    FinancialConnectionsSheet
      .createForBankAccountToken(activity, signal) { result -> callback(result) }
      .present(configuration, consent)
  }

  var collectPayment: (
    FragmentActivity,
    UnregisterSignal,
    String,
    String?,
    String,
    CollectBankAccountConfiguration,
    FinancialConnectionsPreCollectedConsent?,
    (CollectBankAccountResult) -> Unit,
  ) -> Unit = { activity, signal, publishableKey, stripeAccountId, clientSecret, configuration, consent, callback ->
    @SuppressLint("RestrictedApi")
    CollectBankAccountLauncher
      .create(activity, signal, callback)
      .presentWithPaymentIntent(publishableKey, stripeAccountId, clientSecret, configuration, consent)
  }

  var collectSetup: (
    FragmentActivity,
    UnregisterSignal,
    String,
    String?,
    String,
    CollectBankAccountConfiguration,
    FinancialConnectionsPreCollectedConsent?,
    (CollectBankAccountResult) -> Unit,
  ) -> Unit = { activity, signal, publishableKey, stripeAccountId, clientSecret, configuration, consent, callback ->
    @SuppressLint("RestrictedApi")
    CollectBankAccountLauncher
      .create(activity, signal, callback)
      .presentWithSetupIntent(publishableKey, stripeAccountId, clientSecret, configuration, consent)
  }
}

private fun errorMap(
  code: String,
  message: String,
): WritableMap = createError(code, message)
