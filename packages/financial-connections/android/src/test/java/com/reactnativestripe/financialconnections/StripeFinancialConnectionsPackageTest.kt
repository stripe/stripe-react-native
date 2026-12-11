package com.reactnativestripe.financialconnections

import com.facebook.react.bridge.BridgeReactContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class StripeFinancialConnectionsPackageTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())

  @Test
  fun getModuleReturnsTheModuleOnlyForStripeFinancialConnections() {
    val financialConnectionsPackage = StripeFinancialConnectionsPackage()
    assertTrue(
      financialConnectionsPackage.getModule("StripeFinancialConnections", context) is StripeFinancialConnectionsModule,
    )
    assertNull(financialConnectionsPackage.getModule("StripePayments", context))
  }

  @Test
  fun reactModuleInfoProviderPublishesTheTurboModuleName() {
    val infos = StripeFinancialConnectionsPackage().getReactModuleInfoProvider().getReactModuleInfos()
    assertEquals(setOf("StripeFinancialConnections"), infos.keys)
    val info = infos.getValue("StripeFinancialConnections")
    assertEquals("StripeFinancialConnections", info.name)
    assertEquals(StripeFinancialConnectionsModule::class.java.name, info.className)
    assertTrue(info.isTurboModule)
  }
}
