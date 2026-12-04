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
import com.reactnativestripe.core.ProcessClientGuard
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
import com.reactnativestripesdk.utils.forEachKey
import com.reactnativestripesdk.utils.getBooleanOr
import com.reactnativestripesdk.utils.getIntegerList
import com.reactnativestripesdk.utils.getStringList
import com.reactnativestripesdk.utils.mapFromConfirmationToken
import com.reactnativestripesdk.utils.mapFromCustomPaymentMethod
import com.reactnativestripesdk.utils.mapFromPaymentMethod
import com.reactnativestripesdk.utils.mapToPreferredNetworks
import com.reactnativestripesdk.utils.parseCustomPaymentMethods
import com.stripe.android.ExperimentalAllowsRemovalOfLastSavedPaymentMethodApi
import com.stripe.android.core.ApiConfigurationPreview
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentelement.ConfirmCustomPaymentMethodCallback
import com.stripe.android.paymentelement.CreateIntentWithConfirmationTokenCallback
import com.stripe.android.paymentelement.CustomPaymentMethodResult
import com.stripe.android.paymentelement.CustomPaymentMethodResultHandler
import com.stripe.android.paymentelement.PaymentMethodOptionsSetupFutureUsagePreview
import com.stripe.android.paymentsheet.CardFundingFilteringPrivatePreview
import com.stripe.android.paymentsheet.CreateIntentCallback
import com.stripe.android.paymentsheet.CreateIntentResult
import com.stripe.android.paymentsheet.PaymentOptionResultCallback
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.PaymentSheetResult
import com.stripe.android.paymentsheet.PaymentSheetResultCallback
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume

