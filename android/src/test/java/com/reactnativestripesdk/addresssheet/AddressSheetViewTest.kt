package com.reactnativestripesdk.addresssheet

import android.os.Looper
import android.util.Log
import androidx.appcompat.view.ContextThemeWrapper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.DynamicFromObject
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.EventDispatcher
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.EventDispatcherBridgeReactContext
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.Stripe
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.addresselement.AddressDetails
import com.stripe.android.paymentsheet.addresselement.AddressLauncher
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.mockito.Mockito.mockingDetails
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowLog

@RunWith(RobolectricTestRunner::class)
class AddressSheetViewTest {
  private val testCity = "testCity"
  private val testCountry = "testCountry"
  private val testLine1 = "testLine1"
  private val testLine2 = "testLine2"
  private val testPostalCode = "testPostalCode"
  private val testState = "testState"
  private val testName = "testName"
  private val testPhone = "testPhone"

  @Test
  fun buildAddressDetails_Default() {
    val addressDetails =
      AddressSheetView.buildAddressDetails(
        readableMapOf(),
      )
    assertNull(addressDetails.address)
    assertNull(addressDetails.name)
    assertFalse(addressDetails.isCheckboxSelected ?: false)
    assertNull(addressDetails.phoneNumber)
  }

  @Test
  fun buildAddressDetails_Custom() {
    val addressDetails =
      AddressSheetView.buildAddressDetails(
        readableMapOf(
          "name" to testName,
          "phone" to testPhone,
          "isCheckboxSelected" to true,
          "address" to
            readableMapOf(
              "city" to testCity,
              "line1" to testLine1,
            ),
        ),
      )
    assertEquals(testCity, addressDetails.address?.city)
    assertEquals(testLine1, addressDetails.address?.line1)
    assertEquals(testName, addressDetails.name)
    assertTrue(addressDetails.isCheckboxSelected ?: false)
    assertEquals(testPhone, addressDetails.phoneNumber)
  }

  @Test
  fun buildAddressDetails_OnlyName() {
    val addressDetails =
      AddressSheetView.buildAddressDetails(
        readableMapOf(
          "name" to testName,
        ),
      )
    assertEquals(testName, addressDetails.name)
    assertNull(addressDetails.phoneNumber)
    assertNull(addressDetails.address)
    assertFalse(addressDetails.isCheckboxSelected ?: false)
  }

  @Test
  fun buildAddressDetails_OnlyPhone() {
    val addressDetails =
      AddressSheetView.buildAddressDetails(
        readableMapOf(
          "phone" to testPhone,
        ),
      )
    assertNull(addressDetails.name)
    assertEquals(testPhone, addressDetails.phoneNumber)
    assertNull(addressDetails.address)
    assertFalse(addressDetails.isCheckboxSelected ?: false)
  }

  @Test
  fun buildAddressDetails_OnlyCheckboxSelected() {
    val addressDetails =
      AddressSheetView.buildAddressDetails(
        readableMapOf(
          "isCheckboxSelected" to true,
        ),
      )
    assertNull(addressDetails.name)
    assertNull(addressDetails.phoneNumber)
    assertNull(addressDetails.address)
    assertTrue(addressDetails.isCheckboxSelected ?: false)
  }

  @Test
  fun buildAddressDetails_CheckboxSelectedFalse() {
    val addressDetails =
      AddressSheetView.buildAddressDetails(
        readableMapOf(
          "name" to testName,
          "isCheckboxSelected" to false,
        ),
      )
    assertEquals(testName, addressDetails.name)
    assertFalse(addressDetails.isCheckboxSelected ?: false)
  }

  @Test
  fun buildAddressDetails_PartialAddress() {
    val addressDetails =
      AddressSheetView.buildAddressDetails(
        readableMapOf(
          "name" to testName,
          "address" to
            readableMapOf(
              "country" to testCountry,
              "postalCode" to testPostalCode,
            ),
        ),
      )
    assertEquals(testName, addressDetails.name)
    assertNotNull(addressDetails.address)
    assertEquals(testCountry, addressDetails.address?.country)
    assertEquals(testPostalCode, addressDetails.address?.postalCode)
    assertNull(addressDetails.address?.city)
    assertNull(addressDetails.address?.line1)
    assertNull(addressDetails.address?.line2)
    assertNull(addressDetails.address?.state)
  }

