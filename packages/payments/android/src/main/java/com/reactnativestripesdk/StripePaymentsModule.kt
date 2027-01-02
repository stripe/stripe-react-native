package com.reactnativestripesdk

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.SavedStateHandle
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.checkout.CheckoutConfigurationMapper
import com.reactnativestripesdk.checkout.CheckoutOperationException
import com.reactnativestripesdk.checkout.CheckoutSessionSerializer
import com.reactnativestripesdk.checkout.NativeCheckoutControllerInstance
import com.reactnativestripesdk.checkout.checkoutIconContext
import com.reactnativestripesdk.checkout.rejectCheckout
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.customersheet.CustomerSheetRequests
import com.reactnativestripesdk.utils.ConfirmPaymentErrorType
import com.reactnativestripesdk.utils.CreateTokenErrorType
import com.reactnativestripesdk.utils.DefaultActivityLifecycleCallbacks
import com.reactnativestripesdk.utils.ErrorType
import com.reactnativestripesdk.utils.GooglePayErrorType
import com.reactnativestripesdk.utils.RetrievePaymentIntentErrorType
import com.reactnativestripesdk.utils.RetrieveSetupIntentErrorType
import com.reactnativestripesdk.utils.StripeUIManager
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.createMissingActivityError
import com.reactnativestripesdk.utils.createMissingInitError
import com.reactnativestripesdk.utils.createResult
import com.reactnativestripesdk.utils.getBooleanOr
import com.reactnativestripesdk.utils.getLongOrNull
import com.reactnativestripesdk.utils.getValOr
import com.reactnativestripesdk.utils.mapError
import com.reactnativestripesdk.utils.mapFromPaymentIntentResult
import com.reactnativestripesdk.utils.mapFromPaymentMethod
import com.reactnativestripesdk.utils.mapFromSetupIntentResult
import com.reactnativestripesdk.utils.mapFromToken
import com.reactnativestripesdk.utils.mapToAddress
import com.reactnativestripesdk.utils.mapToBankAccountType
import com.reactnativestripesdk.utils.mapToPaymentMethodType
import com.reactnativestripesdk.utils.mapToShippingDetails
import com.stripe.android.ApiResultCallback
import com.stripe.android.GooglePayConfig
import com.stripe.android.GooglePayJsonFactory
import com.stripe.android.Stripe
import com.stripe.android.checkout.CheckoutElementsController
import com.stripe.android.checkout.CheckoutSessionPreview
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.googlepaylauncher.GooglePayLauncher
import com.stripe.android.link.LinkControllerPreview
import com.stripe.android.model.BankAccountTokenParams
import com.stripe.android.model.CardParams
import com.stripe.android.model.ConfirmPaymentIntentParams
import com.stripe.android.model.ConfirmSetupIntentParams
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.SetupIntent
import com.stripe.android.model.Token
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import java.util.concurrent.CopyOnWriteArrayList

