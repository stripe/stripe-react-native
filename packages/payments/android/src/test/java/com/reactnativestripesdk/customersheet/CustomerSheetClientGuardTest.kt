package com.reactnativestripesdk.customersheet

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.ProcessClientGuard.CallClient
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.StripePaymentsModule
import com.reactnativestripesdk.bridgecontracts.ModuleReactContext
import com.reactnativestripesdk.setHolderFields
import com.reactnativestripesdk.utils.readableArrayOf
import com.reactnativestripesdk.withInstalledClient
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.customersheet.CustomerAdapter
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
class CustomerSheetClientGuardTest {
  @Test
  fun bothPathsCreateTheSheetForTheInstalledClient() = runTest {
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      for (callClient in listOf(null, CallClient(PROCESS_KEY, PROCESS_ACCOUNT))) {
        create(sessionArguments(), callClient).let {
          assertThat(it.result.hasKey("error")).isFalse()
          assertThat(it.createdSessionProvider).isTrue()
        }
        create(ephemeralKeyArguments(), callClient).let {
          assertThat(it.result.hasKey("error")).isFalse()
          assertThat(it.createdAdapter).isTrue()
        }
      }
    }
  }

  @Test
  fun bothPathsFailBeforeCreatingForADifferentClient() = runTest {
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      val call = CallClient(CALL_KEY, null)
      create(sessionArguments(), call).let {
        assertMismatch(it.result)
        assertThat(it.createdSessionProvider).isFalse()
      }
      create(ephemeralKeyArguments(), call).let {
        assertMismatch(it.result)
        assertThat(it.createdAdapter).isFalse()
      }
    }
  }

  @Test
  fun initCustomerSheetPassesTheCallClientToTheGuard() = runTest {
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      val savedStripe = StripeClientHolder.stripe
      StripeClientHolder.install(
        RuntimeEnvironment.getApplication(),
        mock(Stripe::class.java),
        PROCESS_KEY,
        PROCESS_ACCOUNT,
      )
      try {
        val result =
          withModule { _, module ->
            val promise = FakePromise()
            module.initCustomerSheet(
              sessionArguments(),
              JavaOnlyMap(),
              JavaOnlyMap.of("publishableKey", CALL_KEY),
              promise,
            )
            shadowOf(Looper.getMainLooper()).idle()
            promise.resolveCalls.awaitItem().value as ReadableMap
          }
        assertMismatch(result)
      } finally {
        setHolderFields(stripe = savedStripe)
      }
    }
  }

  @Test
  fun failsWhenPaymentConfigurationChangedBehindTheInstalledClient() = runTest {
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      PaymentConfiguration.init(RuntimeEnvironment.getApplication(), CALL_KEY)
      val created = create(sessionArguments(), null)
      assertThat(created.result.getMap("error")?.getString("stripeErrorCode")).isEqualTo("client_mismatch")
      assertThat(created.createdSessionProvider).isFalse()
    }
  }

  @Test
  fun presentAndRetrieveFailForASheetCreatedWithAClientWhenAnotherClientWasInstalledAfterward() = runTest {
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      withModule { context, _ ->
        val init = FakePromise()
        val manager =
          CustomerSheetManager(
            context,
            sessionArguments(),
            JavaOnlyMap(),
            init,
            CallClient(PROCESS_KEY, PROCESS_ACCOUNT),
          )
        try {
          manager.create()
          shadowOf(Looper.getMainLooper()).idle()
          assertThat((init.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()

          withInstalledClient(CALL_KEY) {
            val present = FakePromise()
            manager.present(present)
            shadowOf(Looper.getMainLooper()).idle()
            val retrieve = FakePromise()
            manager.retrievePaymentOptionSelection(retrieve)
            for (promise in listOf(present, retrieve)) {
              val error = requireNotNull((promise.resolveCalls.awaitItem().value as ReadableMap).getMap("error"))
              assertThat(error.getString("stripeErrorCode")).isEqualTo("client_mismatch")
              assertThat(error.getString("message"))
                .isEqualTo(
                  "CustomerSheet on Android can only use the installed Stripe client. " +
                    "This call's client is pk_test_…cess (stripeAccountId: acct_process). " +
                    "The installed client is pk_test_…call (stripeAccountId: none). " +
                    "Use the root StripeClientProvider client for this call.",
                )
            }
          }
        } finally {
          manager.destroy()
        }
      }
    }
  }

  @Test
  fun adapterCallbacksFailTheirPendingNativeCallWhenAnotherClientWasInstalledAfterward() = runTest {
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      withModule { context, module ->
        val overrides = JavaOnlyMap()
        for (name in ADAPTER_OVERRIDES) overrides.putBoolean(name, true)
        val sheet = createdSheet(context, module, ephemeralKeyArguments(), overrides)
        val adapter = requireNotNull(sheet.customerAdapter)
        try {
          val installedCall = async(start = CoroutineStart.UNDISPATCHED) {
            runCatching { adapter.setupIntentClientSecretForCustomerAttach() }
          }
          val installedPromise = FakePromise()
          module.customerAdapterSetupIntentClientSecretForCustomerAttachCallback("seti_installed", installedPromise)
          assertThat((installedPromise.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()
          val installed = installedCall.await().getOrNull()
          assertThat(installed).isInstanceOf(CustomerAdapter.Result.Success::class.java)
          assertThat((installed as CustomerAdapter.Result.Success<*>).value).isEqualTo("seti_installed")

          withInstalledClient(CALL_KEY) {
            for ((nativeCall, callback) in listOf<Pair<suspend () -> Any?, (FakePromise) -> Unit>>(
              suspend { adapter.retrievePaymentMethods() } to
                { module.customerAdapterFetchPaymentMethodsCallback(readableArrayOf(), it) },
              suspend { adapter.attachPaymentMethod("pm_guard") } to
                { module.customerAdapterAttachPaymentMethodCallback(JavaOnlyMap(), it) },
              suspend { adapter.detachPaymentMethod("pm_guard") } to
                { module.customerAdapterDetachPaymentMethodCallback(JavaOnlyMap(), it) },
              suspend { adapter.setSelectedPaymentOption(null) } to
                { module.customerAdapterSetSelectedPaymentOptionCallback(it) },
              suspend { adapter.retrieveSelectedPaymentOption() } to
                { module.customerAdapterFetchSelectedPaymentOptionCallback("pm_guard", it) },
              suspend { adapter.setupIntentClientSecretForCustomerAttach() } to
                { module.customerAdapterSetupIntentClientSecretForCustomerAttachCallback("seti_later", it) },
            )) {
              assertCallbackFailsPendingCall(nativeCall, callback, expectAdapterFailure = true)
            }
          }
        } finally {
          sheet.destroy()
        }
      }
    }
  }

  @Test
  fun providerCallbacksFailTheirPendingNativeCallWhenAnotherClientWasInstalledAfterward() = runTest {
    withInstalledClient(PROCESS_KEY, PROCESS_ACCOUNT) {
      withModule { context, module ->
        val sheet = createdSheet(context, module, sessionArguments(), JavaOnlyMap())
        val provider = requireNotNull(sheet.customerSessionProvider)
        try {
          withInstalledClient(CALL_KEY) {
            assertCallbackFailsPendingCall(
              { provider.provideSetupIntentClientSecret("cus_guard").getOrThrow() },
              { module.clientSecretProviderSetupIntentClientSecretCallback("seti_later", it) },
              expectAdapterFailure = false,
            )
            assertCallbackFailsPendingCall(
              { provider.providesCustomerSessionClientSecret().getOrThrow() },
              {
                val requestId =
                  ReflectionHelpers.getField<Map<String, *>>(provider, "pendingCustomerSessions").keys.single()
                module.clientSecretProviderCustomerSessionClientSecretCallback(
                  JavaOnlyMap.of("requestId", requestId, "customerId", "cus_guard", "clientSecret", "cuss_later"),
                  it,
                )
              },
              expectAdapterFailure = false,
            )
          }
        } finally {
          sheet.destroy()
        }
      }
    }
  }

  /**
   * Starts [nativeCall], answers it through [callback], and expects both to report the later
   * install. Adapter calls return [CustomerAdapter.Result.Failure]. Provider calls throw.
   */
  private suspend fun TestScope.assertCallbackFailsPendingCall(
    nativeCall: suspend () -> Any?,
    callback: (FakePromise) -> Unit,
    expectAdapterFailure: Boolean,
  ) {
    val pending = async(start = CoroutineStart.UNDISPATCHED) { runCatching { nativeCall() } }
    val promise = FakePromise()
    callback(promise)
    val error = requireNotNull((promise.resolveCalls.awaitItem().value as ReadableMap).getMap("error"))
    assertThat(error.getString("stripeErrorCode")).isEqualTo("client_mismatch")
    assertThat(error.getString("message")).isEqualTo(LATER_INSTALL_MESSAGE)
    val outcome = pending.await()
    val thrown = outcome.exceptionOrNull()
    if (expectAdapterFailure) {
      assertThat(thrown).isNull()
      val failure = outcome.getOrNull()
      assertThat(failure).isInstanceOf(CustomerAdapter.Result.Failure::class.java)
      val adapterFailure = failure as CustomerAdapter.Result.Failure<*>
      assertThat(adapterFailure.displayMessage).isEqualTo(LATER_INSTALL_MESSAGE)
      assertThat(adapterFailure.cause.message).isEqualTo(LATER_INSTALL_MESSAGE)
      return
    }
    val failure = checkNotNull(thrown)
    assertThat(failure.message).isEqualTo(LATER_INSTALL_MESSAGE)
  }

  @Test
  fun resolvesTheNotInitializedErrorBeforeTheFirstInstall() = runTest {
    withInstalledClient(PROCESS_KEY) {
      ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
      val created = create(ephemeralKeyArguments(), null)
      val error = requireNotNull(created.result.getMap("error"))
      assertThat(error.getString("code")).isEqualTo("Failed")
      assertThat(error.getString("message")).startsWith("Stripe has not been initialized.")
      assertThat(error.getString("stripeErrorCode")).isNull()
      assertThat(created.createdAdapter).isFalse()
    }
  }

  private fun assertMismatch(result: ReadableMap) {
    val error = requireNotNull(result.getMap("error"))
    assertThat(error.getString("code")).isEqualTo("Failed")
    assertThat(error.getString("message"))
      .isEqualTo(
        "CustomerSheet on Android can only use the installed Stripe client. " +
          "This call's client is pk_test_…call (stripeAccountId: none). " +
          "The installed client is pk_test_…cess (stripeAccountId: acct_process). " +
          "Use the root StripeClientProvider client for this call.",
      )
    assertThat(error.getString("stripeErrorCode")).isEqualTo("client_mismatch")
  }

  /** A sheet created with the installed client, as `initCustomerSheet` passes it, and stored on [module]. */
  private suspend fun createdSheet(
    context: ModuleReactContext,
    module: StripePaymentsModule,
    arguments: ReadableMap,
    overrides: ReadableMap,
  ): CustomerSheetManager {
    val init = FakePromise()
    val manager =
      CustomerSheetManager(context, arguments, overrides, init, CallClient(PROCESS_KEY, PROCESS_ACCOUNT))
    manager.create()
    shadowOf(Looper.getMainLooper()).idle()
    assertThat((init.resolveCalls.awaitItem().value as ReadableMap).hasKey("error")).isFalse()
    ReflectionHelpers.setField(module, "customerSheetManager", manager)
    return manager
  }

  private class Created(
    val result: ReadableMap,
    val createdSessionProvider: Boolean,
    val createdAdapter: Boolean,
  )

  private suspend fun create(
    arguments: ReadableMap,
    callClient: CallClient?,
  ): Created =
    withModule { context, _ ->
      val promise = FakePromise()
      val manager = CustomerSheetManager(context, arguments, JavaOnlyMap(), promise, callClient)
      try {
        manager.create()
        shadowOf(Looper.getMainLooper()).idle()
        Created(
          promise.resolveCalls.awaitItem().value as ReadableMap,
          createdSessionProvider = manager.customerSessionProvider != null,
          createdAdapter = manager.customerAdapter != null,
        )
      } finally {
        manager.destroy()
      }
    }

  private suspend fun <T> withModule(run: suspend (ModuleReactContext, StripePaymentsModule) -> T): T {
    val context = ModuleReactContext()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    context.onHostResume(host.get())
    val module = StripePaymentsModule(context).also { context.module = it }
    try {
      return run(context, module)
    } finally {
      shadowOf(Looper.getMainLooper()).idle()
      module.invalidate()
      context.onHostPause()
      context.onHostDestroy()
      host.pause().stop().destroy()
    }
  }

  private fun sessionArguments(): ReadableMap =
    JavaOnlyMap.of(
      "merchantDisplayName",
      "Guard test",
      "intentConfiguration",
      JavaOnlyMap.of("paymentMethodTypes", readableArrayOf("card")),
    )

  private fun ephemeralKeyArguments(): ReadableMap =
    JavaOnlyMap.of(
      "merchantDisplayName",
      "Guard test",
      "customerId",
      "cus_guard",
      "customerEphemeralKeySecret",
      "ek_test_guard",
    )

  private companion object {
    const val PROCESS_KEY = "pk_test_guard_process"
    const val PROCESS_ACCOUNT = "acct_process"
    const val CALL_KEY = "pk_test_guard_call"
    const val LATER_INSTALL_MESSAGE =
      "CustomerSheet on Android can only use the installed Stripe client. " +
        "This call's client is pk_test_…cess (stripeAccountId: acct_process). " +
        "The installed client is pk_test_…call (stripeAccountId: none). " +
        "Use the root StripeClientProvider client for this call."
    val ADAPTER_OVERRIDES =
      listOf(
        "fetchPaymentMethods",
        "attachPaymentMethod",
        "detachPaymentMethod",
        "setSelectedPaymentOption",
        "fetchSelectedPaymentOption",
        "setupIntentClientSecretForCustomerAttach",
      )
  }
}
