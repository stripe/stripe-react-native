@file:OptIn(ExperimentalCryptoOnramp::class)

package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.crypto.onramp.ExperimentalCryptoOnramp
import com.stripe.android.crypto.onramp.OnrampCoordinator
import com.stripe.android.crypto.onramp.model.OnrampAttachKycInfoResult
import com.stripe.android.crypto.onramp.model.OnrampConfigurationResult
import com.stripe.android.crypto.onramp.model.OnrampCreateCryptoPaymentTokenResult
import com.stripe.android.crypto.onramp.model.OnrampDeleteWalletAddressResult
import com.stripe.android.crypto.onramp.model.OnrampGetWalletOwnershipChallengeResult
import com.stripe.android.crypto.onramp.model.OnrampHasLinkAccountResult
import com.stripe.android.crypto.onramp.model.OnrampLogOutResult
import com.stripe.android.crypto.onramp.model.OnrampRegisterLinkUserResult
import com.stripe.android.crypto.onramp.model.OnrampRegisterWalletAddressResult
import com.stripe.android.crypto.onramp.model.OnrampRetrieveMissingIdentifiersResult
import com.stripe.android.crypto.onramp.model.OnrampSubmitIdentifiersResult
import com.stripe.android.crypto.onramp.model.OnrampSubmitWalletOwnershipSignatureResult
import com.stripe.android.crypto.onramp.model.OnrampTokenAuthenticationResult
import com.stripe.android.crypto.onramp.model.OnrampUpdatePhoneNumberResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.`when`
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

@RunWith(RobolectricTestRunner::class)
class OnrampSdkModuleTest {
  @Test
  fun registerLinkUser_doesNotRethrowWhenResolveFailsAfterCoordinatorFailure() = withInstalledClient(KEY) {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "registerLinkUser") {
          throw IllegalStateException("coordinator failed")
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setConfiguredCoordinator(module, coordinator)

    val worker = AtomicReference<Thread>()
    val entered = CountDownLatch(1)
    val promise =
      object : Promise by FakePromise() {
        override fun resolve(value: Any?) {
          worker.set(Thread.currentThread())
          entered.countDown()
          throw IllegalStateException("resolve failed")
        }
      }
    val escaped = AtomicReference<Throwable>()
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { _, error ->
      escaped.compareAndSet(null, error)
    }
    try {
      module.registerLinkUser(
        JavaOnlyMap.of(
          "email",
          "jenny@example.com",
          "phone",
          "+15555550100",
          "country",
          "US",
        ),
        promise,
      )
      assertTrue("registerLinkUser never resolved the failure", entered.await(5, TimeUnit.SECONDS))
      val thread = worker.get()
      val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
      while (thread.state == Thread.State.RUNNABLE && System.nanoTime() < deadline) {
        Thread.yield()
      }
      assertNotEquals(Thread.State.RUNNABLE, thread.state)
      assertNull(escaped.get())
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(previous)
      module.invalidate()
    }
  }

