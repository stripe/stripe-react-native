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
import androidx.compose.runtime.rememberCoroutineScope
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
import kotlinx.coroutines.CompletableDeferred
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

  /** Client for this view only. A null prop on another view does not clear it. */
  var callClient: ProcessClientGuard.CallClient? = null

  /** Whether the `client` prop has been applied. A null prop counts; configure waits until then. */
  var clientPropApplied = false

  /** Last configuration map, so a client prop that arrives later can be applied. */
  var latestConfigurationMap: ReadableMap? = null

  /** JS controller that owns confirm and update events from this view. */
  var confirmSurfaceId: String? = null
  val rowSelectionBehaviorType = mutableStateOf<RowSelectionBehaviorType?>(null)
  val useConfirmationTokenCallback = mutableStateOf(false)

  private val reactContext get() = context as ThemedReactContext
  private val events = Channel<Event>(Channel.UNLIMITED)

  fun setUseConfirmationTokenCallback(value: Boolean) {
    useConfirmationTokenCallback.value = value
  }

  fun adoptConfirmSurface(next: String?) {
    if (next.isNullOrEmpty()) return
    val previous = confirmSurfaceId
    if (previous != null && previous != next) {
      runCatching { requireStripeSdkModule() }.getOrNull()?.failConfirmWaiters(
        previous,
        "This Embedded Payment Element is no longer active.",
      )
    }
    confirmSurfaceId = next
  }

  fun abandonConfirmWaiters() {
    val surface = confirmSurfaceId ?: return
    confirmSurfaceId = null
    runCatching { requireStripeSdkModule() }.getOrNull()?.failConfirmWaiters(
      surface,
      "This Embedded Payment Element is no longer active.",
    )
  }

  private fun stampSurface(params: WritableMap) {
    confirmSurfaceId?.let { params.putString("confirmSurfaceId", it) }
  }

  private fun stampConfirm(
    params: WritableMap,
    requestId: String,
  ) {
    params.putString("confirmRequestId", requestId)
    stampSurface(params)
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
    val coroutineScope = rememberCoroutineScope()

    val confirmCustomPaymentMethodCallback =
      remember(coroutineScope) {
        {
          customPaymentMethod: PaymentSheet.CustomPaymentMethod,
          billingDetails: PaymentMethod.BillingDetails,
          ->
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
              requireStripeSdkModule()
            } catch (ex: IllegalArgumentException) {
              Log.e("StripeReactNative", "StripeSdkModule not found for CPM callback", ex)
              CustomPaymentMethodActivity.finishCurrent()
              return@remember
            }

          // Keep JS awake while React Native is backgrounded by Stripe SDK.
          val keepJsAwakeTask =
            KeepJsAwakeTask(reactContext.reactApplicationContext).apply { start() }

          // Run on coroutine scope.
          coroutineScope.launch {
            try {
              // Give the CustomPaymentMethodActivity a moment to fully initialize
              delay(CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS)

              val customPayload = mapFromCustomPaymentMethod(customPaymentMethod, billingDetails)
              stampSurface(customPayload)
              val resultFromJs =
                stripeSdkModule.awaitCustomPaymentMethodConfirmHandlerResult(
                  customPayload,
                  StripeSdkModule.ConfirmSurface.EMBEDDED,
                )

              keepJsAwakeTask.stop()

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

              // Return result to Stripe SDK.
              CustomPaymentMethodResultHandler.handleCustomPaymentMethodResult(
                reactContext,
                nativeResult,
              )
            } finally {
              // Clean up the transparent activity
              CustomPaymentMethodActivity.finishCurrent()
            }
          }
        }
      }

    val useConfirmationToken by remember { useConfirmationTokenCallback }

    val resultCallback =
      remember {
        { result: EmbeddedPaymentElement.Result ->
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
          requireStripeSdkModule().eventEmitter.emitEmbeddedPaymentElementFormSheetConfirmComplete(map)
        }
      }

    val builder =
      remember(type, useConfirmationToken) {
        if (useConfirmationToken) {
          EmbeddedPaymentElement
            .Builder(
              createIntentCallback = { confirmationToken ->
                val stripeSdkModule =
                  try {
                    requireStripeSdkModule()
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
                val surfaceId = confirmSurfaceId ?: ""
                val params =
                  Arguments.createMap().apply {
                    putMap("confirmationToken", mapFromConfirmationToken(confirmationToken))
                    stampConfirm(this, requestId)
                  }

                val tokenDeferred = stripeSdkModule.beginConfirmationTokenWaiter(requestId, surfaceId)
                stripeSdkModule.embeddedConfirmationTokenCreationCallback = tokenDeferred
                val resultFromJavascript =
                  try {
                    stripeSdkModule.eventEmitter.emitOnConfirmationTokenHandlerCallback(params)
                    tokenDeferred.await()
                  } finally {
                    stripeSdkModule.releaseConfirmationTokenWaiter(requestId)
                    stripeSdkModule.embeddedConfirmationTokenCreationCallback = CompletableDeferred()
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
                val stripeSdkModule =
                  try {
                    requireStripeSdkModule()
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
                val surfaceId = confirmSurfaceId ?: ""
                val params =
                  Arguments.createMap().apply {
                    putMap("paymentMethod", mapFromPaymentMethod(paymentMethod))
                    putBoolean("shouldSavePaymentMethod", shouldSavePaymentMethod)
                    stampConfirm(this, requestId)
                  }

                val intentDeferred = stripeSdkModule.beginIntentWaiter(requestId, surfaceId)
                stripeSdkModule.embeddedIntentCreationCallback = intentDeferred
                val resultFromJavascript =
                  try {
                    stripeSdkModule.eventEmitter.emitOnConfirmHandlerCallback(params)
                    intentDeferred.await()
                  } finally {
                    stripeSdkModule.releaseIntentWaiter(requestId)
                    stripeSdkModule.embeddedIntentCreationCallback = CompletableDeferred()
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
            val elemConfig = latestElementConfig ?: return@collect emitUpdateMissingConfiguration()

            val result =
              embedded.configure(
                intentConfiguration = ev.intentConfiguration,
                configuration = elemConfig,
              )

            handleUpdateResult(result)
            latestIntentConfig =
              when (result) {
                is EmbeddedPaymentElement.ConfigureResult.Succeeded -> ev.intentConfiguration
                is EmbeddedPaymentElement.ConfigureResult.Failed -> null
              }
          }

          is Event.Confirm -> {
            embedded.confirm()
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
        requireStripeSdkModule().eventEmitter.emitEmbeddedPaymentElementDidUpdatePaymentOption(payload)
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
    requireStripeSdkModule().eventEmitter.emitEmbeddedPaymentElementDidUpdateHeight(params)
  }

  private fun handleConfigureResult(result: EmbeddedPaymentElement.ConfigureResult) {
    when (result) {
      is EmbeddedPaymentElement.ConfigureResult.Succeeded -> reportHeightChange(1f)
      is EmbeddedPaymentElement.ConfigureResult.Failed -> {
        val err = result.error
        val msg = err.localizedMessage ?: err.toString()
        val payload =
          Arguments.createMap().apply {
            putString("message", msg)
          }
        requireStripeSdkModule().eventEmitter.emitEmbeddedPaymentElementLoadingFailed(payload)
      }
    }
  }

  private fun handleUpdateResult(result: EmbeddedPaymentElement.ConfigureResult) {
    when (result) {
      is EmbeddedPaymentElement.ConfigureResult.Succeeded -> {
        val payload =
          Arguments.createMap().apply {
            putString("status", "succeeded")
            confirmSurfaceId?.let { putString("confirmSurfaceId", it) }
          }
        requireStripeSdkModule().eventEmitter.emitEmbeddedPaymentElementUpdateComplete(payload)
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
    emitEmbeddedLoadingFailed(error)
    emitUpdateCompleteFailed(error)
  }

  private fun emitUpdateCompleteFailed(error: Throwable) {
    val payload =
      Arguments.createMap().apply {
        putString("status", "failed")
        putString("message", error.localizedMessage ?: error.toString())
        confirmSurfaceId?.let { putString("confirmSurfaceId", it) }
      }
    requireStripeSdkModule().eventEmitter.emitEmbeddedPaymentElementUpdateComplete(payload)
  }

  private fun emitConfirmFailed(error: Throwable) {
    val payload =
      Arguments.createMap().apply {
        putString("status", "failed")
        putString("error", error.message ?: "Unknown error")
        confirmSurfaceId?.let { putString("confirmSurfaceId", it) }
      }
    requireStripeSdkModule().eventEmitter.emitEmbeddedPaymentElementFormSheetConfirmComplete(payload)
  }

  private fun emitEmbeddedLoadingFailed(error: Throwable) {
    val msg = error.localizedMessage ?: error.toString()
    val payload =
      Arguments.createMap().apply {
        putString("message", msg)
      }
    requireStripeSdkModule().eventEmitter.emitEmbeddedPaymentElementLoadingFailed(payload)
  }

  fun reportUninstalledCallClient(): Boolean {
    if (callClient == null || !StripeClientHolder.installed().publishableKey.isNullOrEmpty()) return false
    latestElementConfig = null
    reportConfigurationLoadingFailed(IllegalStateException(MISSING_INIT_MESSAGE))
    return true
  }

  // APIs
  fun configure(
    config: EmbeddedPaymentElement.Configuration,
    intentConfig: PaymentSheet.IntentConfiguration,
  ): Boolean {
    if (reportUninstalledCallClient()) return false
    events.trySend(Event.Configure(config, intentConfig))
    return true
  }

  fun update(intentConfig: PaymentSheet.IntentConfiguration) {
    if (reportUninstalledCallClient()) {
      emitUpdateCompleteFailed(IllegalStateException(MISSING_INIT_MESSAGE))
      return
    }
    events.trySend(Event.Update(intentConfig))
  }

  fun confirm() {
    if (reportUninstalledCallClient()) {
      emitConfirmFailed(IllegalStateException(MISSING_INIT_MESSAGE))
      return
    }
    events.trySend(Event.Confirm)
  }

  fun clearPaymentOption() {
    events.trySend(Event.ClearPaymentOption)
  }

  private fun requireStripeSdkModule() = requireNotNull(reactContext.getNativeModule(StripeSdkModule::class.java))

  private companion object {
    const val CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS = 100L
    const val JS_MODULE_ACCESS_MESSAGE_PREFIX = "Tried to access a JS module "
    const val MISSING_INIT_MESSAGE =
      "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."
  }
}
