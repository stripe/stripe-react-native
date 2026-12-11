package com.reactnativestripesdk.bridgecontracts

import android.app.Activity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.DynamicFromObject
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.events.Event
import com.google.android.gms.tapandpay.TapAndPayClient
import com.reactnativestripe.issuing.AddToWalletButtonManager
import com.reactnativestripe.issuing.StripeIssuingModule
import com.stripe.android.pushProvisioning.PushProvisioningActivityStarter
import java.lang.ref.WeakReference
import org.robolectric.Robolectric
import org.robolectric.RuntimeEnvironment

/**
 * Runs issuing bridge calls and records what the fixture asserts.
 * The call stays on the issuing module or the add-to-wallet button.
 */
internal object IssuingRunners {
  val runners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "StripeIssuing.canAddCardToWallet" to ::canAddCardToWallet,
      "component:StripeIssuingAddToWalletButton" to ::addToWallet,
    )

  private fun canAddCardToWallet(fixture: BridgeFixture): BridgeObservation {
    val params = requireNotNull(fixture.map("params"))
    val module = StripeIssuingModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = RecordingPromise()
    module.canAddCardToWallet(params, promise)
    return BridgeObservation(
      roots =
        mapOf(
          "params" to params,
          "result" to promise.settled,
        ),
    )
  }

  /**
   * Applies the fixture props, taps the button, and when a token is present feeds the activity
   * results an app gets back: provisioning succeeds, TapAndPay tokenizes, then the customer
   * cancels that identity check.
   */
  private fun addToWallet(fixture: BridgeFixture): BridgeObservation {
    TapAndPayClient.reset()
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    val reactContext = IssuingEventContext(RuntimeEnvironment.getApplication())
    setCurrentActivity(reactContext, activity)
    val themed = ThemedReactContext(reactContext, RuntimeEnvironment.getApplication(), null, -1)
    val manager = AddToWalletButtonManager()
    val view = manager.createView(1, themed, null, null, null)
    manager.setCardDetails(view, DynamicFromObject(fixture.map("cardDetails")))
    manager.setEphemeralKey(view, DynamicFromObject(fixture.map("ephemeralKey")))
    manager.setClient(view, DynamicFromObject(fixture.map("client")))
    manager.setToken(view, DynamicFromObject(fixture.map("token")))
    view.getChildAt(0).performClick()
    if (fixture.map("token")?.hasKey("id") == true) {
      reactContext.onActivityResult(
        activity,
        PushProvisioningActivityStarter.REQUEST_CODE,
        Activity.RESULT_OK,
        null,
      )
      val requestCode = TapAndPayClient.lastTokenizeArguments?.get(5) as? Int ?: 90909
      reactContext.onActivityResult(activity, requestCode, Activity.RESULT_CANCELED, null)
    }
    val tokenize = TapAndPayClient.lastTokenizeArguments
    val payload = reactContext.events.lastOrNull()?.let { eventData(it) }
    val keyField = view.javaClass.getDeclaredField("ephemeralKey")
    keyField.isAccessible = true
    return BridgeObservation(
      roots =
        mapOf(
          "ephemeralKey" to keyField.get(view),
          "tokenize" to
            tokenize?.let {
              mapOf(
                "tokenReferenceId" to it[1],
                "tokenServiceProvider" to it[2],
                "displayName" to it[3],
                "network" to it[4],
              )
            },
          "events" to mapOf("onCompleteAction" to payload),
        ),
    )
  }

  private fun setCurrentActivity(
    context: ReactContext,
    activity: Activity?,
  ) {
    val field = ReactContext::class.java.getDeclaredField("mCurrentActivity")
    field.isAccessible = true
    field.set(context, activity?.let { WeakReference(it) })
  }

  // Event.getEventData() is protected. The runner is not a subclass.
  private fun eventData(event: Event<*>): Any? {
    val method = Event::class.java.getDeclaredMethod("getEventData")
    method.isAccessible = true
    return method.invoke(event)
  }
}

/**
 * Records one promise settlement in the shape BridgeRunners.settledValue reports.
 * Kept here so this compilation does not depend on the root module's test helpers.
 */
private class RecordingPromise : Promise {
  var settled: Any? = "<unresolved>"

  override fun resolve(value: Any?) {
    settled = value
  }

  override fun reject(code: String?, message: String?) {
    settled = rejected(code, message, null)
  }

  override fun reject(code: String?, throwable: Throwable?) {
    settled = rejected(code, throwable?.message, null)
  }

  override fun reject(code: String?, message: String?, throwable: Throwable?) {
    settled = rejected(code, message, null)
  }

  override fun reject(throwable: Throwable) {
    settled = rejected(null, throwable.message, null)
  }

  override fun reject(throwable: Throwable, userInfo: WritableMap) {
    settled = rejected(null, throwable.message, userInfo)
  }

  override fun reject(code: String?, userInfo: WritableMap) {
    settled = rejected(code, null, userInfo)
  }

  override fun reject(code: String?, throwable: Throwable?, userInfo: WritableMap) {
    settled = rejected(code, throwable?.message, userInfo)
  }

  override fun reject(code: String?, message: String?, userInfo: WritableMap) {
    settled = rejected(code, message, userInfo)
  }

  override fun reject(
    code: String?,
    message: String?,
    throwable: Throwable?,
    userInfo: WritableMap?,
  ) {
    settled = rejected(code, message, userInfo)
  }

  @Deprecated("Use reject(code, message) instead.")
  override fun reject(message: String) {
    settled = rejected(null, message, null)
  }

  private fun rejected(
    code: String?,
    message: String?,
    userInfo: WritableMap?,
  ): Map<String, Any?> =
    mapOf(
      "rejected" to
        buildMap {
          put("code", code)
          put("message", message)
          if (userInfo != null && userInfo.hasKey("stripeErrorCode")) {
            put("stripeErrorCode", userInfo.getString("stripeErrorCode"))
          }
        },
    )
}
