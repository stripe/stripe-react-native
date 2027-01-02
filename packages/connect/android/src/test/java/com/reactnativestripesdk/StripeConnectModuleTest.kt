package com.reactnativestripesdk

import android.os.Looper
import android.view.View
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableArray
import com.google.common.truth.Truth.assertThat
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripeConnectModuleTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())

  @Before
  fun clearStoredUrls() {
    StripeConnectModule.retrieveAndClearPendingUrls()
  }

  @Test
  fun constantsIncludeTheApplicationId() {
    val module = StripeConnectModule(context)

    assertThat(module.constants!!["applicationId"]).isEqualTo(context.packageName)
  }

  @Test
  fun openingAnAuthenticatedWebViewDiscardsUrlsStoredBeforeButKeepsLaterOnes() {
    val module = StripeConnectModule(context)
    context.onHostResume(Robolectric.buildActivity(FakeReactActivity::class.java).get())
    val oldUrl = "stripe-connect://${context.packageName}/old"
    val newUrl = "stripe-connect://${context.packageName}/new"
    StripeConnectModule.storeStripeConnectDeepLink(oldUrl)

    val opened = FakePromise()
    module.openAuthenticatedWebView("id", "https://example.com", opened)
    shadowOf(Looper.getMainLooper()).idle()
    assertThat(opened.resolveCalls.takeItem().value).isNull()

    StripeConnectModule.storeStripeConnectDeepLink(newUrl)
    val polled = FakePromise()
    module.pollAndClearPendingStripeConnectUrls(polled)
    val urls = polled.resolveCalls.takeItem().value as ReadableArray
    assertThat(urls.toArrayList()).containsExactly(newUrl)

    context.onHostPause()
    context.onHostDestroy()
  }

  private class FakeReactActivity : ReactActivity() {
    // Not mounted; only needs to be the current activity.
    override fun <T : View> findViewById(id: Int): T? = null
  }
}
