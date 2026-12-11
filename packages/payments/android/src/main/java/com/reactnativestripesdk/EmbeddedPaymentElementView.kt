package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.util.Log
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
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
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
  private class SubmittedConfirm(
    val confirmSurfaceId: String?,
  ) {
    var retired: Boolean = false
    var awaitingResult: Boolean = false
  }

  private data class SubmittedUpdate(
    val confirmSurfaceId: String?,
    val updateRequestId: String?,
  )

  private sealed interface Event {
    data class Configure(
      val configuration: EmbeddedPaymentElement.Configuration,
      val intentConfiguration: PaymentSheet.IntentConfiguration,
      val confirmSurfaceId: String?,
    ) : Event

    data class Update(
      val intentConfiguration: PaymentSheet.IntentConfiguration,
      val confirmSurfaceId: String?,
      val updateRequestId: String?,
    ) : Event

    data class Confirm(
      val submitted: SubmittedConfirm,
    ) : Event

    data object ClearPaymentOption : Event
  }

  var latestIntentConfig: PaymentSheet.IntentConfiguration? = null
  var latestElementConfig: EmbeddedPaymentElement.Configuration? = null

  /** Client for this view only. A null prop on another view does not clear it. */
  var callClient: ProcessClientGuard.CallClient? = null

  /** Whether the `client` prop has been applied. A null prop counts; configure waits until then. */
  var clientPropApplied = false

  /** Last configuration map, so a client prop that arrives later can be applied. */
  var latestConfigurationMap: ReadableMap? = null

  /** JS controller that owns confirm and update events from this view. */
  var confirmSurfaceId: String? = null

  /**
   * Confirms that have not finished, keyed by the surface captured at enqueue.
   * Releasing a stale completion only removes its own key.
   */
  private val confirmCounts = mutableMapOf<String?, Int>()

  /** Updates that have not finished, keyed by the ids their completion must carry. */
  private val submittedUpdates = mutableMapOf<SubmittedUpdate, Int>()

  /** Confirm commands in enqueue order. A result applies to the head entry only. */
  private val submittedConfirms = ArrayDeque<SubmittedConfirm>()
  val rowSelectionBehaviorType = mutableStateOf<RowSelectionBehaviorType?>(null)
  val useConfirmationTokenCallback = mutableStateOf(false)

  private val reactContext get() = context as ThemedReactContext

  /** Tests set this to zero. Production keeps the activity-init pause. */
  var customPaymentMethodInitDelayMs = CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS
  private val events = Channel<Event>(Channel.UNLIMITED)

  /**
   * Not the composition scope: disposing the composition must not cancel a
   * custom-payment confirm before Stripe gets a result.
   */
  private val customPaymentJob = SupervisorJob()
  private val customPaymentScope = CoroutineScope(customPaymentJob + Dispatchers.Main)

  @Volatile
  private var customPaymentDropped = false

  fun setUseConfirmationTokenCallback(value: Boolean) {
    useConfirmationTokenCallback.value = value
  }

  fun adoptConfirmSurface(next: String?) {
    if (next.isNullOrEmpty()) return
    val previous = confirmSurfaceId
    if (previous != null && previous != next) {
      failInFlightEmbeddedCommands(previous)
      runCatching { requireStripePaymentsModule() }.getOrNull()?.failConfirmWaiters(
        previous,
        EMBEDDED_INACTIVE_MESSAGE,
      )
    }
    confirmSurfaceId = next
  }

  fun abandonConfirmWaiters() {
    customPaymentDropped = true
    val surface = confirmSurfaceId
    if (surface != null) {
      failInFlightEmbeddedCommands(surface)
      confirmSurfaceId = null
      runCatching { requireStripePaymentsModule() }.getOrNull()?.let { module ->
        module.failConfirmWaiters(surface, EMBEDDED_INACTIVE_MESSAGE)
        module.failCustomPaymentWaiters(
          surface,
          StripePaymentsModule.ConfirmSurface.EMBEDDED,
          EMBEDDED_INACTIVE_MESSAGE,
        )
      }
    }
    customPaymentJob.cancel()
  }

  private fun <K> trackCount(
    counts: MutableMap<K, Int>,
    key: K,
  ) {
    counts[key] = (counts[key] ?: 0) + 1
  }

  private fun <K> releaseCount(
    counts: MutableMap<K, Int>,
    key: K,
  ) {
    val count = counts[key] ?: return
    if (count <= 1) {
      counts.remove(key)
    } else {
      counts[key] = count - 1
    }
  }

  private fun releaseUpdate(
    surfaceId: String?,
    updateRequestId: String?,
  ) {
    releaseCount(submittedUpdates, SubmittedUpdate(surfaceId, updateRequestId))
  }

  /**
   * A confirm already handed to the element keeps its queue entry so the
   * result callback can drop it, including after a surface change retires it.
   * A command still queued, or a later confirm while that entry is waiting,
   * is removed here. The element does not call back for it, and leaving it
   * in the deque would attach the next result to the wrong command.
   */
  private fun beginConfirm(submitted: SubmittedConfirm): Boolean {
    val surfaceStillCurrent =
      !submitted.retired && submitted.confirmSurfaceId == confirmSurfaceId
    val resultSlotTaken = submittedConfirms.any { it !== submitted && it.awaitingResult }
    if (surfaceStillCurrent && !resultSlotTaken) {
      submitted.awaitingResult = true
      return true
    }
    submitted.retired = true
    submittedConfirms.remove(submitted)
    releaseCount(confirmCounts, submitted.confirmSurfaceId)
    if (surfaceStillCurrent && resultSlotTaken) {
      emitConfirmFailed(
        IllegalStateException(CONFIRM_ALREADY_IN_PROGRESS),
        submitted.confirmSurfaceId,
      )
    }
    return false
  }

  private fun onEmbeddedConfirmResult(result: EmbeddedPaymentElement.Result) {
    val submitted = submittedConfirms.removeFirstOrNull()
    if (submitted != null) {
      releaseCount(confirmCounts, submitted.confirmSurfaceId)
      if (submitted.retired || submitted.confirmSurfaceId != confirmSurfaceId) {
        return
      }
    }
    val capturedSurfaceId = if (submitted == null) confirmSurfaceId else submitted.confirmSurfaceId
    val map =
      Arguments.createMap().apply {
        capturedSurfaceId?.let { putString("confirmSurfaceId", it) }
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
    requireStripePaymentsModule().eventEmitter.emitEmbeddedPaymentElementFormSheetConfirmComplete(map)
  }

  /**
   * Emits a failure for each command still waiting on a completion event.
   * Clears every captured-surface count first, so a late completion cannot
   * decrement a command enqueued for the next surface.
   */
  private fun failInFlightEmbeddedCommands(surface: String) {
    val confirms = confirmCounts.values.sum()
    val updates = submittedUpdates.flatMap { (entry, count) -> List(count) { entry } }
    confirmCounts.clear()
    submittedUpdates.clear()
    submittedConfirms.forEach { it.retired = true }
    if (confirms == 0 && updates.isEmpty()) {
      return
    }
    val module = runCatching { requireStripePaymentsModule() }.getOrNull() ?: return
    repeat(confirms) {
      val payload =
        Arguments.createMap().apply {
          putString("status", "failed")
          putString("error", EMBEDDED_INACTIVE_MESSAGE)
          putString("confirmSurfaceId", surface)
        }
      module.eventEmitter.emitEmbeddedPaymentElementFormSheetConfirmComplete(payload)
    }
    updates.forEach { entry ->
      val payload =
        Arguments.createMap().apply {
          putString("status", "failed")
          putString("message", EMBEDDED_INACTIVE_MESSAGE)
          putString("confirmSurfaceId", entry.confirmSurfaceId ?: surface)
          putUpdateRequestId(entry.updateRequestId)
        }
      module.eventEmitter.emitEmbeddedPaymentElementUpdateComplete(payload)
    }
  }

  private class ConfirmCallbackTarget(
    val surfaceId: String?,
    val inactive: Boolean,
  )

  /**
   * An in-flight confirm keeps the surface it was submitted with. Once that
   * entry is retired, or the view has moved on, the callback must fail
   * instead of emitting for the new surface. With no in-flight confirm, the
   * view field is current.
   */
  private fun confirmCallbackTarget(): ConfirmCallbackTarget {
    val inFlight = submittedConfirms.firstOrNull { it.awaitingResult }
      ?: return ConfirmCallbackTarget(confirmSurfaceId, inactive = false)
    val inactive = inFlight.retired || inFlight.confirmSurfaceId != confirmSurfaceId
    return ConfirmCallbackTarget(inFlight.confirmSurfaceId, inactive = inactive)
  }

  private fun inactiveCreateIntentResult(): CreateIntentResult.Failure =
    CreateIntentResult.Failure(
      cause = IllegalStateException(EMBEDDED_INACTIVE_MESSAGE),
      displayMessage = EMBEDDED_INACTIVE_MESSAGE,
    )

  private fun stampSurface(params: WritableMap) {
    confirmSurfaceId?.let { params.putString("confirmSurfaceId", it) }
  }

  private fun stampConfirm(
    params: WritableMap,
    requestId: String,
    surfaceId: String?,
  ) {
    params.putString("confirmRequestId", requestId)
    surfaceId?.let { params.putString("confirmSurfaceId", it) }
  }

  /**
   * Row selection has no payload on [com.reactnativestripesdk.EventEmitterCompat].
   * Every embedded view emits on the shared device emitter, so the surface id
   * has to travel with the event or another controller will treat it as its own.
   */
  private fun emitRowSelection() {
    val params = Arguments.createMap()
    stampSurface(params)
    val reactApplicationContext = reactContext.reactApplicationContext
    if (!reactApplicationContext.hasActiveReactInstance()) {
      return
    }
    try {
      reactApplicationContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("embeddedPaymentElementRowSelectionImmediateAction", params)
    } catch (error: IllegalStateException) {
      if (error.message?.startsWith(JS_MODULE_ACCESS_MESSAGE_PREFIX) != true) {
        throw error
      }
    }
  }

  @SuppressLint("RestrictedApi")
  @Composable
  override fun Content() {
    val type by remember { rowSelectionBehaviorType }

    val confirmCustomPaymentMethodCallback =
      remember {
        // The handler outlives this composition. setConfiguration does not
        // recompose this remember, so resolve the surface on the main thread
        // when the callback runs.
        {
          customPaymentMethod: PaymentSheet.CustomPaymentMethod,
          billingDetails: PaymentMethod.BillingDetails,
          ->
          // No finishCurrent() here: this call started no activity, and finishCurrent() closes
          // whichever custom-payment activity the process holds.
          if (customPaymentDropped) {
            CustomPaymentMethodResultHandler.handleCustomPaymentMethodResult(
              reactContext,
              CustomPaymentMethodResult.failed(displayMessage = EMBEDDED_INACTIVE_MESSAGE),
            )
            return@remember
          }

          // Launch a transparent Activity to ensure React Native UI can appear on top of the Stripe proxy activity.
          try {
            val intent =
              Intent(reactContext, CustomPaymentMethodActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
              }
            reactContext.startActivity(intent)
          } catch (e: Exception) {
            Log.e("StripeReactNative", "Failed to start CustomPaymentMethodActivity", e)
          }

          val stripeSdkModule =
            try {
              requireStripePaymentsModule()
            } catch (ex: IllegalArgumentException) {
              Log.e("StripeReactNative", "StripePaymentsModule not found for CPM callback", ex)
              CustomPaymentMethodActivity.finishCurrent()
              return@remember
            }

          // Keep JS awake while React Native is backgrounded by Stripe SDK.
          val keepJsAwakeTask =
            KeepJsAwakeTask(reactContext.reactApplicationContext).apply { start() }

          // UNDISPATCHED enters the try before launch returns, so a later drop always reaches finally.
          customPaymentScope.launch(start = CoroutineStart.UNDISPATCHED) {
            var delivered = false
            var emittedSurfaceId: String? = null
            var delayElapsed = false

            fun deliver(result: CustomPaymentMethodResult) {
              if (delivered) return
              delivered = true
              keepJsAwakeTask.stop()
              CustomPaymentMethodResultHandler.handleCustomPaymentMethodResult(reactContext, result)
            }
            val inactive = CustomPaymentMethodResult.failed(displayMessage = EMBEDDED_INACTIVE_MESSAGE)
            try {
              // Give the CustomPaymentMethodActivity a moment to fully initialize
              delay(customPaymentMethodInitDelayMs)
              delayElapsed = true

              val callbackTarget = confirmCallbackTarget()
              if (callbackTarget.inactive) {
                deliver(inactive)
                return@launch
              }

              val customPayload = mapFromCustomPaymentMethod(customPaymentMethod, billingDetails)
              callbackTarget.surfaceId?.let {
                customPayload.putString("confirmSurfaceId", it)
                emittedSurfaceId = it
              }
              val resultFromJs =
                stripeSdkModule.awaitCustomPaymentMethodConfirmHandlerResult(
                  customPayload,
                  StripePaymentsModule.ConfirmSurface.EMBEDDED,
                )

              val status = resultFromJs.getString("status")

              val nativeResult =
                when (status) {
                  "completed" ->
                    CustomPaymentMethodResult
                      .completed()
                  "canceled" ->
                    CustomPaymentMethodResult
                      .canceled()
                  "failed" -> {
                    val errMsg = resultFromJs.getString("error") ?: "Custom payment failed"
                    CustomPaymentMethodResult
                      .failed(displayMessage = errMsg)
                  }
                  else ->
                    CustomPaymentMethodResult
                      .failed(displayMessage = "Unknown status")
                }

              deliver(nativeResult)
            } finally {
              if (!delivered) {
                emittedSurfaceId?.let { id ->
                  runCatching { requireStripePaymentsModule() }.getOrNull()?.failCustomPaymentWaiters(
                    id,
                    StripePaymentsModule.ConfirmSurface.EMBEDDED,
                    EMBEDDED_INACTIVE_MESSAGE,
                  )
                }
                deliver(inactive)
              }
              // Inside the delay, the activity this call started may not be current yet.
              if (delayElapsed) {
                CustomPaymentMethodActivity.finishCurrent()
              }
            }
          }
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
                val callbackTarget = confirmCallbackTarget()
                if (callbackTarget.inactive) {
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
                val surfaceId = callbackTarget.surfaceId ?: ""
                val params =
                  Arguments.createMap().apply {
                    putMap("confirmationToken", mapFromConfirmationToken(confirmationToken))
                    stampConfirm(this, requestId, callbackTarget.surfaceId)
                  }

                val tokenDeferred = stripeSdkModule.beginConfirmationTokenWaiter(requestId, surfaceId)
                val resultFromJavascript =
                  try {
                    stripeSdkModule.eventEmitter.emitOnConfirmationTokenHandlerCallback(params)
                    tokenDeferred.await()
                  } finally {
                    stripeSdkModule.releaseConfirmationTokenWaiter(requestId)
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
                val callbackTarget = confirmCallbackTarget()
                if (callbackTarget.inactive) {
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
                val surfaceId = callbackTarget.surfaceId ?: ""
                val params =
                  Arguments.createMap().apply {
                    putMap("paymentMethod", mapFromPaymentMethod(paymentMethod))
                    putBoolean("shouldSavePaymentMethod", shouldSavePaymentMethod)
                    stampConfirm(this, requestId, callbackTarget.surfaceId)
                  }

                val intentDeferred = stripeSdkModule.beginIntentWaiter(requestId, surfaceId)
                val resultFromJavascript =
                  try {
                    stripeSdkModule.eventEmitter.emitOnConfirmHandlerCallback(params)
                    intentDeferred.await()
                  } finally {
                    stripeSdkModule.releaseIntentWaiter(requestId)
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
              ev.confirmSurfaceId,
              embedded.configure(
                intentConfiguration = ev.intentConfiguration,
                configuration = ev.configuration,
              ),
            )
          }

          is Event.Update -> {
            if (ev.confirmSurfaceId != confirmSurfaceId) {
              releaseUpdate(ev.confirmSurfaceId, ev.updateRequestId)
              return@collect
            }

            val elemConfig = latestElementConfig
            if (elemConfig == null) {
              releaseUpdate(ev.confirmSurfaceId, ev.updateRequestId)
              emitUpdateMissingConfiguration(ev.confirmSurfaceId, ev.updateRequestId)
              return@collect
            }

            val result =
              embedded.configure(
                intentConfiguration = ev.intentConfiguration,
                configuration = elemConfig,
              )

            if (!handleUpdateResult(ev.confirmSurfaceId, ev.updateRequestId, result)) {
              return@collect
            }
            latestIntentConfig =
              when (result) {
                is EmbeddedPaymentElement.ConfigureResult.Succeeded -> ev.intentConfiguration
                is EmbeddedPaymentElement.ConfigureResult.Failed -> null
              }
          }

          is Event.Confirm -> {
            if (beginConfirm(ev.submitted)) {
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
        requireStripePaymentsModule().eventEmitter.emitEmbeddedPaymentElementDidUpdatePaymentOption(payload)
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
    val params =
      Arguments.createMap().apply {
        putDouble("height", height.toDouble())
        stampSurface(this)
      }
    requireStripePaymentsModule().eventEmitter.emitEmbeddedPaymentElementDidUpdateHeight(params)
  }

  private fun handleConfigureResult(
    capturedSurfaceId: String?,
    result: EmbeddedPaymentElement.ConfigureResult,
  ) {
    if (capturedSurfaceId != confirmSurfaceId) return
    when (result) {
      is EmbeddedPaymentElement.ConfigureResult.Succeeded -> reportHeightChange(1f)
      is EmbeddedPaymentElement.ConfigureResult.Failed ->
        emitEmbeddedLoadingFailed(result.error, surfaceId = capturedSurfaceId, failureKind = "configure")
    }
  }

  /**
   * Returns false when [capturedSurfaceId] is no longer the active surface.
   * That completion is dropped and releases only its own in-flight entry.
   */
  private fun handleUpdateResult(
    capturedSurfaceId: String?,
    updateRequestId: String?,
    result: EmbeddedPaymentElement.ConfigureResult,
  ): Boolean {
    releaseUpdate(capturedSurfaceId, updateRequestId)
    if (capturedSurfaceId != confirmSurfaceId) {
      return false
    }
    when (result) {
      is EmbeddedPaymentElement.ConfigureResult.Succeeded -> {
        val payload =
          Arguments.createMap().apply {
            putString("status", "succeeded")
            capturedSurfaceId?.let { putString("confirmSurfaceId", it) }
            putUpdateRequestId(updateRequestId)
          }
        requireStripePaymentsModule().eventEmitter.emitEmbeddedPaymentElementUpdateComplete(payload)
      }
      is EmbeddedPaymentElement.ConfigureResult.Failed -> {
        emitUpdateFailed(result.error, capturedSurfaceId, updateRequestId)
      }
    }
    return true
  }

  private fun emitUpdateMissingConfiguration(
    surfaceId: String?,
    updateRequestId: String?,
  ) {
    emitUpdateFailed(
      IllegalStateException("Cannot update: no element configuration exists"),
      surfaceId,
      updateRequestId,
    )
  }

  fun reportConfigurationLoadingFailed(error: Throwable) {
    emitEmbeddedLoadingFailed(error)
  }

  fun reportUpdateLoadingFailed(
    error: Throwable,
    updateRequestId: String? = null,
  ) {
    emitUpdateFailed(error, updateRequestId = updateRequestId)
  }

  private fun emitUpdateFailed(
    error: Throwable,
    surfaceId: String? = confirmSurfaceId,
    updateRequestId: String? = null,
  ) {
    emitEmbeddedLoadingFailed(error, surfaceId, failureKind = "update")
    emitUpdateCompleteFailed(error, surfaceId, updateRequestId)
  }

  private fun emitUpdateCompleteFailed(
    error: Throwable,
    surfaceId: String? = confirmSurfaceId,
    updateRequestId: String? = null,
  ) {
    val payload =
      Arguments.createMap().apply {
        putString("status", "failed")
        putString("message", error.localizedMessage ?: error.toString())
        surfaceId?.let { putString("confirmSurfaceId", it) }
        putUpdateRequestId(updateRequestId)
      }
    requireStripePaymentsModule().eventEmitter.emitEmbeddedPaymentElementUpdateComplete(payload)
  }

  private fun WritableMap.putUpdateRequestId(updateRequestId: String?) {
    updateRequestId?.takeIf { it.isNotEmpty() }?.let { putString("updateRequestId", it) }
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
    requireStripePaymentsModule().eventEmitter.emitEmbeddedPaymentElementFormSheetConfirmComplete(payload)
  }

  private fun emitEmbeddedLoadingFailed(
    error: Throwable,
    surfaceId: String? = confirmSurfaceId,
    failureKind: String = "configure",
  ) {
    val payload =
      Arguments.createMap().apply {
        putString("message", error.localizedMessage ?: error.toString())
        putString("failureKind", failureKind)
        surfaceId?.takeIf { it.isNotEmpty() }?.let { putString("confirmSurfaceId", it) }
      }
    requireStripePaymentsModule().eventEmitter.emitEmbeddedPaymentElementLoadingFailed(payload)
  }

  fun reportUninstalledCallClient(failureKind: String = "configure"): Boolean {
    if (callClient == null || !StripeClientHolder.installed().publishableKey.isNullOrEmpty()) return false
    latestElementConfig = null
    emitEmbeddedLoadingFailed(IllegalStateException(MISSING_INIT_MESSAGE), failureKind = failureKind)
    return true
  }

  // APIs
  fun configure(
    config: EmbeddedPaymentElement.Configuration,
    intentConfig: PaymentSheet.IntentConfiguration,
  ): Boolean {
    if (reportUninstalledCallClient()) return false
    events.trySend(Event.Configure(config, intentConfig, confirmSurfaceId))
    return true
  }

  fun update(
    intentConfig: PaymentSheet.IntentConfiguration,
    updateRequestId: String? = null,
  ) {
    if (reportUninstalledCallClient(failureKind = "update")) {
      emitUpdateCompleteFailed(IllegalStateException(MISSING_INIT_MESSAGE), updateRequestId = updateRequestId)
      return
    }
    val surface = confirmSurfaceId
    trackCount(submittedUpdates, SubmittedUpdate(surface, updateRequestId))
    events.trySend(Event.Update(intentConfig, surface, updateRequestId))
  }

  fun confirm() {
    if (reportUninstalledCallClient()) {
      emitConfirmFailed(IllegalStateException(MISSING_INIT_MESSAGE))
      return
    }
    val submitted = SubmittedConfirm(confirmSurfaceId)
    trackCount(confirmCounts, submitted.confirmSurfaceId)
    submittedConfirms.addLast(submitted)
    events.trySend(Event.Confirm(submitted))
  }

  fun clearPaymentOption() {
    events.trySend(Event.ClearPaymentOption)
  }

  private fun requireStripePaymentsModule() = requireNotNull(reactContext.getNativeModule(StripePaymentsModule::class.java))

  private companion object {
    const val CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS = 100L
    const val JS_MODULE_ACCESS_MESSAGE_PREFIX = "Tried to access a JS module "
    const val MISSING_INIT_MESSAGE =
      "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
    const val EMBEDDED_INACTIVE_MESSAGE =
      "This Embedded Payment Element is no longer active."
    const val CONFIRM_ALREADY_IN_PROGRESS =
      "A confirmation is already in progress."
  }
}
