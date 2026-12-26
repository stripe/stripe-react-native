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
      assertTrue(all.isNotEmpty())
      val familyOf = { name: String -> name.substringBefore('/').substringBefore('\\') }
      val families = all.map(familyOf).distinct()
      assertTrue(families.isNotEmpty())
      val only = if (families.contains("core")) "core" else families.first()
      // Gradle copies -PbridgeContracts.families onto this system property.
      System.setProperty(key, only)
      val filtered = BridgeFixture.names()
      assertTrue(filtered.isNotEmpty())
      assertTrue(filtered.all { familyOf(it) == only })
      assertEquals(all.filter { familyOf(it) == only }, filtered)
      assertFalse(filtered.any { familyOf(it) != only })
      assertTrue(all.any { familyOf(it) != only })
      System.setProperty(key, "not-a-family")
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
