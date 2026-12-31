@file:OptIn(LinkControllerPreview::class)

package com.reactnativestripesdk

import android.graphics.drawable.ColorDrawable
import android.os.Looper
import androidx.activity.ComponentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.stripe.android.link.LinkController
import com.stripe.android.link.LinkControllerPreview
import com.stripe.android.model.PaymentMethod
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.doThrow
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockingDetails
import org.mockito.Mockito.verify
import org.mockito.invocation.Invocation
import org.mockito.invocation.InvocationOnMock
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.util.ReflectionHelpers
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.coroutines.Continuation
import kotlin.coroutines.intrinsics.COROUTINE_SUSPENDED
import kotlin.coroutines.resume

@RunWith(RobolectricTestRunner::class)
class LinkControllerManagerTest {
  @Test
  fun presentAndConfirmDoNotReplaceAPendingPromise() = runTest {
    val manager = manager()
    val presenter = mock(LinkController.Presenter::class.java)
    ReflectionHelpers.setField(manager, "linkPresenter", presenter)

    val firstPresent = FakePromise()
    manager.present(firstPresent)
    val secondPresent = FakePromise()
    manager.present(secondPresent)
    val presentError = secondPresent.resolveCalls.awaitItem().value as ReadableMap
    assertThat(presentError.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(presentError.getMap("error")?.getString("message"))
      .isEqualTo(LINK_PRESENT_IN_PROGRESS_ERROR)
    secondPresent.ensureAllEventsConsumed()
    firstPresent.ensureAllEventsConsumed()
    verify(presenter).present()

    val firstConfirm = FakePromise()
    manager.confirmSetupIntent("seti_1_secret_2", firstConfirm)
    val secondConfirm = FakePromise()
    manager.confirmSetupIntent("seti_3_secret_4", secondConfirm)
    val confirmError = secondConfirm.resolveCalls.awaitItem().value as ReadableMap
    assertThat(confirmError.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(confirmError.getMap("error")?.getString("message"))
      .isEqualTo(LINK_CONFIRM_IN_PROGRESS_ERROR)
    secondConfirm.ensureAllEventsConsumed()
    firstConfirm.ensureAllEventsConsumed()
    verify(presenter).confirmSetupIntent("seti_1_secret_2")

    manager.destroy()
    val destroyedPresent = firstPresent.resolveCalls.awaitItem().value as ReadableMap
    val destroyedConfirm = firstConfirm.resolveCalls.awaitItem().value as ReadableMap
    assertThat(destroyedPresent.getMap("error")?.getString("message"))
      .isEqualTo(LINK_CONTROLLER_DESTROYED_ERROR)
    assertThat(destroyedConfirm.getMap("error")?.getString("message"))
      .isEqualTo(LINK_CONFIRM_UNKNOWN_ERROR)
    firstPresent.ensureAllEventsConsumed()
    firstConfirm.ensureAllEventsConsumed()
  }

  @Test
  fun aLatePresentResultResolvesWhenTheControllerIsAlreadyGone() = runTest {
    val manager = manager()
    val promise = FakePromise()
    ReflectionHelpers.setField(manager, "presentPromise", promise)
    ReflectionHelpers.setField(manager, "linkController", null)
    val paymentMethod =
      PaymentMethod.fromJson(
        JSONObject()
          .put("id", "pm_late")
          .put("object", "payment_method")
          .put("type", "card"),
      )
    manager.handlePresentResult(completedPresentResult(requireNotNull(paymentMethod)))

    val result = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("paymentMethod")?.getString("id")).isEqualTo("pm_late")
    promise.ensureAllEventsConsumed()
  }

  @Test
  fun presentThatThrowsSettlesAndAllowsALaterPresent() = runTest {
    val manager = manager()
    val presenter = mock(LinkController.Presenter::class.java)
    doThrow(IllegalStateException("present failed")).`when`(presenter).present()
    ReflectionHelpers.setField(manager, "linkPresenter", presenter)

    val first = FakePromise()
    manager.present(first)
    val error = first.resolveCalls.awaitItem().value as ReadableMap
    assertThat(error.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(error.getMap("error")?.getString("message")).isEqualTo("present failed")
    first.ensureAllEventsConsumed()

    val second = FakePromise()
    manager.present(second)
    val secondError = second.resolveCalls.awaitItem().value as ReadableMap
    assertThat(secondError.getMap("error")?.getString("message")).isEqualTo("present failed")
    second.ensureAllEventsConsumed()
    verify(presenter, org.mockito.Mockito.times(2)).present()
  }

  @Test
  fun confirmThatThrowsSettlesAndAllowsALaterConfirm() = runTest {
    val manager = manager()
    val presenter = mock(LinkController.Presenter::class.java)
    doThrow(IllegalStateException("confirm failed")).`when`(presenter).confirmSetupIntent("seti_1_secret_2")
    ReflectionHelpers.setField(manager, "linkPresenter", presenter)

    val first = FakePromise()
    manager.confirmSetupIntent("seti_1_secret_2", first)
    val error = first.resolveCalls.awaitItem().value as ReadableMap
    assertThat(error.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(error.getMap("error")?.getString("message")).isEqualTo("confirm failed")
    first.ensureAllEventsConsumed()

    val second = FakePromise()
    manager.confirmSetupIntent("seti_1_secret_2", second)
    val secondError = second.resolveCalls.awaitItem().value as ReadableMap
    assertThat(secondError.getMap("error")?.getString("message")).isEqualTo("confirm failed")
    second.ensureAllEventsConsumed()
    verify(presenter, org.mockito.Mockito.times(2)).confirmSetupIntent("seti_1_secret_2")
  }

  @Test
  fun hostDestroySettlesAPendingPresent() = runTest {
    val fixture = configuredFixture()
    val promise = FakePromise()
    try {
      fixture.manager.present(promise)
      fixture.host.pause().stop().destroy()
      shadowOf(Looper.getMainLooper()).idle()

      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message")).isEqualTo(LINK_CONTROLLER_DESTROYED_ERROR)
      promise.ensureAllEventsConsumed()

      val later = FakePromise()
      fixture.manager.present(later)
      val laterResult = later.resolveCalls.awaitItem().value as ReadableMap
      assertThat(laterResult.getMap("error")?.getString("message"))
        .isEqualTo(LINK_CONTROLLER_NOT_INITIALIZED_ERROR)
      later.ensureAllEventsConsumed()
    } finally {
      fixture.close()
    }
  }

  @Test
  fun hostDestroySettlesAPendingConfirm() = runTest {
    val fixture = configuredFixture()
    val promise = FakePromise()
    try {
      fixture.manager.confirmSetupIntent("seti_1_secret_2", promise)
      fixture.host.pause().stop().destroy()
      shadowOf(Looper.getMainLooper()).idle()

      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message")).isEqualTo(LINK_CONFIRM_UNKNOWN_ERROR)
      promise.ensureAllEventsConsumed()

      val later = FakePromise()
      fixture.manager.confirmSetupIntent("seti_1_secret_2", later)
      val laterResult = later.resolveCalls.awaitItem().value as ReadableMap
      assertThat(laterResult.getMap("error")?.getString("message"))
        .isEqualTo(LINK_CONTROLLER_NOT_INITIALIZED_ERROR)
      later.ensureAllEventsConsumed()
    } finally {
      fixture.close()
    }
  }

  @Test
  fun destroyingALaterActivityLeavesTheOpenPresentAlone() = runTest {
    val fixture = configuredFixture()
    val other = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val promise = FakePromise()
    try {
      fixture.context.onHostResume(other.get())
      fixture.manager.present(promise)
      other.pause().stop().destroy()
      shadowOf(Looper.getMainLooper()).idle()

      promise.ensureAllEventsConsumed()
      assertThat(ReflectionHelpers.getField<Any?>(fixture.manager, "linkPresenter")).isNotNull()
      assertThat(ReflectionHelpers.getField<Any?>(fixture.manager, "presentPromise")).isSameInstanceAs(promise)
    } finally {
      fixture.close()
      if (!other.get().isDestroyed) {
        other.pause().stop().destroy()
      }
    }
  }

  @Test
  @OptIn(LinkControllerPreview::class)
  fun configureThatFinishesAfterDestroyDoesNotCreateAPresenter() = runTest {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(host.get())
    val manager = LinkControllerManager(context, "pk_test_link", null)
    lateinit var continuation: Continuation<Result<Unit>>
    val controller =
      mock(LinkController::class.java) { invocation ->
        val suspended = continuationArgument(invocation)
        if (suspended != null) {
          @Suppress("UNCHECKED_CAST")
          continuation = suspended as Continuation<Result<Unit>>
          COROUTINE_SUSPENDED
        } else {
          RETURNS_DEFAULTS.answer(invocation)
        }
      }
    ReflectionHelpers.setField(manager, "linkController", controller)
    val promise = FakePromise()
    try {
      manager.configure(JavaOnlyMap.of("merchantDisplayName", "Example Ltd."), promise::resolve)
      shadowOf(Looper.getMainLooper()).idle()
      manager.destroy()
      continuation.resume(Result.success(Unit))
      shadowOf(Looper.getMainLooper()).idle()

      val result = promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
      assertThat(result.getMap("error")?.getString("message")).isEqualTo(LINK_CONTROLLER_DESTROYED_ERROR)
      assertThat(mockingDetails(controller).invocations.map { it.method.name }).doesNotContain("createPresenter")
      promise.ensureAllEventsConsumed()
    } finally {
      if (!host.get().isDestroyed) {
        host.pause().stop().destroy()
      }
    }
  }

  @Test
  @OptIn(LinkControllerPreview::class)
  fun destroySettlesAPresentPromiseWaitingOnItsPreview() = runTest {
    val fixture = previewFixture()
    try {
      fixture.manager.present(fixture.promise)
      fixture.manager.handlePresentResult(completedPaymentMethod())
      fixture.manager.destroy()
      shadowOf(Looper.getMainLooper()).idle()

      val result = fixture.promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("error")?.getString("message")).isEqualTo(LINK_CONTROLLER_DESTROYED_ERROR)
      fixture.promise.ensureAllEventsConsumed()
    } finally {
      fixture.close()
    }
  }

  @Test
  @OptIn(LinkControllerPreview::class)
  fun aCanceledPreviewStillReturnsThePaymentMethod() = runTest {
    val fixture = previewFixture()
    try {
      fixture.manager.present(fixture.promise)
      fixture.manager.handlePresentResult(completedPaymentMethod())
      val previewJob = checkNotNull(ReflectionHelpers.getField<Job>(fixture.manager, "presentPreview"))
      val finished = CountDownLatch(1)
      previewJob.invokeOnCompletion { finished.countDown() }
      fixture.host.pause().stop().destroy()
      shadowOf(Looper.getMainLooper()).idle()
      pumpMainLooperUntil(finished)

      val result = fixture.promise.resolveCalls.awaitItem().value as ReadableMap
      assertThat(result.getMap("paymentMethod")?.getString("id")).isEqualTo("pm_preview")
      fixture.promise.ensureAllEventsConsumed()
    } finally {
      fixture.close()
    }
  }

  @Test
  fun configureWithoutAnActivitySettlesFailed() = runTest {
    val manager = manager()
    val promise = FakePromise()
    manager.configure(JavaOnlyMap.of("merchantDisplayName", "Example Ltd."), promise::resolve)
    val result = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("code")).isEqualTo("Failed")
    assertThat(result.getMap("error")?.getString("message")).isEqualTo(LINK_CONFIGURE_INTERRUPTED_ERROR)
    promise.ensureAllEventsConsumed()
  }

  @OptIn(LinkControllerPreview::class)
  private fun configuredFixture(): ConfiguredFixture {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(host.get())
    val manager = LinkControllerManager(context, "pk_test_link", null)
    val presenter = mock(LinkController.Presenter::class.java)
    val controller = recordingController(presenter)
    ReflectionHelpers.setField(manager, "linkController", controller)
    val configured = FakePromise()
    manager.configure(JavaOnlyMap.of("merchantDisplayName", "Example Ltd."), configured::resolve)
    shadowOf(Looper.getMainLooper()).idle()
    return ConfiguredFixture(context, host, manager)
  }

  @OptIn(LinkControllerPreview::class)
  private fun previewFixture(): PreviewFixture {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val host = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    context.onHostResume(host.get())
    val manager = LinkControllerManager(context, "pk_test_link", null)
    val preview =
      mock(LinkController.PaymentMethodPreview::class.java) { invocation ->
        when (invocation.method.name) {
          "getLabel", "label" -> "Link"
          "getIcon", "icon" -> ColorDrawable()
          "getSublabel", "sublabel" -> null
          else -> RETURNS_DEFAULTS.answer(invocation)
        }
      }
    val presenter = mock(LinkController.Presenter::class.java)
    val controller = recordingController(presenter, preview)
    ReflectionHelpers.setField(manager, "linkController", controller)
    val configured = FakePromise()
    manager.configure(JavaOnlyMap.of("merchantDisplayName", "Example Ltd."), configured::resolve)
    shadowOf(Looper.getMainLooper()).idle()
    return PreviewFixture(host, manager, FakePromise())
  }

  @OptIn(LinkControllerPreview::class)
  private fun recordingController(
    presenter: LinkController.Presenter,
    preview: LinkController.PaymentMethodPreview? = null,
  ): LinkController =
    mock(LinkController::class.java) { invocation ->
      when {
        invocation.method.name.startsWith("configure") -> Result.success(Unit)
        invocation.method.name.contains("createPresenter") -> presenter
        preview != null &&
          (invocation.method.name == "getPaymentMethodPreview" || invocation.method.name == "paymentMethodPreview") ->
          MutableStateFlow(preview)
        else -> RETURNS_DEFAULTS.answer(invocation)
      }
    }

  private fun completedPaymentMethod(): LinkController.PresentResult.Completed {
    val paymentMethod =
      PaymentMethod.fromJson(
        JSONObject()
          .put("id", "pm_preview")
          .put("object", "payment_method")
          .put("type", "card"),
      )
    return completedPresentResult(requireNotNull(paymentMethod))
  }

  private fun completedPresentResult(paymentMethod: PaymentMethod): LinkController.PresentResult.Completed {
    val completedClass = LinkController.PresentResult.Completed::class.java
    val constructor =
      completedClass.declaredConstructors.firstOrNull { candidate ->
        candidate.parameterTypes.size == 1 &&
          candidate.parameterTypes[0].isAssignableFrom(PaymentMethod::class.java)
      } ?: completedClass.getDeclaredConstructor(PaymentMethod::class.java)
    constructor.isAccessible = true
    val result = constructor.newInstance(paymentMethod)
    check(result is LinkController.PresentResult.Completed) {
      "Reflective ${result.javaClass.name} is not PresentResult.Completed."
    }
    return result
  }

  private fun continuationArgument(invocation: InvocationOnMock): Any? {
    val raw = (invocation as? Invocation)?.rawArguments?.asList().orEmpty()
    return (invocation.arguments.asList() + raw).lastOrNull { it is Continuation<*> }
  }

  private fun pumpMainLooperUntil(done: CountDownLatch) {
    var waiterError: Throwable? = null
    val waiter =
      Thread {
        try {
          if (!done.await(5, TimeUnit.SECONDS)) {
            waiterError = IllegalStateException("Link preview job did not finish.")
          }
        } catch (error: Throwable) {
          waiterError = error
        }
      }
    waiter.start()
    while (waiter.isAlive) {
      shadowOf(Looper.getMainLooper()).idle()
      Thread.sleep(10)
    }
    waiter.join()
    waiterError?.let { throw it }
  }

  private class ConfiguredFixture(
    val context: BridgeReactContext,
    val host: ActivityController<ComponentActivity>,
    val manager: LinkControllerManager,
  ) {
    fun close() {
      if (!host.get().isDestroyed) {
        host.pause().stop().destroy()
      }
    }
  }

  private class PreviewFixture(
    val host: ActivityController<ComponentActivity>,
    val manager: LinkControllerManager,
    val promise: FakePromise,
  ) {
    fun close() {
      if (!host.get().isDestroyed) {
        host.pause().stop().destroy()
      }
    }
  }

  private fun manager(): LinkControllerManager =
    LinkControllerManager(
      BridgeReactContext(RuntimeEnvironment.getApplication()),
      "pk_test_link",
      null,
    )
}