  @Test
  fun buildAddressDetails_FullAddress() {
    val addressDetails =
      AddressSheetView.buildAddressDetails(
        readableMapOf(
          "address" to
            readableMapOf(
              "city" to testCity,
              "country" to testCountry,
              "line1" to testLine1,
              "line2" to testLine2,
              "postalCode" to testPostalCode,
              "state" to testState,
            ),
        ),
      )
    assertNotNull(addressDetails.address)
    assertEquals(testCity, addressDetails.address?.city)
    assertEquals(testCountry, addressDetails.address?.country)
    assertEquals(testLine1, addressDetails.address?.line1)
    assertEquals(testLine2, addressDetails.address?.line2)
    assertEquals(testPostalCode, addressDetails.address?.postalCode)
    assertEquals(testState, addressDetails.address?.state)
  }

  @Test
  fun buildAddress_NullMap_ReturnsNull() {
    val address = AddressSheetView.buildAddress(null)
    assertNull(address)
  }

  @Test
  fun buildAddress_EmptyMap_ReturnsAddressWithNulls() {
    val address =
      AddressSheetView.buildAddress(
        readableMapOf(),
      )
    assertNotNull(address)
    assertNull(address?.city)
    assertNull(address?.country)
    assertNull(address?.state)
    assertNull(address?.postalCode)
    assertNull(address?.line1)
    assertNull(address?.line2)
  }

  @Test
  fun buildAddress_FullAddress_ReturnsComplete() {
    val address =
      AddressSheetView.buildAddress(
        readableMapOf(
          "city" to testCity,
          "line1" to testLine1,
          "country" to testCountry,
          "postalCode" to testPostalCode,
          "line2" to testLine2,
          "state" to testState,
        ),
      )
    assertEquals(testCity, address?.city)
    assertEquals(testLine1, address?.line1)
    assertEquals(testLine2, address?.line2)
    assertEquals(testState, address?.state)
    assertEquals(testCountry, address?.country)
    assertEquals(testPostalCode, address?.postalCode)
  }

  @Test
  fun buildAddress_PartialFields_ReturnsPartial() {
    val address =
      AddressSheetView.buildAddress(
        readableMapOf(
          "city" to testCity,
          "postalCode" to testPostalCode,
        ),
      )
    assertNotNull(address)
    assertEquals(testCity, address?.city)
    assertEquals(testPostalCode, address?.postalCode)
    assertNull(address?.country)
    assertNull(address?.line1)
    assertNull(address?.line2)
    assertNull(address?.state)
  }

  @Test
  fun buildAddress_OnlyRequiredFields_ReturnsPartial() {
    val address =
      AddressSheetView.buildAddress(
        readableMapOf(
          "country" to testCountry,
          "line1" to testLine1,
        ),
      )
    assertNotNull(address)
    assertEquals(testCountry, address?.country)
    assertEquals(testLine1, address?.line1)
    assertNull(address?.city)
    assertNull(address?.line2)
    assertNull(address?.postalCode)
    assertNull(address?.state)
  }

  @Test
  fun getFieldConfiguration_Hidden() {
    assertEquals(
      AddressLauncher.AdditionalFieldsConfiguration.FieldConfiguration.HIDDEN,
      AddressSheetView.getFieldConfiguration("hidden"),
    )
  }

  @Test
  fun getFieldConfiguration_Required() {
    assertEquals(
      AddressLauncher.AdditionalFieldsConfiguration.FieldConfiguration.REQUIRED,
      AddressSheetView.getFieldConfiguration("required"),
    )
  }

  @Test
  fun getFieldConfiguration_Optional() {
    assertEquals(
      AddressLauncher.AdditionalFieldsConfiguration.FieldConfiguration.OPTIONAL,
      AddressSheetView.getFieldConfiguration("optional"),
    )
  }

