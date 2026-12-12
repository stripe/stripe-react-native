package com.reactnativestripe.issuing

import android.app.Activity
import android.content.Intent
import android.view.View
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.EventDispatcher
import com.stripe.android.pushProvisioning.PushProvisioningActivity
import com.stripe.android.pushProvisioning.PushProvisioningActivityStarter
import java.lang.reflect.InvocationTargetException

private const val TOKENIZE_REQUEST = 90909

internal class AddToWalletCompleteEvent(
  surfaceId: Int,
  viewTag: Int,
  private val payload: WritableMap,
) : Event<AddToWalletCompleteEvent>(surfaceId, viewTag) {
  override fun getEventName(): String = "topCompleteAction"

  override fun getEventData(): WritableMap = payload
}

internal object IssuingPush {
  var start: (Activity, String, String, Boolean) -> Unit = ::startPushProvisioning
  var errorMessage: (Intent) -> String? = ::pushErrorMessage
}

internal fun startPushProvisioning(
  activity: Activity,
  description: String,
  ephemeralKey: String,
  isBounceProvisioned: Boolean,
) {
  val provider = EphemeralKeyProvider(ephemeralKey)
  val args = PushProvisioningActivityStarter.Args(description, provider, true)
  args.setIsBounceProvisioned(isBounceProvisioned)
  PushProvisioningActivityStarter(activity, args).startForResult()
}

internal fun pushErrorMessage(data: Intent): String? =
  PushProvisioningActivityStarter.Error.fromIntent(data).message

internal object IssuingMaps {
  var create: () -> WritableMap = { Arguments.createMap() }
}

internal fun completePayload(
  status: String,
  message: String?,
): WritableMap {
  val payload = IssuingMaps.create()
  payload.putString("status", status)
  if (status == "canceled" || status == "failed") {
    val error = IssuingMaps.create()
    error.putString("code", if (status == "canceled") "Canceled" else "Failed")
    if (message != null) {
      error.putString("message", message)
    }
    payload.putMap("error", error)
  }
  return payload
}

internal fun walletCardLabel(cardDetails: ReadableMap?): String {
  val description = cardDetails?.getString("description")
  if (!description.isNullOrBlank()) {
    return description
  }
  val name = cardDetails?.getString("name")
  if (!name.isNullOrBlank()) {
    return name
  }
  return ""
}

