package com.reactnativestripesdk.utils

import com.facebook.testutils.shadows.ShadowArguments
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(shadows = [ShadowArguments::class])
class PaymentsCompatTest {
  @Test
  fun createMissingActivityError_writesRootErrorKeys() {
    val result = createMissingActivityError()
    assertEquals(setOf("error"), result.toHashMap().keys)

    val error = result.getMap("error")!!
    assertEquals(
      setOf(
        "code",
        "message",
        "localizedMessage",
        "declineCode",
        "type",
        "stripeErrorCode",
      ),
      error.toHashMap().keys,
    )
    assertEquals("Failed", error.getString("code"))
    assertEquals(
      "Activity doesn't exist yet. You can safely retry this method.",
      error.getString("message"),
    )
    assertTrue(error.isNull("localizedMessage"))
    assertTrue(error.isNull("declineCode"))
    assertTrue(error.isNull("type"))
    assertTrue(error.isNull("stripeErrorCode"))
    assertNull(error.getString("localizedMessage"))
    assertNull(error.getString("declineCode"))
    assertNull(error.getString("type"))
    assertNull(error.getString("stripeErrorCode"))
  }
}
