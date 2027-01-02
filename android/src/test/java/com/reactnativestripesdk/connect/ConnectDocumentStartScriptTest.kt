package com.reactnativestripesdk.connect

import android.view.ContextThemeWrapper
import android.webkit.WebView
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativestripesdk.EventDispatcherBridgeReactContext
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class ConnectDocumentStartScriptTest {
  private val installs = mutableListOf<Install>()
  private val removals = mutableListOf<Any?>()
  private var nextHandler: Any? = Any()

  private data class Install(
    val webView: WebView,
    val script: String,
    val origin: String,
  )

  @Before
  fun setUp() {
    DisplayMetricsHolder.initDisplayMetricsIfNotInitialized(RuntimeEnvironment.getApplication())
    ConnectDocumentStartScript.backend =
      object : ConnectDocumentStartScript.Backend {
        override fun install(
          webView: WebView,
          script: String,
          origin: String,
        ): Any? {
          installs.add(Install(webView, script, origin))
          return nextHandler
        }

        override fun remove(handler: Any?) {
          removals.add(handler)
        }
      }
  }

  @After
  fun tearDown() {
    ConnectDocumentStartScript.backend = productionBackend
  }

  @Test
  fun contentInsetView_registersTheScriptForTheConnectOriginWhenTheWebViewIsAdded() {
    val (view, webView, context) = contentInsetFixture()
    try {
      view.connectJsOrigin = ORIGIN
      view.injectedObjectScript = SCRIPT
      view.addView(webView)

      assertEquals(1, installs.size)
      assertSame(webView, installs[0].webView)
      assertEquals(SCRIPT, installs[0].script)
      assertEquals(ORIGIN, installs[0].origin)
    } finally {
      context.destroy()
    }
  }

  @Test
  fun contentInsetView_doesNotRegisterWithoutTheConnectOrigin() {
    val (view, webView, context) = contentInsetFixture()
    try {
      view.injectedObjectScript = SCRIPT
      view.addView(webView)

      assertEquals(0, installs.size)
    } finally {
      context.destroy()
    }
  }

  @Test
  fun contentInsetView_replacesTheScriptWhenItsContentChanges() {
    val (view, webView, context) = contentInsetFixture()
    try {
      view.connectJsOrigin = ORIGIN
      view.injectedObjectScript = SCRIPT
      view.addView(webView)
      val firstHandler = nextHandler
      nextHandler = Any()

      view.injectedObjectScript = "$SCRIPT\n// updated"

      assertEquals(2, installs.size)
      assertEquals("$SCRIPT\n// updated", installs[1].script)
      assertEquals(listOf(firstHandler), removals)
    } finally {
      context.destroy()
    }
  }

  @Test
  fun inlineHostView_registersTheScriptForTheConnectOriginWhenTheWebViewIsAdded() {
    val (view, webView, context) = inlineHostFixture()
    try {
      view.connectJsOrigin = ORIGIN
      view.injectedObjectScript = SCRIPT
      view.addView(webView)

      assertEquals(1, installs.size)
      assertSame(webView, installs[0].webView)
      assertEquals(SCRIPT, installs[0].script)
      assertEquals(ORIGIN, installs[0].origin)
    } finally {
      context.destroy()
    }
  }

  @Test
  fun installer_returnsNullWhenDocumentStartScriptsAreUnsupported() {
    ConnectDocumentStartScript.backend = productionBackend
    val webView = WebView(RuntimeEnvironment.getApplication())

    // Robolectric's WebView does not support DOCUMENT_START_SCRIPT, so this is the fallback path.
    assertNull(ConnectDocumentStartScript.install(webView, SCRIPT, ORIGIN))
  }

  private fun contentInsetFixture():
    Triple<ConnectContentInsetView, WebView, ReactApplicationContext> {
    val (themedContext, bridgeContext) = reactContext()
    val view = ConnectContentInsetView(themedContext)
    return Triple(view, WebView(themedContext), bridgeContext)
  }

  private fun inlineHostFixture():
    Triple<ConnectInlineHostView, WebView, ReactApplicationContext> {
    val (themedContext, bridgeContext) = reactContext()
    val view = ConnectInlineHostView(themedContext)
    return Triple(view, WebView(themedContext), bridgeContext)
  }

  private fun reactContext(): Pair<ThemedReactContext, ReactApplicationContext> {
    val app = RuntimeEnvironment.getApplication()
    val bridgeContext = EventDispatcherBridgeReactContext(app)
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    return ThemedReactContext(bridgeContext, themed, null, -1) to bridgeContext
  }

  companion object {
    private const val ORIGIN = "https://connect-js.stripe.com"
    private const val SCRIPT = "window.__connectInit = true;"
    private val productionBackend = ConnectDocumentStartScript.backend
  }
}
