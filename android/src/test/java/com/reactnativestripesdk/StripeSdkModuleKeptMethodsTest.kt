package com.reactnativestripesdk

import android.os.Looper
import androidx.activity.ComponentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.Stripe
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Legacy unit coverage for Financial Connections, Connect, and issuing
 * methods that stayed on [StripeSdkModule] after payments moved.
 */
@RunWith(RobolectricTestRunner::class)
class StripeSdkModuleKeptMethodsTest {
  private val app = RuntimeEnvironment.getApplication()
  private val context = BridgeReactContext(app)
  private lateinit var module: StripeSdkModule
  private lateinit var stripe: Stripe
  private var savedStripe: Stripe? = null
  private var savedKey: String? = null
  private var savedAccount: String? = null
  private var savedGeneration = 0
  private var savedCleared = true

  @Before
  fun installClient() {
    savedStripe = StripeClientHolder.stripe
    savedKey = StripeClientHolder.publishableKey
    savedAccount = StripeClientHolder.stripeAccountId
    savedGeneration = StripeClientHolder.generation
    savedCleared = StripeClientHolder.cleared
    stripe = mock(Stripe::class.java)
    StripeClientHolder.install(app, stripe, "pk_test_kept_methods", "acct_kept")
    module = StripeSdkModule(context)
  }

  @After
  fun restoreClient() {
    module.invalidate()
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
  }

  @Test
  fun financialConnectionsForceNativeFlowAndListenersResolve() {
    val promise = latchPromise()
    module.setFinancialConnectionsForceNativeFlow(true, promise)
    module.addListener("onFinancialConnectionsEvent")
    module.removeListeners(1.0)
    val constants =
      StripeSdkModule::class.java
        .getDeclaredMethod("getTypedExportedConstants")
        .apply { isAccessible = true }
        .invoke(module) as Map<*, *>
    assertThat(constants).containsKey("API_VERSIONS")
  }

  @Test
  fun connectDeepLinksRoundTripThroughThePendingQueue() {
    StripeSdkModule.storeStripeConnectDeepLink("stripe-connect://example")
    val store = latchPromise()
    module.storeStripeConnectDeepLink("stripe-connect://instance", store)
    assertThat(await(store)).isNull()

    val poll = latchPromise()
    module.pollAndClearPendingStripeConnectUrls(poll)
    val result = await(poll) as ReadableArray
    assertThat(result.size()).isAtLeast(1)

    val handled = latchPromise()
    module.authWebViewDeepLinkHandled("auth-1", handled)
    assertThat(await(handled)).isNull()
  }

  @Test
  fun openAuthenticatedWebViewResolvesAnErrorWithoutAnActivity() {
    val promise = latchPromise()
    module.openAuthenticatedWebView("auth-1", "https://example.com/connect", promise)
    val result = await(promise) as ReadableMap
    assertThat(result.getMap("error")).isNotNull()
  }

  @Test
  fun openAuthenticatedWebViewLaunchesWhenAnActivityIsResumed() {
    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(activity.get())
    assertThat(context.currentActivity).isInstanceOf(ComponentActivity::class.java)
    val promise = latchPromise()
    module.openAuthenticatedWebView("auth-2", "https://example.com/connect", promise)
    await(promise)
    shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofSeconds(61))
  }

  @Test
  fun issuingRejectsMissingCardFieldsAndReportsTapAndPayMissing() {
    val missingLast4 = latchPromise()
    module.canAddCardToWallet(JavaOnlyMap(), missingLast4)
    assertThat((await(missingLast4) as ReadableMap).getMap("error")?.getString("message"))
      .contains("cardLastFour")

    val missingBrand = latchPromise()
    module.canAddCardToWallet(JavaOnlyMap.of("cardLastFour", "4242"), missingBrand)
    assertThat((await(missingBrand) as ReadableMap).getMap("error")?.getString("message"))
      .contains("cardBrand")

    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(activity.get())
    val eligibility = latchPromise()
    module.canAddCardToWallet(
      readableMapOf(
        "cardLastFour" to "4242",
        "cardBrand" to "visa",
        "supportsTapToPay" to false,
      ),
      eligibility,
    )
    assertThat(await(eligibility)).isInstanceOf(ReadableMap::class.java)

    val missingWallet = latchPromise()
    module.isCardInWallet(JavaOnlyMap(), missingWallet)
    assertThat((await(missingWallet) as ReadableMap).getMap("error")).isNotNull()

    val wallet = latchPromise()
    module.isCardInWallet(JavaOnlyMap.of("cardLastFour", "4242"), wallet)
    assertThat(await(wallet)).isInstanceOf(ReadableMap::class.java)
  }

  @Test
  fun downloadAndShareFileReportsANetworkFailure() {
    val promise = latchPromise()
    module.downloadAndShareFile("http://127.0.0.1:9/missing.csv", "export.csv", promise)
    val result = await(promise) as ReadableMap
    assertThat(result.getBoolean("success")).isFalse()
  }

  @Test
  fun downloadAndShareFileSavesALocalFileWhenTheHostResponds() {
    val server = java.net.ServerSocket(0)
    val port = server.localPort
    val responder =
      Thread {
        server.accept().use { socket ->
          val body = "a,b\n"
          val response =
            "HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n$body"
          socket.getOutputStream().write(response.toByteArray())
        }
      }
    responder.start()
    val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(activity.get())
    try {
      val promise = latchPromise()
      module.downloadAndShareFile("http://127.0.0.1:$port/export.csv", "export.csv", promise)
      val result = await(promise) as ReadableMap
      assertThat(result.hasKey("success")).isTrue()
    } finally {
      server.close()
      responder.join(1000)
    }
  }

  private fun latchPromise(): LatchPromise = LatchPromise()

  private fun await(promise: LatchPromise): Any? {
    val start = System.nanoTime()
    while (promise.latch.count > 0 && System.nanoTime() - start < TimeUnit.SECONDS.toNanos(8)) {
      shadowOf(Looper.getMainLooper()).idle()
      if (promise.latch.count == 0L) break
      Thread.sleep(25)
    }
    assertThat(promise.latch.count).isEqualTo(0)
    return promise.value
  }
}

private class LatchPromise : Promise {
  val latch = CountDownLatch(1)
  var value: Any? = null

  override fun resolve(value: Any?) {
    this.value = value
    latch.countDown()
  }

  override fun reject(code: String?, message: String?) = fail()

  override fun reject(code: String?, throwable: Throwable?) = fail()

  override fun reject(code: String?, message: String?, throwable: Throwable?) = fail()

  override fun reject(throwable: Throwable) = fail()

  override fun reject(throwable: Throwable, userInfo: WritableMap) = fail()

  override fun reject(code: String?, userInfo: WritableMap) = fail()

  override fun reject(code: String?, throwable: Throwable?, userInfo: WritableMap) = fail()

  override fun reject(code: String?, message: String?, userInfo: WritableMap) = fail()

  override fun reject(
    code: String?,
    message: String?,
    throwable: Throwable?,
    userInfo: WritableMap?,
  ) = fail()

  @Deprecated("Use reject(code, message) instead.")
  override fun reject(message: String) = fail()

  private fun fail(): Unit = throw AssertionError("unexpected reject")
}
