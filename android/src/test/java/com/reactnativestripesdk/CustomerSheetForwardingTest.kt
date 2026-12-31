package com.reactnativestripesdk

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.stripe.android.customersheet.CustomerAdapter
import com.stripe.android.model.PaymentMethod
import kotlinx.coroutines.CompletableDeferred
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class CustomerSheetForwardingTest {
  @Test
  fun rootCustomerSheetMethodWithoutPaymentsResolvesMissingInit() {
    val module = StripeSdkModule(BridgeReactContext(RuntimeEnvironment.getApplication()))
    val promise = FakePromise()

    module.presentCustomerSheet(JavaOnlyMap(), promise)

    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
    val result = resolved?.value as ReadableMap
    assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(result.getMap("error")?.getString("message"))
      .isEqualTo(
        "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
      )
    module.invalidate()
  }

  @Test
  fun rootCustomerAdapterCallbacksForwardToPaymentsModule() {
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val context = forwardingContext({ module }, { paymentsModule })
    module = StripeSdkModule(context)
    paymentsModule = StripePaymentsModule(context)
    val manager = mock(CustomerSheetManager::class.java)
    ReflectionHelpers.setField(paymentsModule, "customerSheetManager", manager)
    try {
      assertPublicCallbacksCompleteMatchingDeferreds(module, manager)
      assertInternalCallbacksCompleteMatchingDeferreds(module, manager, context)
    } finally {
      module.invalidate()
      paymentsModule.invalidate()
    }
  }

  private fun forwardingContext(
    module: () -> StripeSdkModule,
    paymentsModule: () -> StripePaymentsModule,
  ): BridgeReactContext =
    object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
      override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
        when {
          nativeModuleInterface.isInstance(module()) -> nativeModuleInterface.cast(module())
          nativeModuleInterface.isInstance(paymentsModule()) ->
            nativeModuleInterface.cast(paymentsModule())
          else -> null
        }
    }

  private fun assertPublicCallbacksCompleteMatchingDeferreds(
    module: StripeSdkModule,
    manager: CustomerSheetManager,
  ) {
    val adapter = mock(ReactNativeCustomerAdapter::class.java)
    val fetchDeferred = CompletableDeferred<List<PaymentMethod>>()
    val attachDeferred = CompletableDeferred<PaymentMethod>()
    val detachDeferred = CompletableDeferred<PaymentMethod>()
    `when`(adapter.fetchPaymentMethodsCallback).thenReturn(fetchDeferred)
    `when`(adapter.attachPaymentMethodCallback).thenReturn(attachDeferred)
    `when`(adapter.detachPaymentMethodCallback).thenReturn(detachDeferred)
    `when`(manager.customerAdapter).thenReturn(adapter)

    assertRootCallbackSettles { promise ->
      module.customerAdapterFetchPaymentMethodsCallback(JavaOnlyArray(), promise)
    }
    assertThat(fetchDeferred.isCompleted).isTrue()

    assertRootCallbackSettles { promise ->
      module.customerAdapterAttachPaymentMethodCallback(paymentMethodMap(), promise)
    }
    assertThat(attachDeferred.isCompleted).isTrue()
    assertThat(attachDeferred.getCompletionExceptionOrNull()).isNull()

    assertRootCallbackSettles { promise ->
      module.customerAdapterDetachPaymentMethodCallback(paymentMethodMap(), promise)
    }
    assertThat(detachDeferred.isCompleted).isTrue()
    assertThat(detachDeferred.getCompletionExceptionOrNull()).isNull()
  }

  private fun assertInternalCallbacksCompleteMatchingDeferreds(
    module: StripeSdkModule,
    manager: CustomerSheetManager,
    context: BridgeReactContext,
  ) {
    val adapter =
      ReactNativeCustomerAdapter(
        context,
        mock(CustomerAdapter::class.java),
        false,
        false,
        false,
        false,
        false,
        false,
      )
    val setSelectedDeferred = CompletableDeferred<Unit>()
    val fetchSelectedDeferred = CompletableDeferred<String?>()
    val setupIntentDeferred = CompletableDeferred<String>()
    ReflectionHelpers.setField(adapter, "setSelectedPaymentOptionCallback", setSelectedDeferred)
    ReflectionHelpers.setField(adapter, "fetchSelectedPaymentOptionCallback", fetchSelectedDeferred)
    ReflectionHelpers.setField(
      adapter,
      "setupIntentClientSecretForCustomerAttachCallback",
      setupIntentDeferred,
    )
    `when`(manager.customerAdapter).thenReturn(adapter)

    assertRootCallbackSettles { promise ->
      module.customerAdapterSetSelectedPaymentOptionCallback(promise)
    }
    assertThat(setSelectedDeferred.isCompleted).isTrue()

    assertRootCallbackSettles { promise ->
      module.customerAdapterFetchSelectedPaymentOptionCallback("pm_123", promise)
    }
    assertThat(fetchSelectedDeferred.isCompleted).isTrue()
    assertThat(fetchSelectedDeferred.getCompletionExceptionOrNull()).isNull()

    assertRootCallbackSettles { promise ->
      module.customerAdapterSetupIntentClientSecretForCustomerAttachCallback("seti_secret", promise)
    }
    assertThat(setupIntentDeferred.isCompleted).isTrue()
    assertThat(setupIntentDeferred.getCompletionExceptionOrNull()).isNull()
  }

  private fun assertRootCallbackSettles(call: (FakePromise) -> Unit) {
    val promise = FakePromise()
    call(promise)
    val resolved = promise.resolveCalls.asChannel().tryReceive().getOrNull()
    val result = resolved?.value as ReadableMap
    assertThat(result.hasKey("error")).isFalse()
  }

  private fun paymentMethodMap(): JavaOnlyMap =
    JavaOnlyMap.of(
      "id",
      "pm_123",
      "object",
      "payment_method",
      "type",
      "card",
      "card",
      JavaOnlyMap.of("brand", "visa", "last4", "4242"),
    )
}
