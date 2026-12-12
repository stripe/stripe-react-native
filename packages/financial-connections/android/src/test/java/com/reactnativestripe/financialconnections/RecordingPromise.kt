package com.reactnativestripe.financialconnections

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.WritableMap

class RecordingPromise : Promise {
  var resolved: Any? = null
    private set
  var resolveCount = 0
    private set

  override fun resolve(value: Any?) {
    resolved = value
    resolveCount += 1
  }

  override fun reject(code: String?, message: String?) = unexpected()

  override fun reject(code: String?, throwable: Throwable?) = unexpected()

  override fun reject(code: String?, message: String?, throwable: Throwable?) = unexpected()

  override fun reject(throwable: Throwable) = unexpected()

  override fun reject(throwable: Throwable, userInfo: WritableMap) = unexpected()

  override fun reject(code: String?, userInfo: WritableMap) = unexpected()

  override fun reject(code: String?, throwable: Throwable?, userInfo: WritableMap) = unexpected()

  override fun reject(code: String?, message: String?, userInfo: WritableMap) = unexpected()

  override fun reject(
    code: String?,
    message: String?,
    throwable: Throwable?,
    userInfo: WritableMap?,
  ) = unexpected()

  @Deprecated("Use reject(code, message) instead.")
  override fun reject(message: String) = unexpected()

  private fun unexpected(): Nothing {
    throw AssertionError("Financial Connections resolves errors on the promise")
  }
}