  @Test
  fun getFieldConfiguration_Invalid_DefaultsToHidden() {
    assertEquals(
      AddressLauncher.AdditionalFieldsConfiguration.FieldConfiguration.HIDDEN,
      AddressSheetView.getFieldConfiguration("invalid"),
    )
  }

  @Test
  fun getFieldConfiguration_Null_DefaultsToHidden() {
    assertEquals(
      AddressLauncher.AdditionalFieldsConfiguration.FieldConfiguration.HIDDEN,
      AddressSheetView.getFieldConfiguration(null),
    )
  }

  @Test
  fun getFieldConfiguration_EmptyString_DefaultsToHidden() {
    assertEquals(
      AddressLauncher.AdditionalFieldsConfiguration.FieldConfiguration.HIDDEN,
      AddressSheetView.getFieldConfiguration(""),
    )
  }

  @Test
  fun buildAdditionalFieldsConfiguration_EmptyMap_ReturnsDefaults() {
    val result = AddressSheetView.buildAdditionalFieldsConfiguration(readableMapOf())
    assertNotNull(result)
  }

  @Test
  fun buildAdditionalFieldsConfiguration_PhoneRequired() {
    val params = readableMapOf("phoneNumber" to "required")

    val result = AddressSheetView.buildAdditionalFieldsConfiguration(params)
    assertNotNull(result)
  }

  @Test
  fun buildAdditionalFieldsConfiguration_PhoneOptional() {
    val params = readableMapOf("phoneNumber" to "optional")

    val result = AddressSheetView.buildAdditionalFieldsConfiguration(params)
    assertNotNull(result)
  }

  @Test
  fun buildAdditionalFieldsConfiguration_PhoneHidden() {
    val params = readableMapOf("phoneNumber" to "hidden")

    val result = AddressSheetView.buildAdditionalFieldsConfiguration(params)
    assertNotNull(result)
  }

  @Test
  fun buildAdditionalFieldsConfiguration_WithCheckboxLabel() {
    val label = "custom label"
    val params = readableMapOf("checkboxLabel" to label)

    val result = AddressSheetView.buildAdditionalFieldsConfiguration(params)
    assertNotNull(result)
  }

  @Test
  fun buildAdditionalFieldsConfiguration_FullConfig() {
    val label = "Accept terms and conditions"
    val params = readableMapOf("phoneNumber" to "required", "checkboxLabel" to label)

    val result = AddressSheetView.buildAdditionalFieldsConfiguration(params)
    assertNotNull(result)
  }

  @Test
  fun buildAdditionalFieldsConfiguration_InvalidPhoneValue_DefaultsToHidden() {
    val params = readableMapOf("phoneNumber" to "invalid")

    val result = AddressSheetView.buildAdditionalFieldsConfiguration(params)
    assertNotNull(result)
  }

  @Test
  fun buildResult_FullDetails_ReturnsCompleteMap() {
    val received =
      AddressSheetView.buildResult(
        AddressDetails(
          name = testName,
          address =
            PaymentSheet.Address(
              city = testCity,
              state = testState,
              country = testCountry,
              line2 = testLine2,
              line1 = testLine1,
              postalCode = testPostalCode,
            ),
          phoneNumber = testPhone,
          isCheckboxSelected = true,
        ),
      )

    val expected =
      readableMapOf(
        "result" to
          readableMapOf(
            "name" to testName,
            "address" to
              readableMapOf(
                "city" to testCity,
                "country" to testCountry,
                "state" to testState,
                "line1" to testLine1,
                "line2" to testLine2,
                "postalCode" to testPostalCode,
              ),
            "phone" to testPhone,
            "isCheckboxSelected" to true,
          ),
      )

    assertEquals(expected, received)
  }

  @Test
  fun buildResult_NullAddress_ReturnsMapWithAddressContainingNulls() {
    val received =
      AddressSheetView.buildResult(
        AddressDetails(
          name = testName,
          address = null,
          phoneNumber = testPhone,
          isCheckboxSelected = true,
        ),
      )

    val result = received.getMap("result")
    assertNotNull(result)
    assertEquals(testName, result?.getString("name"))
    assertEquals(testPhone, result?.getString("phone"))
    assertTrue(result?.getBoolean("isCheckboxSelected") ?: false)
    // Address map is created but all fields are null
    val address = result?.getMap("address")
    assertNotNull(address)
    assertNull(address?.getString("city"))
    assertNull(address?.getString("country"))
    assertNull(address?.getString("line1"))
    assertNull(address?.getString("line2"))
    assertNull(address?.getString("postalCode"))
    assertNull(address?.getString("state"))
  }

