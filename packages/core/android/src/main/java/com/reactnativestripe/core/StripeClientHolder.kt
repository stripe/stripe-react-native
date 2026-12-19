package com.reactnativestripe.core

import android.content.Context
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import java.lang.ref.WeakReference
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.CopyOnWriteArraySet

object StripeClientHolder {
  @Volatile
  private var stripe: Stripe? = null

  @Volatile
  private var publishableKey: String? = null

  @Volatile
  private var stripeAccountId: String? = null

  @Volatile
  private var generation: Int = 0

  /**
   * True when no client is installed. [clear] sets this; it does not move [generation]
   * back to 0. A generation of 0 is only the value before the first install.
   */
  @Volatile
  private var cleared: Boolean = true

  private val installListeners = CopyOnWriteArraySet<() -> Unit>()
  private var ownerRef: WeakReference<Any>? = null
  private val invalidatedOwners = Collections.newSetFromMap(WeakHashMap<Any, Boolean>())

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
   * [PaymentConfiguration] is written before install listeners run.
   * Returns false without writing when [owner] is already invalidated.
   * A nil [owner] clears the recorded owner so a previous runtime cannot invalidate this client.
   * An empty [stripeAccountId] is stored as null.
   */
  fun install(
    context: Context,
    stripe: Stripe,
    publishableKey: String,
    stripeAccountId: String?,
    owner: Any? = null,
  ): Boolean {
    val wrote =
      synchronized(this) {
        if (owner != null && invalidatedOwners.contains(owner)) {
          false
        } else {
          // The owner is visible before the client, under this lock, so a
          // concurrent invalidation cannot observe a client whose owner is
          // still missing. init() rejects a blank, secret, or restricted key
          // before it writes PaymentConfiguration; put the previous owner back
          // so that rejection does not stick.
          val previousOwner = ownerRef
          val accountId = normalizedStripeAccountId(stripeAccountId)
          ownerRef = owner?.let { WeakReference(it) }
          try {
            PaymentConfiguration.init(context, publishableKey, accountId)
          } catch (rejected: IllegalArgumentException) {
            ownerRef = previousOwner
            throw rejected
          }
          this.stripe = stripe
          this.publishableKey = publishableKey
          this.stripeAccountId = accountId
          generation += 1
          cleared = false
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
        stripeAccountId != normalizedStripeAccountId(installed.stripeAccountId)
      ) {
        return
      }
      val key = installed.publishableKey ?: return
      PaymentConfiguration.init(context, key, normalizedStripeAccountId(installed.stripeAccountId))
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

  /**
   * Drops the process client and marks it not installed. [generation] stays where it is
   * so the next [install] publishes a new one. The holder outlives a JS reload.
   */
  @Synchronized
  fun clear() {
    clearLocked()
  }

  /** Records [owner] as dead and drops the client when that owner installed it. */
  fun markRuntimeInvalidated(owner: Any) {
    synchronized(this) {
      invalidatedOwners.add(owner)
      if (ownerRef?.get() === owner) {
        clearLocked()
      }
    }
  }

  /** Drops the client when [owner] is still the runtime that installed it. */
  @Synchronized
  fun clearIfOwnedBy(owner: Any) {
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
    if (owner != null && !invalidatedOwners.contains(owner)) return
    clearLocked()
  }

  private fun clearLocked() {
    stripe = null
    publishableKey = null
    stripeAccountId = null
    cleared = true
    ownerRef = null
  }

  private fun normalizedStripeAccountId(stripeAccountId: String?): String? =
    stripeAccountId?.takeUnless { it.isEmpty() }
}
