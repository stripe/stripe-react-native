@file:OptIn(ExperimentalCryptoOnramp::class)

package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripesdk.FakePromise
import com.reactnativestripesdk.OnrampSdkModule
import com.reactnativestripesdk.mapConfig
import com.reactnativestripesdk.mapToComplianceIdentifiers
import com.reactnativestripesdk.mapToKycInfo
import com.reactnativestripesdk.utils.mapToPaymentSheetAddress
import com.reactnativestripesdk.withInstalledClient
import com.stripe.android.crypto.onramp.ExperimentalCryptoOnramp
import com.stripe.android.crypto.onramp.OnrampCoordinator
import com.stripe.android.crypto.onramp.model.OnrampRegisterLinkUserResult
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.robolectric.Robolectric
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

/**
 * Onramp bridge runners. They stay in this package because they call internal mappers and
 * crypto-onramp types that are not on the root test classpath.
 */
internal object OnrampBridgeRunners {
  const val PUBLISHABLE_KEY = "pk_test_bridge_contracts"

  val runners: Map<String, (BridgeFixture) -> BridgeObservation> =
    mapOf(
      "OnrampSdk.initialise" to ::initialise,
      "OnrampSdk.configureOnramp" to { fixture ->
        val config = requireNotNull(fixture.map("config"))
        configureOnramp(fixture, config).with("configuration" to mapConfig(config, PUBLISHABLE_KEY))
      },
      "OnrampSdk.registerLinkUser" to { fixture ->
        val info = requireNotNull(fixture.map("info"))
        onrampResult { module, promise -> module.registerLinkUser(info, promise) }
          .with("info" to registeredLinkUser(info))
      },
      "OnrampSdk.attachKycInfo" to { fixture ->
        val kycInfo = requireNotNull(fixture.map("kycInfo"))
        onrampResult { module, promise -> module.attachKycInfo(kycInfo, promise) }
          .with("kycInfo" to mapToKycInfo(kycInfo))
      },
      "OnrampSdk.submitIdentifiers" to { fixture ->
        val identifiers = requireNotNull(fixture.array("identifiers"))
        BridgeObservation(
          roots =
            onrampResult { module, promise -> module.submitIdentifiers(identifiers, promise) }.roots +
              ("identifiers" to mapToComplianceIdentifiers(identifiers)),
          aliases = mapOf("identifiers.0.type" to "identifiers.0.type.value"),
        )
      },
      "OnrampSdk.presentKycInfoVerification" to { fixture ->
        val address = fixture.map("updatedAddress")
        onrampResult { module, promise -> module.presentKycInfoVerification(address, promise) }
          .with("address" to mapToPaymentSheetAddress(address))
      },
      "OnrampSdk.collectPaymentMethod" to { fixture ->
        val paymentMethod = requireNotNull(fixture.string("paymentMethod"))
        val platformPayParams = requireNotNull(fixture.map("platformPayParams"))
        onrampResult { module, promise -> module.collectPaymentMethod(paymentMethod, platformPayParams, promise) }
          .with("selection" to collectedSelection(paymentMethod, platformPayParams))
      },
      "OnrampSdk.getCryptoTokenDisplayData" to { fixture ->
        val token = requireNotNull(fixture.map("token"))
        onrampResult { module, promise -> module.getCryptoTokenDisplayData(token, promise) }
      },
    )

  private fun BridgeObservation.with(vararg roots: Pair<String, Any?>) =
    BridgeObservation(this.roots + roots, aliases)

  private fun initialise(fixture: BridgeFixture): BridgeObservation {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = OnrampSdkModule(context)
    val promise = FakePromise()
    try {
      module.initialise(requireNotNull(fixture.map("params")), promise)
      return BridgeObservation(roots = mapOf("result" to settledValue(promise), "onramp" to module))
    } finally {
      module.invalidate()
    }
  }

