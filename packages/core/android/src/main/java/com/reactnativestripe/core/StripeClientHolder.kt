package com.reactnativestripe.core

import android.content.Context
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import java.lang.ref.WeakReference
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

  /**
   * True when no client is installed. [clear] sets this; it does not move [generation]
   * back to 0. A generation of 0 is only the value before the first install.
   */
  @Volatile
  var cleared: Boolean = true
    private set

  private val installListeners = CopyOnWriteArraySet<() -> Unit>()
  private var ownerRef: WeakReference<StripeSdkModule>? = null

  /** Runs [listener] after each [install]. Returns a function that removes it. */
  fun addInstallListener(listener: () -> Unit): () -> Unit {
    installListeners.add(listener)
    return { installListeners.remove(listener) }
  }

  data class Snapshot(
    val publishableKey: String?,
    val stripeAccountId: String?,
    val generation: Int,
    val cleared: Boolean,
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
   * Returns false without writing when [owner] is already invalidated.
   * A nil [owner] clears the recorded owner so a previous runtime cannot invalidate this client.
   */
  fun install(
    context: Context,
    stripe: Stripe,
    publishableKey: String,
    stripeAccountId: String?,
    owner: StripeSdkModule? = null,
  ): Boolean {
    val wrote =
      synchronized(this) {
        if (owner?.runtimeInvalidated == true) {
          false
        } else {
          PaymentConfiguration.init(context, publishableKey, stripeAccountId)
          this.stripe = stripe
          this.publishableKey = publishableKey
          this.stripeAccountId = stripeAccountId
          generation += 1
          cleared = false
          ownerRef = owner?.let { WeakReference(it) }
          true
        }
      }
    if (wrote) {
      installListeners.forEach { it() }
    }
    return wrote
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
      cleared = cleared,
    )

  @Synchronized
  fun markInstalled() {
    generation += 1
    cleared = false
  }

  /**
   * Drops the process client and marks it not installed. [generation] stays where it is
   * so the next [install] publishes a new one. The holder outlives a JS reload.
   * A React host calls [clearIfUnownedOrInvalidated] when it starts and [clearIfOwnedBy]
   * when it ends.
   */
  @Synchronized
  fun clear() {
    clearLocked()
  }

  /** Drops the client when [owner] is still the runtime that installed it. */
  @Synchronized
  fun clearIfOwnedBy(owner: StripeSdkModule) {
    if (ownerRef?.get() !== owner) return
    clearLocked()
  }

  /**
   * Drops a leftover client, or one whose owner has already been invalidated.
   * A live owner keeps the client a second host's init must not wipe.
   */
  @Synchronized
  fun clearIfUnownedOrInvalidated() {
    val owner = ownerRef?.get()
    if (owner != null && !owner.runtimeInvalidated) return
    clearLocked()
  }

  private fun clearLocked() {
    stripe = null
    publishableKey = null
    stripeAccountId = null
    cleared = true
    ownerRef = null
  }
}
