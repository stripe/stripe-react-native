package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.customersheet.CustomerSheetManager
import com.reactnativestripesdk.utils.readableArrayOf
import com.reactnativestripesdk.utils.readableMapOf
import com.stripe.android.Stripe
import com.stripe.android.googlepaylauncher.GooglePayLauncher
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.PaymentMethodCreateParams
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class StripeSdkModulePromiseTest {
  @Test
  fun customPaymentMethodResultCallback_resolvesFailedWhenNothingIsWaiting() = runTest {
    runWithModule { module ->
      val promise = FakePromise()
      module.customPaymentMethodResultCallback(
        JavaOnlyMap.of("status", "completed"),
        promise,
      )
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message"))
        .isEqualTo("Internal error: no custom payment method callback")
      promise.ensureAllEventsConsumed()
    }
  }

  @Test
  fun customPaymentMethodResultCallback_completesTheWaitingDeferred() = runTest {
    runWithModule { module ->
      val first = module.prepareCustomPaymentMethodResult()
      val second = module.prepareCustomPaymentMethodResult()
      assertThat(second).isSameInstanceAs(first)

      val promise = FakePromise()
      module.customPaymentMethodResultCallback(null, promise)
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
      assertThat(first.isCompleted).isTrue()
      assertThat((first.getCompleted() as ReadableMap).toHashMap()).isEmpty()

      val after = FakePromise()
      module.customPaymentMethodResultCallback(
        JavaOnlyMap.of("status", "completed"),
        after,
      )
      val error = after.resolveCalls.awaitItem().value as ReadableMap
      assertThat(error.getMap("error")?.getString("code")).isEqualTo("Failed")
      after.ensureAllEventsConsumed()
    }
  }

  @Test
  fun customPaymentMethodResultCallback_resolvesFailedWhenTheDeferredAlreadyCompleted() =
    runTest {
      runWithModule { module ->
        val pending = module.prepareCustomPaymentMethodResult()
        pending.complete(JavaOnlyMap.of("status", "completed"))
        val promise = FakePromise()
        module.customPaymentMethodResultCallback(
          JavaOnlyMap.of("status", "canceled"),
          promise,
        )
        val result = promise.resolveCalls.awaitItem().value as ReadableMap
        assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
        assertThat(result.getMap("error")?.getString("message"))
          .isEqualTo("Internal error: no custom payment method callback")
        promise.ensureAllEventsConsumed()

        val replacement = module.prepareCustomPaymentMethodResult()
        assertThat(replacement).isNotSameInstanceAs(pending)
      }
    }

  @Test
  fun awaitCustomPaymentMethodConfirmHandlerResult_preparesBeforeEmitAndReturnsTheJsResult() =
    runTest {
      runWithModule { module ->
        val payload = JavaOnlyMap.of("id", "cpmt_1")
        val jsResult = JavaOnlyMap.of("status", "completed")
        val promise = FakePromise()
        val result =
          module.awaitCustomPaymentMethodConfirmHandlerResult(payload) { emitted ->
            assertThat(emitted.getString("id")).isEqualTo("cpmt_1")
            val pending =
              ReflectionHelpers.getField<CompletableDeferred<ReadableMap>?>(
                module,
                "customPaymentMethodResultCallback",
              )
            assertThat(pending).isNotNull()
            assertThat(pending!!.isCompleted).isFalse()
            module.customPaymentMethodResultCallback(jsResult, promise)
          }
        assertThat(result.getString("status")).isEqualTo("completed")
        assertThat(result).isSameInstanceAs(jsResult)
        assertThat(promise.resolveCalls.awaitItem().value).isNull()
        promise.ensureAllEventsConsumed()
      }
    }

  @Test
  fun updateEmbeddedPaymentElement_resolvesFailedInsteadOfHanging() = runTest {
    runWithModule { module ->
      val promise = FakePromise()
      module.updateEmbeddedPaymentElement(JavaOnlyMap(), promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message"))
        .isEqualTo("not supported on Android; use the hook's update")
      promise.ensureAllEventsConsumed()
    }
  }

  @Test
  fun dismissPlatformPay_resolvesFalse() = runTest {
    runWithModule { module ->
      val promise = FakePromise()
      module.dismissPlatformPay(promise)
      assertThat(promise.resolveCalls.awaitItem().value).isEqualTo(false)
      promise.ensureAllEventsConsumed()
    }
  }

  @Test
  fun updatePlatformPaySheet_resolvesEmptyMap() = runTest {
    runWithModule { module ->
      val promise = FakePromise()
      module.updatePlatformPaySheet(null, null, null, promise)
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.toHashMap()).isEmpty()
      promise.ensureAllEventsConsumed()
    }
  }

  @Test
  fun intentCreationCallback_resolvesNullWhenOnlyEmbeddedIsWaiting() = runTest {
    runWithModule { module ->
      val promise = FakePromise()
      module.intentCreationCallback(JavaOnlyMap.of("clientSecret", "pi_secret"), promise)
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
      assertThat(module.embeddedIntentCreationCallback.isCompleted).isTrue()
    }
  }

  @Test
  fun confirmationTokenCreationCallback_resolvesNullWhenOnlyEmbeddedIsWaiting() = runTest {
    runWithModule { module ->
      val promise = FakePromise()
      module.confirmationTokenCreationCallback(JavaOnlyMap.of("clientSecret", "ct_secret"), promise)
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
      assertThat(module.embeddedConfirmationTokenCreationCallback.isCompleted).isTrue()
      assertThat(module.paymentSheetConfirmationTokenCreationCallback.isCompleted).isTrue()
    }
  }

  @Test
  fun customerAdapterFetchPaymentMethodsCallback_resolvesFailedWhenNothingIsWaiting() = runTest {
    runWithModule { module ->
      val missing = FakePromise()
      module.customerAdapterFetchPaymentMethodsCallback(JavaOnlyArray(), missing)
      val missingResult = missing.resolveCalls.awaitItem().value as ReadableMap
      assertThat(missingResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(missingResult.getMap("error")?.getString("message"))
        .isEqualTo("Internal error: no customer adapter fetch payment methods callback")
      missing.ensureAllEventsConsumed()

      val adapter = mock(ReactNativeCustomerAdapter::class.java)
      val manager = mock(CustomerSheetManager::class.java)
      `when`(manager.customerAdapter).thenReturn(adapter)
      `when`(adapter.fetchPaymentMethodsCallback).thenReturn(null)
      ReflectionHelpers.setField(module, "customerSheetManager", manager)

      val idle = FakePromise()
      module.customerAdapterFetchPaymentMethodsCallback(JavaOnlyArray(), idle)
      val idleResult = idle.resolveCalls.awaitItem().value as ReadableMap
      assertThat(idleResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(idleResult.getMap("error")?.getString("message"))
        .isEqualTo("Internal error: no customer adapter fetch payment methods callback")
      idle.ensureAllEventsConsumed()

      val completed = CompletableDeferred<List<PaymentMethod>>()
      completed.complete(emptyList())
      `when`(adapter.fetchPaymentMethodsCallback).thenReturn(completed)
      val done = FakePromise()
      module.customerAdapterFetchPaymentMethodsCallback(JavaOnlyArray(), done)
      val doneResult = done.resolveCalls.awaitItem().value as ReadableMap
      assertThat(doneResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(doneResult.getMap("error")?.getString("message"))
        .isEqualTo("Internal error: no customer adapter fetch payment methods callback")
      assertThat(completed.getCompleted()).isEmpty()
      done.ensureAllEventsConsumed()
    }
  }

  @Test
  fun customerAdapterCallbacks_resolveOnceAfterComplete() = runTest {
    runWithModule { module ->
      val adapter = mock(ReactNativeCustomerAdapter::class.java)
      val fetchDeferred = CompletableDeferred<List<PaymentMethod>>()
      val attachDeferred = CompletableDeferred<PaymentMethod>()
      val detachDeferred = CompletableDeferred<PaymentMethod>()
      val setSelectedDeferred = CompletableDeferred<Unit>()
      val fetchSelectedDeferred = CompletableDeferred<String?>()
      val setupIntentDeferred = CompletableDeferred<String>()
      `when`(adapter.fetchPaymentMethodsCallback).thenReturn(fetchDeferred)
      `when`(adapter.attachPaymentMethodCallback).thenReturn(attachDeferred)
      `when`(adapter.detachPaymentMethodCallback).thenReturn(detachDeferred)
      `when`(adapter.setSelectedPaymentOptionCallback).thenReturn(setSelectedDeferred)
      `when`(adapter.fetchSelectedPaymentOptionCallback).thenReturn(fetchSelectedDeferred)
      `when`(adapter.setupIntentClientSecretForCustomerAttachCallback).thenReturn(setupIntentDeferred)

      val manager = mock(CustomerSheetManager::class.java)
      `when`(manager.customerAdapter).thenReturn(adapter)
      ReflectionHelpers.setField(module, "customerSheetManager", manager)

      assertSettlesOnce { promise ->
        module.customerAdapterFetchPaymentMethodsCallback(JavaOnlyArray(), promise)
      }
      assertThat(fetchDeferred.isCompleted).isTrue()

      assertSettlesOnce { promise ->
        module.customerAdapterAttachPaymentMethodCallback(paymentMethodMap(), promise)
      }
      assertThat(attachDeferred.isCompleted).isTrue()
      assertThat(attachDeferred.getCompletionExceptionOrNull()).isNull()

      assertSettlesOnce { promise ->
        module.customerAdapterDetachPaymentMethodCallback(paymentMethodMap(), promise)
      }
      assertThat(detachDeferred.isCompleted).isTrue()
      assertThat(detachDeferred.getCompletionExceptionOrNull()).isNull()

      assertSettlesOnce { promise ->
        module.customerAdapterSetSelectedPaymentOptionCallback(promise)
      }
      assertThat(setSelectedDeferred.isCompleted).isTrue()

      assertSettlesOnce { promise ->
        module.customerAdapterFetchSelectedPaymentOptionCallback("pm_123", promise)
      }
      assertThat(fetchSelectedDeferred.isCompleted).isTrue()
      assertThat(fetchSelectedDeferred.getCompletionExceptionOrNull()).isNull()

      assertSettlesOnce { promise ->
        module.customerAdapterSetupIntentClientSecretForCustomerAttachCallback("seti_secret", promise)
      }
      assertThat(setupIntentDeferred.isCompleted).isTrue()
      assertThat(setupIntentDeferred.getCompletionExceptionOrNull()).isNull()
    }
  }

  @Test
  fun customerAdapterAttachAndDetach_decodeFailuresSettleFailed() = runTest {
    runWithModule { module ->
      val adapter = mock(ReactNativeCustomerAdapter::class.java)
      val attachDeferred = CompletableDeferred<PaymentMethod>()
      val detachDeferred = CompletableDeferred<PaymentMethod>()
      `when`(adapter.attachPaymentMethodCallback).thenReturn(attachDeferred)
      `when`(adapter.detachPaymentMethodCallback).thenReturn(detachDeferred)

      val manager = mock(CustomerSheetManager::class.java)
      `when`(manager.customerAdapter).thenReturn(adapter)
      ReflectionHelpers.setField(module, "customerSheetManager", manager)

      // Empty maps do not decode to a Stripe PaymentMethod.
      val invalidPaymentMethodJson = JavaOnlyMap()

      val attachPromise = FakePromise()
      module.customerAdapterAttachPaymentMethodCallback(invalidPaymentMethodJson, attachPromise)
      val attachResult = attachPromise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(attachResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(attachDeferred.isCompleted).isTrue()
      assertThat(attachDeferred.getCompletionExceptionOrNull()).isNotNull()
      attachPromise.ensureAllEventsConsumed()

      val detachPromise = FakePromise()
      module.customerAdapterDetachPaymentMethodCallback(invalidPaymentMethodJson, detachPromise)
      val detachResult = detachPromise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(detachResult.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(detachDeferred.isCompleted).isTrue()
      assertThat(detachDeferred.getCompletionExceptionOrNull()).isNotNull()
      detachPromise.ensureAllEventsConsumed()
    }
  }

  @Test
  fun createToken_typeCardWithNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.cardFieldView =
        mock(CardFieldView::class.java).also {
          `when`(it.cardParams).thenReturn(
            PaymentMethodCreateParams.Card
              .Builder()
              .setNumber("4242424242424242")
              .setExpiryMonth(12)
              .setExpiryYear(2030)
              .setCvc("123")
              .build(),
          )
        }
      module.createToken(JavaOnlyMap.of("type", "Card"), null, promise)
    }
  }

  @Test
  fun createPaymentMethod_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.createPaymentMethod(JavaOnlyMap(), JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun createTokenForCVCUpdate_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.createTokenForCVCUpdate("123", null, promise)
    }
  }

  @Test
  fun confirmPayment_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.confirmPayment("pi_secret", null, null, null, promise)
    }
  }

  @Test
  fun confirmSetupIntent_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.confirmSetupIntent("seti_secret", JavaOnlyMap(), JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun handleNextAction_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.handleNextAction("pi_secret", null, null, promise)
    }
  }

  @Test
  fun handleNextActionForSetup_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.handleNextActionForSetup("seti_secret", null, null, promise)
    }
  }

  @Test
  fun verifyMicrodeposits_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.verifyMicrodeposits(true, "pi_secret", JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun collectBankAccount_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.collectBankAccount(true, "pi_secret", JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun collectBankAccountToken_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.collectBankAccountToken("fcsess_secret", JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun collectFinancialConnectionsAccounts_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.collectFinancialConnectionsAccounts("fcsess_secret", JavaOnlyMap(), null, promise)
    }
  }

  @Test
  fun initLinkController_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      val manager = mock(LinkControllerManager::class.java)
      ReflectionHelpers.setField(module, "linkControllerManager", manager)
      module.initLinkController(JavaOnlyMap(), null, promise)
      verify(manager, never()).destroy()
    }
  }

  @Test
  fun confirmPlatformPay_completedAfterInstallSwitch_retrievesWithTheEntryStripe() = runTest {
    val firstStripe = mock(Stripe::class.java)
    val secondStripe = mock(Stripe::class.java)
    val savedStripe = StripeClientHolder.stripe
    setHolderFields(stripe = firstStripe)
    try {
      withInstalledClient(FIRST_PLATFORM_PAY_KEY, FIRST_PLATFORM_PAY_ACCOUNT) {
        retrieveAfterPlatformPaySwitch(firstStripe, secondStripe)
      }
    } finally {
      setHolderFields(stripe = savedStripe)
    }
  }

  @Test
  fun createToken_callClientEqualToInstalled_usesInstalledStripeAndAccount() {
    val context = RuntimeEnvironment.getApplication()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedGeneration = StripeClientHolder.generation
    val savedCleared = StripeClientHolder.cleared
    val savedConfiguration = savedPaymentConfiguration(context)
    StripeClientHolder.install(context, mock(Stripe::class.java), "pk_test_installed_token", "acct_installed_token")
    try {
      val installed = StripeClientHolder.installed()
      val installedStripe = checkNotNull(installed.stripe)
      runBlocking {
        runWithModule { module ->
          val promise = FakePromise()
          module.createToken(
            JavaOnlyMap.of("type", "Pii", "personalId", "000000000"),
            JavaOnlyMap.of(
              "publishableKey",
              installed.publishableKey,
              "stripeAccountId",
              installed.stripeAccountId,
            ),
            promise,
          )
          promise.resolveCalls.awaitItem()
          val invocation = mockingDetails(installedStripe).invocations.single()
          assertThat(invocation.method.name).isEqualTo("createPiiTokenSynchronous")
          assertThat(invocation.arguments.last()).isEqualTo(installed.stripeAccountId)
          promise.ensureAllEventsConsumed()
        }
      }
    } finally {
      setHolderFields(savedStripe, savedKey, savedAccount)
      ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
      restorePaymentConfiguration(context, savedConfiguration)
    }
  }

  @Test
  fun createPlatformPayPaymentMethod_callClientWithNothingInstalled_resolvesMissingInitWithoutLaunching() = runTest {
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedCleared = StripeClientHolder.cleared
    setHolderFields(stripe = null)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
    try {
      runWithModule { module ->
        val promise = FakePromise()
        module.createPlatformPayPaymentMethod(
          JavaOnlyMap.of("googlePay", JavaOnlyMap()),
          false,
          JavaOnlyMap.of("publishableKey", "pk_test_call_platform_pay"),
          promise,
        )
        shadowOf(Looper.getMainLooper()).idle()
        val result = promise.resolveCalls.awaitItem().value as ReadableMap
        assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
        assertThat(result.getMap("error")?.getString("message"))
          .isEqualTo(
            "Stripe has not been initialized. Mount a StripeClientProvider or " +
              "call installStripeClient before this call.",
          )
        assertThat(ReflectionHelpers.getField<GooglePayRequestLauncher?>(module, "platformPayLauncher")).isNull()
        promise.ensureAllEventsConsumed()
      }
    } finally {
      setHolderFields(savedStripe, savedKey, savedAccount)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    }
  }

  @Test
  fun initCustomerSheet_withBothSecretsResolvesOnce() = runTest {
    val activityController = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activityController.get())
    val promise = FakePromise()
    val arguments =
      JavaOnlyMap.of(
        "merchantDisplayName",
        "Promise settle test",
        "customerId",
        "cus_test",
        "customerEphemeralKeySecret",
        "ek_test",
        "intentConfiguration",
        JavaOnlyMap.of("paymentMethodTypes", readableArrayOf("card")),
      )
    val manager = CustomerSheetManager(context, arguments, JavaOnlyMap(), promise, null)
    try {
      manager.create()
      shadowOf(Looper.getMainLooper()).idle()
      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message"))
        .contains("but not both")
      promise.ensureAllEventsConsumed()
    } finally {
      manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()
      context.onHostPause()
      context.onHostDestroy()
      context.destroy()
      activityController.pause().stop().destroy()
    }
  }

  private suspend fun retrieveAfterPlatformPaySwitch(
    firstStripe: Stripe,
    secondStripe: Stripe,
  ) {
    runWithModule { module ->
      presentConfirmPlatformPay(module)
      shadowOf(Looper.getMainLooper()).idle()
      setHolderFields(stripe = secondStripe)
      withInstalledClient(SECOND_PLATFORM_PAY_KEY, SECOND_PLATFORM_PAY_ACCOUNT) {
        deliverGooglePayCompleted(module)
      }
      val invocation = mockingDetails(firstStripe).invocations.single()
      assertThat(invocation.method.name).isEqualTo("retrievePaymentIntent")
      assertThat(invocation.arguments[0]).isEqualTo("pi_secret")
      assertThat(invocation.arguments[1]).isEqualTo(FIRST_PLATFORM_PAY_ACCOUNT)
      assertThat(mockingDetails(secondStripe).invocations).isEmpty()
    }
  }

  private fun presentConfirmPlatformPay(module: StripeSdkModule) {
    val promise = FakePromise()
    module.confirmPlatformPay(
      "pi_secret",
      readableMapOf(
        "googlePay" to
          readableMapOf(
            "testEnv" to true,
            "merchantCountryCode" to "US",
            "currencyCode" to "USD",
          ),
      ),
      true,
      null,
      promise,
    )
  }

  private fun deliverGooglePayCompleted(module: StripeSdkModule) {
    val manager =
      ReflectionHelpers.getField<GooglePayLauncherManager>(module, "googlePayLauncherManager")
    ReflectionHelpers.callInstanceMethod<Unit>(
      manager,
      "onGooglePayResult",
      ReflectionHelpers.ClassParameter(
        GooglePayLauncher.Result::class.java,
        GooglePayLauncher.Result.Completed,
      ),
    )
  }

  private suspend fun assertNothingInstalledResolvesFailed(
    call: suspend (StripeSdkModule, FakePromise) -> Unit,
  ) {
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedCleared = StripeClientHolder.cleared
    setHolderFields(stripe = null, publishableKey = null, stripeAccountId = null)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", true)
    try {
      runWithModule { module ->
        val promise = FakePromise()
        call(module, promise)
        val error = (promise.resolveCalls.awaitItem().value as ReadableMap).getMap("error")
        assertThat(error?.getString("code")).isEqualTo("Failed")
        assertThat(error?.getString("message")).isEqualTo(MISSING_INIT_MESSAGE)
        promise.ensureAllEventsConsumed()
      }
    } finally {
      setHolderFields(savedStripe, savedKey, savedAccount)
      ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    }
  }

  private suspend fun assertSettlesOnce(block: (FakePromise) -> Unit) {
    val promise = FakePromise()
    block(promise)
    val value = promise.resolveCalls.awaitItem().value
    assertThat(value).isInstanceOf(WritableMap::class.java)
    assertThat((value as ReadableMap).hasKey("error")).isFalse()
    promise.ensureAllEventsConsumed()
  }

  private suspend fun runWithModule(block: suspend (StripeSdkModule) -> Unit) {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    try {
      block(module)
    } finally {
      module.invalidate()
      shadowOf(Looper.getMainLooper()).idle()
      context.destroy()
    }
  }

  private companion object {
    const val MISSING_INIT_MESSAGE =
      "Stripe has not been initialized. Mount a StripeClientProvider or " +
        "call installStripeClient before this call."
    const val FIRST_PLATFORM_PAY_KEY = "pk_test_platform_pay_first"
    const val FIRST_PLATFORM_PAY_ACCOUNT = "acct_platform_pay_first"
    const val SECOND_PLATFORM_PAY_KEY = "pk_test_platform_pay_second"
    const val SECOND_PLATFORM_PAY_ACCOUNT = "acct_platform_pay_second"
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