  /** A configured coordinator needs the network, so a module holding a recording one shows what the module hands it. */
  private fun registeredLinkUser(info: ReadableMap): Any? {
    val registered = CompletableDeferred<Any?>()
    val coordinator =
      mock(OnrampCoordinator::class.java) { invocation ->
        if (invocation.method.name == "registerLinkUser") {
          registered.complete(invocation.arguments.first())
          OnrampRegisterLinkUserResult.Completed::class.java
            .getDeclaredConstructor(String::class.java)
            .apply { isAccessible = true }
            .newInstance("cus_bridge_contracts")
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    setConfiguredCoordinator(module, coordinator)
    return withInstalledClient(PUBLISHABLE_KEY) {
      try {
        module.registerLinkUser(info, FakePromise())
        // The module calls the coordinator from Dispatchers.IO.
        runBlocking { withTimeout(ONRAMP_TIMEOUT_MILLIS) { registered.await() } }
      } finally {
        module.invalidate()
      }
    }
  }

  /** The state a completed configure leaves for the installed client. */
  private fun setConfiguredCoordinator(
    module: OnrampSdkModule,
    coordinator: OnrampCoordinator,
  ) {
    setPrivateField(module, "onrampCoordinator", coordinator)
    setPrivateField(module, "isOnrampConfigured", true)
    setPrivateField(
      module,
      "configuredOnrampClient",
      ProcessClientGuard.CallClient(PUBLISHABLE_KEY, null),
    )
  }

  /**
   * A presenter needs a configured coordinator, so a module holding a recording one shows the
   * selection the module hands it.
   */
  private fun collectedSelection(
    paymentMethod: String,
    platformPayParams: ReadableMap,
  ): Map<String, Any?>? {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup().get()
    context.onHostResume(activity)
    val presenter = mock(OnrampCoordinator.Presenter::class.java)
    val module = OnrampSdkModule(context)
    setConfiguredCoordinator(module, mock(OnrampCoordinator::class.java))
    setPrivateField(module, "onrampPresenter", presenter)
    setPrivateField(module, "presenterActivity", activity)
    withInstalledClient(PUBLISHABLE_KEY) {
      try {
        module.collectPaymentMethod(paymentMethod, platformPayParams, FakePromise())
        shadowOf(Looper.getMainLooper()).idle()
      } finally {
        module.invalidate()
      }
    }
    val selection =
      mockingDetails(presenter)
        .invocations
        .singleOrNull { it.method.name == "collectPaymentMethod" }
        ?.arguments
        ?.first()
        ?: return null
    val kind = selection.javaClass.simpleName.replaceFirstChar { it.lowercase() }
    return mapOf("kind" to kind, kind to selection)
  }

  /** OnrampSdkModule resolves some calls from background dispatchers, so this polls for a bounded time. */
  private fun onrampResult(call: (OnrampSdkModule, FakePromise) -> Unit): BridgeObservation {
    val module = OnrampSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()
    try {
      call(module, promise)
      var result: Any? = "<unresolved>"
      repeat(ONRAMP_POLLS) {
        shadowOf(Looper.getMainLooper()).idle()
        result = settledValue(promise)
        if (result != "<unresolved>") return BridgeObservation(roots = mapOf("result" to result))
        Thread.sleep(ONRAMP_POLL_MILLIS)
      }
      return BridgeObservation(roots = mapOf("result" to result))
    } finally {
      module.invalidate()
    }
  }

  /**
   * The client-mismatch and connected-account fixtures install the runners' process client, the
   * latter with an account, and initialise Onramp with it first, as core's install does.
   */
  private fun configureOnramp(
    fixture: BridgeFixture,
    config: ReadableMap,
  ): BridgeObservation {
    val account =
      when {
        fixture.name.endsWith("connected-account.json") -> "acct_bridge_contracts"
        fixture.name.endsWith("client-mismatch.json") -> null
        else ->
          return onrampResult { module, promise -> module.configureOnramp(config, fixture.map("client"), promise) }
      }
    return withInstalledClient(PUBLISHABLE_KEY, account) {
      onrampResult { module, promise ->
        module.initialise(
          JavaOnlyMap.of("publishableKey", PUBLISHABLE_KEY, "stripeAccountId", account),
          FakePromise(),
        )
        module.configureOnramp(config, fixture.map("client"), promise)
      }
    }
  }

  private fun settledValue(promise: FakePromise): Any? {
    promise.resolveCalls.asChannel().tryReceive().getOrNull()?.let { return it.value }
    promise.rejectCalls.asChannel().tryReceive().getOrNull()?.let { rejection ->
      return mapOf(
        "rejected" to
          buildMap {
            put("code", rejection.code)
            put("message", rejection.message)
            rejection.userInfo?.takeIf { it.hasKey("stripeErrorCode") }?.let {
              put("stripeErrorCode", it.getString("stripeErrorCode"))
            }
          },
      )
    }
    return "<unresolved>"
  }

  private fun setPrivateField(
    owner: Any,
    name: String,
    value: Any?,
  ) {
    owner.javaClass.getDeclaredField(name).apply { isAccessible = true }.set(owner, value)
  }

  private const val ONRAMP_TIMEOUT_MILLIS = 5_000L
  private const val ONRAMP_POLLS = 100
  private const val ONRAMP_POLL_MILLIS = 50L
}
