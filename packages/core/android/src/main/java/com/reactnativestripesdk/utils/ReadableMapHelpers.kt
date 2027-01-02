package com.reactnativestripesdk.utils

import com.facebook.react.bridge.Dynamic
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType

fun ReadableMap?.getBooleanOr(
  key: String,
  default: Boolean,
): Boolean = if (this?.hasKey(key) == true && this.getType(key) == ReadableType.Boolean) {
  this.getBoolean(key)
} else {
  default
}

fun ReadableMap?.getIntOrNull(key: String): Int? =
  if (this?.hasKey(key) == true && this.getType(key) == ReadableType.Number) this.getInt(key) else null

fun ReadableMap?.getIntOr(
  key: String,
  default: Int,
): Int = getIntOrNull(key) ?: default

fun Dynamic.asMapOrNull(): ReadableMap? = if (this.type == ReadableType.Map) this.asMap() else null
