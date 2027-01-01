package com.reactnativestripesdk

import kotlinx.coroutines.CompletableDeferred

/**
 * Holds in-flight callbacks keyed by a request id that native creates.
 * [begin] registers a waiter, [resolve] completes that waiter, and [failAll]
 * fails every waiter. A missing, unknown, or finished id completes nothing.
 */
class CallbackRegistry<T> {
  private val pending = mutableMapOf<String, CompletableDeferred<T>>()

  @Synchronized
  fun begin(requestId: String): CompletableDeferred<T> {
    check(!pending.containsKey(requestId)) { "Request $requestId is already waiting." }
    return CompletableDeferred<T>().also { pending[requestId] = it }
  }

  @Synchronized
  fun resolve(
    requestId: String,
    value: T,
  ): Boolean {
    val waiter = pending.remove(requestId) ?: return false
    return waiter.complete(value)
  }

  @Synchronized
  fun fail(
    requestId: String,
    reason: String,
  ): Boolean {
    val waiter = pending.remove(requestId) ?: return false
    return waiter.completeExceptionally(CallbackRegistryException(reason))
  }

  @Synchronized
  fun failAll(reason: String) {
    val waiters = pending.values.toList()
    pending.clear()
    val error = CallbackRegistryException(reason)
    waiters.forEach { it.completeExceptionally(error) }
  }
}

class CallbackRegistryException(
  message: String,
) : Exception(message)
