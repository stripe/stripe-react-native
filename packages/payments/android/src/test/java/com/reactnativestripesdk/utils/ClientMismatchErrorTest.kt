package com.reactnativestripesdk.utils

import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.reactnativestripe.core.ProcessClientGuard
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class ClientMismatchErrorTest {
  private val envelope: JSONObject by lazy {
    val fixturesDir =
      System.getProperty("bridgeContracts.fixturesDir")
        ?: error("bridgeContracts.fixturesDir is not set; see android/build.gradle")
    val file = File(fixturesDir).resolveSibling("envelopes/client-mismatch-error.json")
    JSONObject(file.readText())
  }

  @Test
  fun createClientMismatchError_matchesSharedMismatchEnvelope() {
    val expected = envelope.getJSONObject("mismatch").getJSONObject("error")
    val result =
      createClientMismatchError(
        ProcessClientGuard.ClientMismatch(
          notInitialized = false,
          message = expected.getString("message"),
        ),
      )
    assertEnvelope(result.getMap("error")!!, expected)
  }

  @Test
  fun createClientMismatchError_matchesSharedNotInitializedEnvelope() {
    val expected = envelope.getJSONObject("notInitialized").getJSONObject("error")
    val result =
      createClientMismatchError(
        ProcessClientGuard.ClientMismatch(
          notInitialized = true,
          message = expected.getString("message"),
        ),
      )
    assertEnvelope(result.getMap("error")!!, expected)
  }

  private fun assertEnvelope(
    details: ReadableMap,
    expected: JSONObject,
  ) {
    assertEquals(expected.getString("code"), details.getString("code"))
    assertEquals(expected.getString("message"), details.getString("message"))
    assertEquals(expected.getString("localizedMessage"), details.getString("localizedMessage"))
    assertNullField(details, "declineCode")
    assertNullField(details, "type")
    if (expected.isNull("stripeErrorCode")) {
      assertNullField(details, "stripeErrorCode")
    } else {
      assertEquals(expected.getString("stripeErrorCode"), details.getString("stripeErrorCode"))
    }
  }

  private fun assertNullField(
    details: ReadableMap,
    key: String,
  ) {
    assertTrue("expected key $key to be present", details.hasKey(key))
    assertEquals(ReadableType.Null, details.getType(key))
    assertTrue(details.isNull(key))
  }
}
