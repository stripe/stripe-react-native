package com.reactnativestripe.issuing

import android.app.Activity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.ReactStylesDiffMap
import com.facebook.react.uimanager.ThemedReactContext
import com.google.android.gms.tapandpay.TapAndPayClient
import com.google.android.gms.tapandpay.issuer.view.ProvisionButton
import com.stripe.android.pushProvisioning.PushProvisioningActivityStarter
import java.lang.ref.WeakReference
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class AddToWalletButtonManagerTest {
  private val starts = mutableListOf<Triple<String, String, Boolean>>()
  private val events = mutableListOf<Pair<String, String?>>()

  @Before
  fun stubPush() {
    IssuingMaps.create = { JavaOnlyMap() }
    TapAndPayClient.reset()
    IssuingPush.start = { _, description, key, bounce -> starts.add(Triple(description, key, bounce)) }
  }

  @After
  fun restorePush() {
    IssuingMaps.create = { com.facebook.react.bridge.Arguments.createMap() }
    IssuingPush.start = ::startPushProvisioning
    TapAndPayClient.reset()
  }

  @Test
  fun exportsTheCompleteActionAsADirectEvent() {
    val manager = AddToWalletButtonManager()
    assertEquals("StripeIssuingAddToWalletButton", manager.name)
    assertNotNull(manager.getDelegate())
    assertEquals(
      mapOf("topCompleteAction" to mapOf("registrationName" to "onCompleteAction")),
      manager.exportedCustomDirectEventTypeConstants,
    )
  }

  @Test
  fun reactPropsReachTheViewAndTheEphemeralKeyMapBecomesJson() {
    val manager = AddToWalletButtonManager()
    val (themed, bridge) = context()
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    setCurrentActivity(bridge, activity)
    val token = JavaOnlyMap.of("id", "tok_yellow", "serviceProvider", 4, "network", 3)
    val view =
      manager.createView(
        42,
        themed,
        ReactStylesDiffMap(
          JavaOnlyMap.of(
            "cardDetails",
            JavaOnlyMap.of("name", "Ada Lovelace", "description", "Company card"),
            "ephemeralKey",
            JavaOnlyMap.of("id", "eph_test", "secret", "ek_test"),
            "token",
            token,
            "isBounceProvisioned",
            true,
            "androidDisplayMode",
            "condensed",
            "iosTheme",
            "dark",
            "testEnv",
            true,
            "client",
            JavaOnlyMap.of("publishableKey", "pk_test_connected", "stripeAccountId", "acct_issuing"),
          ),
        ),
        null,
        null,
      )
    view.dispatched = { status, message -> events.add(status to message) }
    assertEquals(42, view.id)
    assertEquals(DISPLAY_MODE_CONDENSED, (view.getChildAt(0) as ProvisionButton).displayMode)

    view.getChildAt(0).performClick()
    val (description, key, bounce) = starts.single()
    assertEquals("Company card", description)
    val json = JSONObject(key)
    assertEquals("eph_test", json.getString("id"))
    assertEquals("ek_test", json.getString("secret"))
    assertEquals(true, bounce)

    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals("tok_yellow", TapAndPayClient.tokenizedId)
    assertEquals(4, TapAndPayClient.tokenizedProvider)
    assertEquals(3, TapAndPayClient.tokenizedNetwork)
    assertEquals("Company card", TapAndPayClient.tokenizedName)
    assertTrue(events.isEmpty())

    starts.clear()
    manager.updateProperties(
      view,
      ReactStylesDiffMap(
        JavaOnlyMap.of(
          "isBounceProvisioned",
          null,
          "androidDisplayMode",
          null,
          "iosTheme",
          "light",
          "testEnv",
          false,
          "token",
          null,
        ),
      ),
    )
    assertEquals(DISPLAY_MODE_PRIMARY, (view.getChildAt(0) as ProvisionButton).displayMode)
    view.getChildAt(0).performClick()
    assertEquals(Triple("Company card", key, false), starts.single())
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals("completed" to null, events.single())
    bridge.destroy()
  }

  @Test
  fun iosOnlyPropsLeaveTheAndroidViewUnchanged() {
    val manager = AddToWalletButtonManager()
    val (themed, bridge) = context()
    val view = manager.createView(7, themed, null, null, null)
    view.dispatched = { status, message -> events.add(status to message) }
    manager.updateProperties(
      view,
      ReactStylesDiffMap(JavaOnlyMap.of("iosTheme", "dark", "testEnv", true)),
    )
    assertEquals(DISPLAY_MODE_PRIMARY, (view.getChildAt(0) as ProvisionButton).displayMode)
    assertTrue(events.isEmpty())
    assertTrue(starts.isEmpty())
    bridge.destroy()
  }

  @Test
  fun droppingTheViewStopsActivityResultDispatch() {
    val manager = AddToWalletButtonManager()
    val (themed, bridge) = context()
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    val view = manager.createView(9, themed, null, null, null)
    view.dispatched = { status, message -> events.add(status to message) }
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_CANCELED,
      null,
    )
    assertEquals("canceled" to null, events.single())

    events.clear()
    manager.onDropViewInstance(view)
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_CANCELED,
      null,
    )
    assertTrue(events.isEmpty())
    bridge.destroy()
  }

  private fun context(): Pair<ThemedReactContext, BridgeReactContext> {
    val app = RuntimeEnvironment.getApplication()
    val bridge = BridgeReactContext(app)
    return ThemedReactContext(bridge, app, null, -1) to bridge
  }

  private fun setCurrentActivity(
    context: ReactContext,
    activity: Activity?,
  ) {
    val field = ReactContext::class.java.getDeclaredField("mCurrentActivity")
    field.isAccessible = true
    field.set(context, activity?.let { WeakReference(it) })
  }
}
