package com.reactnativestripesdk

import android.content.Intent
import android.net.Uri
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class StripeConnectDeepLinkInterceptorManifestTest {
  private val context = RuntimeEnvironment.getApplication()

  private fun resolvesToInterceptor(url: String): Boolean {
    val intent =
      Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)
    return context.packageManager
      .queryIntentActivities(intent, 0)
      .any { it.activityInfo.name == StripeConnectDeepLinkInterceptorActivity::class.java.name }
  }

  @Test
  fun resolvesLinksAddressedToThisApp() {
    assertThat(resolvesToInterceptor("stripe-connect://${context.packageName}")).isTrue()
    assertThat(resolvesToInterceptor("stripe-connect://${context.packageName}/x")).isTrue()
  }

  @Test
  fun resolvesTheConnectFileProviderAuthority() {
    val provider =
      context.packageManager.resolveContentProvider(
        "${context.packageName}.stripeconnect.fileprovider",
        0,
      )
    assertThat(provider?.name).isEqualTo(StripeFileProvider::class.java.name)
  }

  @Test
  fun doesNotResolveLinksAddressedToOtherApps() {
    assertThat(resolvesToInterceptor("stripe-connect://other.app/x")).isFalse()
    assertThat(resolvesToInterceptor("stripe-connect://")).isFalse()
    assertThat(
      resolvesToInterceptor("stripe-connect://connect.stripe.com/account/sg_eidentity/v5/import"),
    ).isFalse()
  }
}
