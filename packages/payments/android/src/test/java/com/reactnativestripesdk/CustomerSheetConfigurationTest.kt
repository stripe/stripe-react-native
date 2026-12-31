package com.reactnativestripesdk

import android.app.Activity
import android.content.Context
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.customersheet.buildCustomerSheetConfiguration
import com.reactnativestripesdk.utils.readableMapOf
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class CustomerSheetConfigurationTest {
  @Test
  fun buildCustomerSheetConfiguration_mapsMerchantNameAndHeader() {
    val configuration =
      buildCustomerSheetConfiguration(
        readableMapOf(
          "merchantDisplayName" to "Shop",
          "headerTextForSelectionScreen" to "Pick a card",
        ),
        applicationContext(),
      )

    assertEquals("Shop", configuration.merchantDisplayName)
    assertEquals("Pick a card", configuration.headerTextForSelectionScreen)
    assertEquals(false, configuration.googlePayEnabled)
  }

  @Test
  fun buildCustomerSheetConfiguration_badAppearanceMakesOnCreateResolveFailedBeforeActivityCheck() =
    runBlocking {
      val context = activityTrackingContext()
      val arguments = badAppearanceArguments()
      val promise = FakePromise()
      invokeOnCreate(CustomerSheetManager(context, arguments, readableMapOf(), promise))

      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertEquals("Failed", result.getMap("error")?.getString("code"))
      assertEquals(
        "Encountered an error when setting a custom font: appearance.font.family should only contain " +
          "alphanumeric characters and underscores on Android, but received 'inter-bold'. " +
          "This value must match the filename in android/app/src/main/res/font",
        result.getMap("error")?.getString("message"),
      )
      assertFalse(context.activityWasRead)
      promise.ensureAllEventsConsumed()
    }

  private fun invokeOnCreate(manager: Any) {
    val method = manager.javaClass.getDeclaredMethod("onCreate")
    method.isAccessible = true
    method.invoke(manager)
  }

  private fun applicationContext(): Context = RuntimeEnvironment.getApplication()

  private fun badAppearanceArguments(): ReadableMap =
    readableMapOf(
      "merchantDisplayName" to "Shop",
      "appearance" to
        readableMapOf(
          "font" to readableMapOf("family" to "inter-bold"),
        ),
    )

  private fun activityTrackingContext(): ActivityTrackingContext =
    ActivityTrackingContext(RuntimeEnvironment.getApplication())

  private class ActivityTrackingContext(
    context: Context,
  ) : BridgeReactContext(context) {
    var activityWasRead: Boolean = false

    override fun getCurrentActivity(): Activity? {
      activityWasRead = true
      return super.getCurrentActivity()
    }
  }
}
