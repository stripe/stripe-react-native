package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.utils.StripeUIManager
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.customersheet.CustomerAdapter
import com.stripe.android.model.PaymentMethod
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentMatchers.any
import org.mockito.Mockito.doAnswer
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoMoreInteractions
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.shadows.ShadowLooper
import org.robolectric.util.ReflectionHelpers
import kotlin.time.Duration.Companion.seconds

@OptIn(ExperimentalCoroutinesApi::class, ReactNativeSdkInternal::class)
@RunWith(RobolectricTestRunner::class)
class ReactNativeCustomerAdapterTest {
  private val fixtures = mutableListOf<Fixture>()

  @Test
  fun `overlapping requests complete in either order through the bridge`() = adapterTest {
    for (order in listOf(listOf(0, 1), listOf(1, 0))) {
      val fixture = fixture()
      val requests = List(2) { async { fixture.adapter.retrievePaymentMethods() } }
      runCurrent()
      assertEquals(2, fixture.ids.size)
      assertNotEquals(fixture.ids[0], fixture.ids[1])
      assertEquals(
        listOf(
          "onCustomerAdapterFetchPaymentMethodsCallback",
          "onCustomerAdapterFetchPaymentMethodsCallback",
        ),
        fixture.events,
      )
      for (index in order) {
        assertEquals(null, fixture.answer(success(fixture.ids[index], "pm_$index")).getMap("error"))
        runCurrent()
        assertTrue(requests[index].isCompleted)
        val result = requests[index].await() as CustomerAdapter.Result.Success<*>
        assertEquals("pm_$index", (result.value as List<PaymentMethod>).single().id)
      }
    }
  }

  @Test
  fun `duplicate unknown and missing IDs settle the bridge without consuming another request`() = adapterTest {
    val fixture = fixture()
    val first = async { fixture.adapter.retrievePaymentMethods() }
    val second = async { fixture.adapter.retrievePaymentMethods() }
    runCurrent()
    fixture.answer(success(fixture.ids[1], "pm_B"))
    runCurrent()
    val secondMethods =
      (second.await() as CustomerAdapter.Result.Success<*>).value as List<PaymentMethod>
    assertEquals("pm_B", secondMethods.single().id)
    for (response in listOf(success(fixture.ids[1], "duplicate"), success("unknown", "unknown"), JavaOnlyMap())) {
      assertEquals("Failed", fixture.answer(response).getMap("error")?.getString("code"))
      runCurrent()
      assertFalse(first.isCompleted)
    }
    fixture.answer(success(fixture.ids[0], "pm_A"))
    runCurrent()
    val firstMethods =
      (first.await() as CustomerAdapter.Result.Success<*>).value as List<PaymentMethod>
    assertEquals("pm_A", firstMethods.single().id)
  }

  @Test
  fun `an app error and an unreadable payment method fail only that request`() = adapterTest {
    val fixture = fixture()
    val first = async { fixture.adapter.retrievePaymentMethods() }
    val second = async { fixture.adapter.attachPaymentMethod("pm_attach") }
    runCurrent()
    fixture.answer(
      JavaOnlyMap.of("requestId", fixture.ids[0], "error", "Adapter failed"),
    )
    runCurrent()
    val failed = first.await() as CustomerAdapter.Result.Failure<*>
    assertEquals("Adapter failed", failed.displayMessage)

    fixture.answer(
      JavaOnlyMap.of(
        "requestId",
        fixture.ids[1],
        "paymentMethod",
        JavaOnlyMap(),
      ),
    )
    runCurrent()
    val unreadable = second.await() as CustomerAdapter.Result.Failure<*>
    assertEquals(ReactNativeCustomerAdapter.UNREADABLE_PAYMENT_METHOD, unreadable.displayMessage)

    val fetch = async { fixture.adapter.retrievePaymentMethods() }
    runCurrent()
    fixture.answer(
      JavaOnlyMap.of(
        "requestId",
        fixture.ids.last(),
        "paymentMethods",
        JavaOnlyArray.of(paymentMethodMap("pm_good"), JavaOnlyMap()),
      ),
    )
    runCurrent()
    val unreadFetch = fetch.await() as CustomerAdapter.Result.Failure<*>
    assertEquals(ReactNativeCustomerAdapter.UNREADABLE_PAYMENT_METHOD, unreadFetch.displayMessage)
  }

