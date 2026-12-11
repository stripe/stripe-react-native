package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import com.stripe.android.Stripe
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import java.io.File

/**
 * Runs every Android fixture in packages/bridge-contracts/fixtures through the
 * production mapper for its method and checks the shared and android
 * assertions. Methods that moved to StripeFinancialConnectionsModule are
 * skipped here and run by that package's unit test.
 * See CONTRIBUTING.md, "Bridge contract fixtures".
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class BridgeContractTest(
  private val name: String,
) {
  @Test
  fun fixtureMatchesTheAndroidMapper() {
    // A family filter can leave only methods this scan skips. The runner still
    // needs one case, and that case must not open a fixture file.
    if (name == emptyFamilyScan) return
    val fixture = BridgeFixture.load(name)
    if ("android" !in fixture.platforms) return
    if (fixture.method in financialConnectionsMethods) return
    val runner = BridgeRunners.forMethod[fixture.method] ?: return fail("No Android runner for ${fixture.method}")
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
    /**
     * Owned by StripeFinancialConnectionsModule. Fixture files stay in
     * packages/bridge-contracts/fixtures; this scan no longer requires a runner.
     */
    private val financialConnectionsMethods =
      setOf(
        "StripeFinancialConnections.collectBankAccount",
        "StripeFinancialConnections.collectBankAccountToken",
        "StripeFinancialConnections.collectFinancialConnectionsAccounts",
        "StripeFinancialConnections.verifyMicrodeposits",
      )

    private val methodPattern = Regex(""""method"\s*:\s*"([^"]+)"""")

    /**
     * One parameter so ParameterizedRobolectricTestRunner still exposes a test
     * when a family filter leaves nothing for this scan. Not a fixture path.
     */
    private const val emptyFamilyScan = "bridge-contracts:empty-family-scan"

    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun fixtures(): List<Array<Any>> {
      // names() fails when the fixtures directory is missing. A family filter
      // that leaves only the methods this scan skips has no remaining fixtures.
      // An empty parameter list makes the task fail with "no tests", so that
      // case is one passing sentinel. A full scan with nothing left still throws.
      val names = BridgeFixture.names().filter { fixtureMethod(it) !in financialConnectionsMethods }
      if (names.isEmpty()) {
        check(BridgeFixture.allowedFamilies() != null) { "No bridge contract fixtures found" }
        return listOf(arrayOf<Any>(emptyFamilyScan))
      }
      return names.map { arrayOf<Any>(it) }
    }

    /** Reads the method without org.json; parameterization runs outside the Robolectric sandbox. */
    private fun fixtureMethod(name: String): String {
      val root =
        System.getProperty("bridgeContracts.fixturesDir")
          ?: error("bridgeContracts.fixturesDir is not set; see android/build.gradle")
      val text = File(root, name).readText()
      return methodPattern.find(text)?.groupValues?.get(1) ?: error("fixture $name has no method")
    }
  }
}
