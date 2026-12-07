package com.reactnativestripe.core

import com.stripe.android.Stripe
import java.util.concurrent.CopyOnWriteArraySet

object StripeClientHolder {
  @Volatile
  var stripe: Stripe? = null

  @Volatile
  var publishableKey: String? = null

  @Volatile
  var stripeAccountId: String? = null

  @Volatile
  var generation: Int = 0
    private set

  private val installListeners = CopyOnWriteArraySet<() -> Unit>()

  /** Runs [listener] after each [install]. Returns a function that removes it. */
  fun addInstallListener(listener: () -> Unit): () -> Unit {
    installListeners.add(listener)
    return { installListeners.remove(listener) }
  }

  data class Snapshot(
    val publishableKey: String?,
    val stripeAccountId: String?,
    val generation: Int,
  )

  fun install(
    stripe: Stripe,
    publishableKey: String,
    stripeAccountId: String?,
  ) {
    synchronized(this) {
      this.stripe = stripe
      this.publishableKey = publishableKey
      this.stripeAccountId = stripeAccountId
      generation += 1
    }
    installListeners.forEach { it() }
  }

  @Synchronized
  fun snapshot(): Snapshot =
    Snapshot(
      publishableKey = publishableKey,
      stripeAccountId = stripeAccountId,
      generation = generation,
    )

  @Synchronized
  fun markInstalled() {
    generation += 1
  }
}
