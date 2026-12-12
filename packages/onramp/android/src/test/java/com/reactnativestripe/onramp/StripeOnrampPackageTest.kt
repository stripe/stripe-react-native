package com.reactnativestripe.onramp

import com.facebook.react.bridge.BridgeReactContext
import com.reactnativestripesdk.OnrampSdkModule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class StripeOnrampPackageTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())

  @Test
  fun getModuleReturnsTheModuleOnlyForOnrampSdk() {
    val onrampPackage = StripeOnrampPackage()
    assertTrue(onrampPackage.getModule("OnrampSdk", context) is OnrampSdkModule)
    assertNull(onrampPackage.getModule("StripeSdk", context))
  }

  @Test
  fun reactModuleInfoProviderPublishesTheTurboModuleName() {
    val infos = StripeOnrampPackage().getReactModuleInfoProvider().getReactModuleInfos()
    assertEquals(setOf("OnrampSdk"), infos.keys)
    val info = infos.getValue("OnrampSdk")
    assertEquals("OnrampSdk", info.name)
    assertEquals(OnrampSdkModule::class.java.name, info.className)
    assertFalse(info.canOverrideExistingModule)
    assertTrue(info.isTurboModule)
  }
}
