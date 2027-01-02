package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.util.Log
import android.view.View
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativestripesdk.utils.KeepJsAwakeTask
import com.reactnativestripesdk.utils.isDarkTheme
import com.reactnativestripesdk.utils.mapFromConfirmationToken
import com.reactnativestripesdk.utils.mapFromCustomPaymentMethod
import com.reactnativestripesdk.utils.mapFromPaymentMethod
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentelement.CustomPaymentMethodResult
import com.stripe.android.paymentelement.CustomPaymentMethodResultHandler
import com.stripe.android.paymentelement.EmbeddedPaymentElement
import com.stripe.android.paymentelement.rememberEmbeddedPaymentElement
import com.stripe.android.paymentsheet.CreateIntentResult
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.consumeAsFlow
import kotlinx.coroutines.launch
import java.util.UUID

enum class RowSelectionBehaviorType {
  Default,
  ImmediateAction,
}

class EmbeddedPaymentElementView(
  context: Context,
) : StripeAbstractComposeView(context) {
  private sealed interface Event {
    data class Configure(
      val configuration: EmbeddedPaymentElement.Configuration,
      val intentConfiguration: PaymentSheet.IntentConfiguration,
    ) : Event

    data class Update(
      val intentConfiguration: PaymentSheet.IntentConfiguration,
    ) : Event

    data object Confirm : Event

    data object ClearPaymentOption : Event
  }

  var latestIntentConfig: PaymentSheet.IntentConfiguration? = null
  var latestElementConfig: EmbeddedPaymentElement.Configuration? = null

  /** JS controller that owns confirm and update events from this view. */
  var confirmSurfaceId: String? = null

  /** True when this view belongs to the payments package's Embedded API. */
  var paymentsTypedEvents: Boolean = false

  val rowSelectionBehaviorType = mutableStateOf<RowSelectionBehaviorType?>(null)
  val useConfirmationTokenCallback = mutableStateOf(false)

  private val reactContext get() = context as ThemedReactContext

  /** Tests set this to zero. Production keeps the activity-init pause. */
  internal var customPaymentMethodInitDelayMs = CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS
  private val events = Channel<Event>(Channel.UNLIMITED)

  /**
   * Not the composition scope: disposing the composition must not cancel a
   * custom-payment confirm before Stripe gets a result.
   */
  private val customPaymentJob = SupervisorJob()
  private val customPaymentScope = CoroutineScope(customPaymentJob + Dispatchers.Main)

  @Volatile
  private var customPaymentDropped = false

  @Volatile
  private var confirming = false

  private var customPaymentActivityStarted = false
  private var customPaymentRequestId: String? = null
  private var intentConfirmRequestId: String? = null
  private var confirmationTokenConfirmRequestId: String? = null
  private var configured = false

  init {
    addOnAttachStateChangeListener(
      object : View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(v: View) {
          val elementConfig = latestElementConfig
          val intentConfig = latestIntentConfig
          if (elementConfig != null && intentConfig != null) {
            if (configured) {
              claimLiveSheet(onTaken = {}, onBlocked = {
                reportConfigurationLoadingFailed(IllegalStateException(LiveSheet.MESSAGE))
              })
            } else {
              configure(elementConfig, intentConfig)
            }
          }
        }

        override fun onViewDetachedFromWindow(v: View) = Unit
      },
    )
  }

  fun setUseConfirmationTokenCallback(value: Boolean) {
    useConfirmationTokenCallback.value = value
  }

  fun adoptConfirmSurface(next: String?) {
    if (next.isNullOrEmpty() || customPaymentDropped) return
    if (confirmSurfaceId == null) {
      confirmSurfaceId = next
    }
  }

  fun abandonConfirmWaiters() {
    customPaymentDropped = true
    if (confirming) {
      emitConfirmFailed(
        IllegalStateException(EMBEDDED_INACTIVE_MESSAGE),
        confirmSurfaceId,
      )
    }
    confirmSurfaceId = null
    val module = runCatching { requireStripePaymentsModule() }.getOrNull()
    failOwnConfirmRequests(EMBEDDED_INACTIVE_MESSAGE)
    customPaymentRequestId?.let { requestId ->
      module?.customPaymentMethodResults?.fail(
        requestId,
        EMBEDDED_INACTIVE_MESSAGE,
      )
    }
    if (customPaymentActivityStarted) {
      CustomPaymentMethodActivity.finishCurrent()
    }
    customPaymentJob.cancel()
  }

  private fun onEmbeddedConfirmResult(result: EmbeddedPaymentElement.Result) {
    if (customPaymentDropped && confirming) {
      confirming = false
      return
    }
    confirming = false
    val map =
      Arguments.createMap().apply {
        confirmSurfaceId?.let { putString("confirmSurfaceId", it) }
        when (result) {
          is EmbeddedPaymentElement.Result.Completed -> {
            putString("status", "completed")
          }

          is EmbeddedPaymentElement.Result.Canceled -> {
            putString("status", "canceled")
          }

          is EmbeddedPaymentElement.Result.Failed -> {
            putString("status", "failed")
            putString("error", result.error.message ?: "Unknown error")
          }
        }
      }
    emitConfirmCompleteEvent(map)
  }

  private fun inactiveCreateIntentResult(): CreateIntentResult.Failure =
    CreateIntentResult.Failure(
      cause = IllegalStateException(EMBEDDED_INACTIVE_MESSAGE),
      displayMessage = EMBEDDED_INACTIVE_MESSAGE,
    )

  private fun failOwnConfirmRequests(message: String) {
    val module = runCatching { requireStripePaymentsModule() }.getOrNull() ?: return
    intentConfirmRequestId?.let { requestId ->
      module.embeddedIntentCreationResults.fail(requestId, message)
    }
    confirmationTokenConfirmRequestId?.let { requestId ->
      module.embeddedConfirmationTokenCreationResults.fail(requestId, message)
    }
  }

  private fun stampSurface(params: WritableMap) {
    confirmSurfaceId?.let { params.putString("confirmSurfaceId", it) }
  }

  private fun stampConfirm(
    params: WritableMap,
    requestId: String,
  ) {
    params.putString("requestId", requestId)
    params.putString("source", "embedded")
    if (!paymentsTypedEvents) {
      stampSurface(params)
    }
  }

  private fun emitEmbeddedConfirmRequest(params: WritableMap) {
    val module = requireStripePaymentsModule()
    val sheetId = confirmSurfaceId
    if (paymentsTypedEvents && sheetId != null) {
      module.emitEmbeddedConfirm(params, sheetId)
    } else {
      module.eventEmitter.emitOnConfirmHandlerCallback(params)
    }
  }

  private fun emitEmbeddedConfirmationTokenRequest(params: WritableMap) {
    val module = requireStripePaymentsModule()
    val sheetId = confirmSurfaceId
    if (paymentsTypedEvents && sheetId != null) {
      module.emitEmbeddedConfirmationToken(params, sheetId)
    } else {
      module.eventEmitter.emitOnConfirmationTokenHandlerCallback(params)
    }
  }

  private fun emitEmbeddedCustomPaymentRequest(params: WritableMap) {
    val module = requireStripePaymentsModule()
    val sheetId = confirmSurfaceId
    if (paymentsTypedEvents && sheetId != null) {
      module.emitEmbeddedCustomPaymentMethod(params, sheetId)
    } else {
      module.eventEmitter.emitOnCustomPaymentMethodConfirmHandlerCallback(params)
    }
  }

  private fun emitHeightEvent(params: WritableMap) {
    val module = requireStripePaymentsModule()
    if (paymentsTypedEvents) {
      module.emitEmbeddedHeight(params)
    } else {
      module.eventEmitter.emitEmbeddedPaymentElementDidUpdateHeight(params)
    }
  }

  private fun emitPaymentOptionEvent(params: WritableMap) {
    val module = requireStripePaymentsModule()
    if (paymentsTypedEvents) {
      module.emitEmbeddedPaymentOption(params)
    } else {
      module.eventEmitter.emitEmbeddedPaymentElementDidUpdatePaymentOption(params)
    }
  }

  private fun emitLoadingFailedEvent(params: WritableMap) {
    val module = requireStripePaymentsModule()
    if (paymentsTypedEvents) {
      module.emitEmbeddedLoadingFailed(params)
    } else {
      module.eventEmitter.emitEmbeddedPaymentElementLoadingFailed(params)
    }
  }

  private fun emitConfirmCompleteEvent(params: WritableMap) {
    val module = requireStripePaymentsModule()
    if (paymentsTypedEvents) {
      module.emitEmbeddedConfirmComplete(params)
    } else {
      module.eventEmitter.emitEmbeddedPaymentElementFormSheetConfirmComplete(params)
    }
  }

  private fun emitUpdateCompleteEvent(params: WritableMap) {
    val module = requireStripePaymentsModule()
    if (paymentsTypedEvents) {
      module.emitEmbeddedUpdateComplete(params)
    } else {
      module.eventEmitter.emitEmbeddedPaymentElementUpdateComplete(params)
    }
  }

  private fun emitRowSelectionEvent(params: WritableMap?) {
    val module = requireStripePaymentsModule()
    if (paymentsTypedEvents) {
      module.emitEmbeddedRowSelection(params ?: Arguments.createMap())
    } else {
      module.eventEmitter.emitEmbeddedPaymentElementRowSelectionImmediateAction(params)
    }
  }

  private fun emitRowSelection() {
    val params = Arguments.createMap()
    stampSurface(params)
    emitRowSelectionEvent(if (params.toHashMap().isEmpty()) null else params)
  }

  @SuppressLint("RestrictedApi")
  @Composable
  override fun Content() {
    val type by remember { rowSelectionBehaviorType }

    val confirmCustomPaymentMethodCallback =
      remember {
        {
          customPaymentMethod: PaymentSheet.CustomPaymentMethod,
          billingDetails: PaymentMethod.BillingDetails,
          ->
          confirmCustomPaymentMethod(customPaymentMethod, billingDetails)
        }
      }

    val useConfirmationToken by remember { useConfirmationTokenCallback }

    val resultCallback =
      remember {
        { result: EmbeddedPaymentElement.Result ->
          onEmbeddedConfirmResult(result)
        }
      }

    val builder =
      remember(type, useConfirmationToken) {
        if (useConfirmationToken) {
          EmbeddedPaymentElement
            .Builder(
              createIntentCallback = { confirmationToken ->
                if (customPaymentDropped) {
                  return@Builder inactiveCreateIntentResult()
                }
                val stripeSdkModule =
                  try {
                    requireStripePaymentsModule()
                  } catch (_: IllegalArgumentException) {
                    return@Builder CreateIntentResult.Failure(
                      cause =
                        Exception(
                          "Tried to call confirmationTokenConfirmHandler, but no callback was " +
                            "found. Please file an issue: " +
                            "https://github.com/stripe/stripe-react-native/issues",
                        ),
                      displayMessage = "An unexpected error occurred",
                    )
                  }

                // Make sure that JS is active since the activity will be paused when stripe ui is presented.
                val keepJsAwakeTask =
                  KeepJsAwakeTask(reactContext.reactApplicationContext).apply { start() }

                val requestId = UUID.randomUUID().toString()
                val params =
                  Arguments.createMap().apply {
                    putMap("confirmationToken", mapFromConfirmationToken(confirmationToken))
                    stampConfirm(this, requestId)
                  }

                confirmationTokenConfirmRequestId = requestId
                val tokenDeferred = stripeSdkModule.embeddedConfirmationTokenCreationResults.begin(requestId)
                if (customPaymentDropped) {
                  stripeSdkModule.embeddedConfirmationTokenCreationResults.fail(
                    requestId,
                    EMBEDDED_INACTIVE_MESSAGE,
                  )
                  keepJsAwakeTask.stop()
                  return@Builder inactiveCreateIntentResult()
                }
                val resultFromJavascript =
                  try {
                    emitEmbeddedConfirmationTokenRequest(params)
                    tokenDeferred.await()
                  } catch (error: CallbackRegistryException) {
                    return@Builder CreateIntentResult.Failure(
                      cause = error,
                      displayMessage = error.message ?: EMBEDDED_INACTIVE_MESSAGE,
                    )
                  } finally {
                    if (confirmationTokenConfirmRequestId == requestId) {
                      confirmationTokenConfirmRequestId = null
                    }
                    stripeSdkModule.embeddedConfirmationTokenCreationResults.fail(
                      requestId,
                      EMBEDDED_INACTIVE_MESSAGE,
                    )
                    keepJsAwakeTask.stop()
                  }

                resultFromJavascript.getString("clientSecret")?.let {
                  CreateIntentResult.Success(clientSecret = it)
                } ?: run {
                  val errorMap = resultFromJavascript.getMap("error")
                  CreateIntentResult.Failure(
                    cause = Exception(errorMap?.getString("message")),
                    displayMessage = errorMap?.getString("localizedMessage"),
                  )
                }
              },
              resultCallback = resultCallback,
            )
        } else {
          EmbeddedPaymentElement
            .Builder(
              createIntentCallback = { paymentMethod, shouldSavePaymentMethod ->
                if (customPaymentDropped) {
                  return@Builder inactiveCreateIntentResult()
                }
                val stripeSdkModule =
                  try {
                    requireStripePaymentsModule()
                  } catch (_: IllegalArgumentException) {
                    return@Builder CreateIntentResult.Failure(
                      cause =
                        Exception(
                          "Tried to call confirmHandler, but no callback was found. Please " +
                            "file an issue: https://github.com/stripe/stripe-react-native/issues",
                        ),
                      displayMessage = "An unexpected error occurred",
                    )
                  }

                // Make sure that JS is active since the activity will be paused when stripe ui is presented.
                val keepJsAwakeTask =
                  KeepJsAwakeTask(reactContext.reactApplicationContext).apply { start() }

                val requestId = UUID.randomUUID().toString()
                val params =
                  Arguments.createMap().apply {
                    putMap("paymentMethod", mapFromPaymentMethod(paymentMethod))
                    putBoolean("shouldSavePaymentMethod", shouldSavePaymentMethod)
                    stampConfirm(this, requestId)
                  }

                intentConfirmRequestId = requestId
                val intentDeferred = stripeSdkModule.embeddedIntentCreationResults.begin(requestId)
                if (customPaymentDropped) {
                  stripeSdkModule.embeddedIntentCreationResults.fail(
                    requestId,
                    EMBEDDED_INACTIVE_MESSAGE,
                  )
                  keepJsAwakeTask.stop()
                  return@Builder inactiveCreateIntentResult()
                }
                val resultFromJavascript =
                  try {
                    emitEmbeddedConfirmRequest(params)
                    intentDeferred.await()
                  } catch (error: CallbackRegistryException) {
                    return@Builder CreateIntentResult.Failure(
                      cause = error,
                      displayMessage = error.message ?: EMBEDDED_INACTIVE_MESSAGE,
                    )
                  } finally {
                    if (intentConfirmRequestId == requestId) {
                      intentConfirmRequestId = null
                    }
                    stripeSdkModule.embeddedIntentCreationResults.fail(
                      requestId,
                      EMBEDDED_INACTIVE_MESSAGE,
                    )
                    keepJsAwakeTask.stop()
                  }

                resultFromJavascript.getString("clientSecret")?.let {
                  CreateIntentResult.Success(clientSecret = it)
                } ?: run {
                  val errorMap = resultFromJavascript.getMap("error")
                  CreateIntentResult.Failure(
                    cause = Exception(errorMap?.getString("message")),
                    displayMessage = errorMap?.getString("localizedMessage"),
                  )
                }
              },
              resultCallback = resultCallback,
            )
        }.confirmCustomPaymentMethodCallback(confirmCustomPaymentMethodCallback)
          .rowSelectionBehavior(
            if (type == RowSelectionBehaviorType.Default) {
              EmbeddedPaymentElement.RowSelectionBehavior.default()
            } else {
              EmbeddedPaymentElement.RowSelectionBehavior.immediateAction {
                emitRowSelection()
              }
            },
          )
      }

    val embedded = rememberEmbeddedPaymentElement(builder)

    // collect events: configure, confirm, clear
    LaunchedEffect(Unit) {
      events.consumeAsFlow().collect { ev ->
        when (ev) {
          is Event.Configure -> {
            handleConfigureResult(
              embedded.configure(
                intentConfiguration = ev.intentConfiguration,
                configuration = ev.configuration,
              ),
            )
          }

          is Event.Update -> {
            if (customPaymentDropped) {
              return@collect
            }

            val elemConfig = latestElementConfig
            if (elemConfig == null) {
              emitUpdateMissingConfiguration()
              return@collect
            }

            val result =
              embedded.configure(
                intentConfiguration = ev.intentConfiguration,
                configuration = elemConfig,
              )

            handleUpdateResult(result)
            if (
              result is EmbeddedPaymentElement.ConfigureResult.Failed &&
                latestIntentConfig === ev.intentConfiguration
            ) {
              latestIntentConfig = null
            }
          }

          is Event.Confirm -> {
            if (!customPaymentDropped) {
              embedded.confirm()
            }
          }
          is Event.ClearPaymentOption -> {
            embedded.clearPaymentOption()
          }
        }
      }
    }

    val isSystemDarkTheme = LocalConfiguration.current.isDarkTheme()
    LaunchedEffect(embedded, isSystemDarkTheme) {
      embedded.paymentOption.collect { opt ->
        val optMap = opt?.toWritableMap(isSystemDarkTheme)
        val payload =
          Arguments.createMap().apply {
            putMap("paymentOption", optMap)
            stampSurface(this)
          }
        emitPaymentOptionEvent(payload)
      }
    }

    Box {
      MeasuredEmbeddedElement(
        reportHeightChange = { h -> reportHeightChange(h) },
      ) {
        embedded.Content()
      }
    }
  }

  @Composable
  private fun MeasuredEmbeddedElement(
    reportHeightChange: (Float) -> Unit,
    content: @Composable () -> Unit,
  ) {
    val density = LocalDensity.current
    var heightDp by remember { mutableStateOf(1.dp) } // non-zero sentinel

    Box(
      Modifier
        // Clamp the host Android view height; drive it in Dp
        .requiredHeight(heightDp)
        // Post-layout: convert px -> dp, update RN & our dp state
        .onSizeChanged { size ->
          val h = with(density) { size.height.toDp() }
          if (h != heightDp) {
            heightDp = h
            reportHeightChange(h.value) // send dp as Float to RN
          }
        }
        // Custom measure path: force child to its min intrinsic height (in *px*)
        .layout { measurable, constraints ->
          val widthPx = constraints.maxWidth
          val minHpx = measurable.minIntrinsicHeight(widthPx).coerceAtLeast(1)

          // Measure the child with a tight height equal to min intrinsic
          val placeable =
            measurable.measure(
              constraints.copy(
                minHeight = minHpx,
                maxHeight = minHpx,
              ),
            )

          // Our own size: use the child’s measured size
          layout(constraints.maxWidth, placeable.height) {
            placeable.placeRelative(IntOffset.Zero)
          }
        },
    ) {
      content()
    }
  }

  private fun reportHeightChange(height: Float) {
    if (customPaymentDropped) return
    val params =
      Arguments.createMap().apply {
        putDouble("height", height.toDouble())
        stampSurface(this)
      }
    emitHeightEvent(params)
  }

  private fun handleConfigureResult(result: EmbeddedPaymentElement.ConfigureResult) {
    if (customPaymentDropped) return
    when (result) {
      is EmbeddedPaymentElement.ConfigureResult.Succeeded -> reportHeightChange(1f)
      is EmbeddedPaymentElement.ConfigureResult.Failed ->
        emitEmbeddedLoadingFailed(result.error, failureKind = "configure")
    }
  }

  private fun handleUpdateResult(result: EmbeddedPaymentElement.ConfigureResult) {
    if (customPaymentDropped) return
    when (result) {
      is EmbeddedPaymentElement.ConfigureResult.Succeeded -> {
        val payload =
          Arguments.createMap().apply {
            putString("status", "succeeded")
            stampSurface(this)
          }
        emitUpdateCompleteEvent(payload)
      }
      is EmbeddedPaymentElement.ConfigureResult.Failed -> {
        emitUpdateFailed(result.error)
      }
    }
  }

  private fun emitUpdateMissingConfiguration() {
    emitUpdateFailed(IllegalStateException("Cannot update: no element configuration exists"))
  }

  fun reportConfigurationLoadingFailed(error: Throwable) {
    emitEmbeddedLoadingFailed(error)
  }

  fun reportUpdateLoadingFailed(error: Throwable) {
    emitUpdateFailed(error)
  }

  private fun emitUpdateFailed(error: Throwable) {
    emitEmbeddedLoadingFailed(error, failureKind = "update")
    emitUpdateCompleteFailed(error)
  }

  private fun emitUpdateCompleteFailed(error: Throwable) {
    val payload =
      Arguments.createMap().apply {
        putString("status", "failed")
        putString("message", error.localizedMessage ?: error.toString())
        stampSurface(this)
      }
    emitUpdateCompleteEvent(payload)
  }

  private fun emitConfirmFailed(
    error: Throwable,
    surfaceId: String? = confirmSurfaceId,
  ) {
    val payload =
      Arguments.createMap().apply {
        putString("status", "failed")
        putString("error", error.message ?: "Unknown error")
        surfaceId?.let { putString("confirmSurfaceId", it) }
      }
    runCatching {
      emitConfirmCompleteEvent(payload)
    }
  }

  private fun emitEmbeddedLoadingFailed(
    error: Throwable,
    failureKind: String = "configure",
  ) {
    val payload =
      Arguments.createMap().apply {
        putString("message", error.localizedMessage ?: error.toString())
        putString("failureKind", failureKind)
        confirmSurfaceId?.takeIf { it.isNotEmpty() }?.let { putString("confirmSurfaceId", it) }
      }
    emitLoadingFailedEvent(payload)
  }

  private fun claimLiveSheet(
    onTaken: () -> Unit,
    onBlocked: () -> Unit,
    allowUnattached: Boolean = false,
  ) {
    if (!isAttachedToWindow) {
      if (allowUnattached) onTaken()
      return
    }
    LiveSheet.takeEmbeddedOrWait(this) { taken ->
      if (!isAttachedToWindow) {
        if (taken) LiveSheet.releaseIfOwner(this)
        if (allowUnattached) onBlocked()
        return@takeEmbeddedOrWait
      }
      if (taken) onTaken() else onBlocked()
    }
  }

  // APIs
  fun configure(
    config: EmbeddedPaymentElement.Configuration,
    intentConfig: PaymentSheet.IntentConfiguration,
  ) {
    latestElementConfig = config
    latestIntentConfig = intentConfig
    if (!isAttachedToWindow) {
      if (LiveSheet.isOnScreen()) {
        configured = false
        return
      }
      bindInstalledClient()
      configured = true
      sendLatestConfigure(intentConfig)
      return
    }
    claimLiveSheet(
      onTaken = {
        bindInstalledClient()
        configured = true
        sendLatestConfigure(intentConfig)
      },
      onBlocked = {
        reportConfigurationLoadingFailed(IllegalStateException(LiveSheet.MESSAGE))
      },
    )
  }

  private fun sendLatestConfigure(fallback: PaymentSheet.IntentConfiguration) {
    val elementConfig = latestElementConfig ?: return
    val intentConfig = latestIntentConfig ?: fallback
    events.trySend(Event.Configure(elementConfig, intentConfig))
  }

  fun update(intentConfig: PaymentSheet.IntentConfiguration) {
    latestIntentConfig = intentConfig
    claimLiveSheet(
      onTaken = {
        bindInstalledClient()
        events.trySend(Event.Update(latestIntentConfig ?: intentConfig))
      },
      onBlocked = {
        reportUpdateLoadingFailed(IllegalStateException(LiveSheet.MESSAGE))
      },
      allowUnattached = true,
    )
  }

  fun confirm() {
    claimLiveSheet(
      onTaken = {
        bindInstalledClient()
        if (confirming) {
          if (!confirmSurfaceId.isNullOrEmpty()) {
            emitConfirmFailed(IllegalStateException(CONFIRM_ALREADY_IN_PROGRESS))
          }
          return@claimLiveSheet
        }
        confirming = true
        events.trySend(Event.Confirm)
      },
      onBlocked = {
        emitConfirmFailed(IllegalStateException(LiveSheet.MESSAGE))
      },
      allowUnattached = true,
    )
  }

  fun clearPaymentOption() {
    events.trySend(Event.ClearPaymentOption)
  }

  fun confirmCustomPaymentMethod(
    customPaymentMethod: PaymentSheet.CustomPaymentMethod,
    billingDetails: PaymentMethod.BillingDetails,
  ) {
    if (customPaymentDropped) {
      deliverCustomPaymentResult(
        CustomPaymentMethodResult.failed(displayMessage = EMBEDDED_INACTIVE_MESSAGE),
      )
      return
    }

    customPaymentActivityStarted = true
    startCustomPaymentMethodActivity()

    val stripeSdkModule =
      try {
        requireStripePaymentsModule()
      } catch (ex: IllegalArgumentException) {
        Log.e("StripeReactNative", "StripePaymentsModule not found for CPM callback", ex)
        CustomPaymentMethodActivity.finishCurrent()
        customPaymentActivityStarted = false
        return
      }

    val keepJsAwakeTask =
      KeepJsAwakeTask(reactContext.reactApplicationContext).apply { start() }

    // UNDISPATCHED enters the try before launch returns, so a later drop always reaches finally.
    customPaymentScope.launch(start = CoroutineStart.UNDISPATCHED) {
      awaitCustomPaymentJsResult(
        stripeSdkModule,
        customPaymentMethod,
        billingDetails,
        keepJsAwakeTask,
      )
    }
  }

  private fun startCustomPaymentMethodActivity() {
    try {
      CustomPaymentMethodActivity.prepareStart()
      val intent =
        Intent(reactContext, CustomPaymentMethodActivity::class.java).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
        }
      reactContext.startActivity(intent)
    } catch (e: Exception) {
      Log.e("StripeReactNative", "Failed to start CustomPaymentMethodActivity", e)
    }
  }

  private suspend fun awaitCustomPaymentJsResult(
    stripeSdkModule: StripePaymentsModule,
    customPaymentMethod: PaymentSheet.CustomPaymentMethod,
    billingDetails: PaymentMethod.BillingDetails,
    keepJsAwakeTask: KeepJsAwakeTask,
  ) {
    var delivered = false
    val inactive = CustomPaymentMethodResult.failed(displayMessage = EMBEDDED_INACTIVE_MESSAGE)

    fun deliver(result: CustomPaymentMethodResult) {
      if (delivered) return
      delivered = true
      keepJsAwakeTask.stop()
      deliverCustomPaymentResult(result)
    }

    try {
      delay(customPaymentMethodInitDelayMs)

      if (customPaymentDropped) {
        deliver(inactive)
        return
      }

      deliver(customPaymentResultFromJs(stripeSdkModule, customPaymentMethod, billingDetails))
    } finally {
      customPaymentRequestId = null
      if (!delivered) {
        deliver(inactive)
      }
      CustomPaymentMethodActivity.finishCurrent()
      customPaymentActivityStarted = false
    }
  }

  private suspend fun customPaymentResultFromJs(
    stripeSdkModule: StripePaymentsModule,
    customPaymentMethod: PaymentSheet.CustomPaymentMethod,
    billingDetails: PaymentMethod.BillingDetails,
  ): CustomPaymentMethodResult {
    val requestId = UUID.randomUUID().toString()
    customPaymentRequestId = requestId
    val pending = stripeSdkModule.customPaymentMethodResults.begin(requestId)

    emitEmbeddedCustomPaymentRequest(
      mapFromCustomPaymentMethod(customPaymentMethod, billingDetails).apply {
        putString("requestId", requestId)
        if (!paymentsTypedEvents) {
          stampSurface(this)
        }
      },
    )

    val nativeResult =
      try {
        customPaymentMethodResultFromJs(pending.await())
      } catch (error: CallbackRegistryException) {
        customPaymentMethodResultFromFailure(error)
      }

    return if (customPaymentDropped) {
      CustomPaymentMethodResult.failed(displayMessage = EMBEDDED_INACTIVE_MESSAGE)
    } else {
      nativeResult
    }
  }

  private fun deliverCustomPaymentResult(result: CustomPaymentMethodResult) {
    CustomPaymentMethodResultHandler.handleCustomPaymentMethodResult(reactContext, result)
  }

  private fun bindInstalledClient() {
    reactContext.getNativeModule(StripePaymentsModule::class.java)?.bindInstalledClient()
  }

  private fun requireStripePaymentsModule() =
    requireNotNull(reactContext.getNativeModule(StripePaymentsModule::class.java))

  private companion object {
    const val CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS = 100L
    const val CONFIRM_ALREADY_IN_PROGRESS =
      "A payment confirmation is already in progress."
    const val EMBEDDED_INACTIVE_MESSAGE =
      "This Embedded Payment Element is no longer active. " +
        "Check the PaymentIntent or SetupIntent status before retrying."
  }
}
