package com.reactnativestripesdk.customersheet

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import java.util.UUID

internal object CustomerSheetRequests {
  fun payload(requestId: String): WritableMap =
    Arguments.createMap().also { it.putString("requestId", requestId) }

  suspend fun ask(
    requests: CustomerSheetRequestStore,
    emit: (String) -> Unit,
  ): ReadableMap {
    val requestId = UUID.randomUUID().toString()
    val waiter = requests.begin(requestId)
    emit(requestId)
    return waiter.await()
  }

  fun copy(response: ReadableMap): WritableMap {
    val copy = Arguments.createMap()
    copyMap(response, copy)
    return copy
  }

  private fun copyMap(
    source: ReadableMap,
    dest: WritableMap,
  ) {
    val keys = source.keySetIterator()
    while (keys.hasNextKey()) {
      val key = keys.nextKey()
      when (source.getType(key)) {
        ReadableType.Null -> dest.putNull(key)
        ReadableType.Boolean -> dest.putBoolean(key, source.getBoolean(key))
        ReadableType.Number -> dest.putDouble(key, source.getDouble(key))
        ReadableType.String -> dest.putString(key, source.getString(key))
        ReadableType.Map -> dest.putMap(key, copy(source.getMap(key)!!))
        ReadableType.Array -> dest.putArray(key, copyArray(source.getArray(key)!!))
      }
    }
  }

  private fun copyArray(source: ReadableArray): WritableArray {
    val copy = Arguments.createArray()
    for (index in 0 until source.size()) {
      when (source.getType(index)) {
        ReadableType.Null -> copy.pushNull()
        ReadableType.Boolean -> copy.pushBoolean(source.getBoolean(index))
        ReadableType.Number -> copy.pushDouble(source.getDouble(index))
        ReadableType.String -> copy.pushString(source.getString(index))
        ReadableType.Map -> copy.pushMap(copy(source.getMap(index)!!))
        ReadableType.Array -> copy.pushArray(copyArray(source.getArray(index)!!))
      }
    }
    return copy
  }
}
