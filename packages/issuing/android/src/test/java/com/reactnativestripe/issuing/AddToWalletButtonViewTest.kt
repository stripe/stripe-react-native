package com.reactnativestripe.issuing

import android.app.Activity
import android.content.Intent
import android.os.Parcel
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.RCTModernEventEmitter
import com.google.android.gms.tapandpay.TapAndPayClient
import com.google.android.gms.tapandpay.issuer.view.ProvisionButton
import com.stripe.android.pushProvisioning.EphemeralKeyUpdateListener
import com.stripe.android.pushProvisioning.PushProvisioningActivity
import com.stripe.android.pushProvisioning.PushProvisioningActivityStarter
import java.lang.ref.WeakReference
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class AddToWalletButtonViewTest {
  private val starts = mutableListOf<Start>()
  private val events = mutableListOf<Pair<String, String?>>()

  @Before
  fun resetStubs() {
    IssuingMaps.create = { JavaOnlyMap() }
    TapAndPayClient.reset()
    starts.clear()
    events.clear()
    IssuingPush.start = { _, description, key, bounce ->
      starts.add(Start(description, key, bounce))
    }
    IssuingPush.errorMessage = { "Issuer rejected the card." }
  }

  @After
  fun restorePush() {
    IssuingMaps.create = { com.facebook.react.bridge.Arguments.createMap() }
    IssuingPush.start = ::startPushProvisioning
    IssuingPush.errorMessage = ::pushErrorMessage
    TapAndPayClient.reset()
  }

  @Test
  fun tokenHelpersReadIdAndIntsAndSerializeTheEphemeralKey() {
    assertNull(tokenId(null))
    assertNull(tokenId(JavaOnlyMap()))
    val missing = JavaOnlyMap()
    missing.putNull("id")
    assertNull(tokenId(missing))
    val token = JavaOnlyMap()
    token.putString("id", "tok_yellow")
    token.putInt("serviceProvider", 4)
    token.putString("network", "visa")
    assertEquals("tok_yellow", tokenId(token))
    assertEquals(4, tokenInt(token, "serviceProvider"))
    assertEquals(0, tokenInt(token, "network"))
    assertEquals(0, tokenInt(token, "missing"))
    assertEquals(0, tokenInt(null, "serviceProvider"))

    assertNull(ephemeralKeyJson(null))
    val secret = "ek_test_123,foo=bar}baz"
    val key =
      JavaOnlyMap.of(
        "id",
        "eph_test",
        "object",
        "ephemeral_key",
        "secret",
        secret,
      )
    val json = JSONObject(checkNotNull(ephemeralKeyJson(key)))
    assertEquals("eph_test", json.getString("id"))
    assertEquals("ephemeral_key", json.getString("object"))
    assertEquals(secret, json.getString("secret"))
  }

  @Test
  fun completePayloadPutsFailedOrCanceledOnTheError() {
    val failed = completePayload("failed", "Issuer rejected the card.")
    assertEquals("failed", failed.getString("status"))
    assertEquals("Failed", failed.getMap("error")!!.getString("code"))
    assertEquals("Issuer rejected the card.", failed.getMap("error")!!.getString("message"))

    val canceled = completePayload("canceled", "The user canceled.")
    assertEquals("Canceled", canceled.getMap("error")!!.getString("code"))
    assertEquals("The user canceled.", canceled.getMap("error")!!.getString("message"))

    val canceledWithoutMessage = completePayload("canceled", null)
    assertEquals("canceled", canceledWithoutMessage.getString("status"))
    assertEquals("Canceled", canceledWithoutMessage.getMap("error")!!.getString("code"))
    assertFalse(canceledWithoutMessage.getMap("error")!!.hasKey("message"))

    val completed = completePayload("completed", null)
    assertEquals("completed", completed.getString("status"))
    assertFalse(completed.hasKey("error"))
  }

  @Test
  fun clickFailsClosedUntilNameKeyAndActivityExist() {
    val (view, bridge) = view()
    view.dispatched = { status, message -> events.add(status to message) }
    view.getChildAt(0).performClick()
    assertEquals(
      "failed" to "Missing parameters. `cardDetails.name` must be supplied in the props to <AddToWalletButton />",
      events.single(),
    )
    assertTrue(starts.isEmpty())

    events.clear()
    view.setCardDetails(JavaOnlyMap.of("name", ""))
    view.getChildAt(0).performClick()
    assertEquals(
      "failed" to "`cardDetails.name` is required, but the passed string was empty",
      events.single(),
    )

    events.clear()
    view.setCardDetails(JavaOnlyMap.of("name", "Ada Lovelace", "description", "   "))
    view.setEphemeralKey("  ")
    view.getChildAt(0).performClick()
    assertEquals(
      "failed" to "Missing parameters. `ephemeralKey` must be supplied in the props to <AddToWalletButton />",
      events.single(),
    )

    events.clear()
    view.setEphemeralKey("{\"secret\":\"ek_test\"}")
    view.getChildAt(0).performClick()
    assertEquals("failed" to "Activity doesn't exist yet. You can safely retry.", events.single())
    assertTrue(starts.isEmpty())

    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    setCurrentActivity(bridge, activity)
    view.setIsBounceProvisioned(true)
    view.getChildAt(0).performClick()
    assertEquals(Start("Ada Lovelace", "{\"secret\":\"ek_test\"}", true), starts.single())

    starts.clear()
    view.setCardDetails(JavaOnlyMap.of("name", "Ada Lovelace", "description", "Company card"))
    view.getChildAt(0).performClick()
    assertEquals(Start("Company card", "{\"secret\":\"ek_test\"}", true), starts.single())
    bridge.destroy()
  }

  @Test
  fun activityResultsDispatchAndTokenizeThroughTheTapAndPayStub() {
    val (view, bridge) = view()
    view.dispatched = { status, message -> events.add(status to message) }
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    val card = JavaOnlyMap.of("name", "Ada Lovelace", "description", "Company card")
    view.setCardDetails(card)
    val token = JavaOnlyMap()
    token.putString("id", "tok_yellow")
    token.putInt("serviceProvider", 4)
    token.putInt("network", 3)
    view.setToken(token)

    view.inFlight = true
    bridge.onActivityResult(activity, 7, Activity.RESULT_OK, null)
    assertTrue(events.isEmpty())

    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      PushProvisioningActivity.RESULT_ERROR,
      Intent(),
    )
    assertEquals("failed" to "Issuer rejected the card.", events.single())

    events.clear()
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      PushProvisioningActivity.RESULT_ERROR,
      null,
    )
    assertEquals("failed" to "Push provisioning failed.", events.single())

    events.clear()
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_CANCELED,
      null,
    )
    assertEquals("canceled" to null, events.single())

    events.clear()
    view.setToken(null)
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals("completed" to null, events.single())
    assertNull(TapAndPayClient.tokenizedId)

    events.clear()
    val blank = JavaOnlyMap()
    blank.putString("id", "  ")
    view.setToken(blank)
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals(
      "failed" to "Token object passed to `<AddToWalletButton />` is missing the `id` field.",
      events.single(),
    )

    events.clear()
    view.setToken(token)
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertTrue(events.isEmpty())
    assertEquals("tok_yellow", TapAndPayClient.tokenizedId)
    assertEquals(4, TapAndPayClient.tokenizedProvider)
    assertEquals("Company card", TapAndPayClient.tokenizedName)
    assertEquals(3, TapAndPayClient.tokenizedNetwork)
    assertEquals(90909, TapAndPayClient.tokenizedRequest)

    assertTrue(view.inFlight)
    bridge.onActivityResult(activity, 90909, Activity.RESULT_OK, null)
    assertEquals("completed" to null, events.single())
    assertFalse(view.inFlight)

    events.clear()
    bridge.onActivityResult(activity, 90909, Activity.RESULT_OK, null)
    assertTrue(events.isEmpty())

    view.inFlight = true
    bridge.onActivityResult(activity, 90909, Activity.RESULT_CANCELED, null)
    assertEquals("canceled" to null, events.single())

    events.clear()
    view.inFlight = true
    bridge.onActivityResult(activity, 90909, 2, null)
    assertEquals("failed" to "Failed to verify identity.", events.single())

    events.clear()
    TapAndPayClient.tokenizeError = IllegalStateException("tapandpay down")
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals("failed" to "tapandpay down", events.single())

    events.clear()
    view.onDropViewInstance()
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

  @Test
  fun onlyTheButtonThatStartedTheFlowHandlesItsActivityResults() {
    val app = RuntimeEnvironment.getApplication()
    val bridge = BridgeReactContext(app)
    val themed = ThemedReactContext(bridge, app, null, -1)
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    setCurrentActivity(bridge, activity)
    val token = JavaOnlyMap.of("id", "tok_yellow", "serviceProvider", 4)
    val tapped = AddToWalletButtonView(themed)
    val other = AddToWalletButtonView(themed)
    val tappedEvents = mutableListOf<Pair<String, String?>>()
    val otherEvents = mutableListOf<Pair<String, String?>>()
    tapped.dispatched = { status, message -> tappedEvents.add(status to message) }
    other.dispatched = { status, message -> otherEvents.add(status to message) }
    for (view in listOf(tapped, other)) {
      view.setCardDetails(JavaOnlyMap.of("name", "Ada Lovelace"))
      view.setEphemeralKey("{\"secret\":\"ek_test\"}")
    }
    other.setToken(token)

    tapped.getChildAt(0).performClick()
    assertEquals(1, starts.size)
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals("completed" to null, tappedEvents.single())
    assertTrue(otherEvents.isEmpty())
    assertNull(TapAndPayClient.tokenizedId)

    tappedEvents.clear()
    other.getChildAt(0).performClick()
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals("tok_yellow", TapAndPayClient.tokenizedId)
    bridge.onActivityResult(activity, 90909, Activity.RESULT_OK, null)
    assertEquals("completed" to null, otherEvents.single())
    assertTrue(tappedEvents.isEmpty())
    bridge.destroy()
  }

  @Test
  fun aPushStartThatThrowsFailsAndLeavesTheButtonIdle() {
    val (view, bridge) = view()
    view.dispatched = { status, message -> events.add(status to message) }
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    setCurrentActivity(bridge, activity)
    view.setCardDetails(JavaOnlyMap.of("name", "Ada Lovelace"))
    view.setEphemeralKey("{\"secret\":\"ek_test\"}")
    view.setToken(JavaOnlyMap.of("id", "tok_yellow"))
    IssuingPush.start = { _, _, _, _ -> throw android.content.ActivityNotFoundException("No push activity") }
    view.getChildAt(0).performClick()
    assertEquals("failed" to "No push activity", events.single())
    assertFalse(view.inFlight)

    IssuingPush.start = { _, _, _, _ -> throw IllegalStateException() }
    events.clear()
    view.getChildAt(0).performClick()
    assertEquals("failed" to "Push provisioning failed.", events.single())

    events.clear()
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    bridge.onActivityResult(activity, 90909, Activity.RESULT_OK, null)
    assertTrue(events.isEmpty())
    assertNull(TapAndPayClient.tokenizedId)
    bridge.destroy()
  }

  @Test
  fun tokenWithoutAnIdFailsAndATokenizeErrorWithoutAMessageFallsBack() {
    val (view, bridge) = view()
    view.dispatched = { status, message -> events.add(status to message) }
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    view.setToken(JavaOnlyMap.of("serviceProvider", 4))
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals(
      "failed" to "Token object passed to `<AddToWalletButton />` is missing the `id` field.",
      events.single(),
    )

    events.clear()
    view.setToken(JavaOnlyMap.of("id", "tok_yellow"))
    TapAndPayClient.tokenizeError = IllegalStateException()
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals("failed" to "Google TapAndPay dependency not found.", events.single())

    events.clear()
    TapAndPayClient.tokenizeError = null
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertTrue(events.isEmpty())
    assertEquals("tok_yellow", TapAndPayClient.tokenizedId)
    assertEquals("", TapAndPayClient.tokenizedName)

    view.setCardDetails(JavaOnlyMap.of("name", "Ada Lovelace"))
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_OK,
      null,
    )
    assertEquals("Ada Lovelace", TapAndPayClient.tokenizedName)
    assertEquals(0, TapAndPayClient.tokenizedProvider)
    assertEquals(0, TapAndPayClient.tokenizedNetwork)
    bridge.destroy()
  }

  @Test
  fun completeEventReachesTheEventDispatcherWithTheRealPushErrorMessage() {
    IssuingPush.errorMessage = ::pushErrorMessage
    val app = RuntimeEnvironment.getApplication()
    val bridge = DispatchingReactContext(app)
    val view = AddToWalletButtonView(ThemedReactContext(bridge, app, null, 11))
    view.id = 42
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()

    view.getChildAt(0).performClick()
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      PushProvisioningActivity.RESULT_ERROR,
      Intent().putExtra("errorMessage", "Card declined by the issuer."),
    )
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_CANCELED,
      null,
    )

    assertNull(view.dispatched)
    assertTrue(bridge.events.all { it is AddToWalletCompleteEvent })
    val emitted = unpack(bridge.events)
    assertEquals(listOf(11, 11, 11), emitted.map { it.surfaceId })
    assertEquals(listOf(42, 42, 42), emitted.map { it.targetTag })
    assertEquals(
      listOf("topCompleteAction", "topCompleteAction", "topCompleteAction"),
      emitted.map { it.eventName },
    )
    val missing = emitted[0].params
    assertEquals("failed", missing.getString("status"))
    assertEquals("Failed", missing.getMap("error")!!.getString("code"))
    assertEquals(
      "Missing parameters. `cardDetails.name` must be supplied in the props to <AddToWalletButton />",
      missing.getMap("error")!!.getString("message"),
    )
    val declined = emitted[1].params
    assertEquals("failed", declined.getString("status"))
    assertEquals("Card declined by the issuer.", declined.getMap("error")!!.getString("message"))
    val canceled = emitted[2].params
    assertEquals("canceled", canceled.getString("status"))
    assertEquals("Canceled", canceled.getMap("error")!!.getString("code"))
    assertFalse(canceled.getMap("error")!!.hasKey("message"))
    assertTrue(starts.isEmpty())
    bridge.destroy()
  }

  @Test
  fun missingEventDispatcherDropsTheEventWithoutThrowing() {
    val (view, bridge) = view()
    view.id = 42
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    view.getChildAt(0).performClick()
    view.inFlight = true
    bridge.onActivityResult(
      activity,
      PushProvisioningActivityStarter.REQUEST_CODE,
      Activity.RESULT_CANCELED,
      null,
    )
    assertTrue(starts.isEmpty())
    bridge.destroy()
  }

  @Test
  fun realPushStartParcelsTheDescriptionKeyAndBounceFlagIntoTheStarterIntent() {
    IssuingPush.start = ::startPushProvisioning
    val (view, bridge) = view()
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    setCurrentActivity(bridge, activity)
    view.setCardDetails(JavaOnlyMap.of("name", "Ada Lovelace", "description", "Company card"))
    view.setEphemeralKey("{\"secret\":\"ek_test\"}")
    view.setIsBounceProvisioned(true)
    view.getChildAt(0).performClick()

    val started = shadowOf(activity).nextStartedActivityForResult
    assertEquals(PushProvisioningActivityStarter.REQUEST_CODE, started.requestCode)
    assertEquals(PushProvisioningActivity::class.java.name, started.intent.component!!.className)
    val args =
      started.intent.getParcelableExtra<PushProvisioningActivityStarter.Args>("extra_activity_args")!!
    val parcel = Parcel.obtain()
    try {
      args.writeToParcel(parcel, 0)
      parcel.setDataPosition(0)
      assertEquals("Company card", parcel.readString())
      assertEquals(EphemeralKeyProvider::class.java.name, parcel.readString())
      val provider = parcel.readParcelable<EphemeralKeyProvider>(EphemeralKeyProvider::class.java.classLoader)!!
      assertEquals("{\"secret\":\"ek_test\"}", deliveredKey(provider))
      assertEquals(1, parcel.readInt())
      assertEquals(1, parcel.readInt())
    } finally {
      parcel.recycle()
    }
    bridge.destroy()
  }

  @Test
  fun ephemeralKeyProviderDeliversTheKeyAndSurvivesAParcelRoundTrip() {
    val provider = EphemeralKeyProvider("{\"secret\":\"ek_test\"}")
    assertEquals("{\"secret\":\"ek_test\"}", deliveredKey(provider))
    assertEquals(0, provider.describeContents())
    assertEquals(3, EphemeralKeyProvider.CREATOR.newArray(3).size)

    val parcel = Parcel.obtain()
    try {
      provider.writeToParcel(parcel, 0)
      parcel.setDataPosition(0)
      assertEquals("{\"secret\":\"ek_test\"}", deliveredKey(EphemeralKeyProvider.CREATOR.createFromParcel(parcel)))

      parcel.setDataPosition(0)
      parcel.writeString(null)
      parcel.setDataPosition(0)
      assertEquals("", deliveredKey(EphemeralKeyProvider.CREATOR.createFromParcel(parcel)))
    } finally {
      parcel.recycle()
    }
  }

  @Test
  fun displayModeUpdatesTheProvisionButtonStub() {
    val (view, bridge) = view()
    val button = view.getChildAt(0) as ProvisionButton
    assertEquals(DISPLAY_MODE_PRIMARY, button.displayMode)
    view.setAndroidDisplayMode("condensed")
    assertEquals(DISPLAY_MODE_CONDENSED, button.displayMode)
    view.setAndroidDisplayMode("badge")
    assertEquals(DISPLAY_MODE_PRIMARY, button.displayMode)
    bridge.destroy()
  }

  private fun view(): Pair<AddToWalletButtonView, BridgeReactContext> {
    val app = RuntimeEnvironment.getApplication()
    val bridge = BridgeReactContext(app)
    val themed = ThemedReactContext(bridge, app, null, -1)
    return AddToWalletButtonView(themed) to bridge
  }

  private fun setCurrentActivity(
    context: ReactContext,
    activity: Activity?,
  ) {
    val field = ReactContext::class.java.getDeclaredField("mCurrentActivity")
    field.isAccessible = true
    field.set(context, activity?.let { WeakReference(it) })
  }

  private fun deliveredKey(provider: EphemeralKeyProvider): String? {
    var delivered: String? = null
    provider.createEphemeralKey(
      "2024-06-20",
      object : EphemeralKeyUpdateListener {
        override fun onKeyUpdate(stripeResponseJson: String) {
          delivered = stripeResponseJson
        }

        override fun onKeyUpdateFailure(
          responseCode: Int,
          message: String,
        ) = throw AssertionError(message)
      },
    )
    return delivered
  }

  private data class Start(
    val description: String,
    val ephemeralKey: String,
    val isBounceProvisioned: Boolean,
  )
}

