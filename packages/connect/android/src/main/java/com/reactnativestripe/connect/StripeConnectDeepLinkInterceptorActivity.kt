package com.reactnativestripe.connect

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.util.Log

/**
 * Captures stripe-connect:// before React Native's Linking module, so Expo
 * Router does not treat the auth return as an app navigation.
 */
class StripeConnectDeepLinkInterceptorActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val url = intent?.data?.toString()
    if (url != null && url.startsWith("stripe-connect://")) {
      StripeConnectAuth.storeStripeConnectDeepLink(url)
    } else {
      Log.w(TAG, "Unexpected URL scheme in StripeConnectDeepLinkInterceptor: $url")
    }

    try {
      val launchIntent = packageManager.getLaunchIntentForPackage(applicationContext.packageName)
      if (launchIntent != null) {
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        startActivity(launchIntent)
      } else {
        Log.w(TAG, "Could not get launch intent for package: ${applicationContext.packageName}")
      }
    } catch (e: Exception) {
      Log.e(TAG, "Error bringing app to foreground", e)
    }

    finish()
  }

  companion object {
    private const val TAG = "StripeConnectInterceptor"
  }
}
