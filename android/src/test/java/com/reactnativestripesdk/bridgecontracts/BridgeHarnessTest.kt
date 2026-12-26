package com.reactnativestripesdk.bridgecontracts

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File
import java.nio.file.Files

@RunWith(RobolectricTestRunner::class)
class BridgeHarnessTest {
  @Test
  fun deepMapAndDeepArrayConvertNestedValuesToHashMapAndArrayList() {
    val json =
      JSONObject()
        .put(
          "nested",
          JSONObject().put("flag", true).put(
            "child",
            JSONObject().put("n", 2),
          ),
        ).put(
          "items",
          JSONArray().put(JSONObject().put("id", "a")).put(JSONArray().put(1)),
        )
    val map = BridgeFixture.toReadableMap(json)
    val hash = map.toHashMap()
    assertTrue(hash is HashMap<*, *>)
    val nested = hash["nested"]
    assertTrue(nested is HashMap<*, *>)
    val child = (nested as HashMap<*, *>)["child"]
    assertTrue(child is HashMap<*, *>)
    assertEquals(2.0, (child as HashMap<*, *>)["n"])
    val items = hash["items"]
    assertTrue(items is ArrayList<*>)
    val first = (items as ArrayList<*>)[0]
    assertTrue(first is HashMap<*, *>)
    assertEquals("a", (first as HashMap<*, *>)["id"])
    val inner = items[1]
    assertTrue(inner is ArrayList<*>)
    assertEquals(1.0, (inner as ArrayList<*>)[0])

    val array = BridgeFixture.toReadableArray(JSONArray().put(JSONObject().put("k", "v")))
    val list = array.toArrayList()
    assertTrue(list is ArrayList<*>)
    assertTrue(list[0] is HashMap<*, *>)
    assertEquals("v", (list[0] as HashMap<*, *>)["k"])
  }

  @Test
  fun bridgeAssertReportsPresentEmptyObjectAndListFailures() {
    val presentMissing =
      BridgeAssert.failures(
        fixture(mapOf("value" to BridgeAssert.PRESENT)),
        BridgeObservation(roots = emptyMap()),
      )
    assertEquals(listOf("value: expected a value, found <missing>"), presentMissing)

    val presentNull =
      BridgeAssert.failures(
        fixture(mapOf("value" to BridgeAssert.PRESENT)),
        BridgeObservation(roots = mapOf("value" to null)),
      )
    assertEquals(listOf("value: expected a value, found null"), presentNull)

    val presentOk =
      BridgeAssert.failures(
        fixture(mapOf("value" to BridgeAssert.PRESENT)),
        BridgeObservation(roots = mapOf("value" to "pk")),
      )
    assertTrue(presentOk.isEmpty())

    val emptyObject =
      BridgeAssert.failures(
        fixture(mapOf("obj" to JSONObject())),
        BridgeObservation(roots = mapOf("obj" to mapOf("k" to "v"))),
      )
    assertEquals(listOf("obj: expected an empty object, found {k=v}"), emptyObject)

    val emptyObjectOk =
      BridgeAssert.failures(
        fixture(mapOf("obj" to JSONObject())),
        BridgeObservation(roots = mapOf("obj" to emptyMap<String, Any>())),
      )
    assertTrue(emptyObjectOk.isEmpty())

    val notAList =
      BridgeAssert.failures(
        fixture(mapOf("items" to JSONArray().put("a"))),
        BridgeObservation(roots = mapOf("items" to "a")),
      )
    assertEquals(listOf("items: expected a list, found \"a\""), notAList)

    val wrongCount =
      BridgeAssert.failures(
        fixture(mapOf("items" to JSONArray().put("a").put("b"))),
        BridgeObservation(roots = mapOf("items" to listOf("a"))),
      )
    assertEquals(listOf("items: expected 2 items, found 1: [a]"), wrongCount)

    val listOk =
      BridgeAssert.failures(
        fixture(mapOf("items" to JSONArray().put("a"))),
        BridgeObservation(roots = mapOf("items" to listOf("a"))),
      )
    assertTrue(listOk.isEmpty())
  }

  @Test
  fun emptyOrMissingFixtureDirectoryFailsTheLoader() {
    val key = "bridgeContracts.fixturesDir"
    val previous = System.getProperty(key)
    val empty = Files.createTempDirectory("bridge-fixtures-empty").toFile()
    val missing = File(empty, "missing")
    try {
      System.setProperty(key, empty.absolutePath)
      assertTrue(BridgeFixture.names().isEmpty())
      try {
        BridgeContractTest.fixtures()
        fail("empty fixture directory should fail")
      } catch (error: IllegalStateException) {
        assertEquals("No bridge contract fixtures found", error.message)
      }

      System.setProperty(key, missing.absolutePath)
      assertTrue(BridgeFixture.names().isEmpty())
      try {
        BridgeContractTest.fixtures()
        fail("missing fixture directory should fail")
      } catch (error: IllegalStateException) {
        assertEquals("No bridge contract fixtures found", error.message)
      }
    } finally {
      empty.deleteRecursively()
      if (previous == null) System.clearProperty(key) else System.setProperty(key, previous)
    }
  }

  @Test
  fun androidPlatformSkipReturnsWithoutARunner() {
    val key = "bridgeContracts.fixturesDir"
    val previous = System.getProperty(key)
    val root = Files.createTempDirectory("bridge-fixtures-ios-only").toFile()
    try {
      val family = File(root, "core").apply { mkdirs() }
      File(family, "ios-only.json").writeText(
        """
        {
          "method": "StripeSdk.doesNotExist",
          "platforms": ["ios"],
          "input": {},
          "expect": { "shared": {} }
        }
        """.trimIndent(),
      )
      System.setProperty(key, root.absolutePath)
      val fixture = BridgeFixture.load("core/ios-only.json")
      assertTrue("android" !in fixture.platforms)
      BridgeContractTest(fixture.name).fixtureMatchesTheAndroidMapper()
    } finally {
      root.deleteRecursively()
      if (previous == null) System.clearProperty(key) else System.setProperty(key, previous)
    }
  }

  private fun fixture(expected: Map<String, Any?>): BridgeFixture =
    BridgeFixture(
      name = "unit",
      method = "StripeSdk.initialise",
      platforms = listOf("android"),
      input = JSONObject(),
      expected = expected,
    )
}
