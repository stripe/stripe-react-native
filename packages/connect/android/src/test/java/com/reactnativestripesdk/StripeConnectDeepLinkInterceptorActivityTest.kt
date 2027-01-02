package com.reactnativestripesdk

import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ResolveInfo
import android.net.Uri
import com.google.common.truth.Truth.assertThat
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class StripeConnectDeepLinkInterceptorActivityTest {
  private val packageName = RuntimeEnvironment.getApplication().packageName

  @Before
  fun clearStoredUrls() {
    StripeConnectModule.retrieveAndClearPendingUrls()
  }

  private fun launchWith(url: String) =
    Robolectric
      .buildActivity(
        StripeConnectDeepLinkInterceptorActivity::class.java,
        Intent(Intent.ACTION_VIEW, Uri.parse(url)),
      ).create()

  @Test
  fun doesNotStoreUrlsForAnotherHost() {
    launchWith("stripe-connect://other.app/x")
    launchWith("stripe-connect:///x")

    assertThat(StripeConnectModule.retrieveAndClearPendingUrls()).isEmpty()
  }

  @Test
  fun doesNotStoreUrlsWithADifferentSchemeOrAnAmbiguousHost() {
    launchWith("stripe-connect://$packageName@other.app/x")
    launchWith("stripe-connect:$packageName")
    launchWith("STRIPE-CONNECT://$packageName/x")
    launchWith("stripe-connect://$packageName.other/x")
    launchWith("https://$packageName/x")

    assertThat(StripeConnectModule.retrieveAndClearPendingUrls()).isEmpty()
  }

  @Test
  fun doesNotStoreAnythingWhenThereIsNoData() {
    Robolectric
      .buildActivity(
        StripeConnectDeepLinkInterceptorActivity::class.java,
        Intent(Intent.ACTION_VIEW),
      ).create()

    assertThat(StripeConnectModule.retrieveAndClearPendingUrls()).isEmpty()
  }

  // Pins current behavior: only the host is compared, so user info and port are accepted.
  @Test
  fun storesUrlsWithUserInfoOrAPortWhenTheHostMatches() {
    val withUserInfo = "stripe-connect://other@$packageName/x"
    val withPort = "stripe-connect://$packageName:1234/x"
    launchWith(withUserInfo)
    launchWith(withPort)

    assertThat(StripeConnectModule.retrieveAndClearPendingUrls())
      .containsExactly(withUserInfo, withPort)
  }

  @Test
  fun storesUrlsForThisAppIgnoringCase() {
    val upperCased = "stripe-connect://${packageName.uppercase()}"
    launchWith("stripe-connect://$packageName/x")
    launchWith(upperCased)

    assertThat(StripeConnectModule.retrieveAndClearPendingUrls())
      .containsExactly("stripe-connect://$packageName/x", upperCased)
  }

  @Test
  fun finishesAndBringsTheAppForwardWithoutTheUrl() {
    val application = RuntimeEnvironment.getApplication()
    val launcherIntent =
      Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(packageName)
    val launcher =
      ResolveInfo().apply {
        activityInfo =
          ActivityInfo().apply {
            this.packageName = this@StripeConnectDeepLinkInterceptorActivityTest.packageName
            name = "$packageName.MainActivity"
          }
      }
    shadowOf(application.packageManager).addResolveInfoForIntent(launcherIntent, launcher)

    val controller = launchWith("stripe-connect://$packageName/x")

    assertThat(controller.get().isFinishing).isTrue()
    val launched = shadowOf(application).nextStartedActivity
    assertThat(launched.component?.className).isEqualTo("$packageName.MainActivity")
    assertThat(launched.data).isNull()
  }
}
