package com.reactnativestripesdk

import android.content.Context
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.core.AppInfo
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers
import java.lang.ref.WeakReference
import com.reactnativestripe.core.StripeSdkModule as CoreStripeSdkModule

/**
 * Owner-scoped clear on [StripeClientHolder]. Two module instances stand in for two hosts.
 * `init` calls [StripeClientHolder.clearIfUnownedOrInvalidated]. `invalidate` calls
 * [StripeClientHolder.clearIfOwnedBy].
 */
@RunWith(RobolectricTestRunner::class)
class StripeClientHolderOwnerClearTest {
  private val context: Context = RuntimeEnvironment.getApplication()
  private var savedStripe: Stripe? = null
  private var savedKey: String? = null
  private var savedAccount: String? = null
  private var savedGeneration = 0
  private var savedCleared = true
  private var savedOwnerRef: Any? = null
  private var savedConfiguration: PaymentConfiguration? = null
  private var savedAppInfo: AppInfo? = null

  @Before
  fun saveHolder() {
    savedStripe = StripeClientHolder.stripe
    savedKey = StripeClientHolder.publishableKey
    savedAccount = StripeClientHolder.stripeAccountId
    savedGeneration = ReflectionHelpers.getField(StripeClientHolder, "generation")
    savedCleared = StripeClientHolder.cleared
    savedOwnerRef = ReflectionHelpers.getField(StripeClientHolder, "ownerRef")
    savedConfiguration = savedPaymentConfiguration(context)
    savedAppInfo = Stripe.appInfo
  }

  @After
  fun restoreHolder() {
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    ReflectionHelpers.setField(StripeClientHolder, "ownerRef", savedOwnerRef)
    restorePaymentConfiguration(context, savedConfiguration)
    Stripe.appInfo = savedAppInfo
  }

  @Test
  fun staleInvalidateIsANoOpAfterANewerOwnerInstalls() {
    val first = module()
    val second = module()
    install(first, "pk_first", "acct_first")
    val newer = install(second, "pk_second", "acct_second")
    val generation = StripeClientHolder.generation

    ReflectionHelpers.setField(first, "runtimeInvalidated", true)
    StripeClientHolder.clearIfOwnedBy(first)

    assertThat(StripeClientHolder.stripe).isSameInstanceAs(newer)
    assertThat(StripeClientHolder.publishableKey).isEqualTo("pk_second")
    assertThat(StripeClientHolder.stripeAccountId).isEqualTo("acct_second")
    assertThat(StripeClientHolder.cleared).isFalse()
    assertThat(StripeClientHolder.generation).isEqualTo(generation)
  }

  @Test
  fun secondLiveHostInitDoesNotWipeTheInstall() {
    val first = module()
    val installed = install(first, "pk_live", "acct_live")
    val generation = StripeClientHolder.generation

    val second = module()

    assertThat(StripeClientHolder.stripe).isSameInstanceAs(installed)
    assertThat(StripeClientHolder.publishableKey).isEqualTo("pk_live")
    assertThat(StripeClientHolder.stripeAccountId).isEqualTo("acct_live")
    assertThat(StripeClientHolder.cleared).isFalse()
    assertThat(StripeClientHolder.generation).isEqualTo(generation)
    java.lang.ref.Reference.reachabilityFence(first)
  }

  @Test
  fun newRuntimeClearsAfterTheOwnerIsInvalidatedAndGenerationStaysMonotonic() {
    val first = module()
    val before = StripeClientHolder.generation
    install(first, "pk_owner", "acct_owner")
    val afterInstall = StripeClientHolder.generation
    assertThat(afterInstall).isGreaterThan(before)

    ReflectionHelpers.setField(first, "runtimeInvalidated", true)
    val second = module()

    assertNotInstalled(afterInstall)
    java.lang.ref.Reference.reachabilityFence(first)
    StripeClientHolder.install(
      context,
      mock(Stripe::class.java),
      "pk_next",
      null,
      second,
    )
    assertThat(StripeClientHolder.generation).isGreaterThan(afterInstall)
    assertThat(StripeClientHolder.cleared).isFalse()
    assertThat(StripeClientHolder.publishableKey).isEqualTo("pk_next")
  }

  @Test
  fun newRuntimeClearsWhenTheOwnerIsGone() {
    val first = module()
    install(first, "pk_gone", "acct_gone")
    val generation = StripeClientHolder.generation
    assertThat(generation).isGreaterThan(0)
    ReflectionHelpers.setField(
      StripeClientHolder,
      "ownerRef",
      WeakReference<CoreStripeSdkModule>(null),
    )

    val second = module()

    assertNotInstalled(generation)
    assertThat(second).isNotNull()
  }

  @Test
  fun invalidatedModuleInitialiseDoesNotInstall() {
    val first = module()
    val second = module()
    install(first, "pk_first", "acct_first")
    val newer = install(second, "pk_second", "acct_second")
    val generation = StripeClientHolder.generation
    ReflectionHelpers.setField(first, "runtimeInvalidated", true)
    val appInfoBefore = Stripe.appInfo

    val promise = FakePromise()
    first.initialise(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_stolen",
        "stripeAccountId",
        "acct_stolen",
        "appInfo",
        JavaOnlyMap.of("name", "late"),
      ),
      promise,
    )

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap
    val error = resolved.getMap("error")
    assertThat(error?.getString("code")).isEqualTo("Failed")
    assertThat(error?.getString("message")).isEqualTo(
      "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
    )
    assertThat(promise.rejectCalls.asChannel().tryReceive().getOrNull()).isNull()
    assertThat(StripeClientHolder.stripe).isSameInstanceAs(newer)
    assertThat(StripeClientHolder.publishableKey).isEqualTo("pk_second")
    assertThat(StripeClientHolder.stripeAccountId).isEqualTo("acct_second")
    assertThat(StripeClientHolder.cleared).isFalse()
    assertThat(StripeClientHolder.generation).isEqualTo(generation)
    assertThat(Stripe.appInfo).isEqualTo(appInfoBefore)
    val stillInvalidated: Boolean = ReflectionHelpers.getField(first, "runtimeInvalidated")
    assertThat(stillInvalidated).isTrue()
  }

  private fun assertNotInstalled(generation: Int) {
    assertThat(StripeClientHolder.cleared).isTrue()
    assertThat(StripeClientHolder.stripe).isNull()
    assertThat(StripeClientHolder.publishableKey).isNull()
    assertThat(StripeClientHolder.stripeAccountId).isNull()
    assertThat(StripeClientHolder.generation).isEqualTo(generation)
    assertThat(StripeClientHolder.generation).isGreaterThan(0)
  }

  private fun module(): CoreStripeSdkModule =
    CoreStripeSdkModule(BridgeReactContext(context))

  private fun install(
    owner: CoreStripeSdkModule,
    publishableKey: String,
    stripeAccountId: String?,
  ): Stripe {
    val stripe = mock(Stripe::class.java)
    StripeClientHolder.install(context, stripe, publishableKey, stripeAccountId, owner)
    return stripe
  }
}
