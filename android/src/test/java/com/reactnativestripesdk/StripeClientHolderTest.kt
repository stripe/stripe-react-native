package com.reactnativestripesdk

import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.Stripe
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class StripeClientHolderTest {
  @After
  fun tearDown() {
    StripeClientHolder.stripe = null
    StripeClientHolder.publishableKey = null
    StripeClientHolder.stripeAccountId = null
  }

  @Test
  fun snapshot_returnsKeyAndAccountFromOneInstall() {
    val context = RuntimeEnvironment.getApplication()
    val pairs =
      listOf(
        "pk_a" to "acct_a",
        "pk_b" to "acct_b",
      )
    val seen = java.util.Collections.synchronizedSet(mutableSetOf<Pair<String?, String?>>())
    val start = CountDownLatch(1)
    val done = CountDownLatch(2)
    val pool = Executors.newFixedThreadPool(2)
    pairs.forEachIndexed { index, (key, account) ->
      pool.execute {
        start.await(2, TimeUnit.SECONDS)
        repeat(50) {
          val stripe = mock(Stripe::class.java)
          StripeClientHolder.install(stripe, key, account)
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
    assertTrue(done.await(5, TimeUnit.SECONDS))
    pool.shutdownNow()
    assertTrue(seen.all { it in pairs || it.first == null })
    assertTrue(seen.any { it == pairs[0] })
    assertTrue(seen.any { it == pairs[1] })
  }
}
