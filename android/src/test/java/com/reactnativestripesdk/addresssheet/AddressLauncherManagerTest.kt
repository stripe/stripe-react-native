package com.reactnativestripesdk.addresssheet

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.WritableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.setHolderFields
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
    setHolderFields(publishableKey = savedKey)
    context.onHostPause()
  }

  @Test
  fun presentUsesTheInstalledKeyWhenTheSheetOpens() {
    setHolderFields(publishableKey = "pk_test_first_install")
    val manager = newManager()

    val presentedKeys =
      mockConstruction(AddressLauncher::class.java).use { construction ->
        setHolderFields(publishableKey = "pk_test_second_install")
        manager.present()
        idle()
        setHolderFields(publishableKey = "pk_test_third_install")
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
    setHolderFields(publishableKey = null)

    val constructed =
      mockConstruction(AddressLauncher::class.java).use { construction ->
        newManager().present()
        idle()
        construction.constructed().size
      }

    assertThat(constructed).isEqualTo(0)
    assertThat(errors.single()?.getMap("error")?.getString("message")).startsWith("No publishable key set.")
  }

  @Test
  fun presentUsesTheCallsPublishableKeyWhenItDiffersFromTheInstalledKey() {
    StripeClientHolder.publishableKey = "pk_test_installed"
    val manager = newManager(callPublishableKey = "pk_test_call")

    val presentedKeys =
      mockConstruction(AddressLauncher::class.java).use { construction ->
        manager.present()
        idle()
        construction.constructed().flatMap { launcher ->
          mockingDetails(launcher).invocations.filter { it.method.name == "present" }.map { it.arguments[0] }
        }
      }

    assertThat(presentedKeys).containsExactly("pk_test_call")
    assertThat(errors).isEmpty()
  }

  @Test
  fun presentWithoutACallOrInstalledKeyReportsNotInitialized() {
    StripeClientHolder.publishableKey = null
    val manager = newManager(callPublishableKey = null)

    val constructed =
      mockConstruction(AddressLauncher::class.java).use { construction ->
        manager.present()
        idle()
        construction.constructed().size
      }

    assertThat(constructed).isEqualTo(0)
    assertThat(errors.single()?.getMap("error")?.getString("message")).startsWith("No publishable key set.")
  }

  private fun newManager(callPublishableKey: String? = null) =
    AddressLauncherManager(
      context,
      PaymentSheet.Appearance(),
      null,
      emptySet(),
      null,
      null,
      emptySet(),
      null,
      callPublishableKey,
    ) { error, _ -> errors.add(error) }

  private fun idle() = shadowOf(Looper.getMainLooper()).idle()
}
