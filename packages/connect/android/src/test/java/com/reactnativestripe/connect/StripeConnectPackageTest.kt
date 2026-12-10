package com.reactnativestripe.connect

import com.facebook.react.bridge.BridgeReactContext
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class StripeConnectPackageTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())

  @Test
  fun theConnectPackagePublishesItsViews() {
    val connectViews = StripeConnectPackage().createViewManagers(context).map { it.name }
    assertThat(connectViews).containsAtLeast("NavigationBar", "StripeConnectInlineHost")
  }
}
