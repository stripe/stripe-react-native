package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.DrawableCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.ViewModelProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.addresssheet.AddressSheetView
import com.reactnativestripesdk.utils.DefaultActivityLifecycleCallbacks
import com.reactnativestripesdk.utils.ErrorType
import com.reactnativestripesdk.utils.KeepJsAwakeTask
import com.reactnativestripesdk.utils.PaymentSheetAppearanceException
import com.reactnativestripesdk.utils.PaymentSheetErrorType
import com.reactnativestripesdk.utils.PaymentSheetException
import com.reactnativestripesdk.utils.PromiseViewModel
import com.reactnativestripesdk.utils.StripeUIManager
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.createResult
import com.reactnativestripesdk.utils.getBooleanOr
import com.reactnativestripesdk.utils.getIntegerList
import com.reactnativestripesdk.utils.getStringList
import com.reactnativestripesdk.utils.mapFromCustomPaymentMethod
import com.reactnativestripesdk.utils.mapToPreferredNetworks
import com.reactnativestripesdk.utils.parseCustomPaymentMethods
import com.stripe.android.ExperimentalAllowsRemovalOfLastSavedPaymentMethodApi
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentelement.ConfirmCustomPaymentMethodCallback
import com.stripe.android.paymentelement.CustomPaymentMethodResultHandler
import com.stripe.android.paymentsheet.CardFundingFilteringPrivatePreview
import com.stripe.android.paymentsheet.PaymentOptionResultCallback
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.PaymentSheetResult
import com.stripe.android.paymentsheet.PaymentSheetResultCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import java.lang.ref.WeakReference
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume

