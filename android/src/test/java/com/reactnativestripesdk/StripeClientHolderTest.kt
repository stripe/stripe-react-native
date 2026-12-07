package com.reactnativestripesdk

import android.os.Looper
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class StripeClientHolderTest {
  @After
  fun tearDown() {
    setHolderFields(stripe = null, publishableKey = null, stripeAccountId = null)
    PaymentConfiguration.clearInstance()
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
    pairs.forEachIndexed { index, (key, account) ->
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
      // Keep context referenced so Robolectric stays warm.
      context.packageName
      index
    }
    start.countDown()
    try {
      // Install listeners post to the main looper. Idling here lets those tasks run.
      // A blocking await pins this thread, so the posts stay queued and the workers stall.
      val deadlineNanos = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
      while (done.count > 0 && System.nanoTime() < deadlineNanos) {
        shadowOf(Looper.getMainLooper()).idleFor(16, TimeUnit.MILLISECONDS)
      }
      assertTrue(done.count == 0L)
    } finally {
      pool.shutdownNow()
    }
    assertTrue(seen.all { it in pairs || it.first == null })
    assertTrue(seen.any { it == pairs[0] })
    assertTrue(seen.any { it == pairs[1] })
  }

  @Test
  fun installed_agreesWithPaymentConfigurationAfterInstall() {
    val context = RuntimeEnvironment.getApplication()
    val stripe = mock(Stripe::class.java)
    StripeClientHolder.install(context, stripe, "pk_client", "acct_client")

    val snapshot = StripeClientHolder.snapshot()
    val installed = StripeClientHolder.installed()
    val configuration = PaymentConfiguration.getInstance(context)
    assertEquals(snapshot.publishableKey, configuration.publishableKey)
    assertEquals(snapshot.stripeAccountId, configuration.stripeAccountId)
    assertSame(stripe, installed.stripe)
    assertEquals(installed.publishableKey, snapshot.publishableKey)
    assertEquals(installed.stripeAccountId, snapshot.stripeAccountId)
  }
}
