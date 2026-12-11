package com.reactnativestripe.financialconnections

import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import org.mockito.ArgumentMatchers

// Captured when this file is first initialized, before installReactNativeMaps
// replaces the production Arguments factories.
internal val defaultMapFactory = ReactMaps.newMap
internal val defaultArrayFactory = ReactMaps.newArray

fun installReactNativeMaps() {
  ReactMaps.newMap = { JavaOnlyMap() }
  ReactMaps.newArray = { JavaOnlyArray() }
}

fun <T> anyArg(): T {
  ArgumentMatchers.any<T>()
  @Suppress("UNCHECKED_CAST")
  return null as T
}

fun <T> eqArg(value: T): T {
  ArgumentMatchers.eq(value)
  @Suppress("UNCHECKED_CAST")
  return null as T
}
