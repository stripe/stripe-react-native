package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.content.Context
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class StripeClientHolderTest {
  private var savedPublishableKey: String? = null
  private var savedStripeAccountId: String? = null
  private var hadPaymentConfiguration = false

  @Before
  fun savePaymentConfiguration() {
    val context = RuntimeEnvironment.getApplication()
    try {
      val configuration = PaymentConfiguration.getInstance(context)
      savedPublishableKey = configuration.publishableKey
      savedStripeAccountId = configuration.stripeAccountId
      hadPaymentConfiguration = true
    } catch (_: IllegalStateException) {
      hadPaymentConfiguration = false
      savedPublishableKey = null
      savedStripeAccountId = null
    }
  }

  @After
  @SuppressLint("RestrictedApi")
  fun tearDown() {
    StripeClientHolder.clear()
    val context = RuntimeEnvironment.getApplication()
    val key = savedPublishableKey
    if (hadPaymentConfiguration && key != null) {
      PaymentConfiguration.init(context, key, savedStripeAccountId)
    } else {
      // clearInstance drops the in-memory singleton. getInstance reloads
      // SharedPreferences, so those keys have to go too or the last test
      // key comes back.
      PaymentConfiguration.clearInstance()
      val prefsName = PaymentConfiguration::class.java.canonicalName
      if (prefsName != null) {
        context
          .getSharedPreferences(prefsName, Context.MODE_PRIVATE)
          .edit()
          .remove(PAYMENT_CONFIGURATION_KEY)
          .remove(PAYMENT_CONFIGURATION_ACCOUNT)
          .apply()
      }
    }
  }

  @Test
  fun snapshot_returnsKeyAndAccountFromOneInstall() {
    val context = RuntimeEnvironment.getApplication()
    val pairs =
      listOf(
        "pk_a" to "acct_a",
        "pk_b" to "acct_b",
      )
    val seen = Collections.synchronizedSet(mutableSetOf<Pair<String?, String?>>())
    val start = CountDownLatch(1)
    val done = CountDownLatch(2)
    val pool = Executors.newFixedThreadPool(2)
    pairs.forEach { (key, account) ->
      pool.execute {
        start.await(2, TimeUnit.SECONDS)
        repeat(50) {
          val stripe = mock(Stripe::class.java)
          StripeClientHolder.install(context, stripe, key, account)
          val snapshot = StripeClientHolder.snapshot()
          seen += snapshot.publishableKey to snapshot.stripeAccountId
        }
        done.countDown()
      }
    }
    start.countDown()
    try {
      assertTrue(done.await(5, TimeUnit.SECONDS))
    } finally {
      pool.shutdownNow()
    }
    assertTrue(seen.all { it == "pk_a" to "acct_a" || it == "pk_b" to "acct_b" })
    assertTrue(seen.any { it == pairs[0] })
    assertTrue(seen.any { it == pairs[1] })
  }

  @Test
  fun clear_dropsStoredPaymentConfiguration() {
    val context = RuntimeEnvironment.getApplication()
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_first", "acct_first")
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_clear", "acct_clear")
    val generation = StripeClientHolder.snapshot().generation

    StripeClientHolder.clear()

    val after = StripeClientHolder.snapshot()
    val installed = StripeClientHolder.installed()
    assertTrue(after.cleared)
    assertEquals(generation, after.generation)
    assertNull(installed.stripe)
    assertNull(installed.publishableKey)
    assertNull(installed.stripeAccountId)
    val configuration = PaymentConfiguration.getInstance(context)
    assertEquals("pk_clear", configuration.publishableKey)
    assertEquals("acct_clear", configuration.stripeAccountId)
  }

  @Test
  fun lateRestoreDoesNotOverwriteANewerInstall() {
    val context = RuntimeEnvironment.getApplication()
    val olderStripe = mock(Stripe::class.java)
    StripeClientHolder.install(context, olderStripe, "pk_a", "acct_a")
    val older = StripeClientHolder.installed()
    val newerStripe = mock(Stripe::class.java)
    StripeClientHolder.install(context, newerStripe, "pk_b", "acct_b")

    StripeClientHolder.restorePaymentConfiguration(context, older)

    val configuration = PaymentConfiguration.getInstance(context)
    assertEquals("pk_b", configuration.publishableKey)
    assertEquals("acct_b", configuration.stripeAccountId)
    assertSame(newerStripe, StripeClientHolder.installed().stripe)
  }

  @Test
  fun matchingRestoreRewritesPaymentConfiguration() {
    val context = RuntimeEnvironment.getApplication()
    val stripe = mock(Stripe::class.java)
    StripeClientHolder.install(context, stripe, "pk_match", "acct_match")
    val installed = StripeClientHolder.installed()
    PaymentConfiguration.init(context, "pk_perturbed", "acct_perturbed")

    StripeClientHolder.restorePaymentConfiguration(context, installed)

    val configuration = PaymentConfiguration.getInstance(context)
    assertEquals("pk_match", configuration.publishableKey)
    assertEquals("acct_match", configuration.stripeAccountId)
    assertSame(stripe, StripeClientHolder.installed().stripe)
  }

  @Test
  fun restoreWithNullPublishableKeyIsANoOp() {
    val context = RuntimeEnvironment.getApplication()
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_keep", "acct_keep")
    StripeClientHolder.clear()
    PaymentConfiguration.init(context, "pk_keep", "acct_keep")
    val cleared = StripeClientHolder.installed()
    assertNull(cleared.stripe)
    assertNull(cleared.publishableKey)

    StripeClientHolder.restorePaymentConfiguration(context, cleared)

    val configuration = PaymentConfiguration.getInstance(context)
    assertEquals("pk_keep", configuration.publishableKey)
    assertEquals("acct_keep", configuration.stripeAccountId)
    assertNull(StripeClientHolder.installed().stripe)
  }

  @Test
  fun invalidatedOwnerDoesNotPublishAClient() {
    val context = RuntimeEnvironment.getApplication()
    val owner = Any()
    StripeClientHolder.markRuntimeInvalidated(owner)
    val generation = StripeClientHolder.snapshot().generation
    var calls = 0
    val remove = StripeClientHolder.addInstallListener { calls += 1 }

    val wrote =
      try {
        StripeClientHolder.install(
          context,
          mock(Stripe::class.java),
          "pk_dead",
          "acct_dead",
          owner,
        )
      } finally {
        remove()
      }

    assertFalse(wrote)
    assertEquals(0, calls)
    assertEquals(generation, StripeClientHolder.snapshot().generation)
    val installed = StripeClientHolder.installed()
    assertNull(installed.stripe)
    assertNull(installed.publishableKey)
    assertNull(installed.stripeAccountId)
  }

  @Test
  fun installed_agreesWithPaymentConfigurationAfterInstall() {
    val context = RuntimeEnvironment.getApplication()
    val stripe = mock(Stripe::class.java)
    val generation = StripeClientHolder.snapshot().generation
    StripeClientHolder.install(context, stripe, "pk_client", "acct_client")

    val snapshot = StripeClientHolder.snapshot()
    assertEquals(generation + 1, snapshot.generation)
    assertFalse(snapshot.cleared)
    val installed = StripeClientHolder.installed()
    val configuration = PaymentConfiguration.getInstance(context)
    assertEquals(snapshot.publishableKey, configuration.publishableKey)
    assertEquals(snapshot.stripeAccountId, configuration.stripeAccountId)
    assertSame(stripe, installed.stripe)
    assertEquals(installed.publishableKey, snapshot.publishableKey)
    assertEquals(installed.stripeAccountId, snapshot.stripeAccountId)
  }

  @Test
  fun rejectedKeyDoesNotReplaceTheOwner() {
    val context = RuntimeEnvironment.getApplication()
    val owner = Any()
    val stripe = mock(Stripe::class.java)
    assertTrue(StripeClientHolder.install(context, stripe, "pk_kept", "acct_kept", owner))
    val generation = StripeClientHolder.snapshot().generation

    val intruder = Any()
    val failure =
      runCatching {
        StripeClientHolder.install(
          context,
          mock(Stripe::class.java),
          "sk_not_a_publishable_key",
          "acct_new",
          intruder,
        )
      }

    assertTrue(failure.exceptionOrNull() is IllegalArgumentException)
    val kept = StripeClientHolder.installed()
    assertSame(stripe, kept.stripe)
    assertEquals("pk_kept", kept.publishableKey)
    assertEquals("acct_kept", kept.stripeAccountId)
    val configuration = PaymentConfiguration.getInstance(context)
    assertEquals("pk_kept", configuration.publishableKey)
    assertEquals("acct_kept", configuration.stripeAccountId)
    assertEquals(generation, StripeClientHolder.snapshot().generation)

    StripeClientHolder.markRuntimeInvalidated(intruder)
    assertSame(stripe, StripeClientHolder.installed().stripe)
    StripeClientHolder.markRuntimeInvalidated(owner)
    assertNull(StripeClientHolder.installed().stripe)
  }

  @Test
  fun addInstallListener_firesOnceThenStopsAfterRemoval() {
    val context = RuntimeEnvironment.getApplication()
    var calls = 0
    val remove = StripeClientHolder.addInstallListener { calls += 1 }
    try {
      val first =
        StripeClientHolder.install(context, mock(Stripe::class.java), "pk_listen", "acct_listen")
      assertTrue(first)
      assertEquals(1, calls)
      remove()
      val second =
        StripeClientHolder.install(
          context,
          mock(Stripe::class.java),
          "pk_listen_2",
          "acct_listen_2",
        )
      assertTrue(second)
      assertEquals(1, calls)
    } finally {
      remove()
    }
  }

  @Test
  fun clearIfOwnedBy_dropsOnlyThatOwner() {
    val context = RuntimeEnvironment.getApplication()
    val owner = Any()
    val stripe = mock(Stripe::class.java)
    assertTrue(StripeClientHolder.install(context, stripe, "pk_own", "acct_own", owner))

    StripeClientHolder.clearIfOwnedBy(Any())
    assertSame(stripe, StripeClientHolder.installed().stripe)
    assertFalse(StripeClientHolder.snapshot().cleared)

    StripeClientHolder.clearIfOwnedBy(owner)
    val cleared = StripeClientHolder.installed()
    assertNull(cleared.stripe)
    assertTrue(StripeClientHolder.snapshot().cleared)
    assertNull(cleared.publishableKey)
    assertNull(cleared.stripeAccountId)
  }

  @Test
  fun clearIfUnownedOrInvalidated_keepsALiveOwnerAndDropsAnUnownedClient() {
    val context = RuntimeEnvironment.getApplication()
    val owner = Any()
    val owned = mock(Stripe::class.java)
    assertTrue(StripeClientHolder.install(context, owned, "pk_live", "acct_live", owner))

    StripeClientHolder.clearIfUnownedOrInvalidated()
    assertSame(owned, StripeClientHolder.installed().stripe)
    assertFalse(StripeClientHolder.snapshot().cleared)
    assertEquals("pk_live", StripeClientHolder.installed().publishableKey)
    assertEquals("acct_live", StripeClientHolder.installed().stripeAccountId)

    val unowned = mock(Stripe::class.java)
    assertTrue(StripeClientHolder.install(context, unowned, "pk_none", null, null))
    StripeClientHolder.clearIfUnownedOrInvalidated()
    val cleared = StripeClientHolder.installed()
    assertNull(cleared.stripe)
    assertTrue(StripeClientHolder.snapshot().cleared)
    assertNull(cleared.publishableKey)
  }

  @Test
  fun emptyStripeAccountIdStoresNull() {
    val context = RuntimeEnvironment.getApplication()
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_acct", "acct_live")
    assertEquals("acct_live", StripeClientHolder.installed().stripeAccountId)
    assertEquals("acct_live", PaymentConfiguration.getInstance(context).stripeAccountId)

    val stripe = mock(Stripe::class.java)
    StripeClientHolder.install(context, stripe, "pk_empty", "")

    val installed = StripeClientHolder.installed()
    assertSame(stripe, installed.stripe)
    assertEquals("pk_empty", installed.publishableKey)
    assertNull(installed.stripeAccountId)
    assertNull(StripeClientHolder.snapshot().stripeAccountId)
    val configuration = PaymentConfiguration.getInstance(context)
    assertEquals("pk_empty", configuration.publishableKey)
    assertNull(configuration.stripeAccountId)
  }

  @Test
  fun nilOwnerReinstallIgnoresStaleOwnerInvalidation() {
    val context = RuntimeEnvironment.getApplication()
    val ownerA = Any()
    val first = mock(Stripe::class.java)
    assertTrue(StripeClientHolder.install(context, first, "pk_owner_a", "acct_owner_a", ownerA))

    val replacement = mock(Stripe::class.java)
    assertTrue(StripeClientHolder.install(context, replacement, "pk_nil_owner", "acct_nil_owner", null))

    StripeClientHolder.markRuntimeInvalidated(ownerA)

    val installed = StripeClientHolder.installed()
    assertSame(replacement, installed.stripe)
    assertEquals("pk_nil_owner", installed.publishableKey)
    assertEquals("acct_nil_owner", installed.stripeAccountId)
    assertFalse(StripeClientHolder.snapshot().cleared)
  }
}

// PaymentConfiguration.Store writes these and getInstance reloads them after
// clearInstance. They are not part of the public Stripe API.
private const val PAYMENT_CONFIGURATION_KEY = "key_publishable_key"
private const val PAYMENT_CONFIGURATION_ACCOUNT = "key_account_id"
