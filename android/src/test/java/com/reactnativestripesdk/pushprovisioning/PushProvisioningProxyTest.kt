package com.reactnativestripesdk.pushprovisioning

import android.app.Activity
import android.view.ContextThemeWrapper
import androidx.test.core.app.ApplicationProvider
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.google.android.gms.tapandpay.TapAndPayClient
import com.stripe.android.pushProvisioning.PushProvisioningActivity
import com.stripe.android.pushProvisioning.PushProvisioningActivityStarter
import org.junit.After
import org.junit.Assert
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class PushProvisioningProxyTest {
  private val reactApplicationContext =
    BridgeReactContext(
      ApplicationProvider.getApplicationContext(),
    )

  @Test
  fun getApiVersion() {
    Assert.assertEquals(
      "2026-05-27.dahlia",
      PushProvisioningProxy.getApiVersion(),
    )
  }

  @Test
  fun isNFCEnabled() {
    Assert.assertEquals(
      false,
      PushProvisioningProxy.isNFCEnabled(reactApplicationContext),
    )
  }

  @Test
  fun isTokenInWallet() {
    Assert.assertEquals(TapAndPayProxy.isTokenInWallet({}, "4242"), false)
  }

  @Before
  @After
  fun resetTokenizeClient() {
    TapAndPayClient.tokenizeCalls = 0
    TapAndPayClient.tokenizeFailure = null
    TapAndPayClient.lastTokenizeArguments = null
    PushProvisioningProxy.resetForTests()
  }

  @Test
  fun secondTapDoesNotConsumeTheInFlightAttempt() {
    val context = hostContext()
    val view = walletView(context)
    val secondEvents = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(
      context,
      view,
      "Card",
      "{}",
      JavaOnlyMap.of("id", "tok_first"),
      false,
    )
    PushProvisioningProxy.invoke(
      context,
      view,
      "Card",
      "{}",
      JavaOnlyMap.of("id", "tok_second"),
      false,
    ) { secondEvents.add(it) }

    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)

    Assert.assertEquals("Failed", errorCode(secondEvents.single()))
    Assert.assertEquals(1, TapAndPayClient.tokenizeCalls)
    Assert.assertEquals("tok_first", TapAndPayClient.lastTokenizeArguments?.get(1))
    context.destroy()
  }

  @Test
  fun thrownTokenizeDispatchesFailed() {
    TapAndPayClient.tokenizeFailure = IllegalStateException("wallet rejected the token")
    val context = hostContext()
    val view = walletView(context)
    val events = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(
      context,
      view,
      "Card",
      "{}",
      JavaOnlyMap.of("id", "tok_throw"),
      false,
    ) { events.add(it) }

    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)

    Assert.assertEquals(1, TapAndPayClient.tokenizeCalls)
    val failed = events.last()
    Assert.assertEquals("Failed", errorCode(failed))
    Assert.assertEquals("wallet rejected the token", errorMessage(failed))
    context.destroy()
  }

  @Test
  fun systemBackAndNullIntentErrorCompleteAndDoNotTokenize() {
    val context = hostContext()
    val view = walletView(context)
    val canceled = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", JavaOnlyMap.of("id", "tok_back"), false) {
      canceled.add(it)
    }
    deliverProvisioningResult(context, Activity.RESULT_CANCELED, null)
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)

    Assert.assertEquals("Canceled", errorCode(canceled.last()))
    Assert.assertEquals("The user canceled push provisioning.", errorMessage(canceled.last()))
    Assert.assertEquals(0, TapAndPayClient.tokenizeCalls)

    val failed = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", JavaOnlyMap.of("id", "tok_null"), false) {
      failed.add(it)
    }
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_ERROR, null)
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)

    Assert.assertEquals("Failed", errorCode(failed.last()))
    Assert.assertEquals("Push provisioning failed.", errorMessage(failed.last()))
    Assert.assertEquals(0, TapAndPayClient.tokenizeCalls)
    context.destroy()
  }

  @Test
  fun tokenizeResultOkEmitsNoError() {
    val context = hostContext()
    val view = walletView(context)
    val events = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", JavaOnlyMap.of("id", "tok_ok"), false) {
      events.add(it)
    }
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)
    deliverTokenizeResult(context, Activity.RESULT_OK)

    Assert.assertEquals(1, TapAndPayClient.tokenizeCalls)
    Assert.assertNull(events.last())
    context.destroy()
  }

  @Test
  fun tokenizeResultNotOkEmitsVerifyIdentityFailure() {
    val context = hostContext()
    val view = walletView(context)
    val events = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", JavaOnlyMap.of("id", "tok_bad"), false) {
      events.add(it)
    }
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)
    deliverTokenizeResult(context, Activity.RESULT_CANCELED)

    Assert.assertEquals("Failed", errorCode(events.last()))
    Assert.assertEquals("Failed to verify identity.", errorMessage(events.last()))
    context.destroy()
  }

  @Test
  fun nullTokenResolvesSuccessWithoutTokenize() {
    val context = hostContext()
    val view = walletView(context)
    val events = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", null, false) { events.add(it) }
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)

    Assert.assertEquals(0, TapAndPayClient.tokenizeCalls)
    Assert.assertNull(events.last())
    context.destroy()
  }

  @Test
  fun blankTokenIdResolvesMissingId() {
    val context = hostContext()
    val view = walletView(context)
    val events = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", JavaOnlyMap.of("id", ""), false) {
      events.add(it)
    }
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)

    Assert.assertEquals(0, TapAndPayClient.tokenizeCalls)
    Assert.assertEquals("Failed", errorCode(events.last()))
    Assert.assertEquals(
      "Token object passed to `<AddToWalletButton />` is missing the `id` field.",
      errorMessage(events.last()),
    )
    context.destroy()
  }

  @Test
  fun resultErrorIntentResolvesStarterError() {
    val context = hostContext()
    val view = walletView(context)
    val events = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", JavaOnlyMap.of("id", "tok_err"), false) {
      events.add(it)
    }
    val errorCodeEnum =
      Class.forName("com.stripe.android.pushProvisioning.PushProvisioningActivity\$f").enumConstants.first()
    val data =
      android.content.Intent().apply {
        putExtra("errorCode", errorCodeEnum as java.io.Serializable)
        putExtra("errorMessage", "card was declined")
      }
    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_ERROR, data)

    Assert.assertEquals(0, TapAndPayClient.tokenizeCalls)
    Assert.assertEquals(errorCodeEnum.toString(), errorCode(events.last()))
    Assert.assertEquals("card was declined", errorMessage(events.last()))
    context.destroy()
  }

  @Test
  fun missingActivityResolvesRetryableFailure() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val view = walletView(context)
    val events = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", JavaOnlyMap.of("id", "tok_no_activity"), false) {
      events.add(it)
    }

    Assert.assertNull(context.currentActivity)
    Assert.assertEquals(0, TapAndPayClient.tokenizeCalls)
    Assert.assertEquals("Failed", errorCode(events.single()))
    Assert.assertEquals("Activity doesn't exist yet. You can safely retry.", errorMessage(events.single()))

    val retryEvents = mutableListOf<WritableMap?>()
    PushProvisioningProxy.invoke(context, view, "Card", "{}", JavaOnlyMap.of("id", "tok_retry"), false) {
      retryEvents.add(it)
    }
    Assert.assertEquals("Failed", errorCode(retryEvents.single()))
    Assert.assertEquals("Activity doesn't exist yet. You can safely retry.", errorMessage(retryEvents.single()))

    deliverProvisioningResult(context, PushProvisioningActivity.RESULT_OK, null)
    Assert.assertEquals(0, TapAndPayClient.tokenizeCalls)
    context.destroy()
  }

  private fun deliverProvisioningResult(
    context: BridgeReactContext,
    resultCode: Int,
    data: android.content.Intent?,
  ) {
    context.onActivityResult(
      Robolectric.buildActivity(Activity::class.java).get(),
      PushProvisioningActivityStarter.REQUEST_CODE,
      resultCode,
      data,
    )
  }

  private fun deliverTokenizeResult(
    context: BridgeReactContext,
    resultCode: Int,
  ) {
    context.onActivityResult(
      Robolectric.buildActivity(Activity::class.java).get(),
      TapAndPayProxy.REQUEST_CODE_TOKENIZE,
      resultCode,
      null,
    )
  }

  private fun errorCode(event: WritableMap?): String? = event?.getMap("error")?.getString("code")

  private fun errorMessage(event: WritableMap?): String? = event?.getMap("error")?.getString("message")

  private fun hostContext(): BridgeReactContext {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(Robolectric.buildActivity(Activity::class.java).setup().get())
    return context
  }

  private fun walletView(context: BridgeReactContext): AddToWalletButtonView {
    val themed =
      ContextThemeWrapper(
        context,
        com.google.android.material.R.style.Theme_MaterialComponents_Light,
      )
    return AddToWalletButtonView(ThemedReactContext(context, themed, null, -1))
  }
}
