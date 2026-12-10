package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.reactnativestripe.core.StripeSdkModule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class CoreConstantsTest {
  @Test
  fun getConstants_exposesApiVersionsAndSystemInfo() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val constants = module.constants!!

    @Suppress("UNCHECKED_CAST")
    val api = constants["API_VERSIONS"] as Map<String, Any?>

    @Suppress("UNCHECKED_CAST")
    val system = constants["SYSTEM_INFO"] as Map<String, Any?>
    assertTrue(api["CORE"] is String)
    assertTrue(api["ISSUING"] is String)
    assertTrue(system["sdkVersion"] is String)
    assertTrue(system["isNewArchitecture"] as Boolean)
    assertNotNull(system["reactNativeVersion"])
    val promise = FakePromise()
    module.handleURLCallback("myapp://return", promise)
    assertEquals(false, promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value)
  }
}