@OptIn(
  ReactNativeSdkInternal::class,
  ExperimentalAllowsRemovalOfLastSavedPaymentMethodApi::class,
  CardFundingFilteringPrivatePreview::class,
)
@Suppress("LargeClass")
class PaymentSheetManager(
  context: ReactApplicationContext,
  private val arguments: ReadableMap,
  private val initPromise: Promise,
) : StripeUIManager(context),
  ConfirmCustomPaymentMethodCallback {
  private var hostActivityRef: WeakReference<FragmentActivity>? = null
  private var paymentSheet: PaymentSheet? = null
  private var flowController: PaymentSheet.FlowController? = null
  private var paymentIntentClientSecret: String? = null
  private var setupIntentClientSecret: String? = null
  private var intentConfiguration: PaymentSheet.IntentConfiguration? = null
  private lateinit var paymentSheetConfiguration: PaymentSheet.Configuration
  private var confirmPromise: Promise? = null
  private var confirmHostRef: WeakReference<FragmentActivity>? = null
  private var paymentSheetTimedOut = false
  private var keepJsAwake: KeepJsAwakeTask? = null
  private var lastConfigureWasCustomFlow: Boolean? = null
  private var paymentSheetCallbackKind: CallbackKind? = null
  private var flowControllerCallbackKind: CallbackKind? = null

  // Loads that are still waiting, newest last. They all get the newest load's answer.
  private val waitingFlowControllerLoads = mutableListOf<Promise>()
  private var presentSettled = false
  private var presentViewModel: PromiseViewModel? = null

  private enum class CallbackKind { None, IntentCreation, ConfirmationToken }

  @SuppressLint("RestrictedApi")
  override fun onCreate() {
    configure(arguments, initPromise)
  }

  override fun onDestroy() {
    failPaymentSheetConfirmWaiters(context, UNKNOWN_PAYMENT_OUTCOME_MESSAGE)
    settleConfirm(createError(PaymentSheetErrorType.Failed.toString(), UNKNOWN_PAYMENT_OUTCOME_MESSAGE))
    settlePresent(createError(PaymentSheetErrorType.Failed.toString(), UNKNOWN_PAYMENT_OUTCOME_MESSAGE))
    takeWaitingFlowControllerLoads().forEach { it.resolve(createMissingInitError()) }
    super.onDestroy()
    flowController = null
    paymentSheet = null
  }

  fun configure(
    args: ReadableMap,
    promise: Promise,
  ) {
    val merchantDisplayName = args.getString("merchantDisplayName").orEmpty()
    if (merchantDisplayName.isEmpty()) {
      promise.resolve(
        createError(ErrorType.Failed.toString(), "merchantDisplayName cannot be empty or null."),
      )
      return
    }

    val nextPaymentIntentClientSecret = args.getString("paymentIntentClientSecret").orEmpty()
    val nextSetupIntentClientSecret = args.getString("setupIntentClientSecret").orEmpty()
    val nextIntentConfiguration =
      resolvePaymentSheetValue(promise) {
        buildIntentConfiguration(args.getMap("intentConfiguration"))
      }.getOrElse { return }

    val nextPaymentSheetConfiguration =
      try {
        buildPaymentSheetConfiguration(args, context)
      } catch (error: PaymentSheetAppearanceException) {
        promise.resolve(createError(ErrorType.Failed.toString(), error))
        return
      } catch (error: PaymentSheetException) {
        promise.resolve(createError(ErrorType.Failed.toString(), error))
        return
      }
    if (
      nextPaymentIntentClientSecret.isEmpty() &&
      nextSetupIntentClientSecret.isEmpty() &&
      nextIntentConfiguration == null
    ) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration` is required",
        ),
      )
      return
    }
    val activity = getCurrentActivityOrResolveWithError(promise) ?: return
    configureMode(
      args = args,
      promise = promise,
      activity = activity,
      nextPaymentIntentClientSecret = nextPaymentIntentClientSecret,
      nextSetupIntentClientSecret = nextSetupIntentClientSecret,
      nextIntentConfiguration = nextIntentConfiguration,
      nextPaymentSheetConfiguration = nextPaymentSheetConfiguration,
    )
  }

  private inline fun <T> resolvePaymentSheetValue(
    promise: Promise,
    builder: () -> T,
  ): Result<T> =
    try {
      Result.success(builder())
    } catch (error: PaymentSheetException) {
      promise.resolve(createError(ErrorType.Failed.toString(), error))
      Result.failure(error)
    }

  private fun configureMode(
    args: ReadableMap,
    promise: Promise,
    activity: FragmentActivity,
    nextPaymentIntentClientSecret: String,
    nextSetupIntentClientSecret: String,
    nextIntentConfiguration: PaymentSheet.IntentConfiguration?,
    nextPaymentSheetConfiguration: PaymentSheet.Configuration,
  ) {
    val callbackKind =
      when {
        nextIntentConfiguration == null -> CallbackKind.None
        args.getMap("intentConfiguration")?.hasKey("confirmationTokenConfirmHandler") == true ->
          CallbackKind.ConfirmationToken
        else -> CallbackKind.IntentCreation
      }
    settleConfirmIfHostIsGone()
    if (hostActivityRef?.get() !== activity) {
      paymentSheet = null
      flowController = null
      hostActivityRef = WeakReference(activity)
    }

    // Native intent-creation callbacks are registered by the builder, not by configure/present.
    if (args.getBooleanOr("customFlow", false)) {
      val controller =
        if (flowController == null || flowControllerCallbackKind != callbackKind) {
          initFlowController(callbackKind, activity).also {
            flowController = it
            flowControllerCallbackKind = callbackKind
          }
        } else {
          flowController
        }
      configureFlowController(
        promise = promise,
        controller = controller,
        callbackKind = callbackKind,
        nextPaymentIntentClientSecret = nextPaymentIntentClientSecret,
        nextSetupIntentClientSecret = nextSetupIntentClientSecret,
        nextIntentConfiguration = nextIntentConfiguration,
        nextPaymentSheetConfiguration = nextPaymentSheetConfiguration,
      )
      return
    }

    if (paymentSheet == null || paymentSheetCallbackKind != callbackKind) {
      // An open sheet still needs its launcher: unregistering it would lose the result.
      if (presentViewModel == null) {
        signal.unregister()
      }
      initPaymentSheet(callbackKind, activity)
    }
    commitConfigure(
      customFlow = false,
      paymentIntentClientSecret = nextPaymentIntentClientSecret,
      setupIntentClientSecret = nextSetupIntentClientSecret,
      intentConfiguration = nextIntentConfiguration,
      paymentSheetConfiguration = nextPaymentSheetConfiguration,
      paymentSheetCandidate = paymentSheet,
      flowControllerCandidate = null,
      callbackKind = callbackKind,
    )
    (takeWaitingFlowControllerLoads() + promise).forEach { it.resolve(Arguments.createMap()) }
  }

  private fun initPaymentSheet(
    callbackKind: CallbackKind,
    activity: FragmentActivity,
  ) {
    val promiseViewModel =
      ViewModelProvider.create(
        owner = activity,
        factory = PromiseViewModel.Factory,
      )[PromiseViewModel::class]
    val builder = PaymentSheet.Builder(buildPaymentSheetResultCallback(promiseViewModel))
    when (callbackKind) {
      CallbackKind.ConfirmationToken ->
        builder.createIntentCallback(paymentSheetConfirmationTokenCreationCallback(context))
      CallbackKind.IntentCreation -> builder.createIntentCallback(paymentSheetIntentCreationCallback(context))
      CallbackKind.None -> Unit
    }
    @SuppressLint("RestrictedApi")
    paymentSheet = builder.confirmCustomPaymentMethodCallback(this).build(activity, signal)
    paymentSheetCallbackKind = callbackKind
  }

  private fun initFlowController(
    callbackKind: CallbackKind,
    activity: FragmentActivity,
  ): PaymentSheet.FlowController? {
    val promiseViewModel =
      ViewModelProvider.create(
        owner = activity,
        factory = PromiseViewModel.Factory,
      )[PromiseViewModel::class]
    val builder =
      PaymentSheet.FlowController.Builder(
        resultCallback = buildPaymentSheetResultCallback(promiseViewModel),
        paymentOptionResultCallback = buildPaymentOptionCallback(promiseViewModel),
      )
    when (callbackKind) {
      CallbackKind.ConfirmationToken ->
        builder.createIntentCallback(paymentSheetConfirmationTokenCreationCallback(context))
      CallbackKind.IntentCreation -> builder.createIntentCallback(paymentSheetIntentCreationCallback(context))
      CallbackKind.None -> Unit
    }
    return builder.confirmCustomPaymentMethodCallback(this).build(activity)
  }

  private fun buildPaymentSheetResultCallback(viewModel: PromiseViewModel): PaymentSheetResultCallback =
    PaymentSheetResultCallback { paymentResult ->
      if (paymentSheetTimedOut) {
        paymentSheetTimedOut = false
        resolvePaymentResult(
          viewModel,
          createError(PaymentSheetErrorType.Timeout.toString(), "The payment has timed out"),
        )
      } else {
        when (paymentResult) {
          is PaymentSheetResult.Canceled -> {
            resolvePaymentResult(
              viewModel,
              createError(
                PaymentSheetErrorType.Canceled.toString(),
                "The payment flow has been canceled",
              ),
            )
          }

          is PaymentSheetResult.Failed -> {
            resolvePaymentResult(
              viewModel,
              createError(PaymentSheetErrorType.Failed.toString(), paymentResult.error),
            )
          }

          is PaymentSheetResult.Completed -> {
            resolvePaymentResult(viewModel, Arguments.createMap())
          }
        }
      }
    }

  private fun buildPaymentOptionCallback(viewModel: PromiseViewModel): PaymentOptionResultCallback {
    return PaymentOptionResultCallback { paymentOptionResult ->
      paymentOptionResult.paymentOption?.let { paymentOption ->
        paymentSheetTimedOut = false
        // Convert drawable to bitmap asynchronously to avoid shared state issues
        CoroutineScope(Dispatchers.Default).launch {
          val imageString =
            try {
              convertDrawableToBase64(paymentOption.icon())
            } catch (e: Exception) {
              val result =
                createError(
                  PaymentSheetErrorType.Failed.toString(),
                  "Failed to process payment option image: ${e.message}",
                )
              resolvePromise(viewModel, result)
              return@launch
            }

          val option: WritableMap = Arguments.createMap()
          option.putString("label", paymentOption.label)
          option.putString("image", imageString)
          val additionalFields: Map<String, Any> = mapOf("didCancel" to paymentOptionResult.didCancel)
          val result = createResult("paymentOption", option, additionalFields)
          resolvePromise(viewModel, result)
        }
      } ?: run {
        val result =
          if (paymentSheetTimedOut) {
            paymentSheetTimedOut = false
            createError(PaymentSheetErrorType.Timeout.toString(), "The payment has timed out")
          } else {
            createError(
              PaymentSheetErrorType.Canceled.toString(),
              "The payment option selection flow has been canceled",
            )
          }
        resolvePromise(viewModel, result)
      }
    }
  }

  override fun present(
    promise: Promise?,
    timeout: Long?,
  ) {
    UiThreadUtil.runOnUiThread {
      val activity = getCurrentActivityOrResolveWithError(promise) ?: return@runOnUiThread
      LiveSheet.takeSheetOrWait(this, activity, context) { taken ->
        if (!taken) {
          promise?.resolve(LiveSheet.error())
          return@takeSheetOrWait
        }
        presentAfterTake(activity, promise, timeout)
      }
    }
  }

  private fun presentAfterTake(
    activity: FragmentActivity,
    promise: Promise?,
    timeout: Long?,
  ) {
    val promiseViewModel =
      ViewModelProvider.create(
        owner = activity,
        factory = PromiseViewModel.Factory,
      )[PromiseViewModel::class]
    promiseViewModel.setPromise(promise)
    presentViewModel = promiseViewModel
    presentSettled = false
    this.promise = promise
    this.timeout = timeout
    onPresent()
  }

  override fun onPresent() {
    keepJsAwake = KeepJsAwakeTask(context).apply { start() }
    // A load from a new host drops the old sheet, so the last load that succeeded may have no sheet any more.
    if (lastConfigureWasCustomFlow == false && paymentSheet != null) {
      if (!paymentIntentClientSecret.isNullOrEmpty()) {
        paymentSheet?.presentWithPaymentIntent(
          paymentIntentClientSecret!!,
          paymentSheetConfiguration,
        )
      } else if (!setupIntentClientSecret.isNullOrEmpty()) {
        paymentSheet?.presentWithSetupIntent(setupIntentClientSecret!!, paymentSheetConfiguration)
      } else if (intentConfiguration != null) {
        paymentSheet?.presentWithIntentConfiguration(
          intentConfiguration = intentConfiguration!!,
          configuration = paymentSheetConfiguration,
        )
      } else {
        settlePresent(createMissingInitError())
      }
    } else if (lastConfigureWasCustomFlow == true && flowController != null) {
      flowController?.presentPaymentOptions()
    } else {
      settlePresent(createMissingInitError())
    }
  }

  fun presentWithTimeout(
    timeout: Long,
    promise: Promise,
  ) {
    UiThreadUtil.runOnUiThread {
      val activity = getCurrentActivityOrResolveWithError(promise) ?: return@runOnUiThread
      LiveSheet.takeSheetOrWait(this, activity, context) { taken ->
        if (!taken) {
          promise.resolve(LiveSheet.error())
          return@takeSheetOrWait
        }
        presentWithTimeoutAfterTake(timeout, promise)
      }
    }
  }

  private fun presentWithTimeoutAfterTake(
    timeout: Long,
    promise: Promise,
  ) {
    var paymentSheetActivity: Activity? = null

    val activityLifecycleCallbacks =
      object : DefaultActivityLifecycleCallbacks() {
        override fun onActivityCreated(
          activity: Activity,
          savedInstanceState: Bundle?,
        ) {
          if (activity.javaClass.name == PAYMENT_SHEET_ACTIVITY ||
            activity.javaClass.name == PAYMENT_OPTIONS_ACTIVITY
          ) {
            paymentSheetActivity = activity
          }
        }

        override fun onActivityDestroyed(activity: Activity) {
          if (activity.javaClass.name == PAYMENT_SHEET_ACTIVITY ||
            activity.javaClass.name == PAYMENT_OPTIONS_ACTIVITY
          ) {
            paymentSheetActivity = null
            context.currentActivity?.application?.unregisterActivityLifecycleCallbacks(this)
          }
        }
      }

    Handler(Looper.getMainLooper())
      .postDelayed(
        {
          paymentSheetActivity?.let {
            it.finish()
            paymentSheetTimedOut = true
          }
        },
        timeout,
      )

    context.currentActivity
      ?.application
      ?.registerActivityLifecycleCallbacks(activityLifecycleCallbacks)

    val activity = getCurrentActivityOrResolveWithError(promise)
    if (activity == null) {
      LiveSheet.releaseIfOwner(this)
      return
    }
    presentAfterTake(activity, promise, timeout)
  }

  fun confirmPayment(promise: Promise) {
    if (confirmPromise != null) {
      promise.resolve(
        createError(
          PaymentSheetErrorType.Failed.toString(),
          CONFIRM_ALREADY_IN_PROGRESS,
        ),
      )
      return
    }
    val controller = flowController
    if (controller == null || lastConfigureWasCustomFlow != true) {
      promise.resolve(createMissingInitError())
      return
    }
    val activity = getCurrentActivityOrResolveWithError(promise) ?: return
    LiveSheet.takeSheetOrWait(this, activity, context) { taken ->
      if (confirmPromise != null) {
        promise.resolve(
          createError(
            PaymentSheetErrorType.Failed.toString(),
            CONFIRM_ALREADY_IN_PROGRESS,
          ),
        )
        return@takeSheetOrWait
      }
      if (!taken) {
        promise.resolve(LiveSheet.error())
        return@takeSheetOrWait
      }
      confirmPromise = promise
      confirmHostRef = hostActivityRef
      controller.confirm()
    }
  }

  private fun configureFlowController(
    promise: Promise,
    controller: PaymentSheet.FlowController?,
    callbackKind: CallbackKind,
    nextPaymentIntentClientSecret: String,
    nextSetupIntentClientSecret: String,
    nextIntentConfiguration: PaymentSheet.IntentConfiguration?,
    nextPaymentSheetConfiguration: PaymentSheet.Configuration,
  ) {
    waitingFlowControllerLoads.add(promise)
    if (controller == null) {
      takeWaitingFlowControllerLoads().forEach { it.resolve(createMissingInitError()) }
      return
    }
    val onFlowControllerConfigure =
      PaymentSheet.FlowController.ConfigCallback { success, error ->
        finishFlowControllerConfigure(
          success = success,
          error = error,
          promise = promise,
          controller = controller,
          callbackKind = callbackKind,
          nextPaymentIntentClientSecret = nextPaymentIntentClientSecret,
          nextSetupIntentClientSecret = nextSetupIntentClientSecret,
          nextIntentConfiguration = nextIntentConfiguration,
          nextPaymentSheetConfiguration = nextPaymentSheetConfiguration,
        )
      }

    if (nextPaymentIntentClientSecret.isNotEmpty()) {
      controller.configureWithPaymentIntent(
        paymentIntentClientSecret = nextPaymentIntentClientSecret,
        configuration = nextPaymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    } else if (nextSetupIntentClientSecret.isNotEmpty()) {
      controller.configureWithSetupIntent(
        setupIntentClientSecret = nextSetupIntentClientSecret,
        configuration = nextPaymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    } else if (nextIntentConfiguration != null) {
      controller.configureWithIntentConfiguration(
        intentConfiguration = nextIntentConfiguration,
        configuration = nextPaymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    }
  }

  private fun finishFlowControllerConfigure(
    success: Boolean,
    error: Throwable?,
    promise: Promise,
    controller: PaymentSheet.FlowController,
    callbackKind: CallbackKind,
    nextPaymentIntentClientSecret: String,
    nextSetupIntentClientSecret: String,
    nextIntentConfiguration: PaymentSheet.IntentConfiguration?,
    nextPaymentSheetConfiguration: PaymentSheet.Configuration,
  ) {
    if (waitingFlowControllerLoads.lastOrNull() !== promise) {
      return
    }
    val promises = takeWaitingFlowControllerLoads()
    if (!success) {
      handleFlowControllerConfigured(false, error, promises, controller)
      return
    }
    commitConfigure(
      customFlow = true,
      paymentIntentClientSecret = nextPaymentIntentClientSecret,
      setupIntentClientSecret = nextSetupIntentClientSecret,
      intentConfiguration = nextIntentConfiguration,
      paymentSheetConfiguration = nextPaymentSheetConfiguration,
      paymentSheetCandidate = null,
      flowControllerCandidate = controller,
      callbackKind = callbackKind,
    )
    handleFlowControllerConfigured(true, error, promises, controller)
  }

  private fun commitConfigure(
    customFlow: Boolean,
    paymentIntentClientSecret: String,
    setupIntentClientSecret: String,
    intentConfiguration: PaymentSheet.IntentConfiguration?,
    paymentSheetConfiguration: PaymentSheet.Configuration,
    paymentSheetCandidate: PaymentSheet?,
    flowControllerCandidate: PaymentSheet.FlowController?,
    callbackKind: CallbackKind,
  ) {
    this.paymentIntentClientSecret = paymentIntentClientSecret
    this.setupIntentClientSecret = setupIntentClientSecret
    this.intentConfiguration = intentConfiguration
    this.paymentSheetConfiguration = paymentSheetConfiguration
    lastConfigureWasCustomFlow = customFlow
    if (customFlow) {
      paymentSheet = null
      flowController = flowControllerCandidate
      flowControllerCallbackKind = callbackKind
    } else {
      flowController = null
      paymentSheet = paymentSheetCandidate
      paymentSheetCallbackKind = callbackKind
    }
  }

  private fun resolvePromise(viewModel: PromiseViewModel, value: Any?) {
    keepJsAwake?.stop()
    if (presentSettled) {
      return
    }
    presentSettled = true
    viewModel.resolve(value)
    if (presentViewModel === viewModel) {
      presentViewModel = null
    }
    promise = null
    LiveSheet.releaseIfOwner(this)
  }

  private fun resolvePaymentResult(viewModel: PromiseViewModel, map: WritableMap) {
    runWhenActivityAvailable(context) {
      confirmPromise?.let {
        settleConfirm(map)
      } ?: run { resolvePromise(viewModel, map) }
    }
  }

  private fun settleConfirm(value: Any?) {
    val pending = confirmPromise ?: return
    confirmPromise = null
    pending.resolve(value)
    LiveSheet.releaseIfOwner(this)
  }

  private fun settlePresent(value: Any?) {
    val viewModel = presentViewModel
    if (viewModel != null) {
      resolvePromise(viewModel, value)
      return
    }
    if (presentSettled) {
      return
    }
    presentSettled = true
    promise?.resolve(value)
    promise = null
  }

  // Another activity on top, such as our custom payment method one, doesn't end a confirm. A host that is gone does.
  private fun settleConfirmIfHostIsGone() {
    val host = confirmHostRef?.get()
    if (host == null || host.isFinishing || host.isDestroyed) {
      settleConfirm(createError(PaymentSheetErrorType.Failed.toString(), UNKNOWN_PAYMENT_OUTCOME_MESSAGE))
    }
  }

  private fun takeWaitingFlowControllerLoads(): List<Promise> =
    waitingFlowControllerLoads.toList().also { waitingFlowControllerLoads.clear() }

  override fun onConfirmCustomPaymentMethod(
    customPaymentMethod: PaymentSheet.CustomPaymentMethod,
    billingDetails: PaymentMethod.BillingDetails,
  ) {
    // Launch a transparent Activity to ensure React Native UI can appear on top of the Stripe proxy activity.
    try {
      CustomPaymentMethodActivity.prepareStart()
      val intent =
        Intent(context, CustomPaymentMethodActivity::class.java).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
        }
      context.startActivity(intent)
    } catch (e: Exception) {
      Log.e("StripeReactNative", "Failed to start CustomPaymentMethodActivity", e)
    }

    val stripeSdkModule =
      try {
        context.getNativeModule(StripePaymentsModule::class.java)
          ?: throw IllegalArgumentException("StripePaymentsModule not found")
      } catch (ex: IllegalArgumentException) {
        Log.e("StripeReactNative", "StripePaymentsModule not found for CPM callback", ex)
        CustomPaymentMethodActivity.finishCurrent()
        return
      }

    // Keep JS awake while React Native is backgrounded by Stripe SDK.
    val keepJsAwakeTask =
      KeepJsAwakeTask(context).apply { start() }

    // Run on main coroutine scope.
    CoroutineScope(Dispatchers.Main).launch {
      try {
        val requestId = UUID.randomUUID().toString()
        val pending = stripeSdkModule.customPaymentMethodResults.begin(requestId)

        // Give the CustomPaymentMethodActivity a moment to fully initialize
        delay(CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS)

        // Emit event so JS can show the Alert and eventually respond via `customPaymentMethodResultCallback`.
        stripeSdkModule.eventEmitter.emitOnCustomPaymentMethodConfirmHandlerCallback(
          mapFromCustomPaymentMethod(customPaymentMethod, billingDetails).apply {
            putString("requestId", requestId)
          },
        )

        // Await JS result.
        val nativeResult =
          try {
            customPaymentMethodResultFromJs(pending.await())
          } catch (error: CallbackRegistryException) {
            customPaymentMethodResultFromFailure(error)
          }

        keepJsAwakeTask.stop()

        // Return result to Stripe SDK.
        CustomPaymentMethodResultHandler.handleCustomPaymentMethodResult(
          context,
          nativeResult,
        )
      } finally {
        // Clean up the transparent activity
        CustomPaymentMethodActivity.finishCurrent()
      }
    }
  }

  companion object {
    internal fun createMissingInitError(): WritableMap =
      createError(
        PaymentSheetErrorType.Failed.toString(),
        "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`.",
      )

    internal const val UNKNOWN_PAYMENT_OUTCOME_MESSAGE =
      "The Payment Sheet could not finish. Check the PaymentIntent or SetupIntent status before retrying."
    internal const val CONFIRM_ALREADY_IN_PROGRESS =
      "A payment confirmation is already in progress."

    private const val CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS = 100L
  }
}

