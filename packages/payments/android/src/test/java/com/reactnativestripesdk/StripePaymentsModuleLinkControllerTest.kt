package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripePaymentsModuleLinkControllerTest {
  @Test
  fun invalidateDestroysTheOpenLinkControllerManager() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripePaymentsModule(context)
    val manager = LinkControllerManager(context, "pk_test_invalidate", null)
    val presentPromise = FakePromise()
    ReflectionHelpers.setField(module, "linkControllerManager", manager)
    ReflectionHelpers.setField(manager, "presentPromise", presentPromise)

    module.invalidate()

    assertThat(ReflectionHelpers.getField<Any?>(manager, "presentPromise")).isNull()
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
      .isNull()
  }
}
