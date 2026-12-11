package com.reactnativestripesdk.checkout

import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Status
import org.junit.Assert.assertEquals
import org.junit.Test

class GooglePayProbeTest {
  @Test
  fun `ready maps to ready`() {
    assertEquals("ready", googlePayProbeOutcome(GooglePayProbeResult.Completed(isReady = true)))
  }

  @Test
  fun `not ready maps to not_ready`() {
    assertEquals("not_ready", googlePayProbeOutcome(GooglePayProbeResult.Completed(isReady = false)))
  }

  @Test
  fun `timeout maps to timeout`() {
    assertEquals("timeout", googlePayProbeOutcome(GooglePayProbeResult.TimedOut))
  }

  @Test
  fun `error without an api status code uses the exception name`() {
    val outcome = googlePayProbeOutcome(
      GooglePayProbeResult.Failed(IllegalStateException("wallet unavailable")),
    )
    assertEquals("error:IllegalStateException", outcome)
  }

  @Test
  fun `api exception includes the status code and omits the message`() {
    val outcome = googlePayProbeOutcome(
      GooglePayProbeResult.Failed(ApiException(Status(8, "publishable key pk_test_secret"))),
    )
    assertEquals("error:ApiException:8", outcome)
  }
}