internal fun runWhenActivityAvailable(
  context: ReactApplicationContext,
  action: () -> Unit,
) {
  if (context.currentActivity != null) {
    action()
    return
  }

  val didFinish = AtomicBoolean(false)
  lateinit var listener: LifecycleEventListener

  fun runIfActivityAvailable() {
    if (context.currentActivity != null && didFinish.compareAndSet(false, true)) {
      context.removeLifecycleEventListener(listener)
      action()
    }
  }

  listener =
    object : LifecycleEventListener {
      override fun onHostResume() {
        runIfActivityAvailable()
      }

      override fun onHostPause() {
        // No-op. Wait for the React activity to resume before resolving the promise.
      }

      override fun onHostDestroy() {
        // Keep waiting for the next resume.
      }
    }

  context.addLifecycleEventListener(listener)

  // The activity can resume between the initial check and listener registration.
  runIfActivityAvailable()
}

suspend fun waitForDrawableToLoad(
  drawable: Drawable,
  timeoutMs: Long = 3000,
): Drawable {
  // If already loaded, return immediately
  if (drawable.intrinsicWidth > 1 && drawable.intrinsicHeight > 1) {
    return drawable
  }

  // Use callback to be notified when drawable finishes loading
  return withTimeoutOrNull(timeoutMs) {
    suspendCancellableCoroutine { continuation ->
      val callback =
        object : Drawable.Callback {
          override fun invalidateDrawable(who: Drawable) {
            // Drawable has changed/loaded - check if it's ready now
            if (who.intrinsicWidth > 1 && who.intrinsicHeight > 1) {
              who.callback = null // Remove callback
              if (continuation.isActive) {
                continuation.resume(who)
              }
            }
          }

          override fun scheduleDrawable(
            who: Drawable,
            what: Runnable,
            `when`: Long,
          ) {
            // NO-OP
          }

          override fun unscheduleDrawable(
            who: Drawable,
            what: Runnable,
          ) {
            // NO-OP
          }
        }

      drawable.callback = callback

      // Trigger an invalidation to check if it loads immediately
      drawable.invalidateSelf()

      continuation.invokeOnCancellation { drawable.callback = null }
    }
  } ?: drawable // Return drawable even if timeout (best effort)
}

