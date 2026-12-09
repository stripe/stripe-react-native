package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripeSdkModuleConnectTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())

  @Test
  fun systemInfoIncludesTheApplicationId() {
    val module = StripeSdkModule(context)

    @Suppress("UNCHECKED_CAST")
    val systemInfo = module.constants!!["SYSTEM_INFO"] as Map<String, Any>

    assertThat(systemInfo["applicationId"]).isEqualTo(context.packageName)
  }
}
