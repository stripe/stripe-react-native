@file:OptIn(LinkControllerPreview::class)

package com.reactnativestripesdk

import android.os.Looper
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.ReadableMap
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.Stripe
import com.stripe.android.link.LinkController
import com.stripe.android.link.LinkControllerPreview
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.Mockito.RETURNS_DEFAULTS
import org.mockito.Mockito.mock
import org.mockito.Mockito.mockConstruction
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import kotlin.coroutines.Continuation
import kotlin.coroutines.intrinsics.COROUTINE_SUSPENDED
import kotlin.coroutines.resume

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class StripePaymentsModuleLinkControllerTest {
  private lateinit var context: BridgeReactContext
  private lateinit var module: StripePaymentsModule

  @Before
  fun setUpLinkModule() {
    val application = RuntimeEnvironment.getApplication()
    StripeClientHolder.clear()
    context = BridgeReactContext(application)
    module = StripePaymentsModule(context)
    StripeClientHolder.install(
      application,
      Stripe(application, "pk_test_link_module"),
      "pk_test_link_module",
      null,
    )
  }

  @After
  fun tearDownLinkModule() {
    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()
    context.destroy()
    StripeClientHolder.clear()
  }

  @Test
  fun invalidateDestroysTheOpenLinkControllerManager() = runTest {
    val manager = LinkControllerManager(context, "pk_test_invalidate", null)
    val presentPromise = FakePromise()
    val confirmPromise = FakePromise()
    ReflectionHelpers.setField(module, "linkControllerManager", manager)
    ReflectionHelpers.setField(manager, "presentPromise", presentPromise)
    ReflectionHelpers.setField(manager, "confirmSetupIntentPromise", confirmPromise)

    module.invalidate()
    shadowOf(Looper.getMainLooper()).idle()

    val present = presentPromise.resolveCalls.awaitItem().value as ReadableMap
    val confirm = confirmPromise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(present.getMap("error")?.getString("message")).isEqualTo(LINK_CONTROLLER_DESTROYED_ERROR)
    assertThat(confirm.getMap("error")?.getString("message")).isEqualTo(LINK_CONFIRM_UNKNOWN_ERROR)
    presentPromise.ensureAllEventsConsumed()
    confirmPromise.ensureAllEventsConsumed()
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
      .isNull()
  }

  @Test
  fun aFailedInitKeepsTheCurrentManager() = runTest {
    val current = LinkControllerManager(context, "pk_test_link_module", null)
    val presentPromise = FakePromise()
    ReflectionHelpers.setField(module, "linkControllerManager", current)
    ReflectionHelpers.setField(current, "presentPromise", presentPromise)

    val promise = FakePromise()
    module.initLinkController(JavaOnlyMap.of("merchantDisplayName", "Example Ltd."), null, promise)
    shadowOf(Looper.getMainLooper()).idle()

    val result = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("message")).isEqualTo(LINK_CONFIGURE_INTERRUPTED_ERROR)
    promise.ensureAllEventsConsumed()
    presentPromise.ensureAllEventsConsumed()
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
      .isSameInstanceAs(current)
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "pendingLinkControllerManager"))
      .isNull()
    assertThat(ReflectionHelpers.getField<Any?>(current, "presentPromise")).isSameInstanceAs(presentPromise)
  }

  @Test
  fun aBadInitDoesNotCancelAPendingInit() = runTest {
    val pending = LinkControllerManager(context, "pk_test_link_module", null)
    val pendingConfigure = FakePromise()
    ReflectionHelpers.setField(module, "pendingLinkControllerManager", pending)
    ReflectionHelpers.setField(pending, "configureSettle") { value: Any? -> pendingConfigure.resolve(value) }

    val second = FakePromise()
    module.initLinkController(JavaOnlyMap.of("email", "jenny@example.com"), null, second)
    shadowOf(Looper.getMainLooper()).idle()

    val secondResult = second.resolveCalls.awaitItem().value as ReadableMap
    assertThat(secondResult.getMap("error")?.getString("message")).isEqualTo("merchantDisplayName is required.")
    second.ensureAllEventsConsumed()
    pendingConfigure.ensureAllEventsConsumed()
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "pendingLinkControllerManager"))
      .isSameInstanceAs(pending)
  }

  @Test
  @OptIn(LinkControllerPreview::class)
  fun aNewInitKeepsTheCurrentManagerUntilTheNewOneSucceeds() = runTest {
    module.bindInstalledClient()
    shadowOf(Looper.getMainLooper()).idle()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    context.onHostResume(host.get())
    val first = hangingController()
    val second = hangingController()
    var builds = 0
    mockConstruction(LinkController.Builder::class.java) { mock, _ ->
      org.mockito.Mockito.`when`(mock.build()).thenAnswer {
        builds += 1
        if (builds == 1) first.controller else second.controller
      }
    }.use {
      try {
        val firstPromise = FakePromise()
        module.initLinkController(JavaOnlyMap.of("merchantDisplayName", "First Ltd."), null, firstPromise)
        shadowOf(Looper.getMainLooper()).idle()
        val firstPending =
          checkNotNull(ReflectionHelpers.getField<LinkControllerManager?>(module, "pendingLinkControllerManager"))
        first.continuation.resume(Result.success(Unit))
        shadowOf(Looper.getMainLooper()).idle()
        firstPromise.resolveCalls.awaitItem()
        firstPromise.ensureAllEventsConsumed()
        assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
          .isSameInstanceAs(firstPending)

        val secondPromise = FakePromise()
        module.initLinkController(JavaOnlyMap.of("merchantDisplayName", "Second Ltd."), null, secondPromise)
        shadowOf(Looper.getMainLooper()).idle()
        assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
          .isSameInstanceAs(firstPending)
        val secondPending =
          checkNotNull(ReflectionHelpers.getField<LinkControllerManager?>(module, "pendingLinkControllerManager"))
        assertThat(secondPending).isNotSameInstanceAs(firstPending)

        second.continuation.resume(Result.success(Unit))
        shadowOf(Looper.getMainLooper()).idle()
        secondPromise.resolveCalls.awaitItem()
        secondPromise.ensureAllEventsConsumed()
        assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
          .isSameInstanceAs(secondPending)
      } finally {
        if (!host.get().isDestroyed) {
          host.pause().stop().destroy()
        }
      }
    }
  }

  @Test
  @OptIn(LinkControllerPreview::class)
  fun aNewerInitSettlesThePendingInit() = runTest {
    module.bindInstalledClient()
    shadowOf(Looper.getMainLooper()).idle()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    context.onHostResume(host.get())
    val first = hangingController()
    val second = hangingController()
    var builds = 0
    mockConstruction(LinkController.Builder::class.java) { mock, _ ->
      org.mockito.Mockito.`when`(mock.build()).thenAnswer {
        builds += 1
        if (builds == 1) first.controller else second.controller
      }
    }.use {
      try {
        val firstPromise = FakePromise()
        module.initLinkController(JavaOnlyMap.of("merchantDisplayName", "First Ltd."), null, firstPromise)
        shadowOf(Looper.getMainLooper()).idle()

        val secondPromise = FakePromise()
        module.initLinkController(JavaOnlyMap.of("merchantDisplayName", "Second Ltd."), null, secondPromise)
        shadowOf(Looper.getMainLooper()).idle()

        val firstResult = firstPromise.resolveCalls.awaitItem().value as ReadableMap
        assertThat(firstResult.getMap("error")?.getString("code")).isEqualTo("Failed")
        firstPromise.ensureAllEventsConsumed()
        secondPromise.ensureAllEventsConsumed()
      } finally {
        if (!host.get().isDestroyed) {
          host.pause().stop().destroy()
        }
      }
    }
  }

  @Test
  fun aPassedClientSetsTheLinkConfigurationKeyAndAccount() = runTest {
    module.bindInstalledClient()
    shadowOf(Looper.getMainLooper()).idle()
    val host = Robolectric.buildActivity(FragmentActivity::class.java).setup()
    context.onHostResume(host.get())
    val hanging = hangingController()
    mockConstruction(LinkController.Builder::class.java) { mock, _ ->
      org.mockito.Mockito.`when`(mock.build()).thenReturn(hanging.controller)
    }.use {
      try {
        val promise = FakePromise()
        module.initLinkController(
          JavaOnlyMap.of("merchantDisplayName", "Example Ltd."),
          JavaOnlyMap.of("publishableKey", "pk_call_link", "stripeAccountId", "acct_call"),
          promise,
        )
        shadowOf(Looper.getMainLooper()).idle()
        val pending =
          checkNotNull(ReflectionHelpers.getField<LinkControllerManager?>(module, "pendingLinkControllerManager"))
        assertThat(ReflectionHelpers.getField<String>(pending, "publishableKey")).isEqualTo("pk_call_link")
        assertThat(ReflectionHelpers.getField<String>(pending, "stripeAccountId")).isEqualTo("acct_call")
        pending.destroy()
        promise.resolveCalls.awaitItem()
        promise.ensureAllEventsConsumed()
      } finally {
        if (!host.get().isDestroyed) {
          host.pause().stop().destroy()
        }
      }
    }
  }

  @Test
  fun confirmWithADifferentClientResolvesClientMismatch() = runTest {
    module.bindInstalledClient()
    shadowOf(Looper.getMainLooper()).idle()
    val current = LinkControllerManager(context, "pk_test_link_module", null)
    ReflectionHelpers.setField(module, "linkControllerManager", current)

    val promise = FakePromise()
    module.confirmLinkControllerSetupIntent(
      JavaOnlyMap.of("clientSecret", "seti_123_secret_456"),
      JavaOnlyMap.of("publishableKey", "pk_other_link"),
      promise,
    )
    shadowOf(Looper.getMainLooper()).idle()

    val result = promise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(result.getMap("error")?.getString("stripeErrorCode")).isEqualTo("client_mismatch")
    promise.ensureAllEventsConsumed()
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
      .isSameInstanceAs(current)
  }

  @Test
  fun destroyLinkControllerLeavesAPendingInitAlone() = runTest {
    val current = LinkControllerManager(context, "pk_test_link_module", null)
    val pending = LinkControllerManager(context, "pk_test_link_module", null)
    ReflectionHelpers.setField(module, "linkControllerManager", current)
    ReflectionHelpers.setField(module, "pendingLinkControllerManager", pending)

    val promise = FakePromise()
    module.destroyLinkController(promise)
    shadowOf(Looper.getMainLooper()).idle()

    promise.resolveCalls.awaitItem()
    promise.ensureAllEventsConsumed()
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
      .isNull()
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "pendingLinkControllerManager"))
      .isSameInstanceAs(pending)
  }

  @Test
  fun destroyLinkControllerSettlesAPendingPresentAndClearsTheManager() = runTest {
    val current = LinkControllerManager(context, "pk_test_link_module", null)
    val presentPromise = FakePromise()
    ReflectionHelpers.setField(module, "linkControllerManager", current)
    ReflectionHelpers.setField(current, "presentPromise", presentPromise)

    val promise = FakePromise()
    module.destroyLinkController(promise)
    shadowOf(Looper.getMainLooper()).idle()

    val present = presentPromise.resolveCalls.awaitItem().value as ReadableMap
    assertThat(present.getMap("error")?.getString("message")).isEqualTo(LINK_CONTROLLER_DESTROYED_ERROR)
    presentPromise.ensureAllEventsConsumed()
    promise.resolveCalls.awaitItem()
    promise.ensureAllEventsConsumed()
    assertThat(ReflectionHelpers.getField<LinkControllerManager?>(module, "linkControllerManager"))
      .isNull()
  }

  @OptIn(LinkControllerPreview::class)
  private fun hangingController(): HangingController {
    lateinit var continuation: Continuation<Result<Unit>>
    val presenter = mock(LinkController.Presenter::class.java)
    val controller =
      mock(LinkController::class.java) { invocation ->
        val suspended = continuationArgument(invocation)
        when {
          suspended != null -> {
            @Suppress("UNCHECKED_CAST")
            continuation = suspended as Continuation<Result<Unit>>
            COROUTINE_SUSPENDED
          }
          invocation.method.name.contains("createPresenter") -> presenter
          else -> RETURNS_DEFAULTS.answer(invocation)
        }
      }
    return HangingController(controller) { continuation }
  }

  private fun continuationArgument(invocation: org.mockito.invocation.InvocationOnMock): Any? {
    val raw = (invocation as? org.mockito.invocation.Invocation)?.rawArguments?.asList().orEmpty()
    return (invocation.arguments.asList() + raw).lastOrNull { it is Continuation<*> }
  }

  private class HangingController(
    val controller: LinkController,
    private val continuationProvider: () -> Continuation<Result<Unit>>,
  ) {
    val continuation: Continuation<Result<Unit>>
      get() = continuationProvider()
  }
}
