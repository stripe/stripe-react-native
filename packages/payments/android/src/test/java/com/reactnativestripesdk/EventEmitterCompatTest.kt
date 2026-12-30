package com.reactnativestripesdk

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.common.truth.Truth.assertThat
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class EventEmitterCompatTest {
  @Test
  fun emitCheckoutControllerDidUpdate_deliversWhenReactInstanceInactive() {
    val context = mock(ReactApplicationContext::class.java)
    val emitter = mock(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
    `when`(context.hasActiveReactInstance()).thenReturn(false)
    `when`(
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java),
    ).thenReturn(emitter)

    EventEmitterCompat(context).emitCheckoutControllerDidUpdate(null)

    verify(context)
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
    verify(emitter).emit("checkoutControllerDidUpdate", null)
  }

  @Test
  fun emitCheckoutControllerDidUpdate_rethrowsJsModuleNotSetUp() {
    val context = mock(ReactApplicationContext::class.java)
    `when`(context.hasActiveReactInstance()).thenReturn(false)
    val notSetUp =
      IllegalStateException(
        "Tried to access a JS module before the React instance was fully set up.",
      )
    `when`(
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java),
    ).thenThrow(notSetUp)

    val thrown =
      assertThrows(IllegalStateException::class.java) {
        EventEmitterCompat(context).emitCheckoutControllerDidUpdate(null)
      }
    assertThat(thrown).isSameInstanceAs(notSetUp)
  }

  @Test
  fun emitCheckoutControllerDidUpdate_dropsJsModuleTeardownIllegalStateException() {
    val context = mock(ReactApplicationContext::class.java)
    `when`(context.hasActiveReactInstance()).thenReturn(true)
    `when`(
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java),
    ).thenThrow(
      IllegalStateException("Tried to access a JS module after the React instance was destroyed."),
    )

    EventEmitterCompat(context).emitCheckoutControllerDidUpdate(null)

    verify(context)
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
  }

  @Test
  fun emitCheckoutControllerDidUpdate_rethrowsJsModuleIllegalStateExceptionWithoutBridgePrefix() {
    val context = mock(ReactApplicationContext::class.java)
    `when`(context.hasActiveReactInstance()).thenReturn(true)
    val wrongPrefix =
      IllegalStateException("Bridge not ready: cannot access JS module registry yet")
    `when`(
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java),
    ).thenThrow(wrongPrefix)

    val thrown =
      assertThrows(IllegalStateException::class.java) {
        EventEmitterCompat(context).emitCheckoutControllerDidUpdate(null)
      }
    assertThat(thrown).isSameInstanceAs(wrongPrefix)
  }

  @Test
  fun emitCheckoutControllerDidUpdate_rethrowsUnrelatedIllegalStateException() {
    val context = mock(ReactApplicationContext::class.java)
    `when`(context.hasActiveReactInstance()).thenReturn(true)
    val unrelated = IllegalStateException("ReactContext has been already initialized")
    `when`(
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java),
    ).thenThrow(unrelated)

    val thrown =
      assertThrows(IllegalStateException::class.java) {
        EventEmitterCompat(context).emitCheckoutControllerDidUpdate(null)
      }
    assertThat(thrown).isSameInstanceAs(unrelated)
  }
}
