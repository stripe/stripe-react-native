package com.reactnativestripesdk.bridgecontracts

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeFixtureFamilyTest {
  @Test
  fun namesIncludesOnlyTheRequestedFamily() {
    val key = "bridgeContracts.families"
    val previous = System.getProperty(key)
    try {
      System.clearProperty(key)
      val all = BridgeFixture.names()
      val familyOf = { name: String -> name.substringBefore('/').substringBefore('\\') }
      assertTrue(all.isNotEmpty())
      assertTrue(all.all { familyOf(it) == "core" })

      // Gradle copies -PbridgeContracts.families onto this system property.
      System.setProperty(key, "core")
      val core = BridgeFixture.names()
      assertTrue(core.isNotEmpty())
      assertTrue(core.all { familyOf(it) == "core" })
      assertEquals(all.filter { familyOf(it) == "core" }, core)
      assertFalse(core.any { familyOf(it) != "core" })

      System.setProperty(key, "payment-sheet")
      assertTrue(BridgeFixture.names().isEmpty())
    } finally {
      if (previous == null) System.clearProperty(key) else System.setProperty(key, previous)
    }
  }

  @Test
  fun emptyFamiliesPropertyListsEveryFixture() {
    val key = "bridgeContracts.families"
    val previous = System.getProperty(key)
    try {
      System.clearProperty(key)
      val unfiltered = BridgeFixture.names()
      System.setProperty(key, "")
      assertEquals(unfiltered, BridgeFixture.names())
      System.setProperty(key, " , ")
      assertEquals(unfiltered, BridgeFixture.names())
    } finally {
      if (previous == null) System.clearProperty(key) else System.setProperty(key, previous)
    }
  }
}