private data class Emitted(
  val surfaceId: Int,
  val targetTag: Int,
  val eventName: String,
  val params: WritableMap,
)

private fun unpack(events: List<Event<*>>): List<Emitted> {
  val emitted = mutableListOf<Emitted>()
  val emitter =
    object : RCTModernEventEmitter {
      override fun receiveEvent(
        surfaceId: Int,
        targetTag: Int,
        eventName: String,
        canCoalesceEvent: Boolean,
        customCoalesceKey: Int,
        params: WritableMap?,
        category: Int,
      ) {
        emitted.add(Emitted(surfaceId, targetTag, eventName, params!!))
      }

      override fun receiveEvent(
        surfaceId: Int,
        targetTag: Int,
        eventName: String,
        params: WritableMap?,
      ) = throw AssertionError("legacy receiveEvent")

      @Deprecated("Use the modern receiveEvent")
      override fun receiveEvent(
        targetTag: Int,
        eventName: String,
        params: WritableMap?,
      ) = throw AssertionError("legacy receiveEvent")

      @Deprecated("Dispatch the TouchEvent using EventDispatcher instead")
      override fun receiveTouches(
        eventName: String,
        touches: WritableArray,
        changedIndices: WritableArray,
      ) = throw AssertionError("receiveTouches")
    }
  events.forEach { it.dispatchModern(emitter) }
  return emitted
}
