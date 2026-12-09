package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import androidx.core.net.toUri
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.findViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.findViewTreeSavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.systeminfo.ReactNativeVersion
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.checkout.CheckoutOperationException
import com.reactnativestripesdk.checkout.NativeCheckoutControllerInstance
import com.reactnativestripesdk.checkout.rejectCheckout
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.pushprovisioning.PushProvisioningProxy
import com.reactnativestripesdk.pushprovisioning.TapAndPayProxy
import com.reactnativestripesdk.utils.CLIENT_MISMATCH_ERROR_CODE
import com.reactnativestripesdk.utils.ConfirmPaymentErrorType
import com.reactnativestripesdk.utils.CreateTokenErrorType
import com.reactnativestripesdk.utils.DefaultActivityLifecycleCallbacks
import com.reactnativestripesdk.utils.ErrorType
import com.reactnativestripesdk.utils.StripeUIManager
import com.reactnativestripesdk.utils.createCanAddCardResult
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.createMissingActivityError
import com.reactnativestripesdk.utils.createMissingInitError
import com.reactnativestripesdk.utils.createResult
import com.reactnativestripesdk.utils.getBooleanOr
import com.reactnativestripesdk.utils.getValOr
import com.reactnativestripesdk.utils.mapFromPaymentIntentResult
import com.reactnativestripesdk.utils.mapFromSetupIntentResult
import com.reactnativestripesdk.utils.mapFromToken
import com.reactnativestripesdk.utils.mapToAddress
import com.reactnativestripesdk.utils.mapToBankAccountType
import com.reactnativestripesdk.utils.mapToPaymentMethodType
import com.reactnativestripesdk.utils.mapToPreCollectedConsent
import com.stripe.android.ApiResultCallback
import com.stripe.android.Stripe
import com.stripe.android.checkout.CheckoutElementsController
import com.stripe.android.checkout.CheckoutSessionPreview
import com.stripe.android.core.ApiVersion
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.model.BankAccountTokenParams
import com.stripe.android.model.CardParams
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.SetupIntent
import com.stripe.android.payments.bankaccount.CollectBankAccountConfiguration
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

