package com.reactnativestripe.issuing

import android.content.Context
import android.view.View
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import java.lang.reflect.Method

internal fun provisionButtonDisplayModeSetter(button: View): Method? =
  button.javaClass.methods.firstOrNull { method ->
    method.name == "setDisplayMode" && method.parameterTypes.size == 1
  }

internal fun applyProvisionButtonDisplayMode(
  button: View,
  setter: Method?,
  displayMode: String?,
) {
  setter?.invoke(button, provisionButtonDisplayMode(displayMode))
}

internal fun createProvisionButton(
  context: Context,
  className: String = PROVISION_BUTTON_CLASS,
): View =
  try {
    val clazz = Class.forName(className)
    val constructor = clazz.getConstructor(Context::class.java)
    constructor.newInstance(context) as View
  } catch (_: ClassNotFoundException) {
    android.widget.FrameLayout(context)
  }

internal fun tokenId(token: ReadableMap?): String? {
  if (token == null || !token.hasKey("id") || token.isNull("id")) {
    return null
  }
  return token.getString("id")
}

internal fun tokenInt(
  token: ReadableMap?,
  key: String,
): Int {
  if (token == null || !token.hasKey(key) || token.getType(key) != ReadableType.Number) {
    return 0
  }
  return token.getInt(key)
}
