package com.reactnativestripe.core

import android.content.Context
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import java.util.concurrent.CopyOnWriteArraySet

object StripeClientHolder {
  @Volatile
  var stripe: Stripe? = null
    private set

  @Volatile
  var publishableKey: String? = null
    private set

  @Volatile
  var stripeAccountId: String? = null
    private set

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

  /** [stripe], the publishable key, and the account from one lock. */
  data class Installed(
    val stripe: Stripe?,
    val publishableKey: String?,
    val stripeAccountId: String?,
  )

  /**
   * Writes [PaymentConfiguration] and the installed client in one step.
   * Listeners compare against PaymentConfiguration, so it holds the new client before they run.
   */
  fun install(
    context: Context,
    stripe: Stripe,
    publishableKey: String,
    stripeAccountId: String?,
  ) {
    synchronized(this) {
      PaymentConfiguration.init(context, publishableKey, stripeAccountId)
      this.stripe = stripe
      this.publishableKey = publishableKey
      this.stripeAccountId = stripeAccountId
      generation += 1
    }
    installListeners.forEach { it() }
  }

  /**
   * Writes [installed] into PaymentConfiguration when it is still the installed client.
   * A newer [install] has already written PaymentConfiguration and is left in place.
   */
  fun restorePaymentConfiguration(
    context: Context,
    installed: Installed,
  ) {
    synchronized(this) {
      if (
        stripe !== installed.stripe ||
        publishableKey != installed.publishableKey ||
        stripeAccountId != installed.stripeAccountId
      ) {
        return
      }
      val key = installed.publishableKey ?: return
      PaymentConfiguration.init(context, key, installed.stripeAccountId)
    }
  }

  @Synchronized
  fun installed(): Installed =
    Installed(
      stripe = stripe,
      publishableKey = publishableKey,
      stripeAccountId = stripeAccountId,
    )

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
