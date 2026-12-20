package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.reactnativestripe.core.StripeCoreSdkPackage
import com.reactnativestripe.core.StripeSdkModule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class StripeCoreSdkPackageTest {
  @Test
  fun getModule_registersCoreModuleWhileLegacyModuleIsPresent() {
    val pkg = StripeCoreSdkPackage()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    assertTrue(pkg.getModule(StripeSdkModule.NAME, context) is StripeSdkModule)
    assertNull(pkg.getModule("NotAModule", context))
  }

  @Test
  fun getReactModuleInfoProvider_includesCoreModuleWhileLegacyModuleIsPresent() {
    val info = StripeCoreSdkPackage().getReactModuleInfoProvider().getReactModuleInfos()
    assertEquals(StripeSdkModule::class.java.name, info[StripeSdkModule.NAME]?.className)
  }
}
