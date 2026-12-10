package com.reactnativestripe.core

import com.facebook.react.bridge.JavaOnlyMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.ProcessClientGuard.CallClient
import com.reactnativestripe.core.StripeClientHolder.Installed
import org.junit.Test

class ProcessClientGuardTest {
  @Test
  fun callClientOrNullWithInstalledReturnsNullForAnEqualClientAndTheCallForADifferentAccount() {
    val installed =
      Installed(
        stripe = null,
        publishableKey = KEY,
        stripeAccountId = "acct_A",
      )
    assertThat(ProcessClientGuard.callClientOrNull(args(KEY, "acct_A"), installed)).isNull()
    assertThat(ProcessClientGuard.callClientOrNull(args(KEY, ""), installed.copy(stripeAccountId = null)))
      .isNull()
    assertThat(ProcessClientGuard.callClientOrNull(args(KEY, "acct_call"), installed))
      .isEqualTo(CallClient(KEY, "acct_call"))
  }

  private fun args(
    publishableKey: String,
    stripeAccountId: String?,
  ): JavaOnlyMap =
    JavaOnlyMap().apply {
      putString("publishableKey", publishableKey)
      if (stripeAccountId != null) {
        putString("stripeAccountId", stripeAccountId)
      }
    }

  private companion object {
    const val KEY = "pk_test_process1234"
  }
}
