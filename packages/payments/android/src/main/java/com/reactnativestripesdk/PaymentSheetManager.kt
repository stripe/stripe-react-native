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
import kotlinx.coroutines.withContext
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
  private val initCallClient: ProcessClientGuard.CallClient? = null,
) : StripeUIManager(context) {
  private var hostActivityRef: WeakReference<FragmentActivity>? = null
  private var paymentSheet: PaymentSheet? = null
  private var flowController: PaymentSheet.FlowController? = null
  private var paymentIntentClientSecret: String? = null
  private var setupIntentClientSecret: String? = null
  private var intentConfiguration: PaymentSheet.IntentConfiguration? = null
  private lateinit var paymentSheetConfiguration: PaymentSheet.Configuration
  private var confirmPromise: Promise? = null
  private var paymentSheetTimedOut = false
  private var keepJsAwake: KeepJsAwakeTask? = null
  private var lastConfigureWasCustomFlow: Boolean? = null
  private var paymentSheetCallbackKind: CallbackKind? = null
  private var flowControllerCallbackKind: CallbackKind? = null
  private var committedConfigureGeneration = 0L
  private var reservedConfigureGeneration = 0L
  // Native FlowController configure writes the shared store before commitPending.
  // Present and confirm stay on the committed generation until that commit, or until
  // a failed configure restores it.
  private var flowStoreGeneration = 0L
  private var customPaymentMethodInitDelayMs = CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS
  var controllerId: String? = null
  var confirmSurfaceId: String? = null
  var boundCallClient: ProcessClientGuard.CallClient? = null
  private val retiredControllerIds = mutableSetOf<String>()
  private val flowConfigureAttempts = mutableListOf<FlowConfigureAttempt>()
  private var flowRestoreGeneration = 0L
  private val supersededFlowConfigureGenerations = mutableSetOf<Long>()

  private enum class CallbackKind { None, IntentCreation, ConfirmationToken }

  private data class FlowConfigureAttempt(
    val controller: PaymentSheet.FlowController,
    val promise: Promise?,
    val generation: Long,
    val configureOwner: Any,
  )

  private data class PendingConfigure(
    val paymentIntentClientSecret: String,
    val setupIntentClientSecret: String,
    val intentConfiguration: PaymentSheet.IntentConfiguration?,
    val paymentSheetConfiguration: PaymentSheet.Configuration,
    val callClient: ProcessClientGuard.CallClient?,
    val requestedControllerId: String?,
    val confirmSurfaceId: String?,
    val activity: FragmentActivity,
    val generation: Long,
  )

  @SuppressLint("RestrictedApi")
  override fun onCreate() {
    configure(arguments, initPromise, initCallClient)
  }

  override fun onDestroy() {
    failOwnedConfirmWaiters("This Payment Sheet is no longer active.")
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

    val requestedControllerId = if (args.hasKey("controllerId")) args.getString("controllerId") else null
    rejectionForRetiredController(requestedControllerId)?.let {
      promise.resolve(it)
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
    val nextPaymentIntentClientSecret = paymentIntentClientSecretValue.orEmpty()
    val nextSetupIntentClientSecret = args.getString("setupIntentClientSecret").orEmpty()
    val nextIntentConfiguration =
      resolvePaymentSheetValue(promise) {
        buildIntentConfiguration(args.getMap("intentConfiguration"))
      }.getOrElse { return }

    val nextPaymentSheetConfiguration =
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
    val pending =
      PendingConfigure(
        paymentIntentClientSecret = nextPaymentIntentClientSecret,
        setupIntentClientSecret = nextSetupIntentClientSecret,
        intentConfiguration = nextIntentConfiguration,
        paymentSheetConfiguration = nextPaymentSheetConfiguration,
        callClient = callClient,
        requestedControllerId = requestedControllerId,
        confirmSurfaceId = if (args.hasKey("confirmSurfaceId")) args.getString("confirmSurfaceId") else null,
        activity = activity,
        generation = reserveConfigureGeneration(),
      )
    configureMode(args, pending, promise)
  }

  private fun reserveConfigureGeneration(): Long {
    val generation = maxOf(committedConfigureGeneration, reservedConfigureGeneration) + 1
    reservedConfigureGeneration = generation
    return generation
  }

  private fun releaseReservedConfigureGeneration(generation: Long) {
    // High-water mark. A failed create leaves the reservation in place so an older
    // in-flight create cannot reuse this generation.
    if (generation > reservedConfigureGeneration) {
      reservedConfigureGeneration = generation
    }
  }

  private fun supersededError(): WritableMap =
    createError(PaymentSheetErrorType.Failed.toString(), PAYMENT_SHEET_SUPERSEDED)

  private fun commitPending(
    pending: PendingConfigure,
    customFlow: Boolean,
    flowControllerCandidate: PaymentSheet.FlowController? = null,
    callbackKind: CallbackKind? = null,
    paymentSheetCandidate: PaymentSheet? = null,
  ): Boolean {
    // Only the newest reserved create may publish. A completion behind the high-water mark
    // must not replace the client, the surface, or a newer sheet.
    if (
      pending.generation < reservedConfigureGeneration ||
      pending.generation <= committedConfigureGeneration
    ) {
      return false
    }
    val retiredSurface = confirmSurfaceId
    reservedConfigureGeneration = pending.generation
    committedConfigureGeneration = pending.generation
    paymentIntentClientSecret = pending.paymentIntentClientSecret
    setupIntentClientSecret = pending.setupIntentClientSecret
    intentConfiguration = pending.intentConfiguration
    paymentSheetConfiguration = pending.paymentSheetConfiguration
    boundCallClient = pending.callClient
    if (pending.requestedControllerId != null) {
      val previous = controllerId
      if (previous != null && previous != pending.requestedControllerId) {
        retiredControllerIds.add(previous)
      }
      controllerId = pending.requestedControllerId
    }
    confirmSurfaceId = pending.confirmSurfaceId
    lastConfigureWasCustomFlow = customFlow
    if (hostActivityRef?.get() !== pending.activity) {
      if (customFlow) {
        paymentSheet = null
      } else {
        flowController = null
      }
      hostActivityRef = WeakReference(pending.activity)
    }
    if (customFlow && flowControllerCandidate != null) {
      flowController = flowControllerCandidate
      if (callbackKind != null) {
        flowControllerCallbackKind = callbackKind
      }
    }
    if (!customFlow && paymentSheetCandidate != null) {
      paymentSheet = paymentSheetCandidate
      if (callbackKind != null) {
        paymentSheetCallbackKind = callbackKind
      }
    }
    // Publish the new sheet before notifying the old surface. A bridge that is
    // not ready yet must not leave the controller id and the flow controller split.
    failOwnedConfirmWaiters(retiredSurface, "This Payment Sheet is no longer active.")
    return true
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
    pending: PendingConfigure,
    promise: Promise,
  ) {
    val callbackKind =
      when {
        pending.intentConfiguration == null -> CallbackKind.None
        args.getMap("intentConfiguration")?.hasKey("confirmationTokenConfirmHandler") == true ->
          CallbackKind.ConfirmationToken
        else -> CallbackKind.IntentCreation
      }
    val hostChanged = hostActivityRef?.get() !== pending.activity

    // Native intent-creation callbacks are registered by the builder, not by configure/present.
    if (args.getBooleanOr("customFlow", false)) {
      configureCustomFlow(pending, callbackKind, hostChanged, promise)
      return
    }
    configurePaymentSheet(pending, callbackKind, hostChanged, promise)
  }

  private fun configureCustomFlow(
    pending: PendingConfigure,
    callbackKind: CallbackKind,
    hostChanged: Boolean,
    promise: Promise,
  ) {
    if (
      pending.paymentIntentClientSecret.isEmpty() &&
      pending.setupIntentClientSecret.isEmpty() &&
      pending.intentConfiguration == null
    ) {
      releaseReservedConfigureGeneration(pending.generation)
      promise.resolve(missingIntentConfigurationError())
      return
    }
    if (pending.generation < reservedConfigureGeneration) {
      promise.resolve(supersededError())
      return
    }
    val liveController = flowController
    // An update of the already committed sheet reconfigures that controller.
    // A new controllerId, including a create that does not send one, builds once.
    val controller =
      if (liveController != null && updatesCommittedController(pending, callbackKind, hostChanged)) {
        liveController
      } else {
        buildFlowController(callbackKind, pending.confirmSurfaceId, pending.activity)
      }
    configureFlowController(
      promise,
      pending,
      controller,
      onFailed = {
        releaseReservedConfigureGeneration(pending.generation)
        // The failed build already reset the shared store. Put the last successful
        // configuration back when this attempt is still the newest reservation.
        if (pending.generation == reservedConfigureGeneration) {
          flowStoreGeneration = committedConfigureGeneration
          restoreCommittedFlowController()
        }
      },
      onConfigured = {
        commitPending(
          pending,
          customFlow = true,
          flowControllerCandidate = controller,
          callbackKind = callbackKind,
        )
      },
    )
  }

  private fun updatesCommittedController(
    pending: PendingConfigure,
    callbackKind: CallbackKind,
    hostChanged: Boolean,
  ): Boolean {
    if (flowController == null || lastConfigureWasCustomFlow != true || hostChanged) {
      return false
    }
    if (flowControllerCallbackKind != callbackKind) {
      return false
    }
    return namesCommittedController(pending)
  }

  // Reuse only when this configure names the live controller. A missing or different
  // controllerId is a new sheet, so its callbacks are built with the new confirmSurfaceId.
  private fun namesCommittedController(pending: PendingConfigure): Boolean {
    val requested = pending.requestedControllerId
    return requested != null && requested == controllerId
  }

  // Building a second PaymentSheet unregisters the activity result that an open present
  // is waiting on. Same host, same callbacks, and the same surface keep the live sheet.
  private fun rebuildsPaymentSheet(
    pending: PendingConfigure,
    callbackKind: CallbackKind,
    hostChanged: Boolean,
  ): Boolean {
    if (paymentSheet == null || hostChanged || paymentSheetCallbackKind != callbackKind) {
      return true
    }
    if (pending.confirmSurfaceId != confirmSurfaceId) {
      return true
    }
    val requested = pending.requestedControllerId
    return requested != null && requested != controllerId
  }

  private fun restoreCommittedFlowController() {
    if (committedConfigureGeneration == 0L || lastConfigureWasCustomFlow != true) {
      return
    }
    val controller = flowController ?: return
    // The failed create already published its generation into the shared store.
    // Put the committed generation back before this configure returns, so present
    // can run before the restore callback.
    flowStoreGeneration = committedConfigureGeneration
    // The restore is a configure for this view model, so it takes the same job slot.
    val generation = nextFlowRestoreGeneration()
    trackFlowConfigure(controller, null, generation, hostActivityRef?.get())
    val callback = restoreConfigureCallback(generation)
    val paymentIntent = paymentIntentClientSecret
    val setupIntent = setupIntentClientSecret
    val intent = intentConfiguration
    when {
      !paymentIntent.isNullOrEmpty() ->
        controller.configureWithPaymentIntent(
          paymentIntentClientSecret = paymentIntent,
          configuration = paymentSheetConfiguration,
          callback = callback,
        )
      !setupIntent.isNullOrEmpty() ->
        controller.configureWithSetupIntent(
          setupIntentClientSecret = setupIntent,
          configuration = paymentSheetConfiguration,
          callback = callback,
        )
      intent != null ->
        controller.configureWithIntentConfiguration(
          intentConfiguration = intent,
          configuration = paymentSheetConfiguration,
          callback = callback,
        )
    }
  }

  private fun nextFlowRestoreGeneration(): Long {
    flowRestoreGeneration -= 1
    return flowRestoreGeneration
  }

  private fun restoreConfigureCallback(
    generation: Long,
  ): PaymentSheet.FlowController.ConfigCallback =
    PaymentSheet.FlowController.ConfigCallback { _, _ ->
      if (generation in supersededFlowConfigureGenerations) {
        return@ConfigCallback
      }
      finishFlowConfigure(generation)
      flowStoreGeneration = committedConfigureGeneration
    }

  private fun configurePaymentSheet(
    pending: PendingConfigure,
    callbackKind: CallbackKind,
    hostChanged: Boolean,
    promise: Promise,
  ) {
    if (
      pending.generation < reservedConfigureGeneration ||
      pending.generation <= committedConfigureGeneration
    ) {
      promise.resolve(supersededError())
      return
    }
    // A new controller builds a new sheet so its callbacks capture the new confirmSurfaceId.
    // Reinit of the open sheet keeps that object, and the present promise registered on it.
    val rebuild = rebuildsPaymentSheet(pending, callbackKind, hostChanged)
    val sheet =
      if (rebuild) {
        signal.unregister()
        buildPaymentSheet(callbackKind, pending.confirmSurfaceId, pending.activity)
      } else {
        null
      }
    if (!commitPending(
        pending,
        customFlow = false,
        paymentSheetCandidate = sheet,
        callbackKind = if (rebuild) callbackKind else null,
      )
    ) {
      promise.resolve(supersededError())
      return
    }
    promise.resolve(Arguments.createMap())
  }

  private fun missingIntentConfigurationError(): WritableMap =
    createError(
      ErrorType.Failed.toString(),
      "One of `paymentIntentClientSecret`, `setupIntentClientSecret`, or `intentConfiguration` is required",
    )

  private fun buildPaymentSheet(
    callbackKind: CallbackKind,
    surfaceId: String?,
    activity: FragmentActivity,
  ): PaymentSheet {
    val promiseViewModel =
      ViewModelProvider.create(
        owner = activity,
        factory = PromiseViewModel.Factory,
      )[PromiseViewModel::class]
    // Present owns this promise. A configure must not drop a present that is already open.
    val builder = PaymentSheet.Builder(buildPaymentSheetResultCallback(promiseViewModel))
    when (callbackKind) {
      CallbackKind.ConfirmationToken ->
        builder.createIntentCallback(buildCreateConfirmationTokenCallback(surfaceId))
      CallbackKind.IntentCreation -> builder.createIntentCallback(buildIntentCreationCallback(surfaceId))
      CallbackKind.None -> Unit
    }
    @SuppressLint("RestrictedApi")
    return builder
      .confirmCustomPaymentMethodCallback(buildCustomPaymentMethodCallback(surfaceId))
      .build(activity, signal)
  }

  private fun buildFlowController(
    callbackKind: CallbackKind,
    surfaceId: String?,
    activity: FragmentActivity,
  ): PaymentSheet.FlowController {
    val promiseViewModel =
      ViewModelProvider.create(
        owner = activity,
        factory = PromiseViewModel.Factory,
      )[PromiseViewModel::class]
    // Present owns this promise. Builder.build also registers shared activity-result keys.
    val builder =
      PaymentSheet.FlowController.Builder(
        resultCallback = buildPaymentSheetResultCallback(promiseViewModel),
        paymentOptionResultCallback = buildPaymentOptionCallback(promiseViewModel),
      )
    when (callbackKind) {
      CallbackKind.ConfirmationToken ->
        builder.createIntentCallback(buildCreateConfirmationTokenCallback(surfaceId))
      CallbackKind.IntentCreation -> builder.createIntentCallback(buildIntentCreationCallback(surfaceId))
      CallbackKind.None -> Unit
    }
    return builder
      .confirmCustomPaymentMethodCallback(buildCustomPaymentMethodCallback(surfaceId))
      .build(activity)
  }

  private fun buildCustomPaymentMethodCallback(surfaceId: String?): ConfirmCustomPaymentMethodCallback =
    ConfirmCustomPaymentMethodCallback { customPaymentMethod, billingDetails ->
      confirmCustomPaymentMethod(customPaymentMethod, billingDetails, surfaceId)
    }

  private fun confirmCustomPaymentMethod(
    customPaymentMethod: PaymentSheet.CustomPaymentMethod,
    billingDetails: PaymentMethod.BillingDetails,
    surfaceId: String?,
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
        // Give the CustomPaymentMethodActivity a moment to fully initialize
        delay(customPaymentMethodInitDelayMs)

        val customPayload = mapFromCustomPaymentMethod(customPaymentMethod, billingDetails)
        surfaceId?.let { customPayload.putString("confirmSurfaceId", it) }
        val resultFromJs =
          stripeSdkModule.awaitCustomPaymentMethodConfirmHandlerResult(
            customPayload,
            StripePaymentsModule.ConfirmSurface.PAYMENT_SHEET,
          )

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

  private fun failOwnedConfirmWaiters(message: String) {
    failOwnedConfirmWaiters(confirmSurfaceId, message)
  }

  private fun failOwnedConfirmWaiters(
    surfaceId: String?,
    message: String,
  ) {
    if (surfaceId == null) return
    val module =
      try {
        context.getNativeModule(StripePaymentsModule::class.java)
      } catch (_: RuntimeException) {
        null
      } ?: return
    module.failConfirmWaiters(surfaceId, message)
  }

  private fun stampConfirm(
    params: com.facebook.react.bridge.WritableMap,
    requestId: String,
    surfaceId: String?,
  ) {
    params.putString("confirmRequestId", requestId)
    surfaceId?.let { params.putString("confirmSurfaceId", it) }
  }

  private fun intentResult(resultFromJavascript: ReadableMap): CreateIntentResult =
    resultFromJavascript.getString("clientSecret")?.let {
      CreateIntentResult.Success(clientSecret = it)
    }
      ?: run {
        val errorMap = resultFromJavascript.getMap("error")
        CreateIntentResult.Failure(
          cause = Exception(errorMap?.getString("message")),
          displayMessage = errorMap?.getString("localizedMessage"),
        )
      }

  private fun buildCreateConfirmationTokenCallback(
    surfaceId: String?,
  ): CreateIntentWithConfirmationTokenCallback {
    return CreateIntentWithConfirmationTokenCallback { confirmationToken ->
      val stripeSdkModule: StripePaymentsModule? = context.getNativeModule(StripePaymentsModule::class.java)
      val requestId = UUID.randomUUID().toString()
      val params =
        Arguments.createMap().apply {
          putMap("confirmationToken", mapFromConfirmationToken(confirmationToken))
          stampConfirm(this, requestId, surfaceId)
        }

      val tokenDeferred =
        stripeSdkModule?.beginConfirmationTokenWaiter(requestId, surfaceId ?: "") ?: CompletableDeferred()
      try {
        stripeSdkModule?.eventEmitter?.emitOnConfirmationTokenHandlerCallback(params)
        return@CreateIntentWithConfirmationTokenCallback intentResult(tokenDeferred.await())
      } finally {
        stripeSdkModule?.releaseConfirmationTokenWaiter(requestId)
      }
    }
  }

  private fun buildIntentCreationCallback(surfaceId: String?): CreateIntentCallback {
    return CreateIntentCallback { paymentMethod, shouldSavePaymentMethod ->
      val stripeSdkModule: StripePaymentsModule? = context.getNativeModule(StripePaymentsModule::class.java)
      val requestId = UUID.randomUUID().toString()
      val params =
        Arguments.createMap().apply {
          putMap("paymentMethod", mapFromPaymentMethod(paymentMethod))
          putBoolean("shouldSavePaymentMethod", shouldSavePaymentMethod)
          stampConfirm(this, requestId, surfaceId)
        }

      val intentDeferred = stripeSdkModule?.beginIntentWaiter(requestId, surfaceId ?: "") ?: CompletableDeferred()
      try {
        stripeSdkModule?.eventEmitter?.emitOnConfirmHandlerCallback(params)
        return@CreateIntentCallback intentResult(intentDeferred.await())
      } finally {
        stripeSdkModule?.releaseIntentWaiter(requestId)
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
            } catch (_: Exception) {
              val option: WritableMap = Arguments.createMap()
              option.putString("label", paymentOption.label)
              option.putString("image", "")
              val additionalFields: Map<String, Any> = mapOf("didCancel" to paymentOptionResult.didCancel)
              resolvePromise(viewModel, createResult("paymentOption", option, additionalFields))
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
    if (customFlowStoreIsNotCommitted()) {
      promise?.resolve(supersededError())
      return
    }
    val task =
      Runnable {
        val activity = getCurrentActivityOrResolveWithError(promise) ?: return@Runnable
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
    // A call that is already on the UI thread has to present before it returns.
    // Posting leaves the paused test looper, and a real caller, holding the promise.
    if (UiThreadUtil.isOnUiThread()) {
      task.run()
    } else {
      UiThreadUtil.runOnUiThread(task)
    }
  }

  private fun customFlowStoreIsNotCommitted(): Boolean =
    lastConfigureWasCustomFlow == true &&
      flowController != null &&
      flowStoreGeneration != committedConfigureGeneration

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
      if (customFlowStoreIsNotCommitted()) {
        keepJsAwake?.stop()
        promise?.resolve(supersededError())
        return
      }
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

  fun confirmPayment(
    promise: Promise,
    controllerId: String? = null,
  ) {
    rejectionForController(controllerId)?.let {
      promise.resolve(it)
      return
    }
    if (customFlowStoreIsNotCommitted()) {
      promise.resolve(supersededError())
      return
    }
    this.confirmPromise = promise
    flowController?.confirm()
  }

  fun rejectionForRetiredController(requestedId: String?): WritableMap? {
    if (requestedId != null && requestedId in retiredControllerIds) {
      return createError(PaymentSheetErrorType.Failed.toString(), PAYMENT_SHEET_SUPERSEDED)
    }
    return null
  }

  fun rejectionForController(requestedId: String?): WritableMap? {
    if (requestedId == null) return null
    if (requestedId in retiredControllerIds || requestedId != controllerId) {
      return createError(PaymentSheetErrorType.Failed.toString(), PAYMENT_SHEET_SUPERSEDED)
    }
    return null
  }

  private fun trackFlowConfigure(
    controller: PaymentSheet.FlowController?,
    promise: Promise?,
    generation: Long,
    activity: FragmentActivity?,
  ) {
    if (controller == null || activity == null) {
      return
    }
    // stripe-android keeps one configure job on FlowControllerViewModel. That view model
    // survives recreation, so a new activity instance still cancels the previous job.
    val configureOwner = activity.viewModelStore
    val dropped =
      flowConfigureAttempts.filter { attempt ->
        attempt.configureOwner === configureOwner && attempt.generation != generation
      }
    for (attempt in dropped) {
      supersededFlowConfigureGenerations.add(attempt.generation)
    }
    flowConfigureAttempts.removeAll { attempt -> attempt.configureOwner === configureOwner }
    flowConfigureAttempts.add(
      FlowConfigureAttempt(controller, promise, generation, configureOwner),
    )
    for (attempt in dropped) {
      attempt.promise?.resolve(supersededError())
    }
  }

  private fun finishFlowConfigure(generation: Long) {
    flowConfigureAttempts.removeAll { it.generation == generation }
  }

  private fun configureFlowController(
    promise: Promise,
    pending: PendingConfigure,
    controller: PaymentSheet.FlowController?,
    onFailed: () -> Unit,
    onConfigured: () -> Boolean,
  ) {
    trackFlowConfigure(controller, promise, pending.generation, pending.activity)
    val onFlowControllerConfigure =
      PaymentSheet.FlowController.ConfigCallback { success, error ->
        if (pending.generation in supersededFlowConfigureGenerations) {
          return@ConfigCallback
        }
        finishFlowConfigure(pending.generation)
        if (success) {
          flowStoreGeneration = pending.generation
        }
        handleFlowControllerConfigured(
          success,
          error,
          promise,
          controller,
          onConfigured,
          onFailed,
        )
      }

    if (pending.paymentIntentClientSecret.isNotEmpty()) {
      controller?.configureWithPaymentIntent(
        paymentIntentClientSecret = pending.paymentIntentClientSecret,
        configuration = pending.paymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    } else if (pending.setupIntentClientSecret.isNotEmpty()) {
      controller?.configureWithSetupIntent(
        setupIntentClientSecret = pending.setupIntentClientSecret,
        configuration = pending.paymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    } else if (pending.intentConfiguration != null) {
      controller?.configureWithIntentConfiguration(
        intentConfiguration = pending.intentConfiguration,
        configuration = pending.paymentSheetConfiguration,
        callback = onFlowControllerConfigure,
      )
    } else {
      onFailed()
      promise.resolve(missingIntentConfigurationError())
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

  companion object {
    const val PAYMENT_SHEET_SUPERSEDED = "This Payment Sheet is no longer active."

    fun createMissingInitError(): WritableMap =
      createError(
        PaymentSheetErrorType.Failed.toString(),
        "No payment sheet has been initialized yet. You must call `initPaymentSheet` before `presentPaymentSheet`.",
      )

    private const val CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS = 100L
  }
}

fun runWhenActivityAvailable(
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
  // Drawable.setCallback stores a WeakReference, so `retained` is the strong
  // reference until the wait resumes or times out.
  var retained: Drawable.Callback? = null
  try {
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

        retained = callback
        drawable.callback = callback

        // Trigger an invalidation to check if it loads immediately
        drawable.invalidateSelf()

        continuation.invokeOnCancellation { drawable.callback = null }
      }
    } ?: drawable // Return drawable even if timeout (best effort)
  } finally {
    retained = null
  }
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
fun buildPaymentSheetConfiguration(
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

fun mapToSetupFutureUse(type: String?): PaymentSheet.IntentConfiguration.SetupFutureUse? =
  when (type) {
    "OffSession" -> PaymentSheet.IntentConfiguration.SetupFutureUse.OffSession
    "OnSession" -> PaymentSheet.IntentConfiguration.SetupFutureUse.OnSession
    "None" -> PaymentSheet.IntentConfiguration.SetupFutureUse.None
    else -> null
  }

fun mapToCaptureMethod(type: String?): PaymentSheet.IntentConfiguration.CaptureMethod =
  when (type) {
    "Automatic" -> PaymentSheet.IntentConfiguration.CaptureMethod.Automatic
    "Manual" -> PaymentSheet.IntentConfiguration.CaptureMethod.Manual
    "AutomaticAsync" -> PaymentSheet.IntentConfiguration.CaptureMethod.AutomaticAsync
    else -> PaymentSheet.IntentConfiguration.CaptureMethod.Automatic
  }

@OptIn(PaymentMethodOptionsSetupFutureUsagePreview::class)
fun mapToPaymentMethodOptions(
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

fun handleFlowControllerConfigured(
  success: Boolean,
  error: Throwable?,
  promise: Promise,
  flowController: PaymentSheet.FlowController?,
  onConfigured: () -> Boolean = { true },
  onFailed: () -> Unit = {},
) {
  if (!success) {
    onFailed()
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
          withContext(Dispatchers.Main) {
            onFailed()
          }
          val result =
            createError(
              PaymentSheetErrorType.Failed.toString(),
              "Failed to process payment option image: ${e.message}",
            )
          promise.resolve(result)
          return@launch
        }
      val committed =
        withContext(Dispatchers.Main) {
          onConfigured()
        }
      if (!committed) {
        promise.resolve(paymentSheetSupersededError())
        return@launch
      }

      val option: WritableMap = Arguments.createMap()
      option.putString("label", paymentOption.label)
      option.putString("image", imageString)
      val result = createResult("paymentOption", option)
      promise.resolve(result)
    }
  } ?: run {
    if (!onConfigured()) {
      promise.resolve(paymentSheetSupersededError())
      return
    }
    promise.resolve(Arguments.createMap())
  }
}

private fun paymentSheetSupersededError(): WritableMap =
  createError(
    PaymentSheetErrorType.Failed.toString(),
    PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED,
  )

private val PAYMENT_INTENT_CLIENT_SECRET = Regex("^pi_[^_]+_secret_[^_]+$")
private const val BITMAP_COMPRESS_QUALITY = 100
private const val PAYMENT_SHEET_ACTIVITY = "com.stripe.android.paymentsheet.PaymentSheetActivity"
private const val PAYMENT_OPTIONS_ACTIVITY = "com.stripe.android.paymentsheet.PaymentOptionsActivity"
