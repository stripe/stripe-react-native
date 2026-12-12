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
    assertThat(connectViews).containsExactly("NavigationBar", "StripeConnectInlineHost")
  }

  @Test
  fun getModuleReturnsTheModuleOnlyForStripeConnect() {
    val connectPackage = StripeConnectPackage()
    assertThat(connectPackage.getModule("StripeConnect", context)).isInstanceOf(StripeConnectModule::class.java)
    assertThat(connectPackage.getModule("StripePayments", context)).isNull()
  }

  @Test
  fun reactModuleInfoProviderPublishesTheTurboModuleName() {
    val infos = StripeConnectPackage().getReactModuleInfoProvider().getReactModuleInfos()
    assertThat(infos.keys).containsExactly("StripeConnect")
    val info = infos.getValue("StripeConnect")
    assertThat(info.name).isEqualTo("StripeConnect")
    assertThat(info.className).isEqualTo(StripeConnectModule::class.java.name)
    assertThat(info.isTurboModule).isTrue()
    assertThat(info.needsEagerInit).isFalse()
  }
}