suspend fun convertDrawableToBase64(drawable: Drawable): String? {
  val loadedDrawable = waitForDrawableToLoad(drawable)
  val bitmap = getBitmapFromDrawable(loadedDrawable)
  return getBase64FromBitmap(bitmap)
}

fun getBitmapFromDrawable(drawable: Drawable): Bitmap? {
  val drawableCompat = DrawableCompat.wrap(drawable).mutate()

  // Determine the size to use - prefer intrinsic size, fall back to bounds
  val width =
    if (drawableCompat.intrinsicWidth > 0) {
      drawableCompat.intrinsicWidth
    } else {
      drawableCompat.bounds.width()
    }

  val height =
    if (drawableCompat.intrinsicHeight > 0) {
      drawableCompat.intrinsicHeight
    } else {
      drawableCompat.bounds.height()
    }

  if (width <= 0 || height <= 0) {
    return null
  }

  val bitmap = createBitmap(width, height, Bitmap.Config.ARGB_8888)
  bitmap.eraseColor(Color.TRANSPARENT)
  val canvas = Canvas(bitmap)
  drawableCompat.setBounds(0, 0, canvas.width, canvas.height)
  drawableCompat.draw(canvas)

  return bitmap
}

fun getBase64FromBitmap(bitmap: Bitmap?): String? {
  if (bitmap == null) {
    return null
  }
  val stream = ByteArrayOutputStream()
  bitmap.compress(Bitmap.CompressFormat.PNG, BITMAP_COMPRESS_QUALITY, stream)
  val imageBytes: ByteArray = stream.toByteArray()
  return Base64.encodeToString(imageBytes, Base64.DEFAULT)
}