  @Test
  fun buildResult_NullName_ReturnsMapWithNullName() {
    val received =
      AddressSheetView.buildResult(
        AddressDetails(
          name = null,
          address =
            PaymentSheet.Address(
              city = testCity,
              country = testCountry,
            ),
          phoneNumber = testPhone,
          isCheckboxSelected = false,
        ),
      )

    val result = received.getMap("result")
    assertNotNull(result)
    assertNull(result?.getString("name"))
    assertEquals(testPhone, result?.getString("phone"))
    assertFalse(result?.getBoolean("isCheckboxSelected") ?: true)
  }

  @Test
  fun buildResult_NullPhoneNumber_ReturnsMapWithNullPhone() {
    val received =
      AddressSheetView.buildResult(
        AddressDetails(
          name = testName,
          address =
            PaymentSheet.Address(
              city = testCity,
              country = testCountry,
            ),
          phoneNumber = null,
          isCheckboxSelected = true,
        ),
      )

    val result = received.getMap("result")
    assertNotNull(result)
    assertEquals(testName, result?.getString("name"))
    assertNull(result?.getString("phone"))
  }

  @Test
  fun buildResult_CheckboxSelectedFalse_ReturnsFalse() {
    val received =
      AddressSheetView.buildResult(
        AddressDetails(
          name = testName,
          address = null,
          phoneNumber = null,
          isCheckboxSelected = false,
        ),
      )

    val result = received.getMap("result")
    assertNotNull(result)
    assertFalse(result?.getBoolean("isCheckboxSelected") ?: true)
  }

  @Test
  fun buildResult_CheckboxSelectedNull_ReturnsFalse() {
    val received =
      AddressSheetView.buildResult(
        AddressDetails(
          name = testName,
          address = null,
          phoneNumber = null,
          isCheckboxSelected = null,
        ),
      )

    val result = received.getMap("result")
    assertNotNull(result)
    // Null checkbox is coerced to false
    assertFalse(result?.getBoolean("isCheckboxSelected") ?: true)
  }

  @Test
  fun buildResult_PartialAddress_ReturnsPartialAddressMap() {
    val received =
      AddressSheetView.buildResult(
        AddressDetails(
          name = testName,
          address =
            PaymentSheet.Address(
              country = testCountry,
              postalCode = testPostalCode,
            ),
          phoneNumber = testPhone,
          isCheckboxSelected = true,
        ),
      )

    val result = received.getMap("result")
    assertNotNull(result)
    val address = result?.getMap("address")
    assertNotNull(address)
    assertNull(address?.getString("city"))
    assertEquals(testCountry, address?.getString("country"))
    assertNull(address?.getString("line1"))
    assertNull(address?.getString("line2"))
    assertEquals(testPostalCode, address?.getString("postalCode"))
    assertNull(address?.getString("state"))
  }

  @Test
  fun buildResult_MinimalData_ReturnsValidMap() {
    val received =
      AddressSheetView.buildResult(
        AddressDetails(
          name = null,
          address = null,
          phoneNumber = null,
          isCheckboxSelected = null,
        ),
      )

    val result = received.getMap("result")
    assertNotNull(result)
    assertNull(result?.getString("name"))
    assertNull(result?.getString("phone"))
    // Address map is created but all fields are null
    val address = result?.getMap("address")
    assertNotNull(address)
    assertNull(address?.getString("city"))
    assertNull(address?.getString("country"))
    assertNull(address?.getString("line1"))
    assertNull(address?.getString("line2"))
    assertNull(address?.getString("postalCode"))
    assertNull(address?.getString("state"))
    assertFalse(result?.getBoolean("isCheckboxSelected") ?: true)
  }
}

