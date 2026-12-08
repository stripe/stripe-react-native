package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyArray
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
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
@Suppress("LargeClass")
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
  fun customPaymentMethodResultCallback_completesOnlyTheSurfaceThatIsWaiting() = runTest {
    runWithModule { module ->
      val sheet = module.prepareCustomPaymentMethodResult(StripeSdkModule.ConfirmSurface.PAYMENT_SHEET)
      val embedded = module.prepareCustomPaymentMethodResult(StripeSdkModule.ConfirmSurface.EMBEDDED)
      assertThat(embedded).isNotSameInstanceAs(sheet)

      val sheetPromise = FakePromise()
      module.customPaymentMethodResultCallback(JavaOnlyMap.of("status", "completed"), sheetPromise)
      assertThat(sheetPromise.resolveCalls.awaitItem().value).isNull()
      sheetPromise.ensureAllEventsConsumed()
      assertThat((sheet.getCompleted() as ReadableMap).getString("status")).isEqualTo("completed")
      assertThat(embedded.isCompleted).isFalse()

      val embeddedPromise = FakePromise()
      module.customPaymentMethodResultCallback(JavaOnlyMap.of("status", "canceled"), embeddedPromise)
      assertThat(embeddedPromise.resolveCalls.awaitItem().value).isNull()
      embeddedPromise.ensureAllEventsConsumed()
      assertThat((embedded.getCompleted() as ReadableMap).getString("status")).isEqualTo("canceled")
    }
  }

  @Test
  fun customPaymentMethodResultCallback_resolvesFailedWhenTheDeferredAlreadyCompleted() =
    runTest {
      runWithModule { module ->
        val pending = module.prepareCustomPaymentMethodResult(StripeSdkModule.ConfirmSurface.PAYMENT_SHEET)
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

        val replacement = module.prepareCustomPaymentMethodResult(StripeSdkModule.ConfirmSurface.PAYMENT_SHEET)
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
          module.awaitCustomPaymentMethodConfirmHandlerResult(
            payload,
            StripeSdkModule.ConfirmSurface.EMBEDDED,
          ) { emitted ->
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
  fun intentCreationCallback_completesTheOnlyWaiterWhenTheRequestIdIsMissing() = runTest {
    runWithModule { module ->
      val sheet = module.beginIntentWaiter("req-sheet", "")
      val promise = FakePromise()
      module.intentCreationCallback(JavaOnlyMap.of("clientSecret", "pi_root_secret_root"), promise)
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
      assertThat((sheet.getCompleted() as ReadableMap).getString("clientSecret")).isEqualTo("pi_root_secret_root")

      val token = module.beginConfirmationTokenWaiter("req-token", "")
      val tokenPromise = FakePromise()
      module.confirmationTokenCreationCallback(
        JavaOnlyMap.of("clientSecret", "ct_root_secret_root"),
        tokenPromise,
      )
      assertThat(tokenPromise.resolveCalls.awaitItem().value).isNull()
      tokenPromise.ensureAllEventsConsumed()
      assertThat((token.getCompleted() as ReadableMap).getString("clientSecret")).isEqualTo("ct_root_secret_root")
    }
  }

  @Test
  fun intentCreationCallback_leavesEveryWaiterPendingWhenTheRequestIdIsMissingAndTwoAreWaiting() =
    runTest {
      runWithModule { module ->
        val embedded = module.beginIntentWaiter("req-embedded", "embedded-1")
        val sheet = module.beginIntentWaiter("req-sheet", "payment-sheet-1")
        val promise = FakePromise()
        module.intentCreationCallback(JavaOnlyMap.of("clientSecret", "pi_ambiguous_secret_ambiguous"), promise)
        assertThat(promise.resolveCalls.awaitItem().value).isNull()
        promise.ensureAllEventsConsumed()
        assertThat(embedded.isCompleted).isFalse()
        assertThat(sheet.isCompleted).isFalse()

        val matched = FakePromise()
        module.intentCreationCallback(
          JavaOnlyMap.of(
            "clientSecret",
            "pi_embedded_secret_embedded",
            "confirmRequestId",
            "req-embedded",
          ),
          matched,
        )
        assertThat(matched.resolveCalls.awaitItem().value).isNull()
        matched.ensureAllEventsConsumed()
        assertThat((embedded.getCompleted() as ReadableMap).getString("clientSecret"))
          .isEqualTo("pi_embedded_secret_embedded")
        assertThat(sheet.isCompleted).isFalse()
      }
    }

  @Test
  fun presentAndConfirmRejectASurfaceThatIsNotCurrent() = runTest {
    runWithModule { module ->
      val manager = mock(PaymentSheetManager::class.java)
      `when`(manager.confirmSurfaceId).thenReturn("payment-sheet-live")
      ReflectionHelpers.setField(module, "paymentSheetManager", manager)
      val present = FakePromise()
      module.presentPaymentSheet(JavaOnlyMap.of("confirmSurfaceId", "payment-sheet-old"), present)
      val presentResult = present.resolveCalls.awaitItem().value as ReadableMap
      assertThat(presentResult.getMap("error")?.getString("message"))
        .isEqualTo(PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED)
      present.ensureAllEventsConsumed()

      val confirm = FakePromise()
      module.confirmPaymentSheetPayment(JavaOnlyMap.of("confirmSurfaceId", "payment-sheet-old"), confirm)
      val confirmResult = confirm.resolveCalls.awaitItem().value as ReadableMap
      assertThat(confirmResult.getMap("error")?.getString("message"))
        .isEqualTo(PaymentSheetManager.PAYMENT_SHEET_SUPERSEDED)
      confirm.ensureAllEventsConsumed()
      assertThat(mockingDetails(manager).invocations.map { it.method.name }).doesNotContain("present")
    }
  }

  @Test
  fun intentCreationCallback_doesNotCompleteAnIdleSlot() = runTest {
    runWithModule { module ->
      val idleEmbedded = module.embeddedIntentCreationCallback
      val idlePromise = FakePromise()
      module.intentCreationCallback(JavaOnlyMap.of("clientSecret", "pi_idle_secret_idle"), idlePromise)
      assertThat(idlePromise.resolveCalls.awaitItem().value).isNull()
      idlePromise.ensureAllEventsConsumed()
      assertThat(idleEmbedded.isCompleted).isFalse()

      val unmatched = FakePromise()
      module.intentCreationCallback(JavaOnlyMap.of("clientSecret", "pi_unmatched_secret_unmatched"), unmatched)
      assertThat(unmatched.resolveCalls.awaitItem().value).isNull()
      unmatched.ensureAllEventsConsumed()

      val embedded = module.beginIntentWaiter("req-embedded", "embedded-1")
      val sheet = module.beginIntentWaiter("req-sheet", "payment-sheet-1")
      val embeddedPromise = FakePromise()
      module.intentCreationCallback(
        JavaOnlyMap.of(
          "clientSecret",
          "pi_embedded_secret_embedded",
          "confirmRequestId",
          "req-embedded",
        ),
        embeddedPromise,
      )
      assertThat(embeddedPromise.resolveCalls.awaitItem().value).isNull()
      embeddedPromise.ensureAllEventsConsumed()
      assertThat((embedded.getCompleted() as ReadableMap).getString("clientSecret"))
        .isEqualTo("pi_embedded_secret_embedded")
      assertThat(sheet.isCompleted).isFalse()

      module.releaseIntentWaiter("req-sheet")
      assertThat((sheet.getCompleted() as ReadableMap).getMap("error")?.getString("message"))
        .isEqualTo("The confirm request is no longer active.")

      val next = module.beginIntentWaiter("req-next", "payment-sheet-2")
      val stalePromise = FakePromise()
      module.intentCreationCallback(
        JavaOnlyMap.of("clientSecret", "pi_stale_secret_stale", "confirmRequestId", "req-sheet"),
        stalePromise,
      )
      assertThat(stalePromise.resolveCalls.awaitItem().value).isNull()
      stalePromise.ensureAllEventsConsumed()
      assertThat(next.isCompleted).isFalse()

      val nextPromise = FakePromise()
      module.intentCreationCallback(
        JavaOnlyMap.of("clientSecret", "pi_next_secret_next", "confirmRequestId", "req-next"),
        nextPromise,
      )
      assertThat(nextPromise.resolveCalls.awaitItem().value).isNull()
      nextPromise.ensureAllEventsConsumed()
      assertThat((next.getCompleted() as ReadableMap).getString("clientSecret")).isEqualTo("pi_next_secret_next")
      assertThat(next).isNotSameInstanceAs(embedded)
    }
  }

  @Test
  fun failConfirmWaiters_failsOnlyTheNamedSurface() = runTest {
    runWithModule { module ->
      val sheet = module.beginIntentWaiter("req-sheet", "payment-sheet-1")
      val embedded = module.beginConfirmationTokenWaiter("req-embedded", "embedded-1")
      module.failConfirmWaiters("payment-sheet-1", "This Payment Sheet is no longer active.")
      assertThat((sheet.getCompleted() as ReadableMap).getMap("error")?.getString("message"))
        .isEqualTo("This Payment Sheet is no longer active.")
      assertThat(embedded.isCompleted).isFalse()
      module.failConfirmWaiters(null, "The Stripe module was torn down.")
      assertThat((embedded.getCompleted() as ReadableMap).getMap("error")?.getString("message"))
        .isEqualTo("The Stripe module was torn down.")
    }
  }

  @Test
  fun confirmationTokenCreationCallback_doesNotCompleteAnIdleSlot() = runTest {
    runWithModule { module ->
      val idleEmbedded = module.embeddedConfirmationTokenCreationCallback
      val idleSheet = module.paymentSheetConfirmationTokenCreationCallback
      val idlePromise = FakePromise()
      module.confirmationTokenCreationCallback(JavaOnlyMap.of("clientSecret", "ct_idle_secret_idle"), idlePromise)
      assertThat(idlePromise.resolveCalls.awaitItem().value).isNull()
      idlePromise.ensureAllEventsConsumed()
      assertThat(idleEmbedded.isCompleted).isFalse()
      assertThat(idleSheet.isCompleted).isFalse()

      val embedded = module.beginConfirmationTokenWaiter("req-token-embedded", "embedded-1")
      val sheet = module.beginConfirmationTokenWaiter("req-token-sheet", "payment-sheet-1")
      val embeddedPromise = FakePromise()
      module.confirmationTokenCreationCallback(
        JavaOnlyMap.of(
          "clientSecret",
          "ct_embedded_secret_embedded",
          "confirmRequestId",
          "req-token-embedded",
        ),
        embeddedPromise,
      )
      assertThat(embeddedPromise.resolveCalls.awaitItem().value).isNull()
      embeddedPromise.ensureAllEventsConsumed()
      assertThat((embedded.getCompleted() as ReadableMap).getString("clientSecret"))
        .isEqualTo("ct_embedded_secret_embedded")
      assertThat(sheet.isCompleted).isFalse()
      assertThat(idleSheet.isCompleted).isFalse()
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
      module.customerAdapterResults.beginFetch(adapter, fetchDeferred)
      module.customerAdapterResults.beginAttach(adapter, attachDeferred)
      module.customerAdapterResults.beginDetach(adapter, detachDeferred)
      module.customerAdapterResults.beginSetSelected(adapter, setSelectedDeferred)
      module.customerAdapterResults.beginFetchSelected(adapter, fetchSelectedDeferred)
      module.customerAdapterResults.beginSetupIntent(adapter, setupIntentDeferred)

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
  fun customerAdapterCallbackFailed_completesTheMatchingSlotExceptionally() = runTest {
    runWithModule { module ->
      val adapter = mock(ReactNativeCustomerAdapter::class.java)
      val fetchDeferred = CompletableDeferred<List<PaymentMethod>>()
      val attachDeferred = CompletableDeferred<PaymentMethod>()
      module.customerAdapterResults.beginFetch(adapter, fetchDeferred)
      module.customerAdapterResults.beginAttach(adapter, attachDeferred)

      val fetchPromise = FakePromise()
      module.customerAdapterCallbackFailed("fetchPaymentMethods", "fetch failed", fetchPromise)
      val resolved = fetchPromise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(resolved.hasKey("error")).isFalse()
      fetchPromise.ensureAllEventsConsumed()
      assertThat(fetchDeferred.getCompletionExceptionOrNull()?.message).isEqualTo("fetch failed")
      assertThat(attachDeferred.isCompleted).isFalse()

      val missing = FakePromise()
      module.customerAdapterCallbackFailed("fetchPaymentMethods", "again", missing)
      val missingResult = missing.resolveCalls.awaitItem().value as ReadableMap
      assertThat(missingResult.getMap("error")?.getString("message"))
        .isEqualTo("Internal error: customer adapter callback is no longer active")
      missing.ensureAllEventsConsumed()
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
      module.customerAdapterResults.beginAttach(adapter, attachDeferred)
      module.customerAdapterResults.beginDetach(adapter, detachDeferred)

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
  fun initPaymentSheet_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.initPaymentSheet(
        JavaOnlyMap.of(
          "merchantDisplayName",
          "Missing",
          "paymentIntentClientSecret",
          "pi_isolation_secret_abc",
        ),
        JavaOnlyMap.of("publishableKey", "pk_test_other"),
        promise,
      )
      assertThat(ReflectionHelpers.getField<PaymentSheetManager?>(module, "paymentSheetManager")).isNull()
    }
  }

  @Test
  fun createEmbeddedPaymentElement_withNothingInstalled_resolvesFailed() = runTest {
    assertNothingInstalledResolvesFailed { module, promise ->
      module.createEmbeddedPaymentElement(
        JavaOnlyMap(),
        JavaOnlyMap.of("merchantDisplayName", "Missing"),
        JavaOnlyMap.of("publishableKey", "pk_test_other"),
        promise,
      )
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

  @Test
  fun confirmPayment_secondCallDoesNotDropTheFirstPromise() = runTest {
    runWithModule { module ->
      val launcher = PaymentLauncherManager(module.hostReactContext())
      val first = FakePromise()
      ReflectionHelpers.setField(launcher, "promise", first)
      ReflectionHelpers.setField(module, "paymentLauncherManager", launcher)

      val second = FakePromise()
      val next = FakePromise()
      val setup = FakePromise()
      withInstalledClient(CONFIRM_CLIENT_KEY) {
        module.confirmPayment(
          "pi_1_secret_2",
          JavaOnlyMap.of("paymentMethodType", "Card"),
          JavaOnlyMap(),
          null,
          second,
        )
        module.handleNextAction("pi_1_secret_2", null, null, next)
        module.confirmSetupIntent(
          "seti_1_secret_2",
          JavaOnlyMap.of("paymentMethodType", "Card"),
          JavaOnlyMap(),
          null,
          setup,
        )
      }
      val error = second.resolveCalls.awaitItem().value as ReadableMap
      assertThat(error.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(error.getMap("error")?.getString("message"))
        .isEqualTo("A payment confirmation is already in progress.")
      second.ensureAllEventsConsumed()

      val nextError = next.resolveCalls.awaitItem().value as ReadableMap
      assertThat(nextError.getMap("error")?.getString("message"))
        .isEqualTo("A payment confirmation is already in progress.")
      next.ensureAllEventsConsumed()
      val setupError = setup.resolveCalls.awaitItem().value as ReadableMap
      assertThat(setupError.getMap("error")?.getString("message"))
        .isEqualTo("A payment confirmation is already in progress.")
      setup.ensureAllEventsConsumed()

      first.ensureAllEventsConsumed()
      assertThat(ReflectionHelpers.getField<PaymentLauncherManager?>(module, "paymentLauncherManager"))
        .isSameInstanceAs(launcher)
      module.invalidate()
      val tornDown = first.resolveCalls.awaitItem().value as ReadableMap
      assertThat(tornDown.getMap("error")?.getString("message"))
        .isEqualTo(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
      first.ensureAllEventsConsumed()
    }
  }

  @Test
  fun invalidate_settlesThePaymentLauncherSoAnotherConfirmCanStart() = runTest {
    runWithModule { module ->
      val (launcher, first) = armPaymentLauncher(module)
      module.invalidate()
      val tornDown = first.resolveCalls.awaitItem().value as ReadableMap
      assertThat(tornDown.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(tornDown.getMap("error")?.getString("message"))
        .isEqualTo(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
      first.ensureAllEventsConsumed()
      assertThat(launcher.isAwaitingResult()).isFalse()
      assertAnotherConfirmCanStart(module)
    }
  }

  @Test
  fun hostPauseAndLiveHostDestroy_keepAShowingPaymentConfirmation() = runTest {
    val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      runWithModule { module ->
        val activity = controller.get()
        val (launcher, first) = armPaymentLauncher(module, activity)
        val context = module.hostReactContext()
        context.onHostPause()
        context.onHostDestroy()
        assertThat(launcher.isAwaitingResult()).isTrue()
        first.ensureAllEventsConsumed()

        val second = FakePromise()
        withInstalledClient(CONFIRM_CLIENT_KEY) {
          module.confirmPayment(
            "pi_1_secret_2",
            JavaOnlyMap.of("paymentMethodType", "Card"),
            JavaOnlyMap(),
            null,
            second,
          )
        }
        val error = second.resolveCalls.awaitItem().value as ReadableMap
        assertThat(error.getMap("error")?.getString("message"))
          .isEqualTo("A payment confirmation is already in progress.")
        second.ensureAllEventsConsumed()
        assertThat(ReflectionHelpers.getField<PaymentLauncherManager?>(module, "paymentLauncherManager"))
          .isSameInstanceAs(launcher)

        module.invalidate()
        val tornDown = first.resolveCalls.awaitItem().value as ReadableMap
        assertThat(tornDown.getMap("error")?.getString("message"))
          .isEqualTo(PaymentLauncherManager.MODULE_TORN_DOWN_MESSAGE)
        first.ensureAllEventsConsumed()
      }
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  @Test
  fun earlyHostDestroyThenActivityDestroyed_settlesThePaymentLauncherSoAnotherConfirmCanStart() =
    runTest {
      val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
      try {
        runWithModule { module ->
          val activity = controller.get()
          val (launcher, first) = armPaymentLauncher(module, activity)
          val context = module.hostReactContext()
          context.onHostPause()
          context.onHostDestroy()
          assertThat(launcher.isAwaitingResult()).isTrue()
          first.ensureAllEventsConsumed()

          controller.pause().stop().destroy()
          assertThat(activity.isDestroyed).isTrue()
          val failed = first.resolveCalls.awaitItem().value as ReadableMap
          assertThat(failed.getMap("error")?.getString("code")).isEqualTo("Failed")
          assertThat(failed.getMap("error")?.getString("message"))
            .isEqualTo(PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
          first.ensureAllEventsConsumed()
          assertThat(launcher.isAwaitingResult()).isFalse()
          assertAnotherConfirmCanStart(module)
        }
      } finally {
        if (!controller.get().isDestroyed) {
          controller.pause().stop().destroy()
        }
      }
    }

  @Test
  fun hostDestroy_settlesThePaymentLauncherSoAnotherConfirmCanStart() = runTest {
    val controller = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    try {
      runWithModule { module ->
        val activity = controller.get()
        val (launcher, first) = armPaymentLauncher(module, activity)
        module.hostReactContext().onHostPause()
        assertThat(launcher.isAwaitingResult()).isTrue()
        first.ensureAllEventsConsumed()

        controller.pause().stop().destroy()
        assertThat(activity.isDestroyed).isTrue()
        val failed = first.resolveCalls.awaitItem().value as ReadableMap
        assertThat(failed.getMap("error")?.getString("code")).isEqualTo("Failed")
        assertThat(failed.getMap("error")?.getString("message"))
          .isEqualTo(PaymentLauncherManager.HOST_DESTROYED_MESSAGE)
        first.ensureAllEventsConsumed()
        assertThat(launcher.isAwaitingResult()).isFalse()

        module.hostReactContext().onHostPause()
        module.hostReactContext().onHostDestroy()
        first.ensureAllEventsConsumed()
        assertAnotherConfirmCanStart(module)
      }
    } finally {
      if (!controller.get().isDestroyed) {
        controller.pause().stop().destroy()
      }
    }
  }

  @Test
  fun customPaymentMethodResultCallback_matchesRequestOrSurfaceAndLeavesTheOtherDeferred() = runTest {
    runWithModule { module ->
      val sheet =
        module.prepareCustomPaymentMethodResult(
          StripeSdkModule.ConfirmSurface.PAYMENT_SHEET,
          "req-sheet",
          "payment-sheet-1",
        )
      val embedded =
        module.prepareCustomPaymentMethodResult(
          StripeSdkModule.ConfirmSurface.EMBEDDED,
          "req-embedded",
          "embedded-1",
        )

      val dropped = FakePromise()
      module.customPaymentMethodResultCallback(JavaOnlyMap.of("status", "canceled"), dropped)
      val droppedError = dropped.resolveCalls.awaitItem().value as ReadableMap
      assertThat(droppedError.getMap("error")?.getString("message"))
        .isEqualTo("Internal error: no custom payment method callback")
      dropped.ensureAllEventsConsumed()
      assertThat(sheet.isCompleted).isFalse()
      assertThat(embedded.isCompleted).isFalse()

      val unknown = FakePromise()
      module.customPaymentMethodResultCallback(
        JavaOnlyMap.of("status", "completed", "confirmRequestId", "req-dropped"),
        unknown,
      )
      val unknownError = unknown.resolveCalls.awaitItem().value as ReadableMap
      assertThat(unknownError.getMap("error")?.getString("message"))
        .isEqualTo("Internal error: no custom payment method callback")
      unknown.ensureAllEventsConsumed()
      assertThat(sheet.isCompleted).isFalse()
      assertThat(embedded.isCompleted).isFalse()

      val embeddedPromise = FakePromise()
      module.customPaymentMethodResultCallback(
        JavaOnlyMap.of("status", "completed", "confirmRequestId", "req-embedded"),
        embeddedPromise,
      )
      assertThat(embeddedPromise.resolveCalls.awaitItem().value).isNull()
      embeddedPromise.ensureAllEventsConsumed()
      assertThat((embedded.getCompleted() as ReadableMap).getString("status")).isEqualTo("completed")
      assertThat(sheet.isCompleted).isFalse()

      val sheetPromise = FakePromise()
      module.customPaymentMethodResultCallback(
        JavaOnlyMap.of("status", "canceled", "confirmSurfaceId", "payment-sheet-1"),
        sheetPromise,
      )
      assertThat(sheetPromise.resolveCalls.awaitItem().value).isNull()
      sheetPromise.ensureAllEventsConsumed()
      assertThat((sheet.getCompleted() as ReadableMap).getString("status")).isEqualTo("canceled")
    }
  }

  @Test
  fun handleNextAction_leavesThePaymentSheetRegistered() = runTest {
    val context = RuntimeEnvironment.getApplication()
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    StripeClientHolder.clear()
    try {
      runWithModule { module ->
        val sheet = mock(PaymentSheetManager::class.java)
        ReflectionHelpers.setField(module, "paymentSheetManager", sheet)
        val promise = FakePromise()
        try {
          module.handleNextAction("pi_1_secret_2", null, null, promise)
        } catch (error: IllegalStateException) {
          assertThat(error.message).contains("Stripe has not been initialized")
        }
        org.mockito.Mockito.verify(sheet, org.mockito.Mockito.never()).destroy()
      }
    } finally {
      if (savedStripe != null && savedKey != null) {
        StripeClientHolder.install(context, savedStripe, savedKey, savedAccount)
      } else {
        StripeClientHolder.clear()
      }
    }
  }

  @Test
  fun customerAdapterFetch_lateAnswerDoesNotCompleteTheNewerSheet() = runTest {
    runWithModule { module ->
      val older = CompletableDeferred<List<PaymentMethod>>()
      val newer = CompletableDeferred<List<PaymentMethod>>()
      val olderOwner = Any()
      val newerOwner = Any()
      module.customerAdapterResults.beginFetch(olderOwner, older)
      module.customerAdapterResults.drop(olderOwner)
      assertThat(older.complete(emptyList())).isFalse()
      module.customerAdapterResults.beginFetch(newerOwner, newer)
      assertThat(newer.isCompleted).isFalse()

      val current = FakePromise()
      module.customerAdapterFetchPaymentMethodsCallback(bridgePaymentMethodArray("pm_new"), current)
      val resolved = current.resolveCalls.awaitItem().value as ReadableMap
      assertThat(resolved.hasKey("error")).isFalse()
      current.ensureAllEventsConsumed()
      assertThat(newer.getCompleted().map { it.id }).containsExactly("pm_new")
      assertThat(older.isCancelled).isTrue()

      val late = FakePromise()
      module.customerAdapterFetchPaymentMethodsCallback(bridgePaymentMethodArray("pm_old"), late)
      val lateError = late.resolveCalls.awaitItem().value as ReadableMap
      assertThat(lateError.getMap("error")?.getString("code")).isEqualTo("Failed")
      late.ensureAllEventsConsumed()
      assertThat(newer.getCompleted().map { it.id }).containsExactly("pm_new")
    }
  }

  @Test
  fun customerAdapterCallbackFailed_afterDropFailsTheLiveSheet() = runTest {
    runWithModule { module ->
      val older = CompletableDeferred<List<PaymentMethod>>()
      val newer = CompletableDeferred<List<PaymentMethod>>()
      val olderOwner = Any()
      val newerOwner = Any()
      module.customerAdapterResults.beginFetch(olderOwner, older)
      module.customerAdapterResults.drop(olderOwner)
      module.customerAdapterResults.beginFetch(newerOwner, newer)

      val failed = FakePromise()
      module.customerAdapterCallbackFailed("fetchPaymentMethods", "fetch failed", failed)
      val resolved = failed.resolveCalls.awaitItem().value as ReadableMap
      assertThat(resolved.hasKey("error")).isFalse()
      failed.ensureAllEventsConsumed()
      assertThat(newer.getCompletionExceptionOrNull()?.message).isEqualTo("fetch failed")
      assertThat(older.isCancelled).isTrue()
      assertThat(older.getCompletionExceptionOrNull()?.message).isNotEqualTo("fetch failed")
    }
  }

  @Test
  fun clientSecretProviderSetupIntentClientSecretCallback_resolvesTheJsPromise() = runTest {
    runWithModule { module ->
      val manager = mock(CustomerSheetManager::class.java)
      val provider = mock(com.reactnativestripesdk.ReactNativeCustomerSessionProvider::class.java)
      val deferred = CompletableDeferred<String>()
      `when`(manager.customerSessionProvider).thenReturn(provider)
      `when`(provider.provideSetupIntentClientSecretCallback).thenReturn(deferred)
      ReflectionHelpers.setField(module, "customerSheetManager", manager)

      val promise = FakePromise()
      module.clientSecretProviderSetupIntentClientSecretCallback("seti_123_secret_456", promise)
      assertThat(deferred.isCompleted).isTrue()
      assertThat(deferred.getCompleted()).isEqualTo("seti_123_secret_456")
      val resolved = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(resolved.hasKey("error")).isFalse()
      promise.ensureAllEventsConsumed()
    }
  }

  /**
   * [com.facebook.react.bridge.BaseJavaModule.getReactApplicationContext] is protected.
   * Read the field the module was constructed with. Reflecting the getter can resolve a
   * different method, and the launcher would then listen on a context the module does not use.
   */
  private fun StripeSdkModule.hostReactContext(): ReactApplicationContext =
    ReflectionHelpers.getField(this, "mReactApplicationContext")

  private fun armPaymentLauncher(
    module: StripeSdkModule,
    host: android.app.Activity? = null,
  ): Pair<PaymentLauncherManager, FakePromise> {
    val launcher = PaymentLauncherManager(module.hostReactContext())
    val promise = FakePromise()
    ReflectionHelpers.setField(launcher, "promise", promise)
    ReflectionHelpers.setField(module, "paymentLauncherManager", launcher)
    if (host != null) launcher.observeHostLifecycle(host)
    return launcher to promise
  }

  private suspend fun assertAnotherConfirmCanStart(module: StripeSdkModule) {
    val promise = FakePromise()
    withInstalledClient(CONFIRM_CLIENT_KEY) {
      module.confirmPayment(
        "pi_next_secret_next",
        JavaOnlyMap.of("paymentMethodType", "Card"),
        JavaOnlyMap(),
        null,
        promise,
      )
    }
    val error = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(error.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(error.getMap("error")?.getString("message")).isEqualTo("Card details not complete")
    promise.ensureAllEventsConsumed()
    assertThat(ReflectionHelpers.getField<PaymentLauncherManager?>(module, "paymentLauncherManager")).isNull()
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
    const val CONFIRM_CLIENT_KEY = "pk_test_confirm_payment"
  }

  /**
   * Production [com.facebook.react.bridge.ReadableNativeArray.toArrayList] turns each map into a
   * [HashMap]. [com.facebook.react.bridge.JavaOnlyMap] does not, and the fetch callback casts to
   * [HashMap].
   */
  private fun bridgePaymentMethodArray(id: String): ReadableArray {
    val array = JavaOnlyArray()
    array.pushMap(paymentMethodMap(id))
    return object : ReadableArray by array {
      override fun toArrayList(): java.util.ArrayList<Any?> {
        val converted = java.util.ArrayList<Any?>()
        array.toArrayList().forEach { converted.add(deepBridgeValue(it)) }
        return converted
      }
    }
  }

  private fun deepBridgeValue(value: Any?): Any? =
    when (value) {
      is ReadableMap -> {
        val copy = HashMap<String, Any?>()
        value.toHashMap().forEach { (key, nested) -> copy[key] = deepBridgeValue(nested) }
        copy
      }
      is ReadableArray -> {
        val copy = java.util.ArrayList<Any?>()
        value.toArrayList().forEach { copy.add(deepBridgeValue(it)) }
        copy
      }
      else -> value
    }

  private fun paymentMethodMap(id: String = "pm_123"): JavaOnlyMap =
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
