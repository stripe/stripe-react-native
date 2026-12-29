package com.reactnativestripe.core

import android.net.Uri
import androidx.annotation.VisibleForTesting
import java.lang.ref.WeakReference
import java.util.concurrent.CopyOnWriteArrayList

fun interface StripeURLCallbackListener {
  fun handleURLCallback(url: Uri): Boolean
}

/**
 * Android counterpart of the iOS URL callback handler. Listeners register for a
 * return URL. [handle] delivers a matching incoming URL and returns true when a
 * listener reports that it handled the callback.
 */
object StripeURLCallbackHandler {
  private data class Registration(
    val listener: WeakReference<StripeURLCallbackListener>,
    val url: Uri,
  )

  private val registrations = CopyOnWriteArrayList<Registration>()

  @Synchronized
  fun register(
    listener: StripeURLCallbackListener,
    url: Uri,
  ) {
    unregister(listener)
    registrations.add(Registration(WeakReference(listener), url))
  }

  @Synchronized
  fun unregister(listener: StripeURLCallbackListener) {
    registrations.removeAll { registration ->
      val current = registration.listener.get()
      current == null || current === listener
    }
  }

  fun handle(url: Uri): Boolean {
    var handled = false
    for (registration in registrations) {
      val listener = registration.listener.get()
      if (listener == null) {
        registrations.remove(registration)
        continue
      }
      if (matches(url, registration.url) && listener.handleURLCallback(url)) {
        handled = true
      }
    }
    return handled
  }

  @VisibleForTesting
  @Synchronized
  fun clear() {
    registrations.clear()
  }

  private fun matches(
    incoming: Uri,
    registered: Uri,
  ): Boolean {
    if (!(incoming.scheme ?: "").equals(registered.scheme ?: "", ignoreCase = true)) {
      return false
    }
    if (!(incoming.host ?: "").equals(registered.host ?: "", ignoreCase = true)) {
      return false
    }
    if ((incoming.path ?: "") != (registered.path ?: "")) {
      return false
    }
    for (name in registered.queryParameterNames) {
      if (incoming.getQueryParameter(name) != registered.getQueryParameter(name)) {
        return false
      }
    }
    return true
  }
}
