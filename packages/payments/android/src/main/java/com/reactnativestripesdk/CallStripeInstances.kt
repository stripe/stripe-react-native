package com.reactnativestripesdk

import android.content.Context
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.stripe.android.Stripe

/**
 * `Stripe` instances for call clients, one per key and account once `Stripe.appInfo` is
 * set. A call that passes a client gets one of these even when it equals the installed client,
 * so a passed client never depends on what is installed. iOS needs that; Android follows the
 * same rule.
 */
internal object CallStripeInstances {
  data class CallClient(
    val publishableKey: String,
    val stripeAccountId: String?,
  )

  private val instances = mutableMapOf<CallClient, Stripe>()

  /** The call's client whenever it passes a publishable key, including one equal to the installed client. */
  fun passedClientOrNull(args: ReadableMap?): CallClient? {
    val publishableKey = args?.stringOrNull("publishableKey")?.takeIf { it.isNotEmpty() } ?: return null
    return CallClient(publishableKey, args.stringOrNull("stripeAccountId")?.takeIf { it.isNotEmpty() })
  }

  @Synchronized
  fun stripe(
    context: Context,
    client: CallClient,
  ): Stripe {
    instances[client]?.let {
      return it
    }
    val created = Stripe(context.applicationContext, client.publishableKey, client.stripeAccountId)
    // `Stripe` copies `Stripe.appInfo` at construction. A call can run before initialise.
    if (Stripe.appInfo != null) {
      instances[client] = created
    }
    return created
  }
}

private fun ReadableMap.stringOrNull(key: String): String? =
  if (hasKey(key) && getType(key) == ReadableType.String) getString(key) else null
