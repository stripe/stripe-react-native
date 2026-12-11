package com.reactnativestripe.financialconnections

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RequestChecksTest {
  @Test
  fun bankAccountRejectsANonUsBankTypeAndAMissingName() {
    assertEquals(
      RequestChecks.US_BANK_ACCOUNT,
      RequestChecks.bankAccountError("Card", "Jane Doe"),
    )
    assertEquals(
      RequestChecks.MISSING_NAME,
      RequestChecks.bankAccountError("USBankAccount", ""),
    )
    assertEquals(
      RequestChecks.MISSING_NAME,
      RequestChecks.bankAccountError("USBankAccount", null),
    )
    assertNull(RequestChecks.bankAccountError("USBankAccount", "Jane Doe"))
  }

  @Test
  fun microdepositsRequireAmountsXorDescriptorCode() {
    assertEquals(
      RequestChecks.MICRODEPOSIT_XOR,
      RequestChecks.microdepositError(true, 2, true, "SM11AA"),
    )
    assertEquals(
      RequestChecks.MICRODEPOSIT_XOR,
      RequestChecks.microdepositError(false, 0, true, ""),
    )
    assertEquals(
      "Expected 2 integers in the amounts array, but received 1",
      RequestChecks.microdepositError(true, 1, true, null),
    )
    assertEquals(
      "Expected 2 integers in the amounts array, but received 2",
      RequestChecks.microdepositError(true, 2, false, null),
    )
    assertNull(RequestChecks.microdepositError(true, 2, true, null))
    assertNull(RequestChecks.microdepositError(false, 0, true, "SM11AA"))
  }

  @Test
  fun consentIsOptionalAndRejectsAPartialObject() {
    assertNull(RequestChecks.consentError(false, null, null))
    assertEquals(
      RequestChecks.CONSENT,
      RequestChecks.consentError(true, "", 1.0),
    )
    assertEquals(
      RequestChecks.CONSENT,
      RequestChecks.consentError(true, "consent_123", null),
    )
    assertEquals(
      RequestChecks.CONSENT,
      RequestChecks.consentError(true, "consent_123", Double.NaN),
    )
    assertNull(RequestChecks.consentError(true, "consent_123", 1_700_000_000.0))
  }
}