  @Test
  fun registerLinkUser_doesNotResolveOnrampFailureWhenCoordinatorThrowsCancellationException() =
    withInstalledClient(KEY) {
      val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
      val coordinatorCanceled = CountDownLatch(1)
      val coordinator =
        mock(OnrampCoordinator::class.java) { invocation ->
          if (invocation.method.name == "registerLinkUser") {
            coordinatorCanceled.countDown()
            throw CancellationException("registerLinkUser canceled")
          } else {
            RETURNS_DEFAULTS.answer(invocation)
          }
        }
      setConfiguredCoordinator(module, coordinator)

      val promise = FakePromise()
      try {
        module.registerLinkUser(JavaOnlyMap.of("email", "jenny@example.com"), promise)
        assertTrue(
          "registerLinkUser coordinator never threw CancellationException",
          coordinatorCanceled.await(5, TimeUnit.SECONDS),
        )
        promise.ensureAllEventsConsumed()
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_configuresForTheInstalledClientWithoutAnAccount() =
    withInstalledClient(KEY) {
      val (module, coordinator) = initialisedModule(KEY, null)
      try {
        val error = configure(module, null).getMap("error")
        assertTrue(configured(coordinator))
        assertNotEquals("client_mismatch", error?.getString("stripeErrorCode"))
        assertFalse(error?.getString("message").orEmpty().startsWith("Onramp on Android"))
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_failsBeforeConfiguringWhenTheInstalledClientHasAnAccount() =
    withInstalledClient(KEY, "acct_connected") {
      val (module, coordinator) = initialisedModule(KEY, "acct_connected")
      try {
        val error = requireNotNull(configure(module, null).getMap("error"))
        assertFalse(configured(coordinator))
        assertEquals("client_mismatch", error.getString("stripeErrorCode"))
        assertEquals(
          "Onramp on Android can only use the installed Stripe client. " +
            "The installed client has stripeAccountId acct_connected, and Onramp configure would replace it " +
            "with a client that has none. Use a root StripeClientProvider client without a stripeAccountId, " +
            "and pass a per-call client for connected-account work.",
          error.getString("message"),
        )
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun invalidate_failsAPendingCheckoutClientSecretWait() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null)
      val pending = pendingCheckoutClientSecret(module)
      module.invalidate()
      assertFailedCheckoutClientSecret(pending)
      assertNull(checkoutClientSecretDeferred(module))
    }

  @Test
  fun configureOnramp_failsAPendingCheckoutClientSecretWaitOnceItPassesThePreChecks() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null)
      try {
        val pending = pendingCheckoutClientSecret(module)
        configure(module, null)
        assertFailedCheckoutClientSecret(pending)
        assertNull(checkoutClientSecretDeferred(module))
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun requestCheckoutClientSecret_resolvesWithASecretProvidedDuringTheEmit() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null)
      try {
        var requestedId: String? = null
        val secret =
          runBlocking {
            module.requestCheckoutClientSecret("cos_1") { params ->
              requestedId = params.getString("onrampSessionId")
              module.provideCheckoutClientSecret("cos_secret")
            }
          }
        assertEquals("cos_1", requestedId)
        assertEquals("cos_secret", secret)
        assertNull(checkoutClientSecretDeferred(module))
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun requestCheckoutClientSecret_failsWhenJsAnswersWithoutASecret() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null)
      try {
        val failure =
          runCatching {
            runBlocking {
              module.requestCheckoutClientSecret("cos_1") { module.provideCheckoutClientSecret(null) }
            }
          }.exceptionOrNull()
        assertEquals("Failed to provide checkout client secret", failure?.message)
        assertNull(checkoutClientSecretDeferred(module))
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun requestCheckoutClientSecret_failsTheRequestItReplaces() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null)
      try {
        val first = waitingCheckoutClientSecret(module, "cos_1")
        val second = waitingCheckoutClientSecret(module, "cos_2")
        assertEquals("Failed to provide checkout client secret", failureMessage(first))
        assertFalse(second.isCompleted)
        module.provideCheckoutClientSecret("cos_secret")
        assertEquals("cos_secret", runBlocking { second.await() })
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun requestCheckoutClientSecret_failsWhenConfigureArrivesMidWait() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null)
      try {
        val waiting = waitingCheckoutClientSecret(module, "cos_1")
        configure(module, null)
        assertEquals("Failed to provide checkout client secret", failureMessage(waiting))
        assertNull(checkoutClientSecretDeferred(module))
        module.provideCheckoutClientSecret("late_secret")
        assertNull(checkoutClientSecretDeferred(module))
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun requestCheckoutClientSecret_emitsWithoutAReactInstanceAndWaits() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null)
      val waiting = CoroutineScope(Dispatchers.Unconfined).async { module.requestCheckoutClientSecret("cos_1") }
      assertFalse(waiting.isCompleted)
      module.invalidate()
      assertEquals("Failed to provide checkout client secret", failureMessage(waiting))
    }

  @Test
  fun configureOnramp_leavesAPendingCheckoutClientSecretWaitWhenThePreChecksFail() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null)
      try {
        val pending = pendingCheckoutClientSecret(module)
        val error = requireNotNull(configure(module, JavaOnlyMap.of("publishableKey", OTHER_KEY)).getMap("error"))
        assertEquals("client_mismatch", error.getString("stripeErrorCode"))
        assertFalse(pending.isCompleted)
        assertSame(pending, checkoutClientSecretDeferred(module))
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_failsBeforeConfiguringForADifferentClient() =
    withInstalledClient(KEY) {
      val (module, coordinator) = initialisedModule(KEY, null)
      try {
        val error = requireNotNull(configure(module, JavaOnlyMap.of("publishableKey", OTHER_KEY)).getMap("error"))
        assertFalse(configured(coordinator))
        assertEquals("Failed", error.getString("code"))
        assertEquals("client_mismatch", error.getString("stripeErrorCode"))
        assertEquals(
          "Onramp on Android can only use the installed Stripe client. " +
            "This call's client is pk_test_…9876 (stripeAccountId: none). " +
            "The installed client is pk_test_…1234 (stripeAccountId: none). " +
            "Use the root StripeClientProvider client for this call.",
          error.getString("message"),
        )
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_failsWhenItsInitialisedKeyIsNotTheInstalledClient() =
    withInstalledClient(KEY) {
      val (module, coordinator) = initialisedModule(OTHER_KEY, null)
      try {
        val error = requireNotNull(configure(module, null).getMap("error"))
        assertFalse(configured(coordinator))
        assertEquals("client_mismatch", error.getString("stripeErrorCode"))
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_failsAndRestoresTheInstalledClientWhenConfigureChangedIt() =
    withInstalledClient(KEY) {
      val (module, _) =
        initialisedModule(KEY, null) {
          PaymentConfiguration.init(RuntimeEnvironment.getApplication(), OTHER_KEY)
        }
      try {
        val error = requireNotNull(configure(module, null).getMap("error"))
        assertEquals("client_mismatch", error.getString("stripeErrorCode"))
        assertEquals(
          "Onramp on Android can only use the installed Stripe client. " +
            "Native PaymentConfiguration no longer matches it: the installed client is " +
            "pk_test_…1234 (stripeAccountId: none), and PaymentConfiguration holds " +
            "pk_test_…9876 (stripeAccountId: none). " +
            "Onramp configure changed PaymentConfiguration, so the SDK set it back to the installed client.",
          error.getString("message"),
        )
        assertEquals(KEY, PaymentConfiguration.getInstance(RuntimeEnvironment.getApplication()).publishableKey)
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_leavesPaymentConfigurationOnTheClientInstalledAfterRestore() =
    withInstalledClient(KEY) {
      val context = RuntimeEnvironment.getApplication()
      val savedStripe = StripeClientHolder.stripe
      val newer = mock(Stripe::class.java)
      // Fires after installed() snapshots the pre-install client and before restore writes it back.
      val installNewer = AtomicReference<(() -> Unit)?>(null)
      val (module, _) =
        initialisedModule(KEY, null) {
          PaymentConfiguration.init(context, OTHER_KEY, "acct_newer")
          installNewer.set {
            StripeClientHolder.install(context, newer, OTHER_KEY, "acct_newer")
          }
        }
      try {
        mockConstruction(StripeClientHolder.Installed::class.java) { mocked, construction ->
          val capturedStripe = construction.arguments()[0] as Stripe?
          val capturedKey = construction.arguments()[1] as String?
          val capturedAccount = construction.arguments()[2] as String?
          `when`(mocked.publishableKey).thenAnswer { _ ->
            installNewer.getAndSet(null)?.invoke()
            capturedKey
          }
          `when`(mocked.stripe).thenAnswer { _ -> capturedStripe }
          `when`(mocked.stripeAccountId).thenAnswer { _ -> capturedAccount }
        }.use {
          val error = requireNotNull(configure(module, null).getMap("error"))
          assertEquals("client_mismatch", error.getString("stripeErrorCode"))
        }
        val configuration = PaymentConfiguration.getInstance(context)
        assertEquals(OTHER_KEY, configuration.publishableKey)
        assertEquals("acct_newer", configuration.stripeAccountId)
        val installed = StripeClientHolder.installed()
        assertSame(newer, installed.stripe)
        assertEquals(OTHER_KEY, installed.publishableKey)
        assertEquals("acct_newer", installed.stripeAccountId)
      } finally {
        installNewer.set(null)
        setHolderFields(stripe = savedStripe)
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_reportsTheChangedClientWhenAFailedConfigureChangedIt() =
    withInstalledClient(KEY) {
      val (module, _) =
        initialisedModule(KEY, null, failedConfiguration()) {
          PaymentConfiguration.init(RuntimeEnvironment.getApplication(), OTHER_KEY)
        }
      try {
        val error = requireNotNull(configure(module, null).getMap("error"))
        assertEquals("client_mismatch", error.getString("stripeErrorCode"))
        assertTrue(requireNotNull(error.getString("message")).startsWith("Onramp on Android"))
        assertEquals(KEY, PaymentConfiguration.getInstance(RuntimeEnvironment.getApplication()).publishableKey)
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_reportsOnrampsErrorWhenAFailedConfigureKeptTheInstalledClient() =
    withInstalledClient(KEY) {
      val (module, _) = initialisedModule(KEY, null, failedConfiguration())
      try {
        val error = requireNotNull(configure(module, null).getMap("error"))
        assertNotEquals("client_mismatch", error.getString("stripeErrorCode"))
        assertEquals("Link failed", error.getString("message"))
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun configureOnramp_keepsTheLatestClientWhenAnEarlierConfigureCompletesLast() =
    withInstalledClient(KEY) {
      val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
      module.initialise(JavaOnlyMap.of("publishableKey", KEY), FakePromise())
      val started = LinkedBlockingQueue<CountDownLatch>()
      val coordinator =
        mock(OnrampCoordinator::class.java) { invocation ->
          if (invocation.method.name == "configure") {
            val release = CountDownLatch(1)
            started.put(release)
            release.await(5, TimeUnit.SECONDS)
            completedConfiguration()
          } else {
            RETURNS_DEFAULTS.answer(invocation)
          }
        }
      setPrivateField(module, "onrampCoordinator", coordinator)
      try {
        val first = FakePromise()
        module.configureOnramp(onrampConfig(), null, first)
        val releaseFirst = requireNotNull(started.poll(5, TimeUnit.SECONDS))
        withInstalledClient(OTHER_KEY) {
          module.initialise(JavaOnlyMap.of("publishableKey", OTHER_KEY), FakePromise())
          val second = FakePromise()
          module.configureOnramp(onrampConfig(), null, second)
          requireNotNull(started.poll(5, TimeUnit.SECONDS)).countDown()
          awaitResolved(second, "second configure")
          releaseFirst.countDown()
          awaitResolved(first, "first configure")
          assertEquals(
            ProcessClientGuard.CallClient(OTHER_KEY, null),
            module.javaClass.getDeclaredField("configuredOnrampClient").apply { isAccessible = true }.get(module),
          )
        }
      } finally {
        module.invalidate()
      }
    }

  @Test
  fun sessionMethods_failWhenAnotherClientIsInstalledAfterConfigure() {
    withConfiguredSession { harness ->
      for ((otherKey, otherAccount) in listOf(OTHER_KEY to null, KEY to "acct_process")) {
        withInstalledClient(otherKey, otherAccount) {
          harness.install(otherKey, otherAccount)
          for (call in sessionCalls()) {
            harness.calls.clear()
            val error =
              requireNotNull(resolvedError(call, harness.module)) { "${call.name} did not fail before calling through" }
            assertEquals(call.name, "Failed", error.getString("code"))
            assertEquals(call.name, "client_mismatch", error.getString("stripeErrorCode"))
            assertSessionCallAbsent(call, harness.calls)
          }
        }
      }
    }
  }

  @Test
  fun authenticateUserWithToken_namesTheConfiguredAndInstalledClientsWhenTheyDiffer() {
    withConfiguredSession { harness ->
      withInstalledClient(OTHER_KEY) {
        harness.install(OTHER_KEY, null)
        val promise = FakePromise()
        harness.module.authenticateUserWithToken("link_token", promise)
        val error = (promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap).getMap("error")
        assertEquals(
          "Onramp on Android can only use the installed Stripe client. " +
            "This call's client is pk_test_…1234 (stripeAccountId: none). " +
            "The installed client is pk_test_…9876 (stripeAccountId: none). " +
            "Another client was installed after configureOnramp. Call configureOnramp again for the installed client.",
          error?.getString("message"),
        )
      }
    }
  }

  @Test
  fun sessionMethods_callThroughWhenTheConfiguredClientIsStillInstalled() {
    withConfiguredSession { harness ->
      harness.install(KEY, null)
      // logout clears the configured client, so it runs last.
      for (call in sessionCalls().sortedBy { it.name == "logout" }) {
        harness.calls.clear()
        call.invoke(harness.module, FakePromise())
        assertSessionCallPresent(call, harness.calls)
      }
    }
  }

  @Test
  fun collectPaymentMethod_cancelsTheReplacedCallWhenCallsOverlap() {
    withConfiguredSession { harness ->
      harness.install(KEY, null)
      val first = FakePromise()
      val second = FakePromise()
      val third = FakePromise()
      for (promise in listOf(first, second, third)) {
        harness.calls.clear()
        harness.module.collectPaymentMethod("Card", JavaOnlyMap(), promise)
        assertSessionCallPresent(presenterSessionCalls().first { it.name == "collectPaymentMethod" }, harness.calls)
      }

      for (replaced in listOf(first, second)) {
        val error = (replaced.resolveCalls.asChannel().tryReceive().getOrNull()?.value as ReadableMap).getMap("error")
        assertEquals("Canceled", error?.getString("code"))
        assertEquals("A newer call to the same Onramp method replaced this one.", error?.getString("message"))
      }
      assertTrue(third.resolveCalls.asChannel().tryReceive().isFailure)
    }
  }

  @Test
  fun sessionMethods_reportNotConfiguredAfterLogout() {
    withConfiguredSession { harness ->
      val logout = FakePromise()
      harness.module.logout(logout)
      awaitResolved(logout, "logout")
      assertTrue(harness.calls.contains("logOut"))
      assertNotConfigured(harness)
    }
  }

  @Test
  fun sessionMethods_reportNotConfiguredAfterAFailedReconfigure() {
    withConfiguredSession { harness ->
      harness.configureResult = failedConfiguration()
      assertEquals("Link failed", configure(harness.module, null).getMap("error")?.getString("message"))
      assertNotConfigured(harness)
    }
  }

  @Test
  fun sessionMethods_reportNotConfiguredAfterInvalidate() {
    withConfiguredSession { harness ->
      harness.module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      assertNotConfigured(harness)
    }
  }

  /**
   * Configures before the host resumes, so configure records its client and resolves the
   * missing-activity error: its success result is a WritableNativeMap, which needs native code
   * Robolectric does not load.
   */
  private fun withConfiguredSession(check: (SessionHarness) -> Unit) {
    withInstalledClient(KEY) {
      val harness = sessionHarness()
      try {
        val configured = requireNotNull(configure(harness.module, null).getMap("error"))
        assertNotEquals("client_mismatch", configured.getString("stripeErrorCode"))
        assertTrue(harness.calls.contains("configure"))
        harness.resumeHost()
        harness.calls.clear()
        check(harness)
      } finally {
        harness.close()
      }
    }
  }

  private fun assertNotConfigured(harness: SessionHarness) {
    harness.calls.clear()
    val error = requireNotNull(resolvedError(accountSessionCalls().first(), harness.module))
    assertEquals("Onramp is not configured.", error.getString("message"))
    assertNotEquals("client_mismatch", error.getString("stripeErrorCode"))
    assertSessionCallAbsent(accountSessionCalls().first(), harness.calls)
  }

  private fun awaitResolved(
    promise: FakePromise,
    name: String,
  ) {
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
    while (System.nanoTime() < deadline) {
      shadowOf(Looper.getMainLooper()).idle()
      if (promise.resolveCalls.asChannel().tryReceive().isSuccess) return
      Thread.sleep(10)
    }
    throw AssertionError("$name never resolved")
  }

  private fun resolvedError(
    call: SessionCall,
    module: OnrampSdkModule,
  ): ReadableMap? {
    val promise = FakePromise()
    call.invoke(module, promise)
    return (promise.resolveCalls.asChannel().tryReceive().getOrNull()?.value as? ReadableMap)?.getMap("error")
  }

  private fun assertSessionCallAbsent(
    call: SessionCall,
    calls: MutableList<String>,
  ) {
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(150)
    while (System.nanoTime() < deadline) {
      shadowOf(Looper.getMainLooper()).idle()
      assertFalse("${call.name} called ${call.nativeMethod}: $calls", calls.contains(call.nativeMethod))
      Thread.sleep(10)
    }
  }

  private fun assertSessionCallPresent(
    call: SessionCall,
    calls: MutableList<String>,
  ) {
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
    while (System.nanoTime() < deadline) {
      shadowOf(Looper.getMainLooper()).idle()
      if (calls.contains(call.nativeMethod)) return
      Thread.sleep(10)
    }
    throw AssertionError("${call.name} did not call ${call.nativeMethod}: $calls")
  }

  /** A module initialised for the installed client, as core's install does, with a mocked coordinator. */
  private fun sessionHarness(): SessionHarness {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = OnrampSdkModule(context)
    val calls = Collections.synchronizedList(mutableListOf<String>())
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val harness = SessionHarness(module, calls, context, host)
    harness.install(requireNotNull(StripeClientHolder.publishableKey), StripeClientHolder.stripeAccountId)
    val presenter =
      mock(OnrampCoordinator.Presenter::class.java) { invocation ->
        calls.add(invocation.method.name)
        null
      }
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        calls.add(invocation.method.name)
        when (invocation.method.name) {
          "createPresenter" -> presenter
          "configure" -> harness.configureResult ?: completedConfiguration()
          else -> sessionCoordinatorResult(invocation.method.name) ?: RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)
    return harness
  }

  private class SessionHarness(
    val module: OnrampSdkModule,
    val calls: MutableList<String>,
    private val context: BridgeReactContext,
    private val host: ActivityController<FragmentActivity>,
  ) {
    @Volatile var configureResult: OnrampConfigurationResult? = null

    fun resumeHost() {
      context.onHostResume(host.get())
      shadowOf(Looper.getMainLooper()).idle()
    }

    /** Onramp's half of core's install: `performInstall` initialises Onramp with the installed client. */
    fun install(
      publishableKey: String,
      stripeAccountId: String?,
    ) {
      module.initialise(
        JavaOnlyMap.of("publishableKey", publishableKey, "stripeAccountId", stripeAccountId),
        FakePromise(),
      )
    }

    fun close() {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.onHostPause()
      host.pause().stop().destroy()
    }
  }

  private class SessionCall(
    val name: String,
    val nativeMethod: String,
    val invoke: (OnrampSdkModule, Promise) -> Unit,
  )

  private fun sessionCalls(): List<SessionCall> =
    accountSessionCalls() + walletSessionCalls() + kycSessionCalls() + presenterSessionCalls()

  private fun accountSessionCalls(): List<SessionCall> {
    val linkUser =
      JavaOnlyMap.of(
        "email",
        "jenny@example.com",
        "phone",
        "+15555550100",
        "country",
        "US",
      )
    return listOf(
      SessionCall("hasLinkAccount", "hasLinkAccount") { module, promise ->
        module.hasLinkAccount("jenny@example.com", promise)
      },
      SessionCall("registerLinkUser", "registerLinkUser") { module, promise ->
        module.registerLinkUser(linkUser, promise)
      },
      SessionCall("updatePhoneNumber", "updatePhoneNumber") { module, promise ->
        module.updatePhoneNumber("+15555550100", promise)
      },
      SessionCall("logout", "logOut") { module, promise ->
        module.logout(promise)
      },
      SessionCall("authenticateUserWithToken", "authenticateUserWithToken") { module, promise ->
        module.authenticateUserWithToken("link_token", promise)
      },
    )
  }

  private fun walletSessionCalls(): List<SessionCall> =
    listOf(
      SessionCall("registerWalletAddress", "registerWalletAddress") { module, promise ->
        module.registerWalletAddress("0xabc", "ethereum", promise)
      },
      SessionCall("deleteWalletAddress", "deleteWalletAddress") { module, promise ->
        module.deleteWalletAddress("wallet_1", promise)
      },
      SessionCall("getWalletOwnershipChallenge", "getWalletOwnershipChallenge") { module, promise ->
        module.getWalletOwnershipChallenge("0xabc", "ethereum", promise)
      },
      SessionCall("submitWalletOwnershipSignature", "submitWalletOwnershipSignature") { module, promise ->
        module.submitWalletOwnershipSignature("challenge_1", "sig", promise)
      },
    )

  private fun kycSessionCalls(): List<SessionCall> {
    val identifiers = JavaOnlyArray()
    identifiers.pushMap(JavaOnlyMap.of("type", "us_ssn", "value", "123"))
    return listOf(
      SessionCall("attachKycInfo", "attachKycInfo") { module, promise ->
        module.attachKycInfo(JavaOnlyMap(), promise)
      },
      SessionCall("retrieveMissingIdentifiers", "retrieveMissingIdentifiers") { module, promise ->
        module.retrieveMissingIdentifiers(promise)
      },
      SessionCall("submitIdentifiers", "submitIdentifiers") { module, promise ->
        module.submitIdentifiers(identifiers, promise)
      },
      SessionCall("createCryptoPaymentToken", "createCryptoPaymentToken") { module, promise ->
        module.createCryptoPaymentToken(promise)
      },
    )
  }

  private fun presenterSessionCalls(): List<SessionCall> =
    listOf(
      SessionCall("presentUserAttestation", "presentUserAttestation") { module, promise ->
        module.presentUserAttestation(promise)
      },
      SessionCall("fulfillKycRequirements", "fulfillKycRequirements") { module, promise ->
        module.fulfillKycRequirements(promise)
      },
      SessionCall("presentTermsAndConditionsIfNeeded", "presentTermsAndConditionsIfNeeded") { module, promise ->
        module.presentTermsAndConditionsIfNeeded(promise)
      },
      SessionCall("presentTermsOfServiceIfNeeded", "presentTermsOfServiceIfNeeded") { module, promise ->
        module.presentTermsOfServiceIfNeeded(promise)
      },
      SessionCall("verifyIdentity", "verifyIdentity") { module, promise ->
        module.verifyIdentity(promise)
      },
      SessionCall("presentKycInfoVerification", "verifyKycInfo") { module, promise ->
        module.presentKycInfoVerification(null, promise)
      },
      SessionCall("collectPaymentMethod", "collectPaymentMethod") { module, promise ->
        module.collectPaymentMethod("Card", JavaOnlyMap(), promise)
      },
      SessionCall("performCheckout", "performCheckout") { module, promise ->
        module.performCheckout("cos_test", promise)
      },
      SessionCall("onrampAuthorize", "authorize") { module, promise ->
        module.onrampAuthorize("lai_test", promise)
      },
    )

  // Suspend coordinator methods return a sealed result. A null Mockito default misses every
  // branch and throws NoWhenBranchMatchedException on Dispatchers.IO after the test returns.
  // Failed constructors are internal to stripe-android, so this uses the same reflection as configure.
  private fun sessionCoordinatorResult(method: String): Any? {
    val failed =
      mapOf(
        "hasLinkAccount" to OnrampHasLinkAccountResult.Failed::class.java,
        "registerLinkUser" to OnrampRegisterLinkUserResult.Failed::class.java,
        "registerWalletAddress" to OnrampRegisterWalletAddressResult.Failed::class.java,
        "deleteWalletAddress" to OnrampDeleteWalletAddressResult.Failed::class.java,
        "getWalletOwnershipChallenge" to OnrampGetWalletOwnershipChallengeResult.Failed::class.java,
        "submitWalletOwnershipSignature" to OnrampSubmitWalletOwnershipSignatureResult.Failed::class.java,
        "attachKycInfo" to OnrampAttachKycInfoResult.Failed::class.java,
        "retrieveMissingIdentifiers" to OnrampRetrieveMissingIdentifiersResult.Failed::class.java,
        "submitIdentifiers" to OnrampSubmitIdentifiersResult.Failed::class.java,
        "updatePhoneNumber" to OnrampUpdatePhoneNumberResult.Failed::class.java,
        "createCryptoPaymentToken" to OnrampCreateCryptoPaymentTokenResult.Failed::class.java,
        "logOut" to OnrampLogOutResult.Failed::class.java,
        "authenticateUserWithToken" to OnrampTokenAuthenticationResult.Failed::class.java,
      )[method] ?: return null
    return failed
      .getDeclaredConstructor(Throwable::class.java)
      .newInstance(IllegalStateException("stub"))
  }

  /**
   * A module initialised as core's install does, holding a coordinator whose configure runs
   * [onConfigure] and returns [result] (a completed configure by default).
   */
  private fun initialisedModule(
    publishableKey: String,
    stripeAccountId: String?,
    result: OnrampConfigurationResult? = null,
    onConfigure: () -> Unit = {},
  ): Pair<OnrampSdkModule, OnrampCoordinator> {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    module.initialise(
      JavaOnlyMap.of("publishableKey", publishableKey, "stripeAccountId", stripeAccountId),
      FakePromise(),
    )
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "configure") {
          onConfigure()
          result ?: completedConfiguration()
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)
    return module to coordinator
  }

  private fun completedConfiguration(): OnrampConfigurationResult =
    OnrampConfigurationResult.Completed::class.java
      .getDeclaredConstructor(Boolean::class.javaPrimitiveType)
      .newInstance(true)

  private fun failedConfiguration(): OnrampConfigurationResult =
    OnrampConfigurationResult.Failed::class.java
      .getDeclaredConstructor(Throwable::class.java)
      .newInstance(IllegalStateException("Link failed"))

  private fun configure(
    module: OnrampSdkModule,
    client: ReadableMap?,
  ): ReadableMap {
    val promise = FakePromise()
    module.configureOnramp(onrampConfig(), client, promise)
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
    while (System.nanoTime() < deadline) {
      shadowOf(Looper.getMainLooper()).idle()
      promise.resolveCalls.asChannel().tryReceive().getOrNull()?.let { return it.value as ReadableMap }
      Thread.sleep(10)
    }
    throw AssertionError("configureOnramp never resolved")
  }

  private fun onrampConfig(): ReadableMap =
    JavaOnlyMap.of(
      "merchantDisplayName",
      "Onramp test",
      "appearance",
      JavaOnlyMap(),
      "cryptoCustomerId",
      "crc_onramp_test",
    )

  private fun configured(coordinator: OnrampCoordinator): Boolean =
    mockingDetails(coordinator).invocations.any { it.method.name == "configure" }

  private fun setConfiguredCoordinator(
    module: OnrampSdkModule,
    coordinator: OnrampCoordinator,
  ) {
    setPrivateField(module, "onrampCoordinator", coordinator)
    setPrivateField(module, "configuredOnrampClient", ProcessClientGuard.CallClient(KEY, null))
  }

  private fun pendingCheckoutClientSecret(module: OnrampSdkModule): CompletableDeferred<String> =
    CompletableDeferred<String>().also { checkoutClientSecretSlot(module).set(it) }

  // Starts a request whose emit does not answer; Unconfined runs it up to the await.
  private fun waitingCheckoutClientSecret(
    module: OnrampSdkModule,
    sessionId: String,
  ) = CoroutineScope(Dispatchers.Unconfined).async { module.requestCheckoutClientSecret(sessionId) {} }

  private fun assertFailedCheckoutClientSecret(pending: CompletableDeferred<String>) {
    assertTrue(pending.isCompleted)
    val failure = runCatching { runBlocking { pending.await() } }.exceptionOrNull()
    assertEquals("Failed to provide checkout client secret", failure?.message)
  }

  private fun failureMessage(request: Deferred<String>): String? {
    assertTrue(request.isCompleted)
    return runCatching { runBlocking { request.await() } }.exceptionOrNull()?.message
  }

  private fun checkoutClientSecretDeferred(module: OnrampSdkModule): Any? = checkoutClientSecretSlot(module).get()

  @Suppress("UNCHECKED_CAST")
  private fun checkoutClientSecretSlot(module: OnrampSdkModule): AtomicReference<CompletableDeferred<String>?> =
    module.javaClass.getDeclaredField("checkoutClientSecretDeferred").apply { isAccessible = true }.get(module)
      as AtomicReference<CompletableDeferred<String>?>

  private fun setPrivateField(
    owner: Any,
    name: String,
    value: Any?,
  ) {
    owner.javaClass.getDeclaredField(name).apply { isAccessible = true }.set(owner, value)
  }

  private companion object {
    const val KEY = "pk_test_onramp1234"
    const val OTHER_KEY = "pk_test_onramp9876"
  }
}
