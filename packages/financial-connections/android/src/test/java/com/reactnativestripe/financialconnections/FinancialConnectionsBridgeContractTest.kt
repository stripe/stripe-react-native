package com.reactnativestripe.financialconnections

import android.os.Looper
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.bridgecontracts.BridgeAssert
import com.reactnativestripesdk.bridgecontracts.BridgeFixture
import com.reactnativestripesdk.bridgecontracts.BridgeObservation
import com.stripe.android.Stripe
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import java.io.File

/**
 * Runs the bridge fixtures for the methods that moved off StripeSdkModule.
 * Fixture method strings are StripeFinancialConnections.* so the runner map matches the JSON.
 * Consent success is this module's readConsent result. Presenting the sheet
 * needs the network, so that mapped consent is the observation. Validation
 * failures call the module method.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class FinancialConnectionsBridgeContractTest(
  private val name: String,
) {
  @Test
  fun fixtureMatchesTheFinancialConnectionsModule() {
    val fixture = BridgeFixture.load(name)
    check(fixture.expected.isNotEmpty()) { "$name has no android assertions" }
    if ("android" !in fixture.platforms) return
    val runner =
      runners[fixture.method] ?: error("No financial-connections runner for ${fixture.method}")
    val failures = BridgeAssert.failures(fixture, BridgeObservation(runner(fixture)))
    assertTrue("${fixture.name}:\n  ${failures.joinToString("\n  ")}", failures.isEmpty())
  }

  companion object {
    private const val PROCESS_PUBLISHABLE_KEY = "pk_test_bridge_contracts"

    private val ownedMethods =
      setOf(
        "StripeFinancialConnections.collectBankAccount",
        "StripeFinancialConnections.collectBankAccountToken",
        "StripeFinancialConnections.collectFinancialConnectionsAccounts",
        "StripeFinancialConnections.verifyMicrodeposits",
      )

    private val runners: Map<String, (BridgeFixture) -> Map<String, Any?>> =
      mapOf(
        "StripeFinancialConnections.verifyMicrodeposits" to { fixture ->
          moduleResult { module, promise ->
            module.verifyMicrodeposits(
              fixture.boolean("isPaymentIntent"),
              requireNotNull(fixture.string("clientSecret")),
              requireNotNull(fixture.map("params")),
              fixture.map("client"),
              promise,
            )
          }
        },
        "StripeFinancialConnections.collectBankAccount" to { fixture ->
          moduleResult { module, promise ->
            module.collectBankAccount(
              fixture.boolean("isPaymentIntent"),
              requireNotNull(fixture.string("clientSecret")),
              requireNotNull(fixture.map("params")),
              fixture.map("client"),
              promise,
            )
          }
        },
        "StripeFinancialConnections.collectBankAccountToken" to { fixture ->
          financialConnections(fixture) { module, promise ->
            module.collectBankAccountToken(
              requireNotNull(fixture.string("clientSecret")),
              requireNotNull(fixture.map("params")),
              fixture.map("client"),
              promise,
            )
          }
        },
        "StripeFinancialConnections.collectFinancialConnectionsAccounts" to { fixture ->
          financialConnections(fixture) { module, promise ->
            module.collectFinancialConnectionsAccounts(
              requireNotNull(fixture.string("clientSecret")),
              requireNotNull(fixture.map("params")),
              fixture.map("client"),
              promise,
            )
          }
        },
      )

    private val methodPattern = Regex(""""method"\s*:\s*"([^"]+)"""")

    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun fixtures(): List<Array<Any>> {
      val names = BridgeFixture.names().filter { methodOf(it) in ownedMethods }
      val methods = names.map { methodOf(it) }.toSet()
      check(methods == ownedMethods) { "financial-connections fixtures cover $methods" }
      return names.map { arrayOf(it) }
    }

    private fun methodOf(name: String): String {
      val text = File(fixturesDirectory(), name).readText()
      return methodPattern.find(text)?.groupValues?.get(1) ?: error("fixture $name has no method")
    }

    private fun fixturesDirectory(): File {
      val path =
        System.getProperty("bridgeContracts.fixturesDir")
          ?: error("bridgeContracts.fixturesDir is not set; see financial-connections android/build.gradle")
      return File(path).also { check(it.isDirectory) { "$it is not a directory" } }
    }

    /**
     * A successful readConsent is the observation, because presenting the sheet
     * needs the network. The value is the module's own map. A failed map calls
     * the module method, which resolves the same error.
     */
    private fun financialConnections(
      fixture: BridgeFixture,
      call: (StripeFinancialConnectionsModule, RecordingPromise) -> Unit,
    ): Map<String, Any?> {
      val params = requireNotNull(fixture.map("params"))
      val consent = moduleConsent(params)
      if (consent != null) {
        return mapOf("preCollectedConsent" to consent.value)
      }
      return moduleResult(call)
    }

    private fun moduleConsent(params: ReadableMap): ConsentRead? {
      installReactNativeMaps()
      val app = RuntimeEnvironment.getApplication()
      val module = StripeFinancialConnectionsModule(BridgeReactContext(app))
      try {
        return module.readConsent(params, RecordingPromise())
      } finally {
        module.invalidate()
      }
    }

    /**
     * The module reports a missing client before the validation these fixtures pin.
     * Installing the process key named in the call-client fixtures lets a matching
     * call client and a null call client both reach that validation.
     */
    private fun moduleResult(
      call: (StripeFinancialConnectionsModule, RecordingPromise) -> Unit,
    ): Map<String, Any?> {
      installReactNativeMaps()
      val app = RuntimeEnvironment.getApplication()
      val module = StripeFinancialConnectionsModule(BridgeReactContext(app))
      val promise = RecordingPromise()
      StripeClientHolder.install(app, mock(Stripe::class.java), PROCESS_PUBLISHABLE_KEY, null)
      try {
        call(module, promise)
        shadowOf(Looper.getMainLooper()).idle()
        return mapOf("result" to promise.resolved)
      } finally {
        module.invalidate()
        StripeClientHolder.clear()
      }
    }
  }
}
