package com.reactnativestripesdk.addresssheet

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.WritableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.addresselement.AddressLauncher
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockingDetails
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class AddressLauncherManagerTest {
  private val context = BridgeReactContext(RuntimeEnvironment.getApplication())
  private var savedKey: String? = null
  private val errors = mutableListOf<WritableMap?>()

  @Before
  fun resumeHost() {
    savedKey = StripeClientHolder.publishableKey
    context.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
  }

  @After
  fun restoreHolder() {
    StripeClientHolder.publishableKey = savedKey
    context.onHostPause()
  }

  @Test
  fun presentUsesTheInstalledKeyWhenTheSheetOpens() {
    StripeClientHolder.publishableKey = "pk_test_first_install"
    val manager = newManager()

    val presentedKeys =
      mockConstruction(AddressLauncher::class.java).use { construction ->
        StripeClientHolder.publishableKey = "pk_test_second_install"
        manager.present()
        idle()
        StripeClientHolder.publishableKey = "pk_test_third_install"
        manager.present()
        idle()
        construction.constructed().flatMap { launcher ->
          mockingDetails(launcher).invocations.filter { it.method.name == "present" }.map { it.arguments[0] }
        }
      }

    assertThat(presentedKeys).containsExactly("pk_test_second_install", "pk_test_third_install").inOrder()
    assertThat(errors).isEmpty()
  }

  @Test
  fun presentWithoutAnInstalledKeyReportsNotInitialized() {
    StripeClientHolder.publishableKey = null

    val constructed =
      mockConstruction(AddressLauncher::class.java).use { construction ->
        newManager().present()
        idle()
        construction.constructed().size
      }

    assertThat(constructed).isEqualTo(0)
    assertThat(errors.single()?.getMap("error")?.getString("message")).startsWith("No publishable key set.")
  }

  private fun newManager() =
    AddressLauncherManager(
      context,
      PaymentSheet.Appearance(),
      null,
      emptySet(),
      null,
      null,
      emptySet(),
      null,
    ) { error, _ -> errors.add(error) }

  private fun idle() = shadowOf(Looper.getMainLooper()).idle()
}