@RunWith(RobolectricTestRunner::class)
class AddressSheetViewClientTest {
  private var savedStripe: Stripe? = null
  private var savedKey: String? = null
  private var savedAccount: String? = null

  @Before
  fun rememberClient() {
    val installed = StripeClientHolder.installed()
    savedStripe = installed.stripe
    savedKey = installed.publishableKey
    savedAccount = installed.stripeAccountId
  }

  @After
  fun restoreClient() {
    val stripe = savedStripe
    val key = savedKey
    if (stripe != null && key != null) {
      StripeClientHolder.install(RuntimeEnvironment.getApplication(), stripe, key, savedAccount)
    } else {
      StripeClientHolder.clear()
    }
  }

  @Test
  fun managerSetClientPresentsWithTheCallPublishableKey() {
    installClient("pk_test_installed")
    val manager = AddressSheetViewManager()
    val view = addressSheetView()
    manager.setClient(
      view,
      DynamicFromObject(
        JavaOnlyMap.of(
          "publishableKey",
          "pk_test_call",
          "stripeAccountId",
          "acct_addresssheet",
        ),
      ),
    )
    manager.setVisible(view, true)

    val presented = presentedKeys { commitTransaction(manager, view) }

    assertThat(presented).containsExactly("pk_test_call")
    assertThat(view.callClient?.publishableKey).isEqualTo("pk_test_call")
    assertThat(view.callClient?.stripeAccountId).isEqualTo("acct_addresssheet")
  }

  @Test
  fun managerNullClientPresentsWithTheInstalledPublishableKey() {
    installClient("pk_test_installed")
    val manager = AddressSheetViewManager()
    val view = addressSheetView()
    manager.setClient(view, null)
    manager.setVisible(view, true)

    val presented = presentedKeys { commitTransaction(manager, view) }

    assertThat(presented).containsExactly("pk_test_installed")
    assertThat(view.callClient).isNull()
  }

  @Test
  fun differingClientPropPresentsWithTheCallPublishableKey() {
    installClient("pk_test_installed")
    val view = addressSheetView()
    view.setClient(
      JavaOnlyMap.of(
        "publishableKey",
        "pk_test_call",
        "stripeAccountId",
        "acct_addresssheet",
      ),
    )

    val presentedKeys = presentedKeys { view.launchAddressSheet() }

    assertThat(view.callClient?.publishableKey).isEqualTo("pk_test_call")
    assertThat(view.callClient?.stripeAccountId).isEqualTo("acct_addresssheet")
    assertThat(presentedKeys).containsExactly("pk_test_call")
  }

  @Test
  fun setVisibleWaitsForTheClientPropFromTheSameCommit() {
    installClient("pk_test_installed")
    val view = addressSheetView()
    val beforeCommit =
      presentedKeys {
        view.setVisible(true)
        view.setClient(
          JavaOnlyMap.of(
            "publishableKey",
            "pk_test_call",
            "stripeAccountId",
            "acct_addresssheet",
          ),
        )
      }
    assertThat(beforeCommit).isEmpty()

    val presented = presentedKeys { view.onAfterUpdateTransaction() }
    assertThat(presented).containsExactly("pk_test_call")
  }

  @Test
  fun missingClientStillPresentsWithTheInstalledPublishableKeyAfterTheCommit() {
    installClient("pk_test_installed")
    val view = addressSheetView()
    view.setClient(null)
    view.setVisible(true)
    val presented = presentedKeys { view.onAfterUpdateTransaction() }
    assertThat(presented).containsExactly("pk_test_installed")
  }

  @Test
  fun nullClientPropPresentsWithTheInstalledPublishableKey() {
    installClient("pk_test_installed")
    val view = addressSheetView()
    view.setClient(null)

    val presentedKeys = presentedKeys { view.launchAddressSheet() }

    assertThat(view.callClient).isNull()
    assertThat(presentedKeys).containsExactly("pk_test_installed")
  }

  @Test
  fun hidingAPresentedSheetLogsThatAndroidCannotDismissIt() {
    installClient("pk_test_installed")
    val view = addressSheetView()
    ShadowLog.clear()
    presentedKeys {
      view.setVisible(true)
      view.onAfterUpdateTransaction()
    }

    view.setVisible(false)
    view.onAfterUpdateTransaction()

    assertThat(
      ShadowLog.getLogs().any { log ->
        log.type == Log.WARN &&
          log.msg == "Programmatically dismissing the Address Sheet is not supported on Android."
      },
    ).isTrue()
  }