@ReactModule(name = StripePaymentsModule.NAME)
@OptIn(ReactNativeSdkInternal::class, CheckoutSessionPreview::class, LinkControllerPreview::class)
@Suppress("TooManyFunctions")
class StripePaymentsModule(
  reactContext: ReactApplicationContext,
) : com.reactnativestripe.payments.NativeStripePaymentsModuleSpec(reactContext) {

  private val application = reactContext.applicationContext as Application
  private var boundClientGeneration = -1
  private lateinit var stripe: Stripe
  private lateinit var publishableKey: String
  private var stripeAccountId: String? = null
  private var clientReady = false
  private var clientCopiedFromHolder = false
  private val clientLock = Any()
  private val stripeUIManagers = CopyOnWriteArrayList<StripeUIManager>()
  private var paymentLauncherManager: PaymentLauncherManager? = null
  internal var paymentSheetManager: PaymentSheetManager? = null
  private var customerSheetManager: CustomerSheetManager? = null
  private var linkControllerManager: LinkControllerManager? = null
  private var pendingLinkControllerManager: LinkControllerManager? = null
  private var createPlatformPayPaymentMethodPromise: Promise? = null
  private var platformPayLauncher: GooglePayRequestLauncher? = null
  private var googlePayLauncherManager: GooglePayLauncherManager? = null
  private var googlePayPaymentMethodLauncherManager: GooglePayPaymentMethodLauncherManager? = null
  val checkoutControllers = mutableMapOf<String, NativeCheckoutControllerInstance>()
  private val pendingCheckoutCreationScopes = mutableSetOf<CoroutineScope>()

  @Volatile private var checkoutControllersInvalidated = false

  var cardFieldView: CardFieldView? = null
  var cardFormView: CardFormView? = null
  var composeCompatView: StripeAbstractComposeView.CompatView? = null

  val customPaymentMethodResults = CallbackRegistry<ReadableMap>()
  val paymentSheetIntentCreationResults = CallbackRegistry<ReadableMap>()
  val paymentSheetConfirmationTokenCreationResults = CallbackRegistry<ReadableMap>()
  val embeddedIntentCreationResults = CallbackRegistry<ReadableMap>()
  val embeddedConfirmationTokenCreationResults = CallbackRegistry<ReadableMap>()
  val eventEmitter: EventEmitterCompat by lazy { EventEmitterCompat(reactApplicationContext) }

  override fun invalidate() {
    paymentSheetIntentCreationResults.failAll(PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE)
    paymentSheetConfirmationTokenCreationResults.failAll(PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE)
    embeddedIntentCreationResults.failAll(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
    embeddedConfirmationTokenCreationResults.failAll(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
    abandonPaymentLauncher(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    customPaymentMethodResults.failAll("Stripe SDK was invalidated.")
    checkoutControllersInvalidated = true
    stripeUIManagers.forEach { it.destroy() }
    stripeUIManagers.clear()
    super.invalidate()
    UiThreadUtil.runOnUiThread {
      val pendingScopes = pendingCheckoutCreationScopes.toList()
      pendingCheckoutCreationScopes.clear()
      pendingScopes.forEach { it.cancel() }
      val controllers = checkoutControllers.values.toList()
      checkoutControllers.clear()
      controllers.forEach { it.destroy() }
    }
    UiThreadUtil.runOnUiThread {
      linkControllerManager?.destroy()
      linkControllerManager = null
      pendingLinkControllerManager?.destroy()
      pendingLinkControllerManager = null
      clearCreatePlatformPayPaymentMethod()
    }
  }

  override fun addListener(eventType: String?) {
    // noop, iOS only
  }

  override fun removeListeners(count: Double) {
    // noop, iOS only
  }

  @ReactMethod
  override fun handleURLCallback(url: String, promise: Promise) {
    // Spec method; no URL handler is registered.
    promise.resolve(false)
  }

  // Root StripeSdkModule and Onramp read and write these so Address Sheet,
  // Onramp, and the remaining root payment calls share one recreation flag
  // and web-view guard.
  var isRecreatingReactActivity = false
  var isAuthWebViewActive = false

  fun resetActivityRecreationGuard() {
    isRecreatingReactActivity = false
    preventActivityRecreation()
  }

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

  private fun hasClient(): Boolean =
    synchronized(clientLock) {
      hasClientLocked()
    }

  private fun hasClientLocked(): Boolean =
    clientReady && ::stripe.isInitialized && ::publishableKey.isInitialized

  /**
   * Copies the process client installed by StripeCoreSdk onto this module.
   * A later [StripeClientHolder.install] publishes a new generation, and this
   * copies that client. After the holder is cleared, a client copied from it
   * is dropped. A client set by root initialise stays until a later install.
   */
  @Synchronized
  fun bindInstalledClient() {
    // A repeated bind for the same client still means initialization finished, so a
    // host recreation observed before this call must not dismiss the next Stripe UI.
    isRecreatingReactActivity = false
    val registeredCallbacks =
      synchronized(clientLock) {
        val snapshot = StripeClientHolder.snapshot()
        if (snapshot.cleared) {
          if (clientCopiedFromHolder) {
            clientReady = false
            clientCopiedFromHolder = false
          }
          return@synchronized false
        }
        val installed = StripeClientHolder.installed()
        val nextStripe = installed.stripe
        val nextKey = installed.publishableKey
        if (nextStripe != null && nextKey != null &&
          !(hasClientLocked() && snapshot.generation == boundClientGeneration)
        ) {
          stripe = nextStripe
          publishableKey = nextKey
          stripeAccountId = installed.stripeAccountId
          clientCopiedFromHolder = true
          clientReady = true
        }
        if (boundClientGeneration == snapshot.generation) {
          return@synchronized false
        }
        boundClientGeneration = snapshot.generation
        // Keep the generation check and registration together so two first binds
        // cannot both register the callback.
        preventActivityRecreation()
        true
      }
    if (registeredCallbacks) {
      setupComposeCompatView()
    }
  }

  fun setClientFromInitialise(
    nextStripe: Stripe,
    nextKey: String,
    nextAccountId: String?,
  ) {
    synchronized(clientLock) {
      stripe = nextStripe
      publishableKey = nextKey
      stripeAccountId = nextAccountId
      clientReady = true
      clientCopiedFromHolder = false
      boundClientGeneration = StripeClientHolder.snapshot().generation
    }
  }

  private fun bindClientOrResolveMissing(promise: Promise): Boolean {
    bindInstalledClient()
    if (!hasClient()) {
      promise.resolve(createMissingInitError())
      return false
    }
    return true
  }

  private data class ConfirmCall(
    val stripe: Stripe,
    val publishableKey: String,
    val stripeAccountId: String?,
  )

  /**
   * Parses a passed client into a `Stripe` for that key and account.
   * A passed client with no publishable key resolves Failed.
   */
  private fun passedClientCall(
    client: ReadableMap,
    promise: Promise,
  ): ConfirmCall? {
    val passed = CallStripeInstances.passedClientOrNull(client)
    if (passed == null) {
      promise.resolve(createError("Failed", "You must provide publishableKey"))
      return null
    }
    val callStripe =
      try {
        CallStripeInstances.stripe(reactApplicationContext, passed)
      } catch (e: IllegalArgumentException) {
        promise.resolve(createError("Failed", e))
        return null
      }
    return ConfirmCall(callStripe, passed.publishableKey, passed.stripeAccountId)
  }

  /**
   * Binds the installed client first so a later Stripe activity is not finished
   * after host recreation. A passed client then gets its own `Stripe`, even when
   * nothing is installed. A passed client with no publishable key resolves Failed.
   * No client uses the installed `Stripe` after the missing-init check.
   */
  private fun confirmCall(
    client: ReadableMap?,
    promise: Promise,
  ): ConfirmCall? {
    bindInstalledClient()
    if (client != null) {
      return passedClientCall(client, promise)
    }
    if (!hasClient()) {
      promise.resolve(createMissingInitError())
      return null
    }
    return ConfirmCall(stripe, publishableKey, stripeAccountId)
  }

  /**
   * A passed client gets its own `Stripe`, even when nothing is installed.
   * A passed client with no publishable key resolves Failed.
   * No client uses the installed `Stripe` after the missing-init check.
   */
  private fun stripeForCall(
    client: ReadableMap?,
    promise: Promise,
  ): Stripe? {
    if (client != null) {
      return passedClientCall(client, promise)?.stripe
    }
    if (!bindClientOrResolveMissing(promise)) {
      return null
    }
    return stripe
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

  fun destroyPaymentSheetManager() {
    unregisterStripeUIManager(paymentSheetManager)
    paymentSheetManager = null
  }

  @ReactMethod
  override fun initPaymentSheet(
    params: ReadableMap,
    promise: Promise,
  ) {
    bindInstalledClient()
    val manager = paymentSheetManager
    if (manager != null) {
      UiThreadUtil.runOnUiThread {
        val current = paymentSheetManager
        if (current == null) {
          promise.resolve(PaymentSheetManager.createMissingInitError())
        } else {
          current.configure(params, promise)
        }
      }
    } else if (params.getBooleanOr("update", false)) {
      promise.resolve(PaymentSheetManager.createLoadAgainError())
    } else {
      paymentSheetManager =
        PaymentSheetManager(reactApplicationContext, params, promise).also {
          registerStripeUIManager(it)
        }
    }
  }

  @ReactMethod
  override fun presentPaymentSheet(
    options: ReadableMap,
    promise: Promise,
  ) {
    bindInstalledClient()
    if (paymentSheetManager == null) {
      promise.resolve(PaymentSheetManager.createMissingInitError())
      return
    }

    val sheetId = if (options.hasKey("sheetId")) options.getString("sheetId") else null
    val timeout = options.getLongOrNull("timeout")
    if (timeout != null) {
      paymentSheetManager?.presentWithTimeout(
        timeout,
        promise,
        sheetId,
      )
    } else {
      paymentSheetManager?.present(promise, null, sheetId)
    }
  }

  @ReactMethod
  override fun confirmPaymentSheetPayment(
    sheetId: String?,
    promise: Promise,
  ) {
    bindInstalledClient()
    if (paymentSheetManager == null) {
      promise.resolve(PaymentSheetManager.createMissingInitError())
      return
    }

    paymentSheetManager?.confirmPayment(promise, sheetId)
  }

  @ReactMethod
  override fun resetPaymentSheetCustomer(promise: Promise) {
    PaymentSheet.resetCustomer(context = reactApplicationContext)
    promise.resolve(null)
  }

  @ReactMethod
  override fun configureOrderTracking(
    orderTypeIdentifier: String,
    orderIdentifier: String,
    webServiceUrl: String,
    authenticationToken: String,
    promise: Promise,
  ) {
    promise.resolve(null)
  }

  fun emitPaymentSheetConfirm(params: WritableMap) {
    val sheetId = paymentSheetManager?.loadedSheetId
    if (sheetId != null) {
      params.putString("sheetId", sheetId)
      emitOnConfirmHandlerCallback(params)
    } else {
      eventEmitter.emitOnConfirmHandlerCallback(params)
    }
  }

  fun emitPaymentSheetConfirmationToken(params: WritableMap) {
    val sheetId = paymentSheetManager?.loadedSheetId
    if (sheetId != null) {
      params.putString("sheetId", sheetId)
      emitOnConfirmationTokenHandlerCallback(params)
    } else {
      eventEmitter.emitOnConfirmationTokenHandlerCallback(params)
    }
  }

  fun emitTypedCheckoutControllerDidUpdate(value: ReadableMap) {
    emitCheckoutControllerDidUpdate(value)
  }

  fun emitTypedCheckoutServerUpdateRequested(value: ReadableMap) {
    emitCheckoutServerUpdateRequested(value)
  }

  fun emitTypedCheckoutExpressCheckoutDidComplete(value: ReadableMap) {
    emitCheckoutExpressCheckoutDidComplete(value)
  }

  fun emitTypedCustomerAdapterFetchPaymentMethods(value: ReadableMap) {
    emitOnCustomerAdapterFetchPaymentMethodsCallback(value)
  }

  fun emitTypedCustomerAdapterAttachPaymentMethod(value: ReadableMap) {
    emitOnCustomerAdapterAttachPaymentMethodCallback(value)
  }

  fun emitTypedCustomerAdapterDetachPaymentMethod(value: ReadableMap) {
    emitOnCustomerAdapterDetachPaymentMethodCallback(value)
  }

  fun emitTypedCustomerAdapterSetSelectedPaymentOption(value: ReadableMap) {
    emitOnCustomerAdapterSetSelectedPaymentOptionCallback(value)
  }

  fun emitTypedCustomerAdapterFetchSelectedPaymentOption(value: ReadableMap) {
    emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(value)
  }

  fun emitTypedCustomerAdapterSetupIntentClientSecretForCustomerAttach(value: ReadableMap) {
    emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(value)
  }

  fun emitTypedCustomerSessionProviderSetupIntentClientSecret(value: ReadableMap) {
    emitOnCustomerSessionProviderSetupIntentClientSecret(value)
  }

  fun emitTypedCustomerSessionProviderCustomerSessionClientSecret(value: ReadableMap) {
    emitOnCustomerSessionProviderCustomerSessionClientSecret(value)
  }

  fun emitPaymentSheetCustomPaymentMethod(params: WritableMap) {
    val sheetId = paymentSheetManager?.loadedSheetId
    if (sheetId != null) {
      params.putString("sheetId", sheetId)
      emitOnCustomPaymentMethodConfirmHandlerCallback(params)
    } else {
      eventEmitter.emitOnCustomPaymentMethodConfirmHandlerCallback(params)
    }
  }

  fun emitEmbeddedConfirm(params: WritableMap, sheetId: String) {
    params.putString("sheetId", sheetId)
    emitOnConfirmHandlerCallback(params)
  }

  fun emitEmbeddedConfirmationToken(params: WritableMap, sheetId: String) {
    params.putString("sheetId", sheetId)
    emitOnConfirmationTokenHandlerCallback(params)
  }

  fun emitEmbeddedCustomPaymentMethod(params: WritableMap, sheetId: String) {
    params.putString("sheetId", sheetId)
    emitOnCustomPaymentMethodConfirmHandlerCallback(params)
  }

  fun emitEmbeddedHeight(params: WritableMap) {
    emitOnEmbeddedPaymentElementDidUpdateHeight(params)
  }

  fun emitEmbeddedPaymentOption(params: WritableMap) {
    emitOnEmbeddedPaymentElementDidUpdatePaymentOption(params)
  }

  fun emitEmbeddedLoadingFailed(params: WritableMap) {
    emitOnEmbeddedPaymentElementLoadingFailed(params)
  }

  fun emitEmbeddedConfirmComplete(params: WritableMap) {
    emitOnEmbeddedPaymentElementConfirmComplete(params)
  }

  fun emitEmbeddedUpdateComplete(params: WritableMap) {
    emitOnEmbeddedPaymentElementUpdateComplete(params)
  }

  fun emitEmbeddedRowSelection(params: WritableMap) {
    emitOnEmbeddedPaymentElementRowSelectionImmediateAction(params)
  }

  @ReactMethod
  override fun intentCreationCallback(
    params: ReadableMap,
    promise: Promise,
  ) {
    val requestId = if (params.hasKey("requestId")) params.getString("requestId") else null
    if (!requestId.isNullOrEmpty()) {
      if (!paymentSheetIntentCreationResults.resolve(requestId, params)) {
        embeddedIntentCreationResults.resolve(requestId, params)
      }
    }
    promise.resolve(null)
  }

  @ReactMethod
  override fun confirmationTokenCreationCallback(
    params: ReadableMap,
    promise: Promise,
  ) {
    val requestId = if (params.hasKey("requestId")) params.getString("requestId") else null
    if (!requestId.isNullOrEmpty()) {
      if (!paymentSheetConfirmationTokenCreationResults.resolve(requestId, params)) {
        embeddedConfirmationTokenCreationResults.resolve(requestId, params)
      }
    }
    promise.resolve(null)
  }

  @ReactMethod
  override fun customPaymentMethodResultCallback(
    result: ReadableMap?,
    promise: Promise?,
  ) {
    val requestId = result?.getString("requestId")
    if (requestId.isNullOrEmpty() ||
      !customPaymentMethodResults.resolve(requestId, result ?: Arguments.createMap())
    ) {
      promise?.resolve(
        createError("Failed", "Internal error: no custom payment method callback"),
      )
      return
    }
    promise?.resolve(null)
  }

  @ReactMethod
  override fun initCustomerSheet(
    params: ReadableMap,
    customerAdapterOverrides: ReadableMap,
    client: ReadableMap?,
    usesTypedEvents: Boolean?,
    promise: Promise,
  ) {
    if (client != null) {
      errorIfCallClientCannotRun(client, "initCustomerSheet")?.let {
        promise.resolve(it)
        return
      }
    } else if (!bindClientOrResolveMissing(promise)) {
      return
    }

    lateinit var pending: CustomerSheetManager
    pending =
      CustomerSheetManager(
        reactApplicationContext,
        params,
        customerAdapterOverrides,
        object : Promise by promise {
          override fun resolve(value: Any?) {
            val failed = (value as? ReadableMap)?.hasKey("error") == true
            if (failed) {
              unregisterStripeUIManager(pending)
            } else {
              val previous = customerSheetManager
              customerSheetManager = pending
              unregisterStripeUIManager(previous)
            }
            promise.resolve(value)
          }
        },
        usesTypedEvents == true,
      )
    stripeUIManagers.add(pending)
    pending.create()
  }

  @ReactMethod
  override fun presentCustomerSheet(
    params: ReadableMap,
    promise: Promise,
  ) {
    bindInstalledClient()
    val timeout = params.getLongOrNull("timeout")
    UiThreadUtil.runOnUiThread {
      customerSheetManager?.present(promise, timeout) ?: run {
        promise.resolve(CustomerSheetManager.createMissingInitError())
      }
    }
  }

  @ReactMethod
  override fun retrieveCustomerSheetPaymentOptionSelection(promise: Promise) {
    customerSheetManager?.retrievePaymentOptionSelection(promise) ?: run {
      promise.resolve(CustomerSheetManager.createMissingInitError())
    }
  }

  @ReactMethod
  override fun customerSheetRequestCallback(
    response: ReadableMap,
    promise: Promise,
  ) {
    val requestId = runCatching { response.getString("requestId") }.getOrNull()
    if (requestId == null) {
      promise.resolve(createError(ErrorType.Failed.toString(), "Missing Customer Sheet request ID"))
      return
    }
    val snapshot = CustomerSheetRequests.copy(response)
    val completed = customerSheetManager?.customerSheetRequests?.resolve(requestId, snapshot) == true
    if (!completed) {
      promise.resolve(
        createError(ErrorType.Failed.toString(), "Unknown or completed Customer Sheet request ID"),
      )
      return
    }
    promise.resolve(Arguments.createMap())
  }

  @ReactMethod
  override fun clientSecretProviderCustomerSessionClientSecretCallback(
    customerSessionClientSecretJson: ReadableMap,
    promise: Promise,
  ) {
    val requestId = runCatching { customerSessionClientSecretJson.getString("requestId") }.getOrNull()
    if (requestId == null) {
      promise.resolve(createError(ErrorType.Failed.toString(), "Missing CustomerSession request ID"))
      return
    }

    val completed = customerSheetManager?.customerSessionProvider?.completeCustomerSessionRequest(
      requestId,
      customerSessionClientSecretJson,
    )
    if (completed != true) {
      promise.resolve(
        createError(ErrorType.Failed.toString(), "Unknown or completed CustomerSession request ID"),
      )
      return
    }
    promise.resolve(Arguments.createMap())
  }

  @ReactMethod
  override fun createPaymentMethod(
    data: ReadableMap,
    options: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    if (client == null) {
      bindInstalledClient()
    }
    val paymentMethodType =
      getValOr(data, "paymentMethodType")?.let { mapToPaymentMethodType(it) } ?: run {
        promise.resolve(
          createError(
            ConfirmPaymentErrorType.Failed.toString(),
            "You must provide paymentMethodType",
          ),
        )
        return
      }
    val paymentMethodData = data.getMap("paymentMethodData")
    val factory =
      PaymentMethodCreateParamsFactory(paymentMethodData, options, cardFieldView, cardFormView)
    try {
      val paymentMethodCreateParams = factory.createPaymentMethodParams(paymentMethodType)
      val callStripe = stripeForCall(client, promise) ?: return
      callStripe.createPaymentMethod(
        paymentMethodCreateParams,
        callback =
          object : ApiResultCallback<PaymentMethod> {
            override fun onError(e: Exception) {
              promise.resolve(createError("Failed", e))
            }

            override fun onSuccess(result: PaymentMethod) {
              val paymentMethodMap: WritableMap = mapFromPaymentMethod(result)
              promise.resolve(createResult("paymentMethod", paymentMethodMap))
            }
          },
      )
    } catch (error: PaymentMethodCreateParamsException) {
      promise.resolve(createError(ConfirmPaymentErrorType.Failed.toString(), error))
    }
  }

  @ReactMethod
  override fun createToken(
    params: ReadableMap,
    promise: Promise,
  ) {
    bindInstalledClient()
    val type = getValOr(params, "type", null)
    if (type == null) {
      promise.resolve(
        createError(
          CreateTokenErrorType.Failed.toString(),
          "type parameter is required",
        ),
      )
      return
    }

    when (type) {
      "BankAccount" -> {
        createTokenFromBankAccount(params, promise)
      }

      "Card" -> {
        createTokenFromCard(params, promise)
      }

      "Pii" -> {
        createTokenFromPii(params, promise)
      }

      else -> {
        promise.resolve(
          createError(
            CreateTokenErrorType.Failed.toString(),
            "$type type is not supported yet",
          ),
        )
      }
    }
  }

  private fun createTokenFromPii(
    params: ReadableMap,
    promise: Promise,
  ) {
    getValOr(params, "personalId", null)?.let {
      if (!hasClient()) {
        promise.resolve(createMissingInitError())
        return
      }
      CoroutineScope(Dispatchers.IO).launch {
        runCatching {
          val token = stripe.createPiiTokenSynchronous(it, null, stripeAccountId)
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
    if (!hasClient()) {
      promise.resolve(createMissingInitError())
      return
    }
    CoroutineScope(Dispatchers.IO).launch {
      runCatching {
        val token =
          stripe.createBankAccountTokenSynchronous(bankAccountParams, null, stripeAccountId)
        promise.resolve(createResult("token", mapFromToken(token)))
      }.onFailure {
        promise.resolve(createError(CreateTokenErrorType.Failed.toString(), it.message))
      }
    }
  }

  @Suppress("TooGenericExceptionCaught")
  private fun createTokenFromCard(
    params: ReadableMap,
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

    if (!hasClient()) {
      promise.resolve(createMissingInitError())
      return
    }
    CoroutineScope(Dispatchers.IO).launch {
      try {
        val token =
          stripe.createCardTokenSynchronous(
            cardParams = cardParams,
            stripeAccountId = stripeAccountId,
          )
        promise.resolve(createResult("token", mapFromToken(token)))
      } catch (e: Exception) {
        promise.resolve(createError(CreateTokenErrorType.Failed.toString(), e.message))
      }
    }
  }

  @ReactMethod
  override fun createTokenForCVCUpdate(
    cvc: String,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val callStripe = stripeForCall(client, promise) ?: return
    callStripe.createCvcUpdateToken(
      cvc,
      callback =
        object : ApiResultCallback<Token> {
          override fun onSuccess(result: Token) {
            val tokenId = result.id
            val res = Arguments.createMap()
            res.putString("tokenId", tokenId)
            promise.resolve(res)
          }

          override fun onError(e: Exception) {
            promise.resolve(createError("Failed", e))
          }
        },
    )
  }

  @ReactMethod
  override fun handleNextAction(
    paymentIntentClientSecret: String,
    returnUrl: String?,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val call = confirmCall(client, promise) ?: return
    // Root calls pass a null client and still dismiss a loaded Payment Sheet,
    // matching the previous root handleNextAction path.
    if (client == null) {
      destroyPaymentSheetManager()
    }
    if (!replacePaymentLauncher(promise)) {
      return
    }
    paymentLauncherManager =
      PaymentLauncherManager
        .forNextActionPayment(
          context = reactApplicationContext,
          call.stripe,
          call.publishableKey,
          call.stripeAccountId,
          paymentIntentClientSecret,
        ).also {
          registerStripeUIManager(it)
          it.present(promise)
        }
  }

  @ReactMethod
  override fun handleNextActionForSetup(
    setupIntentClientSecret: String,
    returnUrl: String?,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val call = confirmCall(client, promise) ?: return
    if (!replacePaymentLauncher(promise)) {
      return
    }
    paymentLauncherManager =
      PaymentLauncherManager
        .forNextActionSetup(
          context = reactApplicationContext,
          call.stripe,
          call.publishableKey,
          call.stripeAccountId,
          setupIntentClientSecret,
        ).also {
          registerStripeUIManager(it)
          it.present(promise)
        }
  }

  @ReactMethod
  override fun confirmPayment(
    paymentIntentClientSecret: String,
    params: ReadableMap?,
    options: ReadableMap?,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val call = confirmCall(client, promise) ?: return
    if (!replacePaymentLauncher(promise)) {
      return
    }
    val paymentMethodData = params?.getMap("paymentMethodData")
    val paymentMethodType =
      if (params != null) {
        mapToPaymentMethodType(params.getString("paymentMethodType")) ?: run {
          promise.resolve(
            createError(
              ConfirmPaymentErrorType.Failed.toString(),
              "You must provide paymentMethodType",
            ),
          )
          return
        }
      } else {
        null // Expect that payment method was attached on the server
      }

    val factory =
      PaymentMethodCreateParamsFactory(paymentMethodData, options, cardFieldView, cardFormView)

    try {
      var confirmParams =
        factory.createParams(
          paymentIntentClientSecret,
          paymentMethodType,
          isPaymentIntent = true,
        ) as ConfirmPaymentIntentParams
      options?.let { getValOr(it, "returnURL") }?.takeIf { it.isNotEmpty() }?.let {
        confirmParams = confirmParams.copy(returnUrl = it)
      }
      confirmParams.shipping =
        mapToShippingDetails(paymentMethodData?.getMap("shippingDetails"))
      paymentLauncherManager =
        PaymentLauncherManager
          .forPayment(
            context = reactApplicationContext,
            call.stripe,
            call.publishableKey,
            call.stripeAccountId,
            paymentIntentClientSecret,
            confirmParams,
          ).also {
            registerStripeUIManager(it)
            it.present(promise)
          }
    } catch (error: PaymentMethodCreateParamsException) {
      promise.resolve(createError(ConfirmPaymentErrorType.Failed.toString(), error))
    }
  }

  @ReactMethod
  @Suppress("TooGenericExceptionCaught")
  override fun retrievePaymentIntent(
    clientSecret: String,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val callStripe = stripeForCall(client, promise) ?: return
    CoroutineScope(Dispatchers.IO).launch {
      try {
        val paymentIntent = callStripe.retrievePaymentIntentSynchronous(clientSecret)
        promise.resolve(createResult("paymentIntent", mapFromPaymentIntentResult(paymentIntent)))
      } catch (e: Exception) {
        promise.resolve(createError(RetrievePaymentIntentErrorType.Unknown.toString(), e))
      }
    }
  }

  @ReactMethod
  @Suppress("TooGenericExceptionCaught")
  override fun retrieveSetupIntent(
    clientSecret: String,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val callStripe = stripeForCall(client, promise) ?: return
    CoroutineScope(Dispatchers.IO).launch {
      try {
        val setupIntent = callStripe.retrieveSetupIntentSynchronous(clientSecret)
        promise.resolve(createResult("setupIntent", mapFromSetupIntentResult(setupIntent)))
      } catch (e: Exception) {
        promise.resolve(createError(RetrieveSetupIntentErrorType.Unknown.toString(), e))
      }
    }
  }

  @ReactMethod
  override fun confirmSetupIntent(
    setupIntentClientSecret: String,
    params: ReadableMap,
    options: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val call = confirmCall(client, promise) ?: return
    if (!replacePaymentLauncher(promise)) {
      return
    }
    val paymentMethodType =
      getValOr(params, "paymentMethodType")?.let { mapToPaymentMethodType(it) } ?: run {
        promise.resolve(
          createError(
            ConfirmPaymentErrorType.Failed.toString(),
            "You must provide paymentMethodType",
          ),
        )
        return
      }

    val factory =
      PaymentMethodCreateParamsFactory(
        params.getMap("paymentMethodData"),
        options,
        cardFieldView,
        cardFormView,
      )

    try {
      var confirmParams =
        factory.createParams(
          setupIntentClientSecret,
          paymentMethodType,
          isPaymentIntent = false,
        ) as ConfirmSetupIntentParams
      options?.let { getValOr(it, "returnURL") }?.takeIf { it.isNotEmpty() }?.let {
        confirmParams = confirmParams.copy(returnUrl = it)
      }
      paymentLauncherManager =
        PaymentLauncherManager
          .forSetup(
            context = reactApplicationContext,
            call.stripe,
            call.publishableKey,
            call.stripeAccountId,
            setupIntentClientSecret,
            confirmParams,
          ).also {
            registerStripeUIManager(it)
            it.present(promise)
          }
    } catch (error: PaymentMethodCreateParamsException) {
      promise.resolve(createError(ConfirmPaymentErrorType.Failed.toString(), error))
    }
  }

  /**
   * React native apps do not properly handle activity re-creation so make
   * sure to dismiss any stripe ui when that happens to make sure apps stay
   * in a consistent state.
   *
   * Note that because of some restrictions on some system ui like google
   * pay this might not always work.
   */
  private fun preventActivityRecreation() {
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    application.registerActivityLifecycleCallbacks(activityLifecycleCallbacks)
  }

  fun setupComposeCompatView() {
    val install = {
      composeCompatView = composeCompatView ?: StripeAbstractComposeView.CompatView(
        context = reactApplicationContext
      ).also {
        reactApplicationContext.currentActivity?.findViewById<ViewGroup>(android.R.id.content)?.addView(
          it,
        )
      }
    }
    // View attach copies owners from this dummy view on the UI thread. UiThreadUtil
    // always posts, so install immediately when already on the UI thread.
    if (UiThreadUtil.isOnUiThread()) {
      install()
    } else {
      UiThreadUtil.runOnUiThread(install)
    }
  }

  @ReactMethod
  override fun clearCheckoutLocalCustomerData(promise: Promise) {
    CheckoutElementsController.clearLocalCustomerData(context = reactApplicationContext)
    promise.resolve(null)
  }

  @ReactMethod
  @Suppress("TooGenericExceptionCaught", "LongMethod")
  override fun createCheckout(
    params: ReadableMap,
    controllerId: String,
    client: ReadableMap?,
    usesTypedEvents: Boolean?,
    promise: Promise,
  ) {
    if (client != null) {
      errorIfCallClientCannotRun(client, "createCheckout")?.let {
        promise.resolve(it)
        return
      }
    }
    bindInstalledClient()
    UiThreadUtil.runOnUiThread {
      if (checkoutControllersInvalidated) {
        return@runOnUiThread promise.rejectCheckout("Failed", "Stripe SDK was invalidated.", reactApplicationContext)
      }
      val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
      pendingCheckoutCreationScopes.add(scope)
      scope.launch {
        var controller: CheckoutElementsController? = null
        var instance: NativeCheckoutControllerInstance? = null
        try {
          val mapped = CheckoutConfigurationMapper.map(
            params = params,
            context = reactApplicationContext,
            didSelectPaymentOption = { emitCheckoutPaymentOptionSelection(controllerId, usesTypedEvents == true) },
          )
          controller = CheckoutElementsController.Builder(
            reactApplicationContext.applicationContext as Application,
            SavedStateHandle(),
          ).resultCallback { result ->
            UiThreadUtil.runOnUiThread { instance?.onConfirmationResult(result) }
          }.rowSelectionBehavior(mapped.rowSelectionBehavior)
            // Native uses this name as its Payment Element callback identifier.
            .integrationName("stripe-react-native-$controllerId")
            .build()

          controller.configure(mapped.clientSecret, mapped.configuration).getOrThrow()
          val nativeSession = requireNotNull(controller.session.value) {
            "Checkout did not return a session after configuration."
          }
          val serializedSession =
            CheckoutSessionSerializer.serialize(nativeSession, reactApplicationContext.checkoutIconContext())
          val newInstance = NativeCheckoutControllerInstance(
            controller = controller,
            eventEmitter = eventEmitter,
            scope = scope,
            initialSession = serializedSession,
            context = reactApplicationContext,
            isPaymentElementConfigured = params.getMap("paymentElement") != null,
            isShippingAddressElementConfigured = params.getMap("shippingAddressElement") != null,
            isExpressCheckoutElementConfigured = params.getMap("expressCheckoutElement") != null,
            usesTypedEvents = usesTypedEvents == true,
          )
          check(!checkoutControllersInvalidated) { "Stripe SDK was invalidated." }
          scope.coroutineContext.ensureActive()
          instance = newInstance
          checkoutControllers[controllerId] = newInstance
          newInstance.start(controllerId)
          promise.resolve(
            Arguments.createMap().apply {
              putMap("session", serializedSession.copy())
              putBoolean(
                "isExpressCheckoutAvailable",
                params.getMap("expressCheckoutElement") != null &&
                  nativeSession.availableExpressCheckoutPaymentMethods.isNotEmpty(),
              )
              putBoolean(
                "isCurrencySelectorAvailable",
                params.hasKey("currencySelectorElement") && nativeSession.isCurrencySelectorAvailable,
              )
            },
          )
        } catch (error: Exception) {
          checkoutControllers.remove(controllerId)
          controller?.destroy()
          scope.cancel()
          promise.rejectCheckout(error, reactApplicationContext, code = "Failed")
        } finally {
          pendingCheckoutCreationScopes.remove(scope)
        }
      }
    }
  }

  private fun emitCheckoutPaymentOptionSelection(
    controllerId: String,
    usesTypedEvents: Boolean,
  ) {
    if (checkoutControllers[controllerId] != null) {
      val payload =
        Arguments.createMap().apply { putString("controllerId", controllerId) }
      if (usesTypedEvents) {
        emitCheckoutControllerDidSelectPaymentOption(payload)
      } else {
        eventEmitter.emitCheckoutControllerDidSelectPaymentOption(payload)
      }
    }
  }

  @ReactMethod
  @Suppress("TooGenericExceptionCaught")
  override fun destroyCheckout(
    controllerId: String,
    promise: Promise,
  ) {
    UiThreadUtil.runOnUiThread {
      val instance = checkoutControllers.remove(controllerId)
      if (instance == null) {
        promise.rejectCheckout("Failed", "Checkout controller `$controllerId` does not exist.", reactApplicationContext)
        return@runOnUiThread
      }

      try {
        instance.destroy()
      } catch (error: Exception) {
        promise.reject("Failed", error.message, error)
        return@runOnUiThread
      }
      promise.resolve(null)
    }
  }

  @ReactMethod
  override fun updateCheckoutEmail(
    controllerId: String,
    email: String?,
    promise: Promise,
  ) {
    performCheckoutMutation(controllerId, promise) { controller ->
      controller.updateEmail(email)
    }
  }

  @ReactMethod
  override fun updateCheckoutShippingAddress(
    controllerId: String,
    params: ReadableMap,
    promise: Promise,
  ) {
    performCheckoutMutation(controllerId, promise) { controller ->
      val name = params.getString("name")
      val address = params.getMap("address")?.let {
        CheckoutConfigurationMapper.mapAddress(it)
      }
      controller.updateShippingAddress(name, address)
    }
  }

  @ReactMethod
  override fun applyCheckoutPromotionCode(
    controllerId: String,
    promotionCode: String,
    promise: Promise,
  ) {
    performCheckoutMutation(controllerId, promise) { controller ->
      controller.applyPromotionCode(promotionCode)
    }
  }

  @ReactMethod
  override fun removeCheckoutPromotionCode(
    controllerId: String,
    promise: Promise,
  ) {
    performCheckoutMutation(controllerId, promise) { controller ->
      controller.removePromotionCode()
    }
  }

  @ReactMethod
  override fun clearCheckoutPaymentOption(
    controllerId: String,
    promise: Promise,
  ) {
    performCheckoutMutation(controllerId, promise) { controller ->
      controller.clearPaymentOption()
    }
  }

  @ReactMethod
  @Suppress("TooGenericExceptionCaught")
  override fun confirmCheckout(controllerId: String, promise: Promise) {
    bindInstalledClient()
    UiThreadUtil.runOnUiThread {
      val instance = checkoutControllers[controllerId]
      if (instance == null) {
        promise.rejectCheckout("Failed", "Checkout controller `$controllerId` does not exist.", reactApplicationContext)
        return@runOnUiThread
      }
      val activity = reactApplicationContext.currentActivity as? ComponentActivity
      if (activity == null || activity.isFinishing ||
        !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
      ) {
        promise.rejectCheckout("Failed", "Checkout requires a resumed activity to confirm.", reactApplicationContext)
        return@runOnUiThread
      }
      instance.launchMutation {
        try {
          promise.resolve(instance.confirm(activity))
        } catch (error: Exception) {
          promise.rejectCheckout(error, reactApplicationContext)
        }
      }
    }
  }

  @ReactMethod
  @Suppress("TooGenericExceptionCaught")
  override fun presentCheckoutPaymentElement(controllerId: String, promise: Promise) {
    bindInstalledClient()
    UiThreadUtil.runOnUiThread {
      val instance = checkoutControllers[controllerId]
      if (instance == null) {
        promise.rejectCheckout("Failed", "Checkout controller `$controllerId` does not exist.", reactApplicationContext)
        return@runOnUiThread
      }
      val activity = reactApplicationContext.currentActivity as? ComponentActivity
      if (activity == null || activity.isFinishing ||
        !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
      ) {
        promise.rejectCheckout(
          "Failed",
          "Checkout requires a resumed activity to present Payment Element.",
          reactApplicationContext,
        )
        return@runOnUiThread
      }
      try {
        instance.paymentElement(activity).present()
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("Failed", error.message, error)
      }
    }
  }

  @ReactMethod
  @Suppress("TooGenericExceptionCaught")
  override fun presentCheckoutShippingAddressElement(controllerId: String, promise: Promise) {
    bindInstalledClient()
    UiThreadUtil.runOnUiThread {
      val instance = checkoutControllers[controllerId]
      if (instance == null) {
        promise.rejectCheckout("Failed", "Checkout controller `$controllerId` does not exist.", reactApplicationContext)
        return@runOnUiThread
      }
      if (!instance.isShippingAddressElementConfigured) {
        promise.rejectCheckout(
          "Failed",
          "Shipping Address Element was not configured for this Checkout controller.",
          reactApplicationContext,
        )
        return@runOnUiThread
      }
      val activity = reactApplicationContext.currentActivity as? ComponentActivity
      if (activity == null || activity.isFinishing ||
        !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
      ) {
        promise.rejectCheckout(
          "Failed",
          "Checkout requires a resumed activity to present Shipping Address Element.",
          reactApplicationContext,
        )
        return@runOnUiThread
      }
      try {
        // Native Checkout saves the address and publishes the updated session.
        instance.shippingAddressElement(activity).present()
        promise.resolve(null)
      } catch (error: Exception) {
        promise.reject("Failed", error.message, error)
      }
    }
  }

  @ReactMethod
  override fun runCheckoutServerUpdate(controllerId: String, operationId: String, promise: Promise) {
    performCheckoutMutation(controllerId, promise) { controller ->
      val instance = checkoutControllers.getValue(controllerId)
      controller.runServerUpdate {
        instance.requestServerUpdate(operationId) {
          instance.emitServerUpdateRequested(controllerId, operationId)
        }
      }
    }
  }

  @ReactMethod
  override fun completeCheckoutServerUpdate(
    controllerId: String,
    operationId: String,
    error: String?,
    promise: Promise,
  ) {
    UiThreadUtil.runOnUiThread {
      val instance = checkoutControllers[controllerId]
      instance?.completeServerUpdate(operationId, error)
      promise.resolve(null)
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
  // update, and confirm commands are handled by EmbeddedPaymentElementViewManager
  // so they can target the mounted Compose view instance. iOS stores its
  // EmbeddedPaymentElement on StripeSdkImpl instead, so the shared TurboModule
  // spec includes these module methods for the iOS implementation. JS calls
  // clearEmbeddedPaymentOption on this module; on Android it neither clears nor
  // settles the promise.

  @ReactMethod
  override fun createEmbeddedPaymentElement(
    intentConfig: ReadableMap,
    configuration: ReadableMap,
    promise: Promise,
  ) {
    bindInstalledClient()
    promise.resolve(null)
  }

  @ReactMethod
  override fun confirmEmbeddedPaymentElement(
    viewTag: Double,
    confirmSurfaceId: String?,
    promise: Promise,
  ) {
    bindInstalledClient()
    // No-op on Android. JS dispatches confirm through the view command instead.
  }

  @ReactMethod
  override fun updateEmbeddedPaymentElement(
    intentConfig: ReadableMap,
    promise: Promise,
  ) {
    promise.resolve(
      createError(
        ErrorType.Failed.toString(),
        "not supported on Android; use the hook's update",
      ),
    )
  }

  @ReactMethod
  override fun clearEmbeddedPaymentOption(
    viewTag: Double,
    confirmSurfaceId: String?,
    promise: Promise,
  ) {
    // JS calls this on Android. It neither clears nor settles the promise.
  }

  @ReactMethod
  override fun isPlatformPaySupported(
    params: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val googlePayParams = params?.getMap("googlePay")
    unregisterStripeUIManager(googlePayPaymentMethodLauncherManager)
    googlePayPaymentMethodLauncherManager =
      GooglePayPaymentMethodLauncherManager(
        reactApplicationContext,
        googlePayParams?.getBooleanOr("testEnv", false) ?: false,
        googlePayParams?.getBooleanOr("existingPaymentMethodRequired", false) ?: false,
      ).also {
        registerStripeUIManager(it)
        it.present(promise)
      }
  }

  @ReactMethod
  override fun confirmPlatformPay(
    clientSecret: String,
    params: ReadableMap,
    isPaymentIntent: Boolean,
    promise: Promise,
  ) {
    if (!bindClientOrResolveMissing(promise)) {
      return
    }

    val googlePayParams: ReadableMap =
      params.getMap("googlePay") ?: run {
        promise.resolve(
          createError(
            GooglePayErrorType.Failed.toString(),
            "You must provide the `googlePay` parameter.",
          ),
        )
        return
      }

    unregisterStripeUIManager(googlePayLauncherManager)
    googlePayLauncherManager =
      GooglePayLauncherManager(
        reactApplicationContext,
        clientSecret,
        if (isPaymentIntent) GooglePayLauncherManager.Mode.ForPayment else GooglePayLauncherManager.Mode.ForSetup,
        googlePayParams,
      ) { launcherResult, errorMap ->
        if (errorMap != null) {
          promise.resolve(errorMap)
        } else if (launcherResult != null) {
          when (launcherResult) {
            GooglePayLauncher.Result.Completed -> {
              if (isPaymentIntent) {
                stripe.retrievePaymentIntent(
                  clientSecret,
                  stripeAccountId,
                  expand = listOf("payment_method"),
                  object : ApiResultCallback<PaymentIntent> {
                    override fun onError(e: Exception) {
                      promise.resolve(createResult("paymentIntent", Arguments.createMap()))
                    }

                    override fun onSuccess(result: PaymentIntent) {
                      promise.resolve(
                        createResult(
                          "paymentIntent",
                          mapFromPaymentIntentResult(result),
                        ),
                      )
                    }
                  },
                )
              } else {
                stripe.retrieveSetupIntent(
                  clientSecret,
                  stripeAccountId,
                  expand = listOf("payment_method"),
                  object : ApiResultCallback<SetupIntent> {
                    override fun onError(e: Exception) {
                      promise.resolve(createResult("setupIntent", Arguments.createMap()))
                    }

                    override fun onSuccess(result: SetupIntent) {
                      promise.resolve(createResult("setupIntent", mapFromSetupIntentResult(result)))
                    }
                  },
                )
              }
            }

            GooglePayLauncher.Result.Canceled -> {
              promise.resolve(
                createError(
                  GooglePayErrorType.Canceled.toString(),
                  "Google Pay has been canceled",
                ),
              )
            }

            is GooglePayLauncher.Result.Failed -> {
              promise.resolve(
                createError(
                  GooglePayErrorType.Failed.toString(),
                  launcherResult.error,
                ),
              )
            }
          }
        }
      }.also {
        registerStripeUIManager(it)
        it.present()
      }
  }

  @ReactMethod
  @Suppress("TooGenericExceptionCaught") // Convert SDK and Activity launch failures to bridge errors.
  override fun createPlatformPayPaymentMethod(
    params: ReadableMap,
    usesDeprecatedTokenFlow: Boolean,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val googlePayParams: ReadableMap =
      params.getMap("googlePay") ?: run {
        promise.resolve(
          createError(
            GooglePayErrorType.Failed.toString(),
            "You must provide the `googlePay` parameter.",
          ),
        )
        return
      }
    val call = confirmCall(client, promise) ?: return
    UiThreadUtil.runOnUiThread {
      if (createPlatformPayPaymentMethodPromise != null) {
        promise.resolve(createError("Failed", "A Google Pay request is already in progress."))
        return@runOnUiThread
      }
      val activity = getCurrentActivityOrResolveWithError(promise) ?: return@runOnUiThread
      createPlatformPayPaymentMethodPromise = promise
      try {
        platformPayLauncher = GooglePayRequestLauncher(reactApplicationContext) { result ->
          clearCreatePlatformPayPaymentMethod()
          GooglePayRequestHelper.handleGooglePaymentMethodResult(
            result, call.stripe, usesDeprecatedTokenFlow, promise,
          )
        }
        val request = GooglePayRequestHelper.createPaymentRequest(
          activity,
          googlePayJsonFactory(client, call),
          googlePayParams,
        )
        platformPayLauncher?.launch(activity, request)
      } catch (error: Exception) {
        clearCreatePlatformPayPaymentMethod()
        promise.resolve(createError("Failed", error))
      }
    }
  }

  private fun googlePayJsonFactory(
    client: ReadableMap?,
    call: ConfirmCall,
  ): GooglePayJsonFactory {
    if (client == null) {
      return GooglePayJsonFactory(reactApplicationContext)
    }
    val config =
      if (call.stripeAccountId.isNullOrEmpty()) {
        GooglePayConfig(call.publishableKey)
      } else {
        GooglePayConfig(call.publishableKey, call.stripeAccountId)
      }
    return GooglePayJsonFactory(config)
  }

  private fun clearCreatePlatformPayPaymentMethod() {
    platformPayLauncher?.destroy()
    platformPayLauncher = null
    createPlatformPayPaymentMethodPromise = null
  }

  override fun presentPlatformPay(
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    promise.resolve(createError("Failed", "presentPlatformPay is only available on iOS."))
  }

  override fun platformPayIntentCreationCallback(
    params: ReadableMap,
    promise: Promise,
  ) {
    promise.resolve(null)
  }

  override fun platformPaySheetUpdateCallback(
    params: ReadableMap,
    promise: Promise,
  ) {
    promise.resolve(null)
  }

  override fun openApplePaySetup(promise: Promise) {
    // noop, iOS only.
    promise.resolve(null)
  }

  override fun dismissPlatformPay(promise: Promise?) {
    // noop, iOS only.
    promise?.resolve(false)
  }

  override fun updatePlatformPaySheet(
    @Suppress("UNUSED_PARAMETER") summaryItems: ReadableArray?,
    @Suppress("UNUSED_PARAMETER") shippingMethods: ReadableArray?,
    @Suppress("UNUSED_PARAMETER") errors: ReadableArray?,
    promise: Promise?,
  ) {
    // noop, iOS only.
    promise?.resolve(Arguments.createMap())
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

  // LinkController - Private Preview

  @ReactMethod
  override fun initLinkController(
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    val call = confirmCall(client, promise) ?: return
    UiThreadUtil.runOnUiThread {
      if (params.getString("merchantDisplayName") == null) {
        promise.resolve(createError(ErrorType.Failed.toString(), "merchantDisplayName is required."))
        return@runOnUiThread
      }
      // Configure into a pending manager. The previous manager stays current until
      // this init succeeds, and a newer init destroys this one before it can publish.
      val pending = LinkControllerManager(
        context = reactApplicationContext,
        publishableKey = call.publishableKey,
        stripeAccountId = call.stripeAccountId,
      )
      val previousPending = pendingLinkControllerManager
      pendingLinkControllerManager = pending
      previousPending?.destroy()
      pending.configure(params) { value ->
        finishLinkControllerInit(pending, value, promise)
      }
    }
  }

  private fun finishLinkControllerInit(
    pending: LinkControllerManager,
    value: Any?,
    promise: Promise,
  ) {
    if (pendingLinkControllerManager === pending) {
      if (linkControllerConfigured(value)) {
        val previous = linkControllerManager
        if (previous !== pending) {
          previous?.destroy()
        }
        linkControllerManager = pending
        if (pendingLinkControllerManager === pending) {
          pendingLinkControllerManager = null
        }
      } else {
        pendingLinkControllerManager = null
        pending.destroy()
      }
    }
    promise.resolve(value)
  }

  private fun linkControllerConfigured(value: Any?): Boolean {
    val map = value as? ReadableMap ?: return false
    return !map.hasKey("error")
  }

  @ReactMethod
  override fun presentLinkController(promise: Promise) {
    bindInstalledClient()
    val manager = linkControllerManager
    if (manager == null) {
      promise.resolve(createError(ErrorType.Failed.toString(), LINK_CONTROLLER_NOT_INITIALIZED_ERROR))
      return
    }
    UiThreadUtil.runOnUiThread {
      manager.present(promise)
    }
  }

  @ReactMethod
  override fun confirmLinkControllerSetupIntent(
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    if (client != null) {
      errorIfCallClientCannotRun(client, "confirmLinkControllerSetupIntent")?.let {
        promise.resolve(it)
        return
      }
    }
    bindInstalledClient()
    val manager = linkControllerManager
    if (manager == null) {
      promise.resolve(createError(ErrorType.Failed.toString(), LINK_CONTROLLER_NOT_INITIALIZED_ERROR))
      return
    }
    val clientSecret = params.getString("clientSecret")
    if (clientSecret == null) {
      promise.resolve(createError(ErrorType.Failed.toString(), "clientSecret is required."))
      return
    }
    UiThreadUtil.runOnUiThread {
      manager.confirmSetupIntent(clientSecret, promise)
    }
  }

  @ReactMethod
  override fun destroyLinkController(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      // Release only the published controller. A newer load may still be
      // pending, and invalidate is what clears that load.
      linkControllerManager?.destroy()
      linkControllerManager = null
      promise.resolve(null)
    }
  }

  /**
   * A call that can only use the installed client. Nothing installed reports
   * missing-init. A passed client that differs from the installed one reports
   * client_mismatch. The message names [callName].
   */
  internal fun errorIfCallClientCannotRun(
    client: ReadableMap,
    callName: String,
  ): WritableMap? {
    bindInstalledClient()
    if (!hasClient()) {
      return createMissingInitError()
    }
    val passedKey = client.getString("publishableKey")
    if (passedKey.isNullOrEmpty()) {
      return createError(ErrorType.Failed.toString(), "You must provide publishableKey")
    }
    val passedAccount =
      if (client.hasKey("stripeAccountId")) {
        client.getString("stripeAccountId")?.ifEmpty { null }
      } else {
        null
      }
    if (passedKey != publishableKey || passedAccount != stripeAccountId) {
      return mapError(
        ErrorType.Failed.toString(),
        "$callName on Android can only use the installed Stripe client. " +
          "This call's client is $passedKey (stripeAccountId: $passedAccount). " +
          "The installed client is $publishableKey (stripeAccountId: $stripeAccountId). " +
          "Use the root StripeClientProvider client for this call.",
        null,
        null,
        null,
        "client_mismatch",
      )
    }
    return null
  }

  companion object {
    const val NAME = com.reactnativestripe.payments.NativeStripePaymentsModuleSpec.NAME
  }
}
