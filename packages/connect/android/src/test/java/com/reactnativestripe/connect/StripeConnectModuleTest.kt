package com.reactnativestripe.connect

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Looper
import androidx.core.content.FileProvider
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.google.common.truth.Truth.assertThat
import com.stripe.examplestripeconnect.MainActivity
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.io.File
import java.net.ServerSocket
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class StripeConnectModuleTest {
  private val app = RuntimeEnvironment.getApplication()
  private val context = BridgeReactContext(app)
  private val module = StripeConnectModule(context)
  private val exportsDir = File(app.cacheDir, "stripe-exports")

  @Before
  fun resetAuthState() {
    StripeConnectAuth.retrieveAndClearPendingUrls()
    StripeConnectAuth.isAuthWebViewActive = false
    exportsDir.deleteRecursively()
    clearFileProviderRoots()
    MainActivity.urls = emptyList()
  }

  @After
  fun clearAuthState() {
    resetAuthState()
  }

  @Test
  fun deepLinksRoundTripThroughThePendingQueue() {
    StripeConnectAuth.storeStripeConnectDeepLink("stripe-connect://interceptor")
    val store = LatchPromise()
    module.storeStripeConnectDeepLink("stripe-connect://module", store)
    assertThat(store.await()).isNull()

    val poll = LatchPromise()
    module.pollAndClearPendingStripeConnectUrls(poll)
    assertThat((poll.await() as ReadableArray).toArrayList())
      .containsExactly("stripe-connect://interceptor", "stripe-connect://module")
      .inOrder()

    val second = LatchPromise()
    module.pollAndClearPendingStripeConnectUrls(second)
    assertThat((second.await() as ReadableArray).size()).isEqualTo(0)
  }

  @Test
  fun pollAppendsUrlsFromTheDeprecatedMainActivityHook() {
    StripeConnectAuth.storeStripeConnectDeepLink("stripe-connect://interceptor")
    MainActivity.urls = listOf("stripe-connect://main-activity")

    val poll = LatchPromise()
    module.pollAndClearPendingStripeConnectUrls(poll)
    assertThat((poll.await() as ReadableArray).toArrayList())
      .containsExactly("stripe-connect://interceptor", "stripe-connect://main-activity")
      .inOrder()
  }

  @Test
  fun authWebViewDeepLinkHandledClearsTheActiveSession() {
    StripeConnectAuth.isAuthWebViewActive = true
    val handled = LatchPromise()
    module.authWebViewDeepLinkHandled("auth-1", handled)
    assertThat(handled.await()).isNull()
    assertThat(StripeConnectAuth.isAuthWebViewActive).isFalse()
  }

  @Test
  fun openAuthenticatedWebViewResolvesAnErrorWithoutAnActivity() {
    val promise = LatchPromise()
    module.openAuthenticatedWebView("auth-1", "https://connect.stripe.com/auth", promise)
    val error = (promise.await() as ReadableMap).getMap("error")
    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message")).contains("Activity doesn't exist")
    assertThat(StripeConnectAuth.isAuthWebViewActive).isFalse()
  }

  @Test
  fun openAuthenticatedWebViewLaunchesACustomTabWhenAnActivityIsResumed() {
    val activity = resumeActivity()
    val promise = LatchPromise()
    module.openAuthenticatedWebView("auth-2", "https://connect.stripe.com/auth", promise)
    assertThat(promise.await()).isNull()
    assertThat(StripeConnectAuth.isAuthWebViewActive).isTrue()

    val launched = shadowOf(activity).nextStartedActivity
    assertThat(launched.action).isEqualTo(Intent.ACTION_VIEW)
    assertThat(launched.data).isEqualTo(Uri.parse("https://connect.stripe.com/auth"))

    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(61))
    assertThat(StripeConnectAuth.isAuthWebViewActive).isFalse()
  }

  @Test
  fun openAuthenticatedWebViewResolvesAnErrorWhenNoBrowserCanOpenTheUrl() {
    val activity = resumeActivity()
    shadowOf(app).checkActivities(true)
    val promise = LatchPromise()
    module.openAuthenticatedWebView("auth-3", "https://connect.stripe.com/auth", promise)
    val error = (promise.await() as ReadableMap).getMap("error")
    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message")).isNotEmpty()
    assertThat(StripeConnectAuth.isAuthWebViewActive).isFalse()
    assertThat(shadowOf(activity).nextStartedActivity).isNull()
  }

  @Test
  fun downloadAndShareFileReportsANetworkFailure() {
    val promise = LatchPromise()
    module.downloadAndShareFile("http://127.0.0.1:9/missing.csv", "export.csv", promise)
    val result = promise.await() as ReadableMap
    assertThat(result.getBoolean("success")).isFalse()
    assertThat(result.getString("error")).isEqualTo("DownloadFailed")
  }

  @Test
  fun downloadAndShareFileReportsAnHttpErrorStatus() {
    serve("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n") { port ->
      val promise = LatchPromise()
      module.downloadAndShareFile("http://127.0.0.1:$port/export.csv", "export.csv", promise)
      val result = promise.await() as ReadableMap
      assertThat(result.getBoolean("success")).isFalse()
      assertThat(result.getString("error")).isEqualTo("NetworkError")
      assertThat(result.getString("message")).isEqualTo("HTTP 404")
    }
  }

  @Test
  fun downloadAndShareFileSavesTheCsvUnderTheExportsCache() {
    resumeActivity()
    serve(okResponse("a,b\n")) { port ->
      val promise = LatchPromise()
      module.downloadAndShareFile("http://127.0.0.1:$port/export.csv", "export.csv", promise)
      assertThat((promise.await() as ReadableMap).getBoolean("success")).isTrue()
    }
    val saved = exportsDir.listFiles().orEmpty()
    assertThat(saved).hasLength(1)
    assertThat(saved.single().name).endsWith(".csv")
    assertThat(saved.single().readText()).isEqualTo("a,b\n")
  }

  @Test
  fun downloadAndShareFileOpensTheShareChooserForTheSavedCsv() {
    val activity = resumeActivity()
    serve(okResponse("a,b\n")) { port ->
      val promise = LatchPromise()
      module.downloadAndShareFile("http://127.0.0.1:$port/export.csv", "export.csv", promise)
      assertThat((promise.await() as ReadableMap).getBoolean("success")).isTrue()
    }

    val chooser = shadowOf(activity).nextStartedActivity
    assertThat(chooser.action).isEqualTo(Intent.ACTION_CHOOSER)
    @Suppress("DEPRECATION")
    val share = chooser.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)!!
    assertThat(share.action).isEqualTo(Intent.ACTION_SEND)
    assertThat(share.type).isEqualTo("text/csv")
    @Suppress("DEPRECATION")
    val stream = share.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)!!
    assertThat(stream.authority).isEqualTo("${app.packageName}.stripeconnect.fileprovider")
  }

  @Test
  fun downloadAndShareFileDeletesTheSharedCsvAfterTheCleanupDelay() {
    resumeActivity()
    serve(okResponse("a,b\n")) { port ->
      val promise = LatchPromise()
      module.downloadAndShareFile("http://127.0.0.1:$port/export.csv", "export.csv", promise)
      assertThat((promise.await() as ReadableMap).getBoolean("success")).isTrue()
    }
    assertThat(exportsDir.listFiles().orEmpty()).hasLength(1)

    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(3))
    assertThat(exportsDir.listFiles().orEmpty()).isEmpty()
  }

  @Test
  fun downloadAndShareFileReportsAMissingActivityAfterTheDownload() {
    serve(okResponse("a,b\n")) { port ->
      val promise = LatchPromise()
      module.downloadAndShareFile("http://127.0.0.1:$port/export.csv", "export.csv", promise)
      val result = promise.await() as ReadableMap
      assertThat(result.getBoolean("success")).isFalse()
      assertThat(result.getString("error")).isEqualTo("NoActivity")
    }
  }

  @Test
  fun downloadAndShareFileReportsAShareFailureWhenNoAppCanShare() {
    val activity = resumeActivity()
    shadowOf(app).checkActivities(true)
    serve(okResponse("a,b\n")) { port ->
      val promise = LatchPromise()
      module.downloadAndShareFile("http://127.0.0.1:$port/export.csv", "export.csv", promise)
      val result = promise.await() as ReadableMap
      assertThat(result.getBoolean("success")).isFalse()
      assertThat(result.getString("error")).isEqualTo("ShareFailed")
      assertThat(result.getString("message")).isNotEmpty()
    }
    assertThat(shadowOf(activity).nextStartedActivity).isNull()
  }

  @Test
  fun theInterceptorActivityQueuesStripeConnectLinksAndFinishes() {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("stripe-connect://return?state=1"))
    val activity =
      Robolectric.buildActivity(StripeConnectDeepLinkInterceptorActivity::class.java, intent).create().get()
    assertThat(activity.isFinishing).isTrue()
    assertThat(StripeConnectAuth.retrieveAndClearPendingUrls()).containsExactly("stripe-connect://return?state=1")
  }

  @Test
  fun theInterceptorActivityIgnoresOtherSchemes() {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com/return"))
    val activity =
      Robolectric.buildActivity(StripeConnectDeepLinkInterceptorActivity::class.java, intent).create().get()
    assertThat(activity.isFinishing).isTrue()
    assertThat(StripeConnectAuth.retrieveAndClearPendingUrls()).isEmpty()
  }

  private fun resumeActivity(): Activity {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    context.onHostResume(activity)
    assertThat(context.currentActivity).isSameInstanceAs(activity)
    return activity
  }

  // FileProvider caches path roots per authority in a static map, but Robolectric
  // gives every test a fresh cache dir, so a root cached by an earlier test
  // rejects files saved by the next one.
  private fun clearFileProviderRoots() {
    val cache = FileProvider::class.java.getDeclaredField("sCache").apply { isAccessible = true }
    val roots = cache.get(null) as MutableMap<*, *>
    synchronized(roots) { roots.clear() }
  }

  private fun okResponse(body: String) =
    "HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n$body"

  private fun serve(
    response: String,
    block: (port: Int) -> Unit,
  ) {
    val server = ServerSocket(0)
    val responder =
      Thread {
        server.accept().use { socket ->
          socket.getOutputStream().write(response.toByteArray())
        }
      }
    responder.start()
    try {
      block(server.localPort)
    } finally {
      server.close()
      responder.join(1000)
    }
  }
}

