package com.reactnativestripesdk.addresssheet

import android.annotation.SuppressLint
import android.content.Context
import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.WritableMap
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.addresselement.AddressLauncher
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.verify
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class AddressLauncherManagerTest {
  private var savedPublishableKey: String? = null
  private var savedStripeAccountId: String? = null
  private var hadPaymentConfiguration = false
  private var savedAddressSheetKey: String? = null

  @Before
  fun saveState() {
    val context = RuntimeEnvironment.getApplication()
    try {
      val configuration = PaymentConfiguration.getInstance(context)
      savedPublishableKey = configuration.publishableKey
      savedStripeAccountId = configuration.stripeAccountId
      hadPaymentConfiguration = true
    } catch (_: IllegalStateException) {
      hadPaymentConfiguration = false
      savedPublishableKey = null
      savedStripeAccountId = null
    }
    savedAddressSheetKey = AddressLauncherManager.publishableKey
    AddressLauncherManager.publishableKey = null
    StripeClientHolder.clear()
  }

  @After
  @SuppressLint("RestrictedApi")
  fun tearDown() {
    AddressLauncherManager.publishableKey = savedAddressSheetKey
    StripeClientHolder.clear()
    val context = RuntimeEnvironment.getApplication()
    val key = savedPublishableKey
    if (hadPaymentConfiguration && key != null) {
      PaymentConfiguration.init(context, key, savedStripeAccountId)
    } else {
      PaymentConfiguration.clearInstance()
      val prefsName = PaymentConfiguration::class.java.canonicalName
      if (prefsName != null) {
        context
          .getSharedPreferences(prefsName, Context.MODE_PRIVATE)
          .edit()
          .remove("key_publishable_key")
          .remove("key_account_id")
          .apply()
      }
    }
  }

  @Test
  fun presentUsesTheInstalledKeyWithoutAPaymentCall() {
    val context = RuntimeEnvironment.getApplication()
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_installed", "acct_installed")

    presentAndAssertKey("pk_installed")
  }

  @Test
  fun presentWithoutAnActivityReportsAnErrorAndALaterPresentCanRun() {
    val context = RuntimeEnvironment.getApplication()
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_installed", "acct_installed")

    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val reactContext = BridgeReactContext(RuntimeEnvironment.getApplication())
    var error: WritableMap? = null
    mockConstruction(AddressLauncher::class.java).use { constructed ->
      val manager =
        AddressLauncherManager(
          reactContext,
          PaymentSheet.Appearance(),
          null,
          emptySet(),
          null,
          null,
          emptySet(),
          null,
          null,
        ) { callbackError, _ ->
          error = callbackError
        }
      try {
        manager.present()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(
          "Activity doesn't exist yet. You can safely retry this method.",
          error?.getMap("error")?.getString("message"),
        )
        assertEquals(0, constructed.constructed().size)

        reactContext.onHostResume(activityController.get())
        error = null
        manager.present()
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(error?.getMap("error")?.getString("message"))
        assertEquals(1, constructed.constructed().size)
        verify(constructed.constructed().single())
          .present(eq("pk_installed"), anyConfiguration())
      } finally {
        manager.destroy()
        shadowOf(Looper.getMainLooper()).idle()
        reactContext.onHostPause()
        reactContext.onHostDestroy()
        shadowOf(Looper.getMainLooper()).idle()
        activityController.pause().stop().destroy()
      }
    }
  }

  @Test
  fun presentUsesTheCallPublishableKeyAndIgnoresTheInstalledKey() {
    val context = RuntimeEnvironment.getApplication()
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_installed", "acct_installed")
    presentAndAssertKey("pk_call", callPublishableKey = "pk_call")
  }

  @Test
  fun presentUsesTheSecondInstalledKeyAfterAClientSwitch() {
    val context = RuntimeEnvironment.getApplication()
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_a", "acct_a")
    // A payment call copies the installed key onto the Address Sheet. A later install
    // must still present with the new key.
    AddressLauncherManager.publishableKey = "pk_a"
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_b", "acct_b")

    presentAndAssertKey("pk_b")
  }

  private fun presentAndAssertKey(
    expectedKey: String,
    callPublishableKey: String? = null,
  ) {
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val reactContext = BridgeReactContext(RuntimeEnvironment.getApplication())
    reactContext.onHostResume(activityController.get())
    var error: WritableMap? = null
    mockConstruction(AddressLauncher::class.java).use { constructed ->
      val manager =
        AddressLauncherManager(
          reactContext,
          PaymentSheet.Appearance(),
          null,
          emptySet(),
          null,
          null,
          emptySet(),
          null,
          callPublishableKey,
        ) { callbackError, _ ->
          error = callbackError
        }
      try {
        manager.present()
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(error?.getMap("error")?.getString("message"))
        assertEquals(1, constructed.constructed().size)
        verify(constructed.constructed().single())
          .present(eq(expectedKey), anyConfiguration())
        assertTrue(error == null)
      } finally {
        manager.destroy()
        shadowOf(Looper.getMainLooper()).idle()
        reactContext.onHostPause()
        reactContext.onHostDestroy()
        shadowOf(Looper.getMainLooper()).idle()
        activityController.pause().stop().destroy()
      }
    }
  }

  private fun eq(value: String): String = Mockito.eq(value) ?: value

  private fun anyConfiguration(): AddressLauncher.Configuration =
    Mockito.any(AddressLauncher.Configuration::class.java) ?: AddressLauncher.Configuration()
}
