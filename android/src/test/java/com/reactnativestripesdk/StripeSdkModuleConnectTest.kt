package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableArray
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripeSdkModuleConnectTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())

  @Test
  fun systemInfoIncludesTheApplicationId() {
    val module = StripeSdkModule(context)

    @Suppress("UNCHECKED_CAST")
    val systemInfo = module.constants!!["SYSTEM_INFO"] as Map<String, Any>

    assertThat(systemInfo["applicationId"]).isEqualTo(context.packageName)
  }

  @Test
  fun openingAnAuthenticatedWebViewDiscardsUrlsStoredBefore() {
    val module = StripeSdkModule(context)
    StripeSdkModule.storeStripeConnectDeepLink("stripe-connect://${context.packageName}/old")
    module.storeStripeConnectDeepLink("stripe-connect://${context.packageName}/old", FakePromise())

    module.openAuthenticatedWebView("id", "https://example.com", FakePromise())

    val polled = FakePromise()
    module.pollAndClearPendingStripeConnectUrls(polled)
    val urls = polled.resolveCalls.takeItem().value as ReadableArray
    assertThat(urls.size()).isEqualTo(0)
    val instanceUrls: List<String> = ReflectionHelpers.getField(module, "pendingStripeConnectUrls")
    assertThat(instanceUrls).isEmpty()
  }
}
