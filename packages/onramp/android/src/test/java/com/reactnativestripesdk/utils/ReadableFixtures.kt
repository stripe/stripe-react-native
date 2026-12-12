package com.reactnativestripesdk.utils

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap

fun readableMapOf(vararg pairs: Pair<String, Any?>): ReadableMap =
  Arguments.createMap().apply {
    for ((key, value) in pairs) {
      when (value) {
        null -> putNull(key)
        is String -> putString(key, value)
        is Boolean -> putBoolean(key, value)
        is Double -> putDouble(key, value)
        is Float -> putDouble(key, value.toDouble())
        is Int -> putInt(key, value)
        is Long -> putLong(key, value)
        is ReadableMap -> putMap(key, value)
        is ReadableArray -> putArray(key, value)
        else -> {
          val valueType = value.javaClass.canonicalName
          throw IllegalArgumentException("Illegal value type $valueType for key \"$key\"")
        }
      }
    }
  }

fun readableArrayOf(vararg elements: Any?): ReadableArray =
  Arguments.createArray().apply {
    for (element in elements) {
      when (element) {
        null -> pushNull()
        is String -> pushString(element)
        is Boolean -> pushBoolean(element)
        is Double -> pushDouble(element)
        is Float -> pushDouble(element.toDouble())
        is Int -> pushInt(element)
        is Long -> pushInt(element.toInt())
        is ReadableMap -> pushMap(element)
        is ReadableArray -> pushArray(element)
        else -> {
          val valueType = element.javaClass.canonicalName
          throw IllegalArgumentException("Illegal value type $valueType for array element")
        }
      }
    }
  }
