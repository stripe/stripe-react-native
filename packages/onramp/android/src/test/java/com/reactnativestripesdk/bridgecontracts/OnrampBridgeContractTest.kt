package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import com.stripe.android.Stripe
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode

/**
 * Onramp fixtures run here. The root bridge suite skips `OnrampSdk.*` because these runners
 * need crypto-onramp types that are not on the root test classpath.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class OnrampBridgeContractTest(
  private val name: String,
) {
  @Test
  fun fixtureMatchesTheAndroidMapper() {
    val fixture = BridgeFixture.load(name)
    if ("android" !in fixture.platforms) return
    val runner =
      OnrampBridgeRunners.runners[fixture.method]
        ?: error("No Android runner for ${fixture.method}")
    val advancedFraudSignalsEnabled = Stripe.advancedFraudSignalsEnabled
    Stripe.advancedFraudSignalsEnabled = false
    val failures =
      try {
        BridgeAssert.failures(fixture, runner(fixture))
      } finally {
        shadowOf(Looper.getMainLooper()).idle()
        Stripe.advancedFraudSignalsEnabled = advancedFraudSignalsEnabled
      }
    assertTrue("${fixture.name}:\n  ${failures.joinToString("\n  ")}", failures.isEmpty())
  }

  companion object {
    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun fixtures(): List<Array<Any>> {
      val names =
        BridgeFixture.names().filter { name ->
          name.startsWith("onramp/") || name.endsWith("initialise.onramp.json")
        }
      check(names.isNotEmpty()) { "No onramp bridge contract fixtures found" }
      return names.map { arrayOf(it) }
    }
  }
}