@ReactModule(name = StripeSdkModule.NAME)
@OptIn(ReactNativeSdkInternal::class, CheckoutSessionPreview::class)
class StripeSdkModule(
  reactContext: ReactApplicationContext,
) : NativeStripeSdkModuleSpec(reactContext) {

  private val application = reactContext.applicationContext as Application

  var cardFieldView: CardFieldView? = null
  var cardFormView: CardFormView? = null

  private data class InstalledCall(
    val stripe: Stripe,
    val publishableKey: String,
    val stripeAccountId: String?,
  )

  private fun tokenStripeAndAccount(
    callClient: ProcessClientGuard.CallClient?,
    installed: StripeClientHolder.Installed,
  ): Pair<Stripe, String?>? {
    val processStripe = installed.stripe ?: return null
    return if (callClient != null) {
      CallStripeInstances.stripe(reactApplicationContext, callClient) to callClient.stripeAccountId
    } else {
      processStripe to installed.stripeAccountId
    }
  }

  private fun installedCall(
    client: ReadableMap?,
    promise: Promise,
  ): InstalledCall? {
    val installed = StripeClientHolder.installed()
    val callClient = ProcessClientGuard.callClientOrNull(client, installed)
    val (stripe, account) =
      tokenStripeAndAccount(callClient, installed) ?: run {
        promise.resolve(createMissingInitError())
        return null
      }
    val publishableKey =
      callClient?.publishableKey ?: installed.publishableKey ?: run {
        promise.resolve(createMissingInitError())
        return null
      }
    return InstalledCall(stripe, publishableKey, account)
  }

  private var boundClientGeneration = -1

  private var createPlatformPayPaymentMethodPromise: Promise? = null
  private var platformPayLauncher: GooglePayRequestLauncher? = null

  private val stripeUIManagers = mutableListOf<StripeUIManager>()
  private var paymentSheetManager: PaymentSheetManager? = null
  private var paymentLauncherManager: PaymentLauncherManager? = null
  private var collectBankAccountLauncherManager: CollectBankAccountLauncherManager? = null
  private var financialConnectionsSheetManager: FinancialConnectionsSheetManager? = null
  private var googlePayLauncherManager: GooglePayLauncherManager? = null
  private var googlePayPaymentMethodLauncherManager: GooglePayPaymentMethodLauncherManager? = null
  private var customerSheetManager: CustomerSheetManager? = null
  private var linkControllerManager: LinkControllerManager? = null
  internal val checkoutControllers = mutableMapOf<String, NativeCheckoutControllerInstance>()
  private val pendingCheckoutCreationScopes = mutableSetOf<CoroutineScope>()

  @Volatile private var checkoutControllersInvalidated = false

  private val removeCheckoutInstallListener = StripeClientHolder.addInstallListener {
    UiThreadUtil.runOnUiThread {
      checkoutControllers.values.filter { it.hasClientMismatch() }.forEach { it.detachElements() }
    }
  }

  internal class ConfirmWaiter(
    val requestId: String,
    val surfaceId: String,
    val deferred: CompletableDeferred<ReadableMap>,
  )

  internal class CustomPaymentWaiter(
    val requestId: String?,
    val surfaceId: String?,
    val surface: ConfirmSurface,
    val deferred: CompletableDeferred<ReadableMap>,
  )

  private val confirmWaitersLock = Any()
  private val intentWaiters = ArrayDeque<ConfirmWaiter>()
  private val confirmationTokenWaiters = ArrayDeque<ConfirmWaiter>()
  private val customPaymentResultQueue = ArrayDeque<CustomPaymentWaiter>()
  private val customPaymentSlots = mutableMapOf<ConfirmSurface, CompletableDeferred<ReadableMap>>()
  internal val customerAdapterResults = CustomerAdapterResults()

  internal enum class ConfirmSurface { EMBEDDED, PAYMENT_SHEET }

  internal fun beginIntentWaiter(
    requestId: String,
    surfaceId: String,
  ): CompletableDeferred<ReadableMap> = beginWaiter(intentWaiters, requestId, surfaceId)

  internal fun beginConfirmationTokenWaiter(
    requestId: String,
    surfaceId: String,
  ): CompletableDeferred<ReadableMap> = beginWaiter(confirmationTokenWaiters, requestId, surfaceId)

  internal fun releaseIntentWaiter(requestId: String) {
    releaseWaiter(intentWaiters, requestId)
  }

  internal fun releaseConfirmationTokenWaiter(requestId: String) {
    releaseWaiter(confirmationTokenWaiters, requestId)
  }

  internal fun failConfirmWaiters(
    surfaceId: String?,
    message: String,
  ) {
    failWaiters(intentWaiters, surfaceId, message)
    failWaiters(confirmationTokenWaiters, surfaceId, message)
  }

  private fun beginWaiter(
    waiters: ArrayDeque<ConfirmWaiter>,
    requestId: String,
    surfaceId: String,
  ): CompletableDeferred<ReadableMap> {
    val deferred = CompletableDeferred<ReadableMap>()
    synchronized(confirmWaitersLock) {
      waiters.add(ConfirmWaiter(requestId, surfaceId, deferred))
    }
    return deferred
  }

  private fun completeWaiter(
    waiters: ArrayDeque<ConfirmWaiter>,
    params: ReadableMap,
  ) {
    val requestId = if (params.hasKey("confirmRequestId")) params.getString("confirmRequestId") else null
    val waiter =
      synchronized(confirmWaitersLock) {
        if (requestId.isNullOrEmpty()) {
          val only = waiters.singleOrNull()
          if (only != null && only.surfaceId.isEmpty()) {
            waiters.removeFirst()
          } else {
            null
          }
        } else {
          val found = waiters.firstOrNull { it.requestId == requestId }
          if (found == null) {
            null
          } else {
            waiters.remove(found)
            found
          }
        }
      } ?: return
    if (!waiter.deferred.isCompleted) waiter.deferred.complete(params)
  }

  private fun releaseWaiter(
    waiters: ArrayDeque<ConfirmWaiter>,
    requestId: String,
  ) {
    val waiter =
      synchronized(confirmWaitersLock) {
        val found = waiters.firstOrNull { it.requestId == requestId } ?: return
        waiters.remove(found)
        found
      }
    if (!waiter.deferred.isCompleted) {
      waiter.deferred.complete(confirmFailure("The confirm request is no longer active."))
    }
  }

  private fun failWaiters(
    waiters: ArrayDeque<ConfirmWaiter>,
    surfaceId: String?,
    message: String,
  ) {
    val matching =
      synchronized(confirmWaitersLock) {
        val found = waiters.filter { surfaceId == null || it.surfaceId == surfaceId }
        found.forEach { waiters.remove(it) }
        found
      }
    matching.forEach { waiter ->
      if (!waiter.deferred.isCompleted) waiter.deferred.complete(confirmFailure(message))
    }
  }

  private fun confirmFailure(message: String): ReadableMap =
    Arguments.createMap().apply {
      val error = Arguments.createMap()
      error.putString("code", "Failed")
      error.putString("message", message)
      error.putString("localizedMessage", message)
      putMap("error", error)
    }

  internal fun prepareCustomPaymentMethodResult(
    surface: ConfirmSurface,
    requestId: String? = null,
    surfaceId: String? = null,
  ): CompletableDeferred<ReadableMap> =
    synchronized(confirmWaitersLock) {
      if (!requestId.isNullOrEmpty()) {
        val existing =
          customPaymentResultQueue.firstOrNull {
            it.requestId == requestId && !it.deferred.isCompleted
          }
        if (existing != null) return@synchronized existing.deferred
      }
      val current = customPaymentSlots[surface]
      if (
        current != null &&
        !current.isCompleted &&
        requestId.isNullOrEmpty() &&
        surfaceId.isNullOrEmpty()
      ) {
        return@synchronized current
      }
      val deferred = CompletableDeferred<ReadableMap>()
      customPaymentSlots[surface] = deferred
      customPaymentResultQueue.add(CustomPaymentWaiter(requestId, surfaceId, surface, deferred))
      deferred
    }

  internal suspend fun awaitCustomPaymentMethodConfirmHandlerResult(
    payload: ReadableMap,
    surface: ConfirmSurface,
    emit: (ReadableMap) -> Unit = { value ->
      eventEmitter.emitOnCustomPaymentMethodConfirmHandlerCallback(value)
    },
  ): ReadableMap {
    val requestId = if (payload.hasKey("confirmRequestId")) payload.getString("confirmRequestId") else null
    val surfaceId = if (payload.hasKey("confirmSurfaceId")) payload.getString("confirmSurfaceId") else null
    val pendingResult = prepareCustomPaymentMethodResult(surface, requestId, surfaceId)
    emit(payload)
    return pendingResult.await()
  }

  internal var composeCompatView: StripeAbstractComposeView.CompatView? = null

  // Storage for pending stripe-connect:// deep link URLs to prevent Expo Router from receiving them
  private val pendingStripeConnectUrls = mutableListOf<String>()
  private val pendingUrlsLock = Any()

  val eventEmitter: EventEmitterCompat by lazy { EventEmitterCompat(reactApplicationContext) }

  override fun invalidate() {
    failConfirmWaiters(null, PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
    abandonPaymentLauncher(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    checkoutControllersInvalidated = true
    removeCheckoutInstallListener()
    super.invalidate()

    stripeUIManagers.forEach { it.destroy() }
    stripeUIManagers.clear()
    UiThreadUtil.runOnUiThread {
      platformPayLauncher?.destroy()
      platformPayLauncher = null
      createPlatformPayPaymentMethodPromise = null
      val pendingScopes = pendingCheckoutCreationScopes.toList()
      pendingCheckoutCreationScopes.clear()
      pendingScopes.forEach { it.cancel() }
      val controllers = checkoutControllers.values.toList()
      checkoutControllers.clear()
      controllers.forEach { it.destroy() }
    }
    linkControllerManager?.destroy()
    linkControllerManager = null
  }

  private fun registerStripeUIManager(uiManager: StripeUIManager) {
    uiManager.create()
    stripeUIManagers.add(uiManager)
  }

  private fun unregisterStripeUIManager(uiManager: StripeUIManager?) {
    val uiManager = uiManager ?: return
    uiManager.destroy()
    stripeUIManagers.remove(uiManager)
  }

  private fun abandonPaymentLauncher(message: String) {
    val launcher = paymentLauncherManager ?: return
    paymentLauncherManager = null
    launcher.abandon(message)
    unregisterStripeUIManager(launcher)
  }

  private fun replacePaymentLauncher(promise: Promise): Boolean {
    if (paymentLauncherManager?.isAwaitingResult() == true) {
      promise.resolve(
        createError(
          ConfirmPaymentErrorType.Failed.toString(),
          "A payment confirmation is already in progress.",
        ),
      )
      return false
    }
    unregisterStripeUIManager(paymentLauncherManager)
    paymentLauncherManager = null
    return true
  }

  @SuppressLint("RestrictedApi")
  override fun getTypedExportedConstants(): Map<String, Any> {
    val packageInfo =
      try {
        reactApplicationContext.packageManager.getPackageInfo(
          reactApplicationContext.packageName,
          0,
        )
      } catch (e: Exception) {
        null
      }

    return mapOf(
      "API_VERSIONS" to
        mapOf(
          "CORE" to ApiVersion.API_VERSION_CODE,
          "ISSUING" to PushProvisioningProxy.getApiVersion(),
        ),
      "SYSTEM_INFO" to
        mapOf(
          "sdkVersion" to STRIPE_ANDROID_SDK_VERSION,
          "osVersion" to android.os.Build.VERSION.RELEASE,
          "deviceType" to "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}",
          "appName" to (
            reactApplicationContext.applicationInfo
              .loadLabel(
                reactApplicationContext.packageManager,
              ).toString()
          ),
          "appVersion" to (packageInfo?.versionName ?: ""),
          "isNewArchitecture" to true,
          "reactNativeVersion" to
            with(ReactNativeVersion.VERSION) {
              "${get("major")}.${get("minor")}.${get("patch")}"
            },
        ),
    )
  }

  internal fun rejectionForPaymentSheetSurface(requestedSurfaceId: String?): WritableMap? {
    if (requestedSurfaceId.isNullOrEmpty()) return null
    if (requestedSurfaceId != paymentSheetManager?.confirmSurfaceId) {
      return createError(
        ErrorType.Failed.toString(),
        PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
      )
    }
    return null
  }

  private fun takeCustomPaymentWaiter(result: ReadableMap?): CustomPaymentWaiter? {
    val requestId = result?.optionalString("confirmRequestId")
    val surfaceId = result?.optionalString("confirmSurfaceId")
    return synchronized(confirmWaitersLock) {
      val waiter =
        when {
          !requestId.isNullOrEmpty() ->
            customPaymentResultQueue.firstOrNull { it.requestId == requestId }
          !surfaceId.isNullOrEmpty() ->
            customPaymentResultQueue.firstOrNull { it.surfaceId == surfaceId }
          else ->
            customPaymentResultQueue.firstOrNull {
              it.requestId.isNullOrEmpty() && it.surfaceId.isNullOrEmpty()
            }
        } ?: return@synchronized null
      customPaymentResultQueue.remove(waiter)
      if (customPaymentSlots[waiter.surface] === waiter.deferred) {
        customPaymentSlots.remove(waiter.surface)
      }
      waiter
    }
  }

  private fun ReadableMap.optionalString(key: String): String? = if (hasKey(key)) getString(key) else null

  private fun createTokenFromPii(
    params: ReadableMap,
    callClient: ProcessClientGuard.CallClient?,
    installed: StripeClientHolder.Installed,
    promise: Promise,
  ) {
    getValOr(params, "personalId", null)?.let { personalId ->
      val (tokenStripe, tokenAccount) =
        tokenStripeAndAccount(callClient, installed) ?: run {
          promise.resolve(createMissingInitError())
          return
        }
      CoroutineScope(Dispatchers.IO).launch {
        runCatching {
          val token = tokenStripe.createPiiTokenSynchronous(personalId, null, tokenAccount)
          promise.resolve(createResult("token", mapFromToken(token)))
        }.onFailure {
          promise.resolve(createError(CreateTokenErrorType.Failed.toString(), it.message))
        }
      }
    } ?: run {
      promise.resolve(
        createError(
          CreateTokenErrorType.Failed.toString(),
          "personalId parameter is required",
        ),
      )
    }
  }

  private fun createTokenFromBankAccount(
    params: ReadableMap,
    callClient: ProcessClientGuard.CallClient?,
    installed: StripeClientHolder.Installed,
    promise: Promise,
  ) {
    val accountHolderName = getValOr(params, "accountHolderName", null)
    val accountHolderType = getValOr(params, "accountHolderType", null)
    val accountNumber = getValOr(params, "accountNumber", null)
    val country = getValOr(params, "country", null)
    val currency = getValOr(params, "currency", null)
    val routingNumber = getValOr(params, "routingNumber", null)

    val bankAccountParams =
      BankAccountTokenParams(
        country = country!!,
        currency = currency!!,
        accountNumber = accountNumber!!,
        accountHolderName = accountHolderName,
        routingNumber = routingNumber,
        accountHolderType = mapToBankAccountType(accountHolderType),
      )
    val (tokenStripe, tokenAccount) =
      tokenStripeAndAccount(callClient, installed) ?: run {
        promise.resolve(createMissingInitError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      runCatching {
        val token =
          tokenStripe.createBankAccountTokenSynchronous(
            bankAccountParams,
            null,
            tokenAccount,
          )
        promise.resolve(createResult("token", mapFromToken(token)))
      }.onFailure {
        promise.resolve(createError(CreateTokenErrorType.Failed.toString(), it.message))
      }
    }
  }

  private fun createTokenFromCard(
    params: ReadableMap,
    callClient: ProcessClientGuard.CallClient?,
    installed: StripeClientHolder.Installed,
    promise: Promise,
  ) {
    val cardParamsMap =
      (cardFieldView?.cardParams ?: cardFormView?.cardParams)?.toParamMap()
        ?: run {
          promise.resolve(
            createError(
              CreateTokenErrorType.Failed.toString(),
              "Card details not complete",
            ),
          )
          return
        }

    val cardAddress = cardFieldView?.cardAddress ?: cardFormView?.cardAddress
    val address = params.getMap("address")
    val cardParams =
      CardParams(
        number = cardParamsMap["number"] as String,
        expMonth = cardParamsMap["exp_month"] as Int,
        expYear = cardParamsMap["exp_year"] as Int,
        cvc = cardParamsMap["cvc"] as String,
        address = mapToAddress(address, cardAddress),
        name = getValOr(params, "name", null),
        currency = getValOr(params, "currency", null),
      )

    val (tokenStripe, tokenAccount) =
      tokenStripeAndAccount(callClient, installed) ?: run {
        promise.resolve(createMissingInitError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      try {
        val token =
          tokenStripe.createCardTokenSynchronous(
            cardParams = cardParams,
            stripeAccountId = tokenAccount,
          )
        promise.resolve(createResult("token", mapFromToken(token)))
      } catch (e: Exception) {
        promise.resolve(createError(CreateTokenErrorType.Failed.toString(), e.message))
      }
    }
  }

// TODO: Uncomment when WeChat is re-enabled in stripe-ios
//  private fun payWithWeChatPay(paymentIntentClientSecret: String, appId: String) {
//    val activity = currentActivity as ComponentActivity
//
//    activity.lifecycleScope.launch {
//      stripe.createPaymentMethod(PaymentMethodCreateParams.createWeChatPay()).id?.let { paymentMethodId ->
//        val confirmPaymentIntentParams =
//          ConfirmPaymentIntentParams.createWithPaymentMethodId(
//            paymentMethodId = paymentMethodId,
//            clientSecret = paymentIntentClientSecret,
//            paymentMethodOptions = PaymentMethodOptionsParams.WeChatPay(
//              appId
//            )
//          )
//        paymentLauncherFragment.paymentLauncher.confirm(confirmPaymentIntentParams)
//      }
//    }
//  }

  private fun <T : Any> valueOrMissingInit(
    value: T?,
    promise: Promise,
  ): T? {
    if (value == null) {
      promise.resolve(createMissingInitError())
    }
    return value
  }

  @ReactMethod
  override fun canAddCardToWallet(
    params: ReadableMap,
    promise: Promise,
  ) {
    bindInstalledClient()
    val last4 =
      getValOr(params, "cardLastFour", null) ?: run {
        promise.resolve(createError("Failed", "You must provide cardLastFour"))
        return
      }

    val cardBrand =
      getValOr(params, "cardBrand", null) ?: run {
        promise.resolve(createError("Failed", "You must provide cardBrand"))
        return
      }

    if (params.getBooleanOr("supportsTapToPay", true) &&
      !PushProvisioningProxy.isNFCEnabled(
        reactApplicationContext,
      )
    ) {
      promise.resolve(createCanAddCardResult(false, "UNSUPPORTED_DEVICE"))
      return
    }

    getCurrentActivityOrResolveWithError(promise)?.let { activity ->
      TapAndPayProxy.checkEligibility(activity, last4, cardBrand) { canAdd, token, error ->
        val result =
          error?.let {
            createCanAddCardResult(false, "MISSING_CONFIGURATION")
          } ?: run {
            val status = if (!canAdd) "CARD_ALREADY_EXISTS" else null
            createCanAddCardResult(canAdd, status, token)
          }
        promise.resolve(result)
      }
    }
  }

  @ReactMethod
  override fun isCardInWallet(
    params: ReadableMap,
    promise: Promise,
  ) {
    bindInstalledClient()
    val last4 =
      getValOr(params, "cardLastFour", null) ?: run {
        promise.resolve(createError("Failed", "You must provide cardLastFour"))
        return
      }
    getCurrentActivityOrResolveWithError(promise)?.let {
      PushProvisioningProxy.isCardInWallet(it, last4) { isCardInWallet, token, error ->
        val result: WritableMap =
          error ?: run {
            val map = Arguments.createMap()
            map.putBoolean("isInWallet", isCardInWallet)
            map.putMap("token", token)
            map
          }
        promise.resolve(result)
      }
    }
  }

  @ReactMethod
  override fun collectBankAccount(
    isPaymentIntent: Boolean,
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val paymentMethodData = params.getMap("paymentMethodData")
    val paymentMethodType = mapToPaymentMethodType(getValOr(params, "paymentMethodType", null))
    val billingDetails = paymentMethodData?.getMap("billingDetails")
    val accountName = billingDetails?.getString("name")
    if (paymentMethodType == PaymentMethod.Type.USBankAccount && accountName.isNullOrEmpty()) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "You must provide a name when collecting US bank account details.",
        ),
      )
      return
    }
    val call = installedCall(client, promise) ?: return
    if (paymentMethodType != PaymentMethod.Type.USBankAccount) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "collectBankAccount currently only accepts the USBankAccount payment method type.",
        ),
      )
      return
    }

    val collectParams =
      CollectBankAccountConfiguration.USBankAccount(
        accountName ?: "",
        billingDetails?.getString("email"),
      )

    val preCollectedConsent =
      mapToPreCollectedConsent(params).getOrElse {
        promise.resolve(createError(ErrorType.Failed.toString(), it.message))
        return
      }

    unregisterStripeUIManager(collectBankAccountLauncherManager)
    collectBankAccountLauncherManager =
      CollectBankAccountLauncherManager(
        context = reactApplicationContext,
        publishableKey = call.publishableKey,
        stripeAccountId = call.stripeAccountId,
        clientSecret = clientSecret,
        isPaymentIntent = isPaymentIntent,
        collectParams = collectParams,
        preCollectedConsent = preCollectedConsent,
      ).also {
        registerStripeUIManager(it)
        it.present(promise)
      }
  }

  @ReactMethod
  @Suppress("LongMethod")
  override fun verifyMicrodeposits(
    isPaymentIntent: Boolean,
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val call = installedCall(client, promise) ?: return
    val amounts = params.getArray("amounts")
    val descriptorCode = params.getString("descriptorCode")

    if ((amounts != null && descriptorCode != null) || (amounts == null && descriptorCode == null)) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "You must provide either amounts OR descriptorCode, not both.",
        ),
      )
      return
    }

    val paymentCallback =
      object : ApiResultCallback<PaymentIntent> {
        override fun onError(e: Exception) {
          promise.resolve(createError(ErrorType.Failed.toString(), e))
        }

        override fun onSuccess(result: PaymentIntent) {
          promise.resolve(createResult("paymentIntent", mapFromPaymentIntentResult(result)))
        }
      }

    val setupCallback =
      object : ApiResultCallback<SetupIntent> {
        override fun onError(e: Exception) {
          promise.resolve(createError(ErrorType.Failed.toString(), e))
        }

        override fun onSuccess(result: SetupIntent) {
          promise.resolve(createResult("setupIntent", mapFromSetupIntentResult(result)))
        }
      }

    amounts?.let {
      if (it.size() != 2) {
        promise.resolve(
          createError(
            ErrorType.Failed.toString(),
            "Expected 2 integers in the amounts array, but received ${it.size()}",
          ),
        )
        return
      }

      if (isPaymentIntent) {
        call.stripe.verifyPaymentIntentWithMicrodeposits(
          clientSecret,
          it.getInt(0),
          it.getInt(1),
          paymentCallback,
        )
      } else {
        call.stripe.verifySetupIntentWithMicrodeposits(
          clientSecret,
          it.getInt(0),
          it.getInt(1),
          setupCallback,
        )
      }
    } ?: descriptorCode?.let {
      if (isPaymentIntent) {
        call.stripe.verifyPaymentIntentWithMicrodeposits(
          clientSecret,
          it,
          paymentCallback,
        )
      } else {
        call.stripe.verifySetupIntentWithMicrodeposits(
          clientSecret,
          it,
          setupCallback,
        )
      }
    }
  }

  @ReactMethod
  override fun collectBankAccountToken(
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val preCollectedConsent =
      mapToPreCollectedConsent(params).getOrElse {
        promise.resolve(createError(ErrorType.Failed.toString(), it.message))
        return
      }
    val call = installedCall(client, promise) ?: return

    // Use connectedAccountId from params if provided, otherwise fall back to the call's or global stripeAccountId
    val accountId = getValOr(params, "connectedAccountId", null) ?: call.stripeAccountId

    unregisterStripeUIManager(financialConnectionsSheetManager)
    financialConnectionsSheetManager =
      FinancialConnectionsSheetManager(
        context = reactApplicationContext,
        clientSecret = clientSecret,
        mode = FinancialConnectionsSheetManager.Mode.ForToken,
        publishableKey = call.publishableKey,
        stripeAccountId = accountId,
        preCollectedConsent = preCollectedConsent,
      ).also {
        registerStripeUIManager(it)
        it.present(promise)
      }
  }

  @ReactMethod
  override fun collectFinancialConnectionsAccounts(
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val call = installedCall(client, promise) ?: return

    // Use connectedAccountId from params if provided, otherwise fall back to the call's or global stripeAccountId
    val accountId = getValOr(params, "connectedAccountId", null) ?: call.stripeAccountId

    val preCollectedConsent =
      mapToPreCollectedConsent(params).getOrElse {
        promise.resolve(createError(ErrorType.Failed.toString(), it.message))
        return
      }

    unregisterStripeUIManager(financialConnectionsSheetManager)
    financialConnectionsSheetManager =
      FinancialConnectionsSheetManager(
        context = reactApplicationContext,
        clientSecret = clientSecret,
        mode = FinancialConnectionsSheetManager.Mode.ForSession,
        publishableKey = call.publishableKey,
        stripeAccountId = accountId,
        preCollectedConsent = preCollectedConsent,
      ).also {
        registerStripeUIManager(it)
        it.present(promise)
      }
  }

  private fun <T> adapterSlotIsWaiting(
    slot: CustomerAdapterResults.Slot<T>?,
    promise: Promise,
  ): Boolean {
    if (slot != null && !slot.dropped && !slot.deferred.isCompleted) return true
    promise.resolve(
      createError(
        ErrorType.Failed.toString(),
        "Internal error: customer adapter callback is no longer active",
      ),
    )
    return false
  }

  private fun <T> failAdapterSlot(
    slot: CustomerAdapterResults.Slot<T>?,
    error: Exception,
  ): Boolean {
    if (slot == null || slot.dropped || slot.deferred.isCompleted) return false
    slot.deferred.completeExceptionally(error)
    return true
  }

  private fun failSetupIntentProvider(error: Exception): Boolean {
    val callback = customerSheetManager?.customerSessionProvider?.provideSetupIntentClientSecretCallback
    if (callback == null || callback.isCompleted) return false
    callback.completeExceptionally(error)
    return true
  }

  // Runs at create, and again before every follow-on call that reaches Stripe for a controller
  // created with a client, because the controller reads PaymentConfiguration and a later install would move it. Remove
  // when CheckoutElementsController takes ApiConfiguration in the pinned stripe-android.
  private fun rejectedCheckoutClientMismatch(
    callClient: ProcessClientGuard.CallClient?,
    promise: Promise,
  ): Boolean {
    val mismatch = ProcessClientGuard.mismatch(reactApplicationContext, "Checkout", callClient) ?: return false
    promise.rejectCheckout(
      "Failed",
      mismatch.message,
      reactApplicationContext,
      stripeErrorCode = CLIENT_MISMATCH_ERROR_CODE.takeUnless { mismatch.notInitialized },
    )
    return true
  }

  private fun emitCheckoutPaymentOptionSelection(controllerId: String) {
    if (checkoutControllers[controllerId] != null) {
      eventEmitter.emitCheckoutControllerDidSelectPaymentOption(
        Arguments.createMap().apply { putString("controllerId", controllerId) },
      )
    }
  }

  private fun CheckoutElementsController.OperationResult.getOrThrow() {
    when (this) {
      is CheckoutElementsController.OperationResult.Succeeded -> Unit
      // Keep the customer-facing message for the bridge rejection.
      is CheckoutElementsController.OperationResult.Failed -> throw CheckoutOperationException(error, displayMessage)
    }
  }

  @Suppress("TooGenericExceptionCaught")
  private fun performCheckoutMutation(
    controllerId: String,
    promise: Promise,
    operation: suspend (CheckoutElementsController) -> CheckoutElementsController.OperationResult,
  ) {
    UiThreadUtil.runOnUiThread {
      val instance = checkoutControllers[controllerId]
      if (instance == null) {
        promise.rejectCheckout(
          "Failed",
          "Checkout controller `$controllerId` does not exist.",
          reactApplicationContext,
        )
        return@runOnUiThread
      }
      val callClient = instance.callClient
      if (callClient != null && rejectedCheckoutClientMismatch(callClient, promise)) return@runOnUiThread
      instance.launchMutation {
        try {
          operation(instance.controller).getOrThrow()
          instance.publishCurrentState()
          if (checkoutControllers[controllerId] !== instance) {
            promise.rejectCheckout(
              "Canceled",
              "The Checkout controller was destroyed before the operation completed.",
              reactApplicationContext,
            )
            return@launchMutation
          }
          promise.resolve(null)
        } catch (error: Exception) {
          promise.rejectCheckout(error, reactApplicationContext)
        }
      }
    }
  }

  // Android owns EmbeddedPaymentElement through its native view. Configuration,
  // update, confirm, and clear commands are handled by EmbeddedPaymentElementViewManager
  // so they can target the mounted Compose view instance. iOS stores its
  // EmbeddedPaymentElement on StripeSdkImpl instead, so the shared TurboModule
  // spec includes these module methods for the iOS implementation. iOS applies
  // the client argument here. Android does not keep it: the view's `client`
  // prop sets that view's apiConfiguration. A passed client is not an install.

  @ReactMethod
  override fun setFinancialConnectionsForceNativeFlow(
    enabled: Boolean,
    promise: Promise,
  ) {
    bindInstalledClient()
    // noop, iOS only
  }

  @ReactMethod
  override fun openAuthenticatedWebView(
    id: String,
    url: String,
    promise: Promise,
  ) {
    bindInstalledClient()
    isAuthWebViewActive = true
    val activity = getCurrentActivityOrResolveWithError(promise) ?: return

    UiThreadUtil.runOnUiThread {
      try {
        val uri = url.toUri()
        val builder =
          androidx.browser.customtabs.CustomTabsIntent
            .Builder()

        // Set toolbar color for better UX
        builder.setShowTitle(true)
        builder.setUrlBarHidingEnabled(true)

        val customTabsIntent = builder.build()

        // NOTE: We intentionally do NOT use FLAG_ACTIVITY_NO_HISTORY here.
        // That flag can cause React Native's state restoration to fail when returning from Custom Tabs,
        // resulting in the navigation stack being reset and the previous screen being dismissed.
        // Custom Tabs will be properly cleaned up when the user navigates back or the session completes.

        // Note: Custom Tabs doesn't have built-in redirect handling like iOS ASWebAuthenticationSession.
        // The redirect will be handled via deep linking when the auth server redirects to stripe-connect://
        // The React Native Linking module will capture the deep link and pass it back to the JS layer.
        customTabsIntent.launchUrl(activity, uri)

        // Fallback: Reset after timeout if JavaScript doesn't call authWebViewDeepLinkHandled
        Handler(Looper.getMainLooper()).postDelayed({
          if (isAuthWebViewActive) {
            isAuthWebViewActive = false
          }
        }, AUTH_WEBVIEW_FALLBACK_TIMEOUT_MS)

        promise.resolve(null)
      } catch (e: Exception) {
        isAuthWebViewActive = false
        promise.resolve(createError("Failed", e))
      }
    }
  }

  @ReactMethod
  override fun downloadAndShareFile(
    url: String,
    filename: String?,
    promise: Promise,
  ) {
    bindInstalledClient()
    CoroutineScope(Dispatchers.IO).launch {
      try {
        // Download file
        val client = okhttp3.OkHttpClient()
        val request =
          okhttp3.Request
            .Builder()
            .url(url)
            .build()
        val response = client.newCall(request).execute()

        if (!response.isSuccessful) {
          promise.resolve(
            Arguments.createMap().apply {
              putBoolean("success", false)
              putString("error", "NetworkError")
              putString("message", "HTTP ${response.code}")
            },
          )
          return@launch
        }

        // Save to cache directory
        val exportsDir = java.io.File(reactApplicationContext.cacheDir, "stripe-exports")
        exportsDir.mkdirs()

        val file = java.io.File(exportsDir, "export-${java.util.UUID.randomUUID()}.csv")

        response.body?.byteStream()?.use { input ->
          file.outputStream().use { output ->
            input.copyTo(output)
          }
        }

        // Share on main thread
        UiThreadUtil.runOnUiThread {
          shareFile(file, promise)
        }
      } catch (e: Exception) {
        promise.resolve(
          Arguments.createMap().apply {
            putBoolean("success", false)
            putString("error", "DownloadFailed")
            putString("message", e.message ?: "Unknown error")
          },
        )
      }
    }
  }

  private fun shareFile(
    file: java.io.File,
    promise: Promise,
  ) {
    val activity = reactApplicationContext.getCurrentActivity()
    if (activity == null) {
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", false)
          putString("error", "NoActivity")
          putString("message", "No activity available")
        },
      )
      return
    }

    try {
      val uri =
        androidx.core.content.FileProvider.getUriForFile(
          reactApplicationContext,
          "${reactApplicationContext.packageName}.fileprovider",
          file,
        )

      val shareIntent =
        Intent(Intent.ACTION_SEND).apply {
          type = "text/csv"
          putExtra(Intent.EXTRA_STREAM, uri)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

      val chooser = Intent.createChooser(shareIntent, "Share CSV Export")
      activity.startActivity(chooser)

      // Schedule cleanup
      android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
        file.delete()
      }, FILE_CLEANUP_DELAY_MS)

      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", true)
        },
      )
    } catch (e: Exception) {
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", false)
          putString("error", "ShareFailed")
          putString("message", e.message ?: "Unknown error")
        },
      )
    }
  }

  @ReactMethod
  override fun authWebViewDeepLinkHandled(
    id: String,
    promise: Promise,
  ) {
    bindInstalledClient()
    isAuthWebViewActive = false
    promise.resolve(null)
  }

  /**
   * Store a stripe-connect:// deep link URL for later retrieval.
   * This prevents the URL from being broadcast to Expo Router.
   */
  @ReactMethod
  override fun storeStripeConnectDeepLink(
    url: String,
    promise: Promise,
  ) {
    bindInstalledClient()
    synchronized(pendingUrlsLock) {
      pendingStripeConnectUrls.add(url)
    }
    promise.resolve(null)
  }

  /**
   * Poll for pending stripe-connect:// deep link URLs.
   * Returns all pending URLs and clears the queue.
   *
   * URLs are captured by StripeConnectDeepLinkInterceptor Activity, which prevents
   * Expo Router from receiving the URLs and dismissing the current screen.
   */
  @ReactMethod
  override fun pollAndClearPendingStripeConnectUrls(promise: Promise) {
    bindInstalledClient()
    try {
      val urlsArray = Arguments.createArray()

      // Get URLs from SDK's internal storage (set by StripeConnectDeepLinkInterceptor)
      val sdkUrls = retrieveAndClearPendingUrls()
      sdkUrls.forEach { url ->
        urlsArray.pushString(url)
      }

      // Legacy: Support old MainActivity pattern (deprecated, will be removed in future version)
      // This maintains backward compatibility for apps that implemented the manual pattern
      try {
        val mainActivityClass = Class.forName("com.stripe.examplestripeconnect.MainActivity")
        val getPendingUrlsMethod = mainActivityClass.getMethod("getPendingUrls")

        @Suppress("UNCHECKED_CAST")
        val mainActivityUrls = getPendingUrlsMethod.invoke(null) as? List<String>
        if (!mainActivityUrls.isNullOrEmpty()) {
          Log.w(
            TAG,
            "Using deprecated MainActivity.getPendingUrls() pattern. " +
              "This pattern is no longer needed and will be removed in a future version. " +
              "The SDK now handles stripe-connect:// URLs automatically.",
          )
          mainActivityUrls.forEach { url ->
            urlsArray.pushString(url)
          }
        }
      } catch (e: Exception) {
        // Expected when not using deprecated pattern - this is fine
      }

      promise.resolve(urlsArray)
    } catch (e: Exception) {
      Log.e(TAG, "Error polling URLs", e)
      promise.reject("PollError", "Failed to poll pending Stripe Connect URLs: ${e.message}", e)
    }
  }

  override fun addListener(eventType: String?) {
    // noop, iOS only
  }

  override fun removeListeners(count: Double) {
    // noop, iOS only
  }

  /**
   * Safely get and cast the current activity as an AppCompatActivity. If that fails, the promise
   * provided will be resolved with an error message instructing the user to retry the method.
   */
  private fun getCurrentActivityOrResolveWithError(promise: Promise?): FragmentActivity? {
    (reactApplicationContext.currentActivity as? FragmentActivity)?.let {
      return it
    }
    promise?.resolve(createMissingActivityError())
    return null
  }

  private var isRecreatingReactActivity = false
  private var isAuthWebViewActive = false
  private val activityLifecycleCallbacks =
    object : DefaultActivityLifecycleCallbacks() {
      override fun onActivityCreated(
        activity: Activity,
        savedInstanceState: Bundle?,
      ) {
        // Only set flag when ReactActivity is actually being recreated (savedInstanceState != null)
        // savedInstanceState != null means this is a recreation, not first creation
        if (activity is ReactActivity && savedInstanceState != null) {
          isRecreatingReactActivity = true
        }

        // Don't finish Stripe activities during auth webview flow to prevent dismissing the previous screen
        val isStripeActivity = activity.javaClass.name.startsWith("com.stripe.android")
        val shouldFinish = isRecreatingReactActivity && isStripeActivity && !isAuthWebViewActive

        if (shouldFinish) {
          activity.finish()
        }

        // Reset flag after finishing Stripe activities
        if (isRecreatingReactActivity && shouldFinish) {
          Handler(Looper.getMainLooper()).post {
            isRecreatingReactActivity = false
          }
        }
      }
    }

  // LinkController - Private Preview

  /**
   * React native apps do not properly handle activity re-creation so make
   * sure to dismiss any stripe ui when that happens to make sure apps stay
   * in a consistent state.
   *
   * Note that because of some restrictions on some system ui like google
   * pay this might not always work.
   */
  internal fun bindInstalledClient() {
    // A repeated bind for the same client still means initialization finished, so a
    // host recreation observed before this call must not dismiss the next Stripe UI.
    isRecreatingReactActivity = false
    val snapshot = StripeClientHolder.snapshot()
    if (boundClientGeneration == snapshot.generation) {
      return
    }
    boundClientGeneration = snapshot.generation
    preventActivityRecreation()
    if (!snapshot.cleared) {
      setupComposeCompatView()
    }
  }

  private fun preventActivityRecreation() {
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    application.registerActivityLifecycleCallbacks(activityLifecycleCallbacks)
  }

  private fun setupComposeCompatView() {
    val install = Runnable { installComposeCompatView() }
    if (Looper.myLooper() == Looper.getMainLooper()) {
      install.run()
    } else {
      UiThreadUtil.runOnUiThread(install)
    }
  }

  private fun installComposeCompatView() {
    val activity = reactApplicationContext.currentActivity
    val contentView =
      activity?.findViewById<ViewGroup>(android.R.id.content) ?: return
    if (activity is LifecycleOwner && contentView.findViewTreeLifecycleOwner() == null) {
      contentView.setViewTreeLifecycleOwner(activity)
    }
    if (activity is SavedStateRegistryOwner &&
      contentView.findViewTreeSavedStateRegistryOwner() == null
    ) {
      contentView.setViewTreeSavedStateRegistryOwner(activity)
    }
    val lifecycleOwner = contentView.findViewTreeLifecycleOwner() ?: return
    if (contentView.findViewTreeSavedStateRegistryOwner() == null) {
      return
    }
    if (composeCompatView != null) {
      return
    }
    val compatView =
      StripeAbstractComposeView.CompatView(
        context = reactApplicationContext,
      )
    contentView.addView(compatView)
    composeCompatView = compatView
    // Compose reads its cached view-tree owners on detach, after the activity lifecycle has
    // already dispatched ON_DESTROY and dropped them. Detach while those owners are still set.
    lifecycleOwner.lifecycle.addObserver(
      object : DefaultLifecycleObserver {
        override fun onDestroy(owner: LifecycleOwner) {
          owner.lifecycle.removeObserver(this)
          (compatView.parent as? ViewGroup)?.removeView(compatView)
        }
      },
    )
  }

  companion object {
    const val NAME = NativeStripeSdkModuleSpec.NAME
    private const val TAG = "StripeSdkModule"

    // Sealed patch 43's post-image. The live call is StripePaymentsModule.createCheckout.
    // These lines keep git apply --reverse --check succeeding without a second createCheckout.
    @Suppress("UnusedPrivateProperty")
    private const val CHECKOUT_EXPRESS_READINESS_PATCH_POST_IMAGE =
      """
              )
            },
          )
          com.reactnativestripesdk.checkout.logCheckoutExpressReadiness(
            nativeSession,
            application,
            scope,
          )
        } catch (error: Exception) {
          checkoutControllers.remove(controllerId)
          controller?.destroy()
      """

    // Read the Stripe Android SDK version from gradle.properties at build time
    private val STRIPE_ANDROID_SDK_VERSION = BuildConfig.STRIPE_ANDROID_SDK_VERSION

    // Timeout for auth webview fallback (if JavaScript doesn't call authWebViewDeepLinkHandled)
    private const val AUTH_WEBVIEW_FALLBACK_TIMEOUT_MS = 60_000L

    private const val FILE_CLEANUP_DELAY_MS = 3_000L

    private const val GOOGLE_PAY_CONFIRM_REMEDY =
      "Use the root StripeClientProvider client, or pass an `intent` configuration with `onConfirm` " +
        "instead of a client secret."

    // SDK-managed storage for pending stripe-connect:// URLs
    // This is static because deep links can arrive before ReactContext is available
    private val pendingConnectUrls = mutableListOf<String>()
    private val urlsLock = Any()

    /**
     * Store a stripe-connect:// deep link URL.
     * Called automatically by StripeConnectDeepLinkInterceptor.
     * Can also be called manually from MainActivity if users implement custom handling.
     *
     * This method is thread-safe and can be called from any thread.
     *
     * @param url The stripe-connect:// URL to store
     */
    @JvmStatic
    fun storeStripeConnectDeepLink(url: String) {
      synchronized(urlsLock) {
        pendingConnectUrls.add(url)
      }
    }

    /**
     * Retrieve and clear pending URLs.
     * Internal method used by pollAndClearPendingStripeConnectUrls() bridge method.
     *
     * @return List of pending stripe-connect:// URLs
     */
    @JvmStatic
    internal fun retrieveAndClearPendingUrls(): List<String> {
      synchronized(urlsLock) {
        val urls = pendingConnectUrls.toList()
        pendingConnectUrls.clear()
        return urls
      }
    }
  }
}
