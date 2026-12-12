package com.reactnativestripesdk.bridgecontracts

import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.JavaOnlyMap
import com.reactnativestripe.issuing.IssuingMaps
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode

/**
 * Issuing fixtures need stripe-android-issuing-push-provisioning, which this
 * module depends on. The root library unit tests do not compile these runners.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class IssuingBridgeContractTest(
  private val name: String,
) {
  @Test
  fun fixtureMatchesTheAndroidMapper() {
    if (name.isEmpty()) return
    val fixture = BridgeFixture.load(name)
    if ("android" !in fixture.platforms) return
    val runner = IssuingRunners.runners[fixture.method] ?: return fail("No Android runner for ${fixture.method}")
    IssuingMaps.create = { JavaOnlyMap() }
    val failures =
      try {
        BridgeAssert.failures(fixture, runner(fixture))
      } finally {
        shadowOf(Looper.getMainLooper()).idle()
        IssuingMaps.create = { Arguments.createMap() }
      }
    assertTrue("${fixture.name}:\n  ${failures.joinToString("\n  ")}", failures.isEmpty())
  }

  companion object {
    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun fixtures(): List<Array<Any>> {
      val names = BridgeFixture.names().filter { bridgeFixtureFamily(it) == "issuing" }
      if (names.isEmpty()) return listOf(arrayOf(""))
      return names.map { arrayOf(it) }
    }
  }
}

private fun bridgeFixtureFamily(name: String): String =
  name.substringBefore('/').substringBefore('\\')
