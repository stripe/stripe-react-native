package com.reactnativestripesdk.customersheet

import com.facebook.react.bridge.ReadableMap
import com.reactnativestripesdk.CallbackRegistry
import com.reactnativestripesdk.CallbackRegistryException

/** Owns the pending Customer Sheet questions for one sheet instance. */
class CustomerSheetRequestStore {
  private val pending = CallbackRegistry<ReadableMap>()
  private var closed = false

  @Synchronized
  fun begin(requestId: String) =
    if (closed) {
      throw CallbackRegistryException("CustomerSheet was destroyed.")
    } else {
      pending.begin(requestId)
    }

  @Synchronized
  fun resolve(
    requestId: String,
    value: ReadableMap,
  ): Boolean {
    if (closed) {
      return false
    }
    return pending.resolve(requestId, value)
  }

  @Synchronized
  fun failAll(reason: String) {
    closed = true
    pending.failAll(reason)
  }
}