  @Test
  fun `a retired adapter fails a later question at once`() = adapterTest {
    val fixture = fixture()
    fixture.manager.destroy()
    ShadowLooper.runUiThreadTasks()
    val result = fixture.adapter.retrievePaymentMethods()
    assertTrue(result is CustomerAdapter.Result.Failure)
  }

  @Test
  fun `null is a valid selected payment option`() = adapterTest {
    val fixture = fixture()
    val request = async { fixture.adapter.retrieveSelectedPaymentOption() }
    runCurrent()
    fixture.answer(JavaOnlyMap.of("requestId", fixture.ids.single(), "paymentOption", null))
    runCurrent()
    val result = request.await() as CustomerAdapter.Result.Success<*>
    assertEquals(null, result.value)
  }

  @Test
  fun `manager destruction and module invalidation fail open requests`() = adapterTest {
    for (invalidateModule in listOf(false, true)) {
      val old = fixture()
      val request = async { old.adapter.retrievePaymentMethods() }
      runCurrent()
      if (invalidateModule) old.module.invalidate() else old.manager.destroy()
      ShadowLooper.runUiThreadTasks()
      runCurrent()
      assertTrue(request.isCompleted)
      assertTrue(request.await() is CustomerAdapter.Result.Failure)

      val replacement = fixture()
      val next = async { replacement.adapter.retrievePaymentMethods() }
      runCurrent()
      old.ids.forEach {
        assertEquals("Failed", replacement.answer(success(it, "stale")).getMap("error")?.getString("code"))
      }
      assertFalse(next.isCompleted)
      replacement.answer(success(replacement.ids.single(), "pm_new"))
      runCurrent()
      val newMethods =
        (next.await() as CustomerAdapter.Result.Success<*>).value as List<PaymentMethod>
      assertEquals("pm_new", newMethods.single().id)
    }
  }

  private fun adapterTest(block: suspend TestScope.() -> Unit) = runTest(timeout = 10.seconds) {
    try {
      block()
    } finally {
      fixtures.forEach { it.manager.destroy() }
      ShadowLooper.runUiThreadTasks()
      runCurrent()
      fixtures.forEach { it.context.destroy() }
    }
  }

  private fun fixture() = Fixture().also { fixtures.add(it) }

  private class Fixture {
    val context: BridgeReactContext = object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
      override fun hasActiveReactInstance(): Boolean = true
      override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
        if (nativeModuleInterface.isInstance(module)) nativeModuleInterface.cast(module) else null

      override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
        requireNotNull(jsInterface.cast(emitter))
    }
    val module: StripePaymentsModule = StripePaymentsModule(context)
    val ids = mutableListOf<String>()
    val events = mutableListOf<String>()
    private val emitter = object : DeviceEventManagerModule.RCTDeviceEventEmitter {
      override fun emit(eventName: String, data: Any?) {
        events.add(eventName)
        val id = (data as ReadableMap).getString("requestId")!!
        ids.add(id)
      }
    }
    val manager: CustomerSheetManager
    val adapter: ReactNativeCustomerAdapter

    init {
      manager = CustomerSheetManager(context, JavaOnlyMap(), JavaOnlyMap(), mock(Promise::class.java))
      adapter =
        ReactNativeCustomerAdapter(
          context,
          mock(CustomerAdapter::class.java),
          true,
          true,
          true,
          true,
          true,
          true,
          manager.customerSheetRequests,
        )
      manager.customerAdapter = adapter
      ReflectionHelpers.setField(module, "customerSheetManager", manager)
      ReflectionHelpers.getField<MutableList<StripeUIManager>>(module, "stripeUIManagers").add(manager)
    }

    fun answer(payload: ReadableMap): ReadableMap {
      val promise = mock(Promise::class.java)
      var result: ReadableMap? = null
      doAnswer { result = it.getArgument(0); null }.`when`(promise).resolve(any())
      module.customerSheetRequestCallback(payload, promise)
      verify(promise).resolve(any())
      verifyNoMoreInteractions(promise)
      return checkNotNull(result)
    }
  }

  companion object {
    private fun success(requestId: String, paymentMethodId: String) =
      JavaOnlyMap.of(
        "requestId",
        requestId,
        "paymentMethods",
        JavaOnlyArray.of(paymentMethodMap(paymentMethodId)),
      )

    private fun paymentMethodMap(id: String) =
      JavaOnlyMap.of(
        "id",
        id,
        "object",
        "payment_method",
        "type",
        "card",
        "card",
        JavaOnlyMap.of("brand", "visa", "last4", "4242"),
      )
  }
}