private class LatchPromise : Promise {
  private val latch = CountDownLatch(1)
  private var value: Any? = null

  fun await(): Any? {
    val start = System.nanoTime()
    while (latch.count > 0 && System.nanoTime() - start < TimeUnit.SECONDS.toNanos(8)) {
      shadowOf(Looper.getMainLooper()).idle()
      if (latch.count == 0L) break
      Thread.sleep(25)
    }
    assertThat(latch.count).isEqualTo(0)
    return value
  }

  override fun resolve(value: Any?) {
    this.value = value
    latch.countDown()
  }

  override fun reject(
    code: String?,
    message: String?,
  ) = unexpected()

  override fun reject(
    code: String?,
    throwable: Throwable?,
  ) = unexpected()

  override fun reject(
    code: String?,
    message: String?,
    throwable: Throwable?,
  ) = unexpected()

  override fun reject(throwable: Throwable) = unexpected()

  override fun reject(
    throwable: Throwable,
    userInfo: WritableMap,
  ) = unexpected()

  override fun reject(
    code: String?,
    userInfo: WritableMap,
  ) = unexpected()

  override fun reject(
    code: String?,
    throwable: Throwable?,
    userInfo: WritableMap,
  ) = unexpected()

  override fun reject(
    code: String?,
    message: String?,
    userInfo: WritableMap,
  ) = unexpected()

  override fun reject(
    code: String?,
    message: String?,
    throwable: Throwable?,
    userInfo: WritableMap?,
  ) = unexpected()

  @Deprecated("Use reject(code, message) instead.")
  override fun reject(message: String) = unexpected()

  private fun unexpected(): Unit = throw AssertionError("Connect resolves errors on the promise")
}