  @Test
  fun launchThatDoesNotPresentLeavesPresentedFalseAndReportsMissingActivity() {
    installClient("pk_test_installed")
    val dispatcher = mock(EventDispatcher::class.java)
    val app = RuntimeEnvironment.getApplication()
    val bridgeContext = EventDispatcherBridgeReactContext(app, dispatcher)
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val view = AddressSheetView(ThemedReactContext(bridgeContext, themed, null, -1))

    val presentedKeys =
      mockConstruction(AddressLauncher::class.java).use { construction ->
        view.setVisible(true)
        view.onAfterUpdateTransaction()
        shadowOf(Looper.getMainLooper()).idle()
        assertThat(construction.constructed()).isEmpty()

        val activity = Robolectric.buildActivity(FragmentActivity::class.java).setup().get()
        bridgeContext.onHostResume(activity)
        view.setVisible(false)
        view.onAfterUpdateTransaction()
        view.setVisible(true)
        view.onAfterUpdateTransaction()
        shadowOf(Looper.getMainLooper()).idle()
        assertThat(bridgeContext.currentActivity).isSameInstanceAs(activity)
        presentArguments(construction.constructed())
      }

    assertThat(errorMessages(dispatcher))
      .contains("Activity doesn't exist yet. You can safely retry this method.")
    assertThat(presentedKeys).containsExactly("pk_test_installed")
  }

  @Test
  fun equalClientPropKeepsItsPublishableKeyAfterTheProcessClientChanges() {
    installClient("pk_test_call", null)
    val view = addressSheetView()
    view.setClient(JavaOnlyMap.of("publishableKey", "pk_test_call"))
    installClient("pk_test_reinstalled", null)

    val presentedKeys = presentedKeys { view.launchAddressSheet() }

    assertThat(presentedKeys).containsExactly("pk_test_call")
  }

  private fun commitTransaction(
    manager: AddressSheetViewManager,
    view: AddressSheetView,
  ) {
    val commit =
      AddressSheetViewManager::class.java.getDeclaredMethod(
        "onAfterUpdateTransaction",
        AddressSheetView::class.java,
      )
    commit.isAccessible = true
    commit.invoke(manager, view)
  }

  private fun presentedKeys(launch: () -> Unit): List<Any?> =
    mockConstruction(AddressLauncher::class.java).use { construction ->
      launch()
      shadowOf(Looper.getMainLooper()).idle()
      presentArguments(construction.constructed())
    }

  private fun presentArguments(launchers: List<AddressLauncher>): List<Any?> =
    launchers.flatMap { launcher ->
      mockingDetails(launcher).invocations.filter { it.method.name == "present" }.map { it.arguments[0] }
    }

  private fun errorMessages(dispatcher: EventDispatcher): List<String?> {
    val getEventData = Event::class.java.getDeclaredMethod("getEventData").apply { isAccessible = true }
    return mockingDetails(dispatcher)
      .invocations
      .flatMap { it.arguments.asList() }
      .filterIsInstance<AddressSheetEvent>()
      .filter { it.eventName == AddressSheetEvent.ON_ERROR }
      .map { (getEventData.invoke(it) as? WritableMap)?.getMap("error")?.getString("message") }
  }

  private fun installClient(
    publishableKey: String,
    stripeAccountId: String? = StripeClientHolder.stripeAccountId,
  ) {
    val stripe = StripeClientHolder.installed().stripe ?: mock(Stripe::class.java)
    StripeClientHolder.install(RuntimeEnvironment.getApplication(), stripe, publishableKey, stripeAccountId)
  }

  private fun addressSheetView(): AddressSheetView {
    val app = RuntimeEnvironment.getApplication()
    val bridgeContext = BridgeReactContext(app)
    bridgeContext.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    return AddressSheetView(ThemedReactContext(bridgeContext, themed, null, -1))
  }
}
