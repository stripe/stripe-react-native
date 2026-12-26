package com.reactnativestripesdk

import android.net.Uri
import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.reactnativestripe.core.StripeSdkModule
import com.reactnativestripe.core.StripeURLCallbackHandler
import com.reactnativestripe.core.StripeURLCallbackListener
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class StripeURLCallbackTest {
  @After
  fun tearDown() {
    StripeURLCallbackHandler.clear()
  }

  @Test
  fun handleURLCallback_resolvesTrueWhenListenerHandlesReturnUrl() {
    val returnUrl = Uri.parse("myapp://safepay")
    var handledUrl: Uri? = null
    val listener =
      StripeURLCallbackListener { url ->
        handledUrl = url
        true
      }
    StripeURLCallbackHandler.register(listener, returnUrl)

    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("myapp://safepay?redirect_status=succeeded", promise)
    shadowOf(Looper.getMainLooper()).idle()

    assertEquals(true, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
    assertNotNull(handledUrl)
    assertEquals("safepay", handledUrl?.host)
  }

  @Test
  fun handleURLCallback_resolvesFalseWhenNoListenerHandlesUrl() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("myapp://return", promise)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
  }

  @Test
  fun handleURLCallback_resolvesFalseForUnparseableUrl() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("not-a-url", promise)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
  }

  @Test
  fun handleURLCallback_resolvesFalseForBlankUrl() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("", promise)
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
  }

  @Test
  fun handleURLCallback_resolvesTrueWhenQueryBearingReturnUrlMatches() {
    val returnUrl = Uri.parse("myapp://safepay?client_secret=seti_123")
    var handledUrl: Uri? = null
    val listener =
      StripeURLCallbackListener { url ->
        handledUrl = url
        true
      }
    StripeURLCallbackHandler.register(listener, returnUrl)

    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback(
      "myapp://safepay?client_secret=seti_123&redirect_status=succeeded",
      promise,
    )
    shadowOf(Looper.getMainLooper()).idle()

    assertEquals(true, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
    assertNotNull(handledUrl)
    assertEquals("seti_123", handledUrl?.getQueryParameter("client_secret"))
  }

  @Test
  fun handleURLCallback_resolvesFalseWhenQueryBearingReturnUrlMismatches() {
    val returnUrl = Uri.parse("myapp://safepay?client_secret=seti_123")
    var invoked = false
    val listener =
      StripeURLCallbackListener {
        invoked = true
        true
      }
    StripeURLCallbackHandler.register(listener, returnUrl)

    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("myapp://safepay?client_secret=seti_other", promise)
    shadowOf(Looper.getMainLooper()).idle()

    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
    assertFalse(invoked)
  }

  @Test
  fun handleURLCallback_resolvesFalseWhenListenerReturnsFalse() {
    val returnUrl = Uri.parse("myapp://safepay")
    var invoked = false
    val listener =
      StripeURLCallbackListener {
        invoked = true
        false
      }
    StripeURLCallbackHandler.register(listener, returnUrl)

    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("myapp://safepay?redirect_status=succeeded", promise)
    shadowOf(Looper.getMainLooper()).idle()

    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
    assertEquals(true, invoked)
  }

  @Test
  fun handleURLCallback_doesNotInvokeListenerWhenIncomingUrlMismatches() {
    val returnUrl = Uri.parse("myapp://safepay")
    var invoked = false
    val listener =
      StripeURLCallbackListener {
        invoked = true
        true
      }
    StripeURLCallbackHandler.register(listener, returnUrl)

    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("otherapp://return", promise)
    shadowOf(Looper.getMainLooper()).idle()

    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
    assertFalse(invoked)
  }

  @Test
  fun handleURLCallback_resolvesFalseWhenListenerThrows() {
    val returnUrl = Uri.parse("myapp://safepay")
    val listener =
      StripeURLCallbackListener {
        throw IllegalStateException("listener failed")
      }
    StripeURLCallbackHandler.register(listener, returnUrl)

    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    module.handleURLCallback("myapp://safepay", promise)
    shadowOf(Looper.getMainLooper()).idle()

    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
  }
}
