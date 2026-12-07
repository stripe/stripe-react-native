package com.reactnativestripe.core

import android.content.Context
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.stripe.android.PaymentConfiguration

object ProcessClientGuard {
  data class CallClient(
    val publishableKey: String,
    val stripeAccountId: String?,
  )

  data class ClientMismatch(
    val notInitialized: Boolean,
    val message: String,
  )

  private const val NOT_INITIALIZED_MESSAGE =
    "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call."

  /** The call's client when it differs from the installed one. */
  fun callClientOrNull(args: ReadableMap?): CallClient? =
    callClientOrNull(args, StripeClientHolder.installed())

  /** The call's client when it differs from [installed]. An empty account equals a missing one. */
  fun callClientOrNull(
    args: ReadableMap?,
    installed: StripeClientHolder.Installed,
  ): CallClient? {
    val call = passedClientOrNull(args) ?: return null
    if (
      sameClient(
        call.publishableKey,
        call.stripeAccountId,
        installed.publishableKey,
        installed.stripeAccountId,
      )
    ) {
      return null
    }
    return call
  }

  /**
   * The call's client whenever it passes one, including one equal to the installed client. An
   * object that must keep its client after a later install binds or compares this value.
   */
  fun passedClientOrNull(args: ReadableMap?): CallClient? {
    val publishableKey = args?.stringOrNull("publishableKey") ?: return null
    return CallClient(publishableKey, args.stringOrNull("stripeAccountId")?.takeIf { it.isNotEmpty() })
  }

  /**
   * [remedy] replaces the last sentence. [expected] is compared when [call] is null. A null [call]
   * whose [expected] client differs from the holder names that entry client and uses the
   * call-client remedy. A null [call] with no [expected], or one equal to the holder, keeps the
   * PaymentConfiguration-drift detail and the install-again remedy.
   */
  fun mismatch(
    context: Context,
    surface: String,
    call: CallClient?,
    remedy: String? = null,
    expected: CallClient? = null,
  ): ClientMismatch? {
    val snapshot = StripeClientHolder.snapshot()
    val installed =
      if (snapshot.cleared) {
        null
      } else {
        try {
          PaymentConfiguration.getInstance(context)
        } catch (e: IllegalStateException) {
          null
        }
      }
    if (installed == null) {
      return ClientMismatch(notInitialized = true, message = NOT_INITIALIZED_MESSAGE)
    }
    val holder = CallClient(snapshot.publishableKey.orEmpty(), snapshot.stripeAccountId)
    val effective = call ?: expected ?: holder
    if (
      sameClient(
        effective.publishableKey,
        effective.stripeAccountId,
        installed.publishableKey,
        installed.stripeAccountId,
      )
    ) {
      return null
    }
    val configured = describe(installed.publishableKey, installed.stripeAccountId)
    val entry = expected
    val replacedEntryClient =
      call == null &&
        entry != null &&
        !sameClient(
          entry.publishableKey,
          entry.stripeAccountId,
          holder.publishableKey,
          holder.stripeAccountId,
        )
    val detail =
      if (call != null) {
        "This call's client is ${describe(call.publishableKey, call.stripeAccountId)}. " +
          "The installed client is $configured."
      } else if (replacedEntryClient) {
        val described = checkNotNull(entry)
        "This call's client is ${describe(described.publishableKey, described.stripeAccountId)}. " +
          "The installed client is $configured."
      } else {
        val described = entry ?: holder
        "Native PaymentConfiguration no longer matches it: the installed client is " +
          "${describe(described.publishableKey, described.stripeAccountId)}, and PaymentConfiguration holds $configured."
      }
    return ClientMismatch(
      notInitialized = false,
      message =
        "$surface on Android can only use the installed Stripe client. $detail " +
          (remedy ?: if (call != null || replacedEntryClient) CALL_CLIENT_REMEDY else CHANGED_CONFIGURATION_REMEDY),
    )
  }

  private const val CALL_CLIENT_REMEDY = "Use the root StripeClientProvider client for this call."
  private const val CHANGED_CONFIGURATION_REMEDY =
    "Something outside the Stripe client changed PaymentConfiguration; install the client again with installStripeClient."

  private fun truncateKey(publishableKey: String): String {
    val prefix = KEY_PREFIXES.firstOrNull { publishableKey.startsWith(it) }.orEmpty()
    return "$prefix…${publishableKey.removePrefix(prefix).takeLast(4)}"
  }

  private fun describe(
    publishableKey: String,
    stripeAccountId: String?,
  ): String =
    "${truncateKey(publishableKey)} (stripeAccountId: ${stripeAccountId?.takeIf { it.isNotEmpty() } ?: "none"})"

  private fun sameClient(
    publishableKey: String?,
    stripeAccountId: String?,
    otherPublishableKey: String?,
    otherStripeAccountId: String?,
  ): Boolean =
    publishableKey == otherPublishableKey &&
      stripeAccountId.orEmpty() == otherStripeAccountId.orEmpty()

  private val KEY_PREFIXES = listOf("pk_test_", "pk_live_")
}

private fun ReadableMap.stringOrNull(key: String): String? =
  if (hasKey(key) && getType(key) == ReadableType.String) getString(key) else null
