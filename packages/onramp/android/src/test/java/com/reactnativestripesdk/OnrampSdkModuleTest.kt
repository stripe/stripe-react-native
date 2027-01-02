@file:OptIn(ExperimentalCryptoOnramp::class)

package com.reactnativestripesdk

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import com.stripe.android.crypto.onramp.ExperimentalCryptoOnramp
import com.stripe.android.crypto.onramp.OnrampCoordinator
import com.stripe.android.crypto.onramp.model.OnrampConfigurationResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.mock
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

@RunWith(RobolectricTestRunner::class)
class OnrampSdkModuleTest {
  @Test
  fun registerLinkUser_doesNotRethrowWhenResolveFailsAfterCoordinatorFailure() {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "registerLinkUser") {
          throw IllegalStateException("coordinator failed")
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    val entered = CountDownLatch(1)
    val fakePromise = FakePromise()
    val promise =
      object : Promise by fakePromise {
        override fun resolve(value: Any?) {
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
      val launchJob = module.onrampLaunchJob
      assertNotNull("registerLinkUser did not start a call", launchJob)
      runBlocking { withTimeout(5_000) { launchJob!!.join() } }
      assertNull(escaped.get())
      fakePromise.rejectCalls.expectNoEvents()
      fakePromise.ensureAllEventsConsumed()
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(previous)
      module.invalidate()
    }
  }

  @Test
  fun registerLinkUser_resolvesFailureWhenCoordinatorThrowsWhileScopeIsActive() = runBlocking {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "registerLinkUser") {
          throw CancellationException("registerLinkUser canceled")
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    val promise = FakePromise()
    try {
      module.registerLinkUser(JavaOnlyMap.of("email", "jenny@example.com"), promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", result.getMap("error")?.getString("code"))
      assertEquals("registerLinkUser canceled", result.getMap("error")?.getString("message"))
      promise.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
    }
  }

  @Test
  fun registerLinkUser_resolvesCanceledWhenModuleScopeIsCancelled() {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val entered = CountDownLatch(1)
    val release = CountDownLatch(1)
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "registerLinkUser") {
          entered.countDown()
          if (!release.await(5, TimeUnit.SECONDS)) {
            throw IllegalStateException("coordinator was not released")
          }
          throw CancellationException("registerLinkUser canceled")
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    val promise = FakePromise()
    val escaped = AtomicReference<Throwable>()
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { _, error ->
      escaped.compareAndSet(null, error)
    }
    try {
      module.registerLinkUser(JavaOnlyMap.of("email", "jenny@example.com"), promise)
      assertTrue("coordinator was not called", entered.await(5, TimeUnit.SECONDS))
      module.invalidate()
      release.countDown()
      val launchJob = module.onrampLaunchJob
      assertNotNull("registerLinkUser did not start a call", launchJob)
      runBlocking { withTimeout(5_000) { launchJob!!.join() } }
      assertTrue("cancelling the module scope did not cancel the launch", launchJob!!.isCancelled)
      val result = runBlocking { promise.resolveCalls.awaitItem().value as ReadableMap }
      assertEquals("Canceled", result.getMap("error")?.getString("code"))
      promise.rejectCalls.expectNoEvents()
      promise.ensureAllEventsConsumed()
      assertNull(escaped.get())
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(previous)
      module.invalidate()
    }
  }

  @Test
  fun registerLinkUser_resolvesOnceWhenCancelledAfterCoordinatorFailure() {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val entered = CountDownLatch(1)
    val release = CountDownLatch(1)
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "registerLinkUser") {
          entered.countDown()
          if (!release.await(5, TimeUnit.SECONDS)) {
            throw IllegalStateException("coordinator was not released")
          }
          throw IllegalStateException("registerLinkUser failed")
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    val promise = FakePromise()
    try {
      module.registerLinkUser(JavaOnlyMap.of("email", "jenny@example.com"), promise)
      assertTrue("coordinator was not called", entered.await(5, TimeUnit.SECONDS))
      module.invalidate()
      release.countDown()
      val launchJob = module.onrampLaunchJob
      assertNotNull("registerLinkUser did not start a call", launchJob)
      runBlocking { withTimeout(5_000) { launchJob!!.join() } }
      val result = runBlocking { promise.resolveCalls.awaitItem().value as ReadableMap }
      assertEquals("Failed", result.getMap("error")?.getString("code"))
      assertEquals("registerLinkUser failed", result.getMap("error")?.getString("message"))
      promise.resolveCalls.expectNoEvents()
      promise.rejectCalls.expectNoEvents()
      promise.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
    }
  }

  @Test
  fun configureOnramp_resolvesCanceledWhenInvalidatedAfterConfigureReturns() {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    module.initialise(
      JavaOnlyMap.of("publishableKey", "pk_test_123", "appInfo", JavaOnlyMap()),
      FakePromise(),
    )
    val configured = CountDownLatch(1)
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "configure") {
          try {
            nativeResult(
              OnrampConfigurationResult.Failed::class.java,
              IllegalStateException("configure failed"),
            )
          } finally {
            configured.countDown()
          }
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    val promise = FakePromise()
    try {
      module.configureOnramp(JavaOnlyMap.of("merchantDisplayName", "Test"), promise)
      assertTrue("configure was not called", configured.await(5, TimeUnit.SECONDS))
      module.invalidate()
      val launchJob = module.onrampLaunchJob
      assertNotNull("configureOnramp did not start a call", launchJob)
      joinWhileRunningMainLooper(launchJob!!)
      val result = runBlocking { promise.resolveCalls.awaitItem().value as ReadableMap }
      assertEquals("Canceled", result.getMap("error")?.getString("code"))
      promise.resolveCalls.expectNoEvents()
      promise.rejectCalls.expectNoEvents()
      promise.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
    }
  }

  @Test
  fun attachKycInfo_resolvesFailureWhenCoordinatorThrowsWhileScopeIsActive() = runBlocking {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "attachKycInfo") {
          throw IllegalStateException("attachKycInfo failed")
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    val promise = FakePromise()
    try {
      module.attachKycInfo(JavaOnlyMap.of("firstName", "Jane"), promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", result.getMap("error")?.getString("code"))
      assertEquals("attachKycInfo failed", result.getMap("error")?.getString("message"))
      promise.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
    }
  }

  @Test
  fun attachKycInfo_resolvesUnknownWhenKycInfoIsMalformed() = runBlocking {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val called = AtomicBoolean(false)
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "attachKycInfo") {
          called.set(true)
        }
        RETURNS_DEFAULTS.answer(invocation)
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    val promise = FakePromise()
    try {
      module.attachKycInfo(JavaOnlyMap.of("address", "not-a-map"), promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Unknown", result.getMap("error")?.getString("code"))
      assertEquals("Invalid format for field: address", result.getMap("error")?.getString("message"))
      assertEquals(false, called.get())
      promise.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
    }
  }

  @Test
  fun attachKycInfo_resolvesUnknownWhenAddressIsNull() = runBlocking {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val called = AtomicBoolean(false)
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "attachKycInfo") {
          called.set(true)
        }
        RETURNS_DEFAULTS.answer(invocation)
      }
    setPrivateField(module, "onrampCoordinator", coordinator)

    val promise = FakePromise()
    try {
      module.attachKycInfo(JavaOnlyMap.of("address", null), promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Unknown", result.getMap("error")?.getString("code"))
      assertEquals("Invalid format for field: address", result.getMap("error")?.getString("message"))
      assertEquals(false, called.get())
      promise.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
    }
  }

  @Test
  fun registerWalletAddress_invalidNetworkResolvesUnknownAndDoesNotCallCoordinator() {
    assertInvalidNetworkSkipsCoordinator("registerWalletAddress") { module, promise ->
      module.registerWalletAddress("0xabc", "not-a-network", promise)
    }
  }

  @Test
  fun getWalletOwnershipChallenge_invalidNetworkResolvesUnknownAndDoesNotCallCoordinator() {
    assertInvalidNetworkSkipsCoordinator("getWalletOwnershipChallenge") { module, promise ->
      module.getWalletOwnershipChallenge("0xabc", "not-a-network", promise)
    }
  }

  private fun assertInvalidNetworkSkipsCoordinator(
    methodName: String,
    call: (OnrampSdkModule, FakePromise) -> Unit,
  ) = runBlocking {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val called = AtomicBoolean(false)
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == methodName) {
          called.set(true)
        }
        RETURNS_DEFAULTS.answer(invocation)
      }
    setPrivateField(module, "onrampCoordinator", coordinator)
    val promise = FakePromise()
    try {
      call(module, promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Unknown", result.getMap("error")?.getString("code"))
      assertEquals("Invalid network: not-a-network", result.getMap("error")?.getString("message"))
      assertEquals(false, called.get())
      promise.ensureAllEventsConsumed()
    } finally {
      module.invalidate()
    }
  }

  // A job that hops to Dispatchers.Main resumes on this thread's looper, so a blocking join can
  // wait forever. Run the looper until the job ends, including work posted while waiting.
  private fun joinWhileRunningMainLooper(job: Job) {
    val mainLooper = shadowOf(Looper.getMainLooper())
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
    while (!job.isCompleted) {
      assertTrue("$job did not finish within 5 seconds", System.nanoTime() < deadline)
      mainLooper.idle()
      runBlocking { withTimeoutOrNull(10) { job.join() } }
    }
  }

  private fun setPrivateField(
    owner: Any,
    name: String,
    value: Any?,
  ) {
    owner.javaClass.getDeclaredField(name).apply { isAccessible = true }.set(owner, value)
  }

  @Suppress("UNCHECKED_CAST")
  private fun <T> nativeResult(
    type: Class<T>,
    vararg arguments: Any,
  ): T =
    type.declaredConstructors
      .single { !it.isSynthetic && it.parameterCount == arguments.size }
      .apply { isAccessible = true }
      .newInstance(*arguments) as T
}
