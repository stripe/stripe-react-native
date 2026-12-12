package com.reactnativestripe.connect

import android.app.Activity
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.annotations.ReactModule
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.UUID

object StripeConnectAuth {
  private const val TAG = "StripeConnectAuth"
  private const val AUTH_WEBVIEW_FALLBACK_TIMEOUT_MS = 60_000L
  private const val FILE_CLEANUP_DELAY_MS = 3_000L

  private val pendingConnectUrls = mutableListOf<String>()
  private val urlsLock = Any()

  @Volatile
  var isAuthWebViewActive: Boolean = false

  fun storeStripeConnectDeepLink(url: String) {
    synchronized(urlsLock) {
      pendingConnectUrls.add(url)
    }
  }

  fun retrieveAndClearPendingUrls(): List<String> {
    synchronized(urlsLock) {
      val urls = pendingConnectUrls.toList()
      pendingConnectUrls.clear()
      return urls
    }
  }

  fun openAuthenticatedWebView(
    reactContext: ReactApplicationContext,
    url: String,
    promise: Promise,
  ) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.resolve(missingActivityError())
      return
    }
    isAuthWebViewActive = true
    UiThreadUtil.runOnUiThread {
      try {
        val customTabsIntent =
          CustomTabsIntent
            .Builder()
            .setShowTitle(true)
            .setUrlBarHidingEnabled(true)
            .build()
        customTabsIntent.launchUrl(activity, url.toUri())
        Handler(Looper.getMainLooper()).postDelayed({
          if (isAuthWebViewActive) {
            isAuthWebViewActive = false
          }
        }, AUTH_WEBVIEW_FALLBACK_TIMEOUT_MS)
        promise.resolve(null)
      } catch (e: Exception) {
        isAuthWebViewActive = false
        promise.resolve(failedError(e.message))
      }
    }
  }

  fun downloadAndShareFile(
    reactContext: ReactApplicationContext,
    url: String,
    promise: Promise,
  ) {
    Thread {
      try {
        val client = OkHttpClient()
        val request = Request.Builder().url(url).build()
        val response = client.newCall(request).execute()
        if (!response.isSuccessful) {
          promise.resolve(
            Arguments.createMap().apply {
              putBoolean("success", false)
              putString("error", "NetworkError")
              putString("message", "HTTP ${response.code}")
            },
          )
          return@Thread
        }
        val exportsDir = java.io.File(reactContext.cacheDir, "stripe-exports")
        exportsDir.mkdirs()
        val file = java.io.File(exportsDir, "export-${UUID.randomUUID()}.csv")
        response.body?.byteStream()?.use { input ->
          file.outputStream().use { output ->
            input.copyTo(output)
          }
        }
        UiThreadUtil.runOnUiThread {
          shareFile(reactContext, file, promise)
        }
      } catch (e: Exception) {
        promise.resolve(
          Arguments.createMap().apply {
            putBoolean("success", false)
            putString("error", "DownloadFailed")
            putString("message", e.message ?: "Unknown error")
          },
        )
      }
    }.start()
  }

  fun pollAndClearPendingStripeConnectUrls(promise: Promise) {
    try {
      val urlsArray = Arguments.createArray()
      retrieveAndClearPendingUrls().forEach { urlsArray.pushString(it) }
      try {
        val mainActivityClass = Class.forName("com.stripe.examplestripeconnect.MainActivity")
        val getPendingUrlsMethod = mainActivityClass.getMethod("getPendingUrls")

        @Suppress("UNCHECKED_CAST")
        val mainActivityUrls = getPendingUrlsMethod.invoke(null) as? List<String>
        if (!mainActivityUrls.isNullOrEmpty()) {
          Log.w(
            TAG,
            "Using deprecated MainActivity.getPendingUrls() pattern. " +
              "The SDK handles stripe-connect:// URLs automatically.",
          )
          mainActivityUrls.forEach { urlsArray.pushString(it) }
        }
      } catch (_: Exception) {
        // The deprecated MainActivity hook is absent in current apps.
      }
      promise.resolve(urlsArray)
    } catch (e: Exception) {
      Log.e(TAG, "Error polling URLs", e)
      promise.reject("PollError", "Failed to poll pending Stripe Connect URLs: ${e.message}", e)
    }
  }

  private fun shareFile(
    reactContext: ReactApplicationContext,
    file: java.io.File,
    promise: Promise,
  ) {
    val activity: Activity? = reactContext.currentActivity
    if (activity == null) {
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", false)
          putString("error", "NoActivity")
          putString("message", "No activity available")
        },
      )
      return
    }
    try {
      val uri =
        FileProvider.getUriForFile(
          reactContext,
          "${reactContext.packageName}.stripeconnect.fileprovider",
          file,
        )
      val shareIntent =
        Intent(Intent.ACTION_SEND).apply {
          type = "text/csv"
          putExtra(Intent.EXTRA_STREAM, uri)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
      activity.startActivity(Intent.createChooser(shareIntent, "Share CSV Export"))
      Handler(Looper.getMainLooper()).postDelayed({
        file.delete()
      }, FILE_CLEANUP_DELAY_MS)
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", true)
        },
      )
    } catch (e: Exception) {
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", false)
          putString("error", "ShareFailed")
          putString("message", e.message ?: "Unknown error")
        },
      )
    }
  }

  private fun missingActivityError() =
    failedError("Activity doesn't exist yet. You can safely retry this method.")

  private fun failedError(message: String?): com.facebook.react.bridge.WritableMap {
    val details = Arguments.createMap()
    details.putString("code", "Failed")
    details.putString("message", message)
    val map = Arguments.createMap()
    map.putMap("error", details)
    return map
  }
}

@ReactModule(name = StripeConnectModule.NAME)
class StripeConnectModule(
  reactContext: ReactApplicationContext,
) : NativeStripeConnectModuleSpec(reactContext) {
  override fun openAuthenticatedWebView(
    authId: String,
    url: String,
    promise: Promise,
  ) {
    StripeConnectAuth.openAuthenticatedWebView(reactApplicationContext, url, promise)
  }

  override fun downloadAndShareFile(
    url: String,
    filename: String?,
    promise: Promise,
  ) {
    StripeConnectAuth.downloadAndShareFile(reactApplicationContext, url, promise)
  }

  override fun authWebViewDeepLinkHandled(
    authId: String,
    promise: Promise,
  ) {
    StripeConnectAuth.isAuthWebViewActive = false
    promise.resolve(null)
  }

  override fun storeStripeConnectDeepLink(
    url: String,
    promise: Promise,
  ) {
    StripeConnectAuth.storeStripeConnectDeepLink(url)
    promise.resolve(null)
  }

  override fun pollAndClearPendingStripeConnectUrls(promise: Promise) {
    StripeConnectAuth.pollAndClearPendingStripeConnectUrls(promise)
  }

  companion object {
    const val NAME = NativeStripeConnectModuleSpec.NAME
  }
}
