package com.reactnativestripesdk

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
import java.util.Collections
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
    assertTrue(done.await(5, TimeUnit.SECONDS))
    pool.shutdownNow()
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

  @Test
  fun installed_doesNotPairStripeFromOneInstallWithTheAccountOfAnother() {
    val context = RuntimeEnvironment.getApplication()
    val first = mock(Stripe::class.java)
    val second = mock(Stripe::class.java)
    val installs =
      listOf(
        Triple(first, "pk_a", "acct_a"),
        Triple(second, "pk_b", "acct_b"),
      )
    val accountForStripe = mapOf(first to "acct_a", second to "acct_b")
    val seen = Collections.synchronizedList(mutableListOf<Pair<Stripe?, String?>>())
    val start = CountDownLatch(1)
    val done = CountDownLatch(2)
    val pool = Executors.newFixedThreadPool(2)
    val iterations = 100
    pool.execute {
      start.await(2, TimeUnit.SECONDS)
      repeat(iterations) { index ->
        val (stripe, key, account) = installs[index % installs.size]
        StripeClientHolder.install(context, stripe, key, account)
      }
      done.countDown()
    }
    pool.execute {
      start.await(2, TimeUnit.SECONDS)
      repeat(iterations) {
        val installed = StripeClientHolder.installed()
        seen += installed.stripe to installed.stripeAccountId
      }
      done.countDown()
    }
    start.countDown()
    assertTrue(done.await(5, TimeUnit.SECONDS))
    pool.shutdownNow()
    assertTrue(
      seen.all { (stripe, account) ->
        stripe == null || accountForStripe[stripe] == account
      },
    )
  }
}
