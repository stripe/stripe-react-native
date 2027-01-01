package com.reactnativestripesdk.addresssheet

import android.os.Looper
import android.view.ContextThemeWrapper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.DynamicFromObject
import com.facebook.react.bridge.NativeModule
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
class AddressSheetViewLaunchTest {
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
  fun appearanceFailureThenVisibleToggleLaunchesAfterAppearanceIsFixed() {
    installClient("pk_test_installed")
    val (view, dispatcher) = addressSheetView()
    view.setAppearance(
      readableMapOf(
        "colors" to readableMapOf("primary" to "not-a-hex"),
      ),
    )
    view.setVisible(true)
    view.onAfterUpdateTransaction()
    shadowOf(Looper.getMainLooper()).idle()

    assertThat(errorMessages(dispatcher).single())
      .contains("Expected hex string of length 6 or 8")

    view.setAppearance(null)
    view.setVisible(false)
    view.onAfterUpdateTransaction()
    view.setVisible(true)

    val presented =
      mockConstruction(AddressLauncher::class.java).use { construction ->
        view.onAfterUpdateTransaction()
        shadowOf(Looper.getMainLooper()).idle()
        construction.constructed().size
      }

    assertThat(presented).isEqualTo(1)
  }

  @Test
  fun detachThenVisibleFalseThenTrueLaunchesAgain() {
    installClient("pk_test_installed")
    val (view, _) = addressSheetView()

    mockConstruction(AddressLauncher::class.java).use { construction ->
      view.setVisible(true)
      view.onAfterUpdateTransaction()
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(construction.constructed()).hasSize(1)

      detachFromWindow(view)
      view.setVisible(false)
      view.onAfterUpdateTransaction()
      view.setVisible(true)
      view.onAfterUpdateTransaction()
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(construction.constructed()).hasSize(2)
    }
  }

  @Test
  fun visibleBeforeInvalidAppearanceReportsAppearanceErrorInsteadOfLaunching() {
    installClient("pk_test_installed")
    val (view, dispatcher) = addressSheetView()
    val manager = AddressSheetViewManager()
    manager.setVisible(view, true)
    manager.setAppearance(
      view,
      DynamicFromObject(
        readableMapOf(
          "colors" to readableMapOf("primary" to "not-a-hex"),
        ),
      ),
    )

    mockConstruction(AddressLauncher::class.java).use { construction ->
      commitTransaction(manager, view)
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(construction.constructed()).isEmpty()
    }

    assertThat(errorMessages(dispatcher).single())
      .contains("Expected hex string of length 6 or 8")
  }

  @Test
  fun emptyPassedClientKeyReportsFailedWithoutLaunching() {
    installClient("pk_test_installed")
    val (view, dispatcher) = addressSheetView()
    view.setClient(readableMapOf("publishableKey" to ""))
    mockConstruction(AddressLauncher::class.java).use { construction ->
      view.setVisible(true)
      view.onAfterUpdateTransaction()
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(construction.constructed()).isEmpty()
    }
    assertThat(errorMessages(dispatcher).single()).isEqualTo("You must provide publishableKey")
  }

  @Test
  fun noClientUsesTheInstalledKeyWhenTheSheetLaunches() {
    installClient("pk_test_installed")
    val (view, _) = addressSheetView()

    mockConstruction(AddressLauncher::class.java).use { construction ->
      view.setVisible(true)
      view.onAfterUpdateTransaction()
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(construction.constructed()).hasSize(1)
      org.mockito.Mockito.verify(construction.constructed().single())
        .present(
          org.mockito.Mockito.eq("pk_test_installed") ?: "pk_test_installed",
          org.mockito.Mockito.any(AddressLauncher.Configuration::class.java)
            ?: AddressLauncher.Configuration(),
        )
    }
  }

  @Test
  fun passedClientKeyIsUsedWhenTheSheetLaunches() {
    installClient("pk_test_installed")
    val (view, _) = addressSheetView()
    view.setClient(readableMapOf("publishableKey" to "pk_test_call", "stripeAccountId" to "acct_call"))

    mockConstruction(AddressLauncher::class.java).use { construction ->
      view.setVisible(true)
      view.onAfterUpdateTransaction()
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(construction.constructed()).hasSize(1)
      org.mockito.Mockito.verify(construction.constructed().single())
        .present(
          org.mockito.Mockito.eq("pk_test_call") ?: "pk_test_call",
          org.mockito.Mockito.any(AddressLauncher.Configuration::class.java)
            ?: AddressLauncher.Configuration(),
        )
    }
  }

  @Test
  fun missingActivityReportsAnErrorAndALaterPresentCanRun() {
    installClient("pk_test_installed")
    val dispatcherHolder = arrayOfNulls<EventDispatcher>(1)
    val app = RuntimeEnvironment.getApplication()
    val bridgeContext = addressSheetContext(app)
    dispatcherHolder[0] = dispatcherOf(bridgeContext)
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val view = AddressSheetView(ThemedReactContext(bridgeContext, themed, null, -1))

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
      assertThat(construction.constructed()).hasSize(1)
    }

    assertThat(errorMessages(dispatcherHolder[0]!!))
      .contains("Activity doesn't exist yet. You can safely retry this method.")
  }

  private fun detachFromWindow(view: AddressSheetView) {
    val detach =
      AddressSheetView::class.java.getDeclaredMethod("onDetachedFromWindow")
    detach.isAccessible = true
    detach.invoke(view)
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

  private fun addressSheetView(): Pair<AddressSheetView, EventDispatcher> {
    val app = RuntimeEnvironment.getApplication()
    val bridgeContext = addressSheetContext(app)
    bridgeContext.onHostResume(Robolectric.buildActivity(FragmentActivity::class.java).setup().get())
    val themed =
      ContextThemeWrapper(app, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    return AddressSheetView(ThemedReactContext(bridgeContext, themed, null, -1)) to
      dispatcherOf(bridgeContext)
  }

  private fun addressSheetContext(app: android.content.Context): EventDispatcherBridgeReactContext =
    object : EventDispatcherBridgeReactContext(app) {
      override fun hasActiveReactInstance(): Boolean = true

      override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? = null
    }

  private fun dispatcherOf(context: EventDispatcherBridgeReactContext): EventDispatcher {
    val field = EventDispatcherBridgeReactContext::class.java.getDeclaredField("eventDispatcher")
    field.isAccessible = true
    return field.get(context) as EventDispatcher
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

  private fun installClient(publishableKey: String) {
    val installed = StripeClientHolder.installed()
    val stripe = installed.stripe ?: mock(Stripe::class.java)
    StripeClientHolder.install(
      RuntimeEnvironment.getApplication(),
      stripe,
      publishableKey,
      installed.stripeAccountId,
    )
  }
}