@Throws(PaymentSheetAppearanceException::class, PaymentSheetException::class)
@OptIn(
  ExperimentalAllowsRemovalOfLastSavedPaymentMethodApi::class,
  CardFundingFilteringPrivatePreview::class,
)
internal fun buildPaymentSheetConfiguration(
  args: ReadableMap,
  context: Context,
): PaymentSheet.Configuration {
  val merchantDisplayName = args.getString("merchantDisplayName").orEmpty()
  val primaryButtonLabel = args.getString("primaryButtonLabel")
  val googlePayConfig = buildGooglePayConfig(args.getMap("googlePay"))
  val linkConfig = buildLinkConfig(args.getMap("link"))
  val allowsDelayedPaymentMethods = args.getBooleanOr("allowsDelayedPaymentMethods", false)
  val billingDetailsMap = args.getMap("defaultBillingDetails")
  val billingConfigParams = args.getMap("billingDetailsCollectionConfiguration")
  val paymentMethodOrder = args.getStringList("paymentMethodOrder")
  val allowsRemovalOfLastSavedPaymentMethod =
    args.getBooleanOr("allowsRemovalOfLastSavedPaymentMethod", true)
  val opensCardScannerAutomatically =
    args.getBooleanOr("opensCardScannerAutomatically", false)

  val appearance = buildPaymentSheetAppearance(args.getMap("appearance"), context)

  val customerConfiguration = buildCustomerConfiguration(args)

  val shippingDetails =
    args.getMap("defaultShippingDetails")?.let {
      AddressSheetView.buildAddressDetails(it)
    }

  val billingDetailsConfig = buildBillingDetailsCollectionConfiguration(billingConfigParams)

  val defaultBillingDetails = buildBillingDetails(billingDetailsMap)
  val configurationBuilder =
    PaymentSheet.Configuration
      .Builder(merchantDisplayName)
      .allowsDelayedPaymentMethods(allowsDelayedPaymentMethods)
      .defaultBillingDetails(defaultBillingDetails)
      .customer(customerConfiguration)
      .googlePay(googlePayConfig)
      .appearance(appearance)
      .shippingDetails(shippingDetails)
      .link(linkConfig)
      .billingDetailsCollectionConfiguration(billingDetailsConfig)
      .allowsRemovalOfLastSavedPaymentMethod(allowsRemovalOfLastSavedPaymentMethod)
      .opensCardScannerAutomatically(opensCardScannerAutomatically)
      .cardBrandAcceptance(mapToCardBrandAcceptance(args))
      .apply {
        mapToAllowedCardFundingTypes(args)?.let { allowedCardFundingTypes(it) }
      }.customPaymentMethods(parseCustomPaymentMethods(args.getMap("customPaymentMethodConfiguration")))

  args.getIntegerList("preferredNetworks")?.let {
    configurationBuilder.preferredNetworks(mapToPreferredNetworks(it))
  }
  primaryButtonLabel?.let { configurationBuilder.primaryButtonLabel(it) }
  paymentMethodOrder?.let { configurationBuilder.paymentMethodOrder(it) }

  configurationBuilder.paymentMethodLayout(
    mapToPaymentMethodLayout(args.getString("paymentMethodLayout")),
  )

  mapToTermsDisplay(args)?.let { configurationBuilder.termsDisplay(it) }

  return configurationBuilder.build()
}