class AddToWalletButtonView(
  private val reactContext: ThemedReactContext,
) : android.widget.FrameLayout(reactContext) {
  private val button: View = createProvisionButton(reactContext)
  private val displayModeSetter = provisionButtonDisplayModeSetter(button)
  private var cardDetails: ReadableMap? = null
  private var ephemeralKey: String? = null
  private var token: ReadableMap? = null
  private var isBounceProvisioned: Boolean = false
  private var displayMode: String? = "primary"
  internal var dispatched: ((String, String?) -> Unit)? = null

  // Every mounted button receives every activity result, so only the view
  // that started the flow may act on one.
  internal var inFlight: Boolean = false
  private val activityListener =
    object : com.facebook.react.bridge.BaseActivityEventListener() {
      override fun onActivityResult(
        activity: Activity,
        requestCode: Int,
        resultCode: Int,
        data: Intent?,
      ) {
        if (!inFlight) {
          return
        }
        val errorMessage =
          if (data != null && resultCode == PushProvisioningActivity.RESULT_ERROR) {
            IssuingPush.errorMessage(data)
          } else {
            null
          }
        when (
          val event =
            provisionEvent(
              requestCode = requestCode,
              resultCode = resultCode,
              pushRequestCode = PushProvisioningActivityStarter.REQUEST_CODE,
              tokenizeRequestCode = TOKENIZE_REQUEST,
              pushErrorCode = PushProvisioningActivity.RESULT_ERROR,
              successCode = Activity.RESULT_OK,
              tokenId = if (token == null) null else tokenId(token) ?: "",
              tokenServiceProvider = tokenInt(token, "serviceProvider"),
              network = tokenInt(token, "network"),
              displayName = walletCardLabel(cardDetails),
              errorMessage = errorMessage,
              canceledCode = Activity.RESULT_CANCELED,
            )
        ) {
          ProvisionEvent.Ignore -> Unit
          ProvisionEvent.Completed -> dispatch("completed", null)
          ProvisionEvent.Canceled -> dispatch("canceled", null)
          is ProvisionEvent.Failed -> dispatch("failed", event.message)
          is ProvisionEvent.Tokenize -> tokenize(activity, event)
        }
      }
    }

  init {
    addView(button, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    button.setOnClickListener { beginPushProvisioning() }
    reactContext.reactApplicationContext.addActivityEventListener(activityListener)
    applyProvisionButtonDisplayMode(button, displayModeSetter, displayMode)
  }

  fun setCardDetails(details: ReadableMap?) {
    cardDetails = details
  }

  fun setEphemeralKey(key: String?) {
    ephemeralKey = key
  }

  fun setToken(value: ReadableMap?) {
    token = value
  }

  fun setIsBounceProvisioned(value: Boolean) {
    isBounceProvisioned = value
  }

  fun setAndroidDisplayMode(value: String?) {
    displayMode = value
    applyProvisionButtonDisplayMode(button, displayModeSetter, value)
  }

  fun onDropViewInstance() {
    reactContext.reactApplicationContext.removeActivityEventListener(activityListener)
  }

  private fun beginPushProvisioning() {
    val name = cardDetails?.getString("name")
    if (name == null) {
      dispatch(
        "failed",
        "Missing parameters. `cardDetails.name` must be supplied in the props to <AddToWalletButton />",
      )
      return
    }
    if (name.isEmpty()) {
      dispatch("failed", "`cardDetails.name` is required, but the passed string was empty")
      return
    }
    val key = ephemeralKey
    if (key.isNullOrBlank()) {
      dispatch("failed", "Missing parameters. `ephemeralKey` must be supplied in the props to <AddToWalletButton />")
      return
    }
    val activity = reactContext.reactApplicationContext.currentActivity
    if (activity == null) {
      dispatch("failed", "Activity doesn't exist yet. You can safely retry.")
      return
    }
    inFlight = true
    try {
      IssuingPush.start(activity, walletCardLabel(cardDetails), key, isBounceProvisioned)
    } catch (error: Exception) {
      dispatch("failed", error.message ?: "Push provisioning failed.")
    }
  }

  private fun tokenize(
    activity: Activity,
    event: ProvisionEvent.Tokenize,
  ) {
    try {
      val client = TapAndPayHandles.getClient.invoke(null, activity)
      TapAndPayHandles.tokenize.invoke(
        client,
        activity,
        event.tokenReferenceId,
        event.tokenServiceProvider,
        event.displayName,
        event.network,
        TOKENIZE_REQUEST,
      )
    } catch (error: Exception) {
      val cause = (error as? InvocationTargetException)?.targetException ?: error
      dispatch("failed", cause.message ?: "Google TapAndPay dependency not found.")
    }
  }

  private fun dispatch(
    status: String,
    message: String?,
  ) {
    inFlight = false
    val payload = completePayload(status, message)
    dispatched?.invoke(status, message)
    if (dispatched != null) {
      return
    }
    val dispatcher = eventDispatcher() ?: return
    dispatcher.dispatchEvent(AddToWalletCompleteEvent(reactContext.surfaceId, id, payload))
  }

  // UIManagerHelper casts the application context to EventDispatcherProvider.
  // BridgelessReactContext implements that provider. A test double that does
  // not is missing a dispatcher, and the event is dropped. Any failure from a
  // context that does implement the provider propagates.
  private fun eventDispatcher(): EventDispatcher? {
    if (!providesEventDispatcher(reactContext.reactApplicationContext)) {
      return null
    }
    return UIManagerHelper.getEventDispatcherForReactTag(reactContext, id)
  }

  private fun providesEventDispatcher(context: ReactContext): Boolean {
    var type: Class<*>? = context.javaClass
    while (type != null && type != Any::class.java) {
      if (type.interfaces.any { it.name == EVENT_DISPATCHER_PROVIDER }) {
        return true
      }
      type = type.superclass
    }
    return false
  }
}

private const val EVENT_DISPATCHER_PROVIDER =
  "com.facebook.react.uimanager.events.EventDispatcherProvider"

internal fun ephemeralKeyJson(map: ReadableMap?): String? {
  if (map == null) {
    return null
  }
  return org.json.JSONObject(map.toHashMap() as Map<*, *>).toString()
}