@OptIn(
  ReactNativeSdkInternal::class,
  ExperimentalAllowsRemovalOfLastSavedPaymentMethodApi::class,
  CardFundingFilteringPrivatePreview::class,
)
class PaymentSheetManager(
  context: ReactApplicationContext,
  private val arguments: ReadableMap,
  private val initPromise: Promise,
  private val initCallClient: ProcessClientGuard.CallClient? = null,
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
  private var paymentSheetTimedOut = false
  internal var paymentSheetIntentCreationCallback = CompletableDeferred<ReadableMap>()
  internal var paymentSheetConfirmationTokenCreationCallback = CompletableDeferred<ReadableMap>()
  private var keepJsAwake: KeepJsAwakeTask? = null
  private var lastConfigureWasCustomFlow: Boolean? = null
  private var paymentSheetCallbackKind: CallbackKind? = null
  private var flowControllerCallbackKind: CallbackKind? = null

  private enum class CallbackKind { None, IntentCreation, ConfirmationToken }

  @SuppressLint("RestrictedApi")
  override fun onCreate() {
    configure(arguments, initPromise, initCallClient)
  }

  override fun onDestroy() {
    super.onDestroy()
    flowController = null
    paymentSheet = null
  }

  fun configure(
    args: ReadableMap,
    promise: Promise,
    callClient: ProcessClientGuard.CallClient? = null,
  ) {
    val merchantDisplayName = args.getString("merchantDisplayName").orEmpty()
    if (merchantDisplayName.isEmpty()) {
      promise.resolve(
        createError(ErrorType.Failed.toString(), "merchantDisplayName cannot be empty or null."),
      )
      return
    }

    val paymentIntentClientSecretValue = args.getString("paymentIntentClientSecret")
    if (
      !paymentIntentClientSecretValue.isNullOrEmpty() &&
      !PAYMENT_INTENT_CLIENT_SECRET.matches(paymentIntentClientSecretValue)
    ) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "`secret` format does not match expected client secret formatting.",
        ),
      )
      return
    }
    paymentIntentClientSecret = paymentIntentClientSecretValue.orEmpty()
    setupIntentClientSecret = args.getString("setupIntentClientSecret").orEmpty()
    intentConfiguration =
      resolvePaymentSheetValue(promise) {
        buildIntentConfiguration(args.getMap("intentConfiguration"))
      }.getOrElse { return }

    paymentSheetConfiguration =
      try {
        buildPaymentSheetConfiguration(args, context, callClient)
      } catch (error: PaymentSheetAppearanceException) {
        promise.resolve(createError(ErrorType.Failed.toString(), error))
        return
      } catch (error: PaymentSheetException) {
        promise.resolve(createError(ErrorType.Failed.toString(), error))
        return
      }
    val activity = getCurrentActivityOrResolveWithError(promise) ?: return
    if (hostActivityRef?.get() !== activity) {
      paymentSheet = null
      flowController = null
      hostActivityRef = WeakReference(activity)
    }
    configureMode(args, promise)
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
  ) {
    val callbackKind =
      when {
        intentConfiguration == null -> CallbackKind.None
        args.getMap("intentConfiguration")?.hasKey("confirmationTokenConfirmHandler") == true ->
          CallbackKind.ConfirmationToken
        else -> CallbackKind.IntentCreation
      }

    // Native intent-creation callbacks are registered by the builder, not by configure/present.
    if (args.getBooleanOr("customFlow", false)) {
      lastConfigureWasCustomFlow = true
      if (flowController == null || flowControllerCallbackKind != callbackKind) {
        initFlowController(callbackKind, promise)
      }
      configureFlowController(promise)
      return
    }

    lastConfigureWasCustomFlow = false
    if (paymentSheet == null || paymentSheetCallbackKind != callbackKind) {
      signal.unregister()
      initPaymentSheet(callbackKind, promise)
    }
    promise.resolve(Arguments.createMap())
  }

  private fun initPaymentSheet(
    callbackKind: CallbackKind,
    promise: Promise,
  ) {
    val activity = getCurrentActivityOrResolveWithError(promise) ?: return
    val promiseViewModel =
      ViewModelProvider.create(
        owner = activity,
        factory = PromiseViewModel.Factory,
      )[PromiseViewModel::class]
    promiseViewModel.setPromise(promise)
    val builder = PaymentSheet.Builder(buildPaymentSheetResultCallback(promiseViewModel))
    when (callbackKind) {
      CallbackKind.ConfirmationToken -> builder.createIntentCallback(buildCreateConfirmationTokenCallback())
      CallbackKind.IntentCreation -> builder.createIntentCallback(buildIntentCreationCallback())
      CallbackKind.None -> Unit
    }
    @SuppressLint("RestrictedApi")
    paymentSheet = builder.confirmCustomPaymentMethodCallback(this).build(activity, signal)
    paymentSheetCallbackKind = callbackKind
  }

  private fun initFlowController(
    callbackKind: CallbackKind,
    promise: Promise,
  ) {
    val activity = getCurrentActivityOrResolveWithError(promise) ?: return
    val promiseViewModel =
      ViewModelProvider.create(
        owner = activity,
        factory = PromiseViewModel.Factory,
      )[PromiseViewModel::class]
    promiseViewModel.setPromise(promise)
    val builder =
      PaymentSheet.FlowController.Builder(
        resultCallback = buildPaymentSheetResultCallback(promiseViewModel),
        paymentOptionResultCallback = buildPaymentOptionCallback(promiseViewModel),
      )
    when (callbackKind) {
      CallbackKind.ConfirmationToken -> builder.createIntentCallback(buildCreateConfirmationTokenCallback())
      CallbackKind.IntentCreation -> builder.createIntentCallback(buildIntentCreationCallback())
      CallbackKind.None -> Unit
    }
    flowController = builder.confirmCustomPaymentMethodCallback(this).build(activity)
    flowControllerCallbackKind = callbackKind
  }

  private fun buildCreateConfirmationTokenCallback(): CreateIntentWithConfirmationTokenCallback {
    return CreateIntentWithConfirmationTokenCallback { confirmationToken ->
      val stripeSdkModule: StripeSdkModule? = context.getNativeModule(StripeSdkModule::class.java)
      val params =
        Arguments.createMap().apply {
          putMap("confirmationToken", mapFromConfirmationToken(confirmationToken))
        }

      stripeSdkModule?.eventEmitter?.emitOnConfirmationTokenHandlerCallback(params)

      val resultFromJavascript = paymentSheetConfirmationTokenCreationCallback.await()
      // reset the completable
      paymentSheetConfirmationTokenCreationCallback = CompletableDeferred<ReadableMap>()

      return@CreateIntentWithConfirmationTokenCallback resultFromJavascript.getString("clientSecret")?.let {
        CreateIntentResult.Success(clientSecret = it)
      }
        ?: run {
          val errorMap = resultFromJavascript.getMap("error")
          CreateIntentResult.Failure(
            cause = Exception(errorMap?.getString("message")),
            displayMessage = errorMap?.getString("localizedMessage"),
          )
        }
    }
  }

  private fun buildIntentCreationCallback(): CreateIntentCallback {
    return CreateIntentCallback { paymentMethod, shouldSavePaymentMethod ->
      val stripeSdkModule: StripeSdkModule? = context.getNativeModule(StripeSdkModule::class.java)
      val params =
        Arguments.createMap().apply {
          putMap("paymentMethod", mapFromPaymentMethod(paymentMethod))
          putBoolean("shouldSavePaymentMethod", shouldSavePaymentMethod)
        }

      stripeSdkModule?.eventEmitter?.emitOnConfirmHandlerCallback(params)

      val resultFromJavascript = paymentSheetIntentCreationCallback.await()
      // reset the completable
      paymentSheetIntentCreationCallback = CompletableDeferred<ReadableMap>()

      return@CreateIntentCallback resultFromJavascript.getString("clientSecret")?.let {
        CreateIntentResult.Success(clientSecret = it)
      }
        ?: run {
          val errorMap = resultFromJavascript.getMap("error")
          CreateIntentResult.Failure(
            cause = Exception(errorMap?.getString("message")),
            displayMessage = errorMap?.getString("localizedMessage"),
          )
        }
    }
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
      val promiseViewModel =
        ViewModelProvider.create(
          owner = activity,
          factory = PromiseViewModel.Factory,
        )[PromiseViewModel::class]
      promiseViewModel.setPromise(promise)
      this.promise = promise
      this.timeout = timeout
      onPresent()
    }
  }

  override fun onPresent() {
    keepJsAwake = KeepJsAwakeTask(context).apply { start() }
    if (lastConfigureWasCustomFlow == false) {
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
      }
    } else if (lastConfigureWasCustomFlow == true && flowController != null) {
      flowController?.presentPaymentOptions()
    } else {
      promise?.resolve(createMissingInitError())
    }
  }

  fun presentWithTimeout(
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

    this.present(promise)
  }

  fun confirmPayment(promise: Promise) {
    this.confirmPromise = promise
    flowController?.confirm()
  }

  private fun configureFlowController(promise: Promise) {
    val onFlowControllerConfigure =
      PaymentSheet.FlowController.ConfigCallback { success, error ->
        handleFlowControllerConfigured(success, error, promise, flowController)
      }

    if (!paymentIntentClientSecret.isNullOrEmpty()) {
      flowController?.configureWithPaymentIntent(
        paymentIntentClientSecret = paymentIntentClientSecret!!,
        configuration = paymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    } else if (!setupIntentClientSecret.isNullOrEmpty()) {
      flowController?.configureWithSetupIntent(
        setupIntentClientSecret = setupIntentClientSecret!!,
        configuration = paymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    } else if (intentConfiguration != null) {
      flowController?.configureWithIntentConfiguration(
        intentConfiguration = intentConfiguration!!,
        configuration = paymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    } else {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration` is required",
        ),
      )
      return
    }
  }

  private fun resolvePromise(viewModel: PromiseViewModel, value: Any?) {
    keepJsAwake?.stop()
    viewModel.resolve(value)
  }

  private fun resolvePaymentResult(viewModel: PromiseViewModel, map: WritableMap) {
    runWhenActivityAvailable(context) {
      confirmPromise?.let {
        it.resolve(map)
        confirmPromise = null
      } ?: run { resolvePromise(viewModel, map) }
    }
  }

  override fun onConfirmCustomPaymentMethod(
    customPaymentMethod: PaymentSheet.CustomPaymentMethod,
    billingDetails: PaymentMethod.BillingDetails,
  ) {
    // Launch a transparent Activity to ensure React Native UI can appear on top of the Stripe proxy activity.
    try {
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
        context.getNativeModule(StripeSdkModule::class.java)
          ?: throw IllegalArgumentException("StripeSdkModule not found")
      } catch (ex: IllegalArgumentException) {
        Log.e("StripeReactNative", "StripeSdkModule not found for CPM callback", ex)
        CustomPaymentMethodActivity.finishCurrent()
        return
      }

    // Keep JS awake while React Native is backgrounded by Stripe SDK.
    val keepJsAwakeTask =
      KeepJsAwakeTask(context).apply { start() }

    // Run on main coroutine scope.
    CoroutineScope(Dispatchers.Main).launch {
      try {
        // Give the CustomPaymentMethodActivity a moment to fully initialize
        delay(CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS)

        // Emit event so JS can show the Alert and eventually respond via `customPaymentMethodResultCallback`.
        stripeSdkModule.eventEmitter.emitOnCustomPaymentMethodConfirmHandlerCallback(
          mapFromCustomPaymentMethod(customPaymentMethod, billingDetails),
        )

        // Await JS result.
        val resultFromJs = stripeSdkModule.customPaymentMethodResultCallback.await()

        keepJsAwakeTask.stop()

        val status = resultFromJs.getString("status")

        val nativeResult =
          when (status) {
            "completed" ->
              CustomPaymentMethodResult.completed()
            "canceled" ->
              CustomPaymentMethodResult.canceled()
            "failed" -> {
              val errMsg = resultFromJs.getString("error") ?: "Custom payment failed"
              CustomPaymentMethodResult.failed(displayMessage = errMsg)
            }
            else ->
              CustomPaymentMethodResult.failed(displayMessage = "Unknown status")
          }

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
        if (didFinish.compareAndSet(false, true)) {
          context.removeLifecycleEventListener(this)
        }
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
  ApiConfigurationPreview::class,
)
internal fun buildPaymentSheetConfiguration(
  args: ReadableMap,
  context: Context,
  callClient: ProcessClientGuard.CallClient? = null,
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
  callClient?.let { configurationBuilder.apiConfiguration(buildApiConfiguration(it)) }

  return configurationBuilder.build()
}

fun mapToPaymentMethodLayout(str: String?): PaymentSheet.PaymentMethodLayout =
  when (str) {
    "Horizontal" -> PaymentSheet.PaymentMethodLayout.Horizontal
    "Vertical" -> PaymentSheet.PaymentMethodLayout.Vertical
    else -> PaymentSheet.PaymentMethodLayout.Automatic
  }

internal fun mapToSetupFutureUse(type: String?): PaymentSheet.IntentConfiguration.SetupFutureUse? =
  when (type) {
    "OffSession" -> PaymentSheet.IntentConfiguration.SetupFutureUse.OffSession
    "OnSession" -> PaymentSheet.IntentConfiguration.SetupFutureUse.OnSession
    "None" -> PaymentSheet.IntentConfiguration.SetupFutureUse.None
    else -> null
  }

internal fun mapToCaptureMethod(type: String?): PaymentSheet.IntentConfiguration.CaptureMethod =
  when (type) {
    "Automatic" -> PaymentSheet.IntentConfiguration.CaptureMethod.Automatic
    "Manual" -> PaymentSheet.IntentConfiguration.CaptureMethod.Manual
    "AutomaticAsync" -> PaymentSheet.IntentConfiguration.CaptureMethod.AutomaticAsync
    else -> PaymentSheet.IntentConfiguration.CaptureMethod.Automatic
  }

@OptIn(PaymentMethodOptionsSetupFutureUsagePreview::class)
internal fun mapToPaymentMethodOptions(
  options: ReadableMap?
): PaymentSheet.IntentConfiguration.Mode.Payment.PaymentMethodOptions? {
  val sfuMap = options?.getMap("setupFutureUsageValues")
  val paymentMethodToSfuMap = mutableMapOf<PaymentMethod.Type, PaymentSheet.IntentConfiguration.SetupFutureUse>()
  sfuMap?.forEachKey { code ->
    val sfuValue = mapToSetupFutureUse(sfuMap.getString(code))
    val paymentMethodType = PaymentMethod.Type.fromCode(code)
    if (paymentMethodType != null && sfuValue != null) {
      paymentMethodToSfuMap[paymentMethodType] = sfuValue
    }
  }
  return if (paymentMethodToSfuMap.isNotEmpty()) {
    PaymentSheet.IntentConfiguration.Mode.Payment.PaymentMethodOptions(
      setupFutureUsageValues = paymentMethodToSfuMap,
    )
  } else {
    null
  }
}

internal fun handleFlowControllerConfigured(
  success: Boolean,
  error: Throwable?,
  promise: Promise,
  flowController: PaymentSheet.FlowController?,
) {
  if (!success) {
    promise.resolve(
      createError(
        PaymentSheetErrorType.Failed.toString(),
        error?.message ?: "Failed to configure payment sheet",
      ),
    )
    return
  }
  flowController?.getPaymentOption()?.let { paymentOption ->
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
          promise.resolve(result)
          return@launch
        }

      val option: WritableMap = Arguments.createMap()
      option.putString("label", paymentOption.label)
      option.putString("image", imageString)
      val result = createResult("paymentOption", option)
      promise.resolve(result)
    }
  } ?: run {
    promise.resolve(Arguments.createMap())
  }
}

private val PAYMENT_INTENT_CLIENT_SECRET = Regex("^pi_[^_]+_secret_[^_]+$")
private const val BITMAP_COMPRESS_QUALITY = 100
private const val PAYMENT_SHEET_ACTIVITY = "com.stripe.android.paymentsheet.PaymentSheetActivity"
private const val PAYMENT_OPTIONS_ACTIVITY = "com.stripe.android.paymentsheet.PaymentOptionsActivity"