fun mapToPaymentMethodLayout(str: String?): PaymentSheet.PaymentMethodLayout =
  when (str) {
    "Horizontal" -> PaymentSheet.PaymentMethodLayout.Horizontal
    "Vertical" -> PaymentSheet.PaymentMethodLayout.Vertical
    else -> PaymentSheet.PaymentMethodLayout.Automatic
  }

/** Answers every promise with the same result, each in its own map: React Native can send a map only once. */
internal fun handleFlowControllerConfigured(
  success: Boolean,
  error: Throwable?,
  promises: List<Promise>,
  flowController: PaymentSheet.FlowController?,
) {
  if (!success) {
    promises.forEach {
      it.resolve(
        createError(
          PaymentSheetErrorType.Failed.toString(),
          error?.message ?: "Failed to configure payment sheet",
        ),
      )
    }
    return
  }
  flowController?.getPaymentOption()?.let { paymentOption ->
    CoroutineScope(Dispatchers.Default).launch {
      val imageString =
        try {
          convertDrawableToBase64(paymentOption.icon())
        } catch (e: Exception) {
          promises.forEach {
            it.resolve(
              createError(
                PaymentSheetErrorType.Failed.toString(),
                "Failed to process payment option image: ${e.message}",
              ),
            )
          }
          return@launch
        }

      promises.forEach {
        val option: WritableMap = Arguments.createMap()
        option.putString("label", paymentOption.label)
        option.putString("image", imageString)
        it.resolve(createResult("paymentOption", option))
      }
    }
  } ?: run {
    promises.forEach { it.resolve(Arguments.createMap()) }
  }
}

private const val BITMAP_COMPRESS_QUALITY = 100
private const val PAYMENT_SHEET_ACTIVITY = "com.stripe.android.paymentsheet.PaymentSheetActivity"
private const val PAYMENT_OPTIONS_ACTIVITY = "com.stripe.android.paymentsheet.PaymentOptionsActivity"
