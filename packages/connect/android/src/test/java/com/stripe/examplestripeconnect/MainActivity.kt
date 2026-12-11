package com.stripe.examplestripeconnect

// Stands in for the example app's MainActivity, whose static getPendingUrls()
// StripeConnectAuth still reads for apps on the deprecated deep-link pattern.
class MainActivity {
  companion object {
    var urls: List<String> = emptyList()

    @JvmStatic
    fun getPendingUrls(): List<String> = urls
  }
}
