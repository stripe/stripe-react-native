package com.reactnativestripesdk

import android.app.Activity
import android.os.Bundle
import android.os.Looper
import android.view.ContextThemeWrapper
import android.view.View
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.uimanager.ThemedReactContext
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.addresssheet.AddressSheetView
import com.reactnativestripesdk.pushprovisioning.AddToWalletButtonView
import com.reactnativestripesdk.pushprovisioning.PushProvisioningProxy
import com.stripe.android.Stripe
import com.stripe.android.testing.FakeStripeActivity
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import org.robolectric.util.ReflectionHelpers.ClassParameter
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@LooperMode(LooperMode.Mode.PAUSED)
class StripeSdkModuleLifecycleTest {
  @Test
  fun initializingWithoutAnActivityRegistersTheRecreationCallback() = runScenario {
    val fixture = newModule()
    assertThat(fixture.context.currentActivity).isNull()
    fixture.initialize()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun reinitializingWithoutAnActivityKeepsASingleRegistration() = runScenario {
    val fixture = newModule(reactActivity())
    fixture.initialize()
    fixture.clearHost()

    fixture.initialize()
    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun invalidatingWithoutAnActivityUnregistersTheCallback() = runScenario {
    val fixture = newModule(reactActivity())
    fixture.initialize()
    fixture.clearHost()

    fixture.module.invalidate()
    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.expectNoEvents()
  }

  @Test
  fun invalidatedModuleCannotFinishTheReplacementModulesStripeActivity() = runScenario {
    val originalHost = reactActivity()
    val original = newModule(originalHost)
    original.initialize()
    original.module.invalidate()
    original.clearHost()

    val replacement = newModule(originalHost)
    replacement.initialize()
    replacement.clearHost()
    val restoredHost = reactActivity()
    dispatchActivityCreated(restoredHost, Bundle())
    replacement.context.onHostResume(restoredHost)
    replacement.initialize()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.expectNoEvents()
  }

  @Test
  fun firstHostCreationDoesNotFinishStripeActivities() = runScenario {
    newModule(reactActivity()).initialize()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.expectNoEvents()
  }

  @Test
  fun scopedPaymentSheetInitRegistersTheRecreationCallback() = runScenario {
    val fixture = newModule()
    assertThat(fixture.context.currentActivity).isNull()
    fixture.installScopedClient()
    fixture.initPaymentSheet()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun repeatingScopedPaymentSheetInitKeepsASingleRegistration() = runScenario {
    val fixture = newModule()
    fixture.installScopedClient()
    fixture.initPaymentSheet()
    fixture.initPaymentSheet()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun concurrentFirstBindsKeepASingleRegistration() = runScenario {
    val fixture = newModule()
    fixture.installScopedClient()
    fixture.bindInstalledClientConcurrently()
    shadowOf(Looper.getMainLooper()).idle()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()

    fixture.module.invalidate()
    val leftoverStripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(leftoverStripeActivity)

    leftoverStripeActivity.finishCalls.expectNoEvents()
  }

  @Test
  fun invalidatingAfterScopedPaymentSheetInitUnregistersTheCallback() = runScenario {
    val fixture = newModule()
    fixture.installScopedClient()
    fixture.initPaymentSheet()

    fixture.module.invalidate()
    fixture.paymentsModule.invalidate()
    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.expectNoEvents()
  }

  @Test
  fun rootInitialiseThenScopedBindRegistersEachModuleOnce() = runScenario {
    val fixture = newModule()
    fixture.initialize()
    fixture.installScopedClient()
    fixture.initPaymentSheet()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun scopedCreateCheckoutRegistersTheRecreationCallback() = runScenario {
    val fixture = newModule()
    assertThat(fixture.context.currentActivity).isNull()
    fixture.installScopedClient()
    fixture.createCheckout()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun scopedEmbeddedPaymentElementRegistersTheRecreationCallback() = runScenario {
    val fixture = newModule()
    assertThat(fixture.context.currentActivity).isNull()
    fixture.installScopedClient()
    fixture.configureEmbeddedPaymentElement()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun scopedAddressSheetRegistersTheRecreationCallback() = runScenario {
    val fixture = newModule()
    assertThat(fixture.context.currentActivity).isNull()
    fixture.installScopedClient()
    fixture.showAddressSheet()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun scopedAddToWalletClickRegistersTheRecreationCallback() = runScenario {
    val fixture = newModule()
    assertThat(fixture.context.currentActivity).isNull()
    fixture.installScopedClient()
    fixture.clickAddToWallet()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun scopedOnrampPresentRegistersTheRecreationCallback() = runScenario {
    val fixture = newModule()
    assertThat(fixture.context.currentActivity).isNull()
    fixture.installScopedClient()
    fixture.presentOnramp()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(reactActivity(), Bundle())
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.awaitItem()
  }

  @Test
  fun presentingPaymentSheetAfterRecreationKeepsTheStripeActivityOpen() = runScenario {
    val fixture = newModule()
    fixture.installScopedClient()
    fixture.initPaymentSheet()

    dispatchActivityCreated(reactActivity(), Bundle())
    fixture.presentPaymentSheet()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.expectNoEvents()
  }

  @Test
  fun showingAddressSheetAfterRecreationKeepsTheStripeActivityOpen() = runScenario {
    val fixture = newModule()
    fixture.installScopedClient()
    fixture.initPaymentSheet()

    dispatchActivityCreated(reactActivity(), Bundle())
    fixture.showAddressSheet()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.expectNoEvents()
  }

  @Test
  fun presentingPaymentSheetAfterAddressSheetRecreationKeepsTheStripeActivityOpen() = runScenario {
    val fixture = newModule()
    fixture.installScopedClient()
    fixture.initPaymentSheet()
    fixture.showAddressSheet()

    dispatchActivityCreated(reactActivity(), Bundle())
    fixture.presentPaymentSheet()

    val stripeActivity = stripeActivity()
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.expectNoEvents()
  }

  @Test
  fun openingAuthenticatedWebViewAfterAddressSheetKeepsTheStripeActivityOpen() = runScenario {
    val fixture = newModule(reactActivity())
    fixture.installScopedClient()
    fixture.showAddressSheet()
    fixture.openAuthenticatedWebView()

    dispatchActivityCreated(reactActivity(), Bundle())
    val stripeActivity = stripeActivity()
    dispatchActivityCreated(stripeActivity)

    stripeActivity.finishCalls.expectNoEvents()
  }

  private fun runScenario(block: suspend Scenario.() -> Unit) = runTest {
    val scenario = Scenario()
    val advancedFraudSignalsEnabled = Stripe.advancedFraudSignalsEnabled
    try {
      Stripe.advancedFraudSignalsEnabled = false
      scenario.block()
    } finally {
      try {
        scenario.destroy()
      } finally {
        Stripe.advancedFraudSignalsEnabled = advancedFraudSignalsEnabled
      }
    }
    scenario.ensureAllEventsConsumed()
  }

  private class Scenario {
    private val application = RuntimeEnvironment.getApplication()
    private val fixtures = mutableListOf<ModuleFixture>()
    private val stripeActivities = mutableListOf<FakeStripeActivity>()

    fun newModule(host: ReactActivity? = null): ModuleFixture {
      lateinit var module: StripeSdkModule
      lateinit var paymentsModule: StripePaymentsModule
      val context =
        object : EventDispatcherBridgeReactContext(application) {
          override fun hasActiveReactInstance(): Boolean = true

          override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
            when {
              nativeModuleInterface.isInstance(module) -> nativeModuleInterface.cast(module)
              nativeModuleInterface.isInstance(paymentsModule) -> nativeModuleInterface.cast(paymentsModule)
              else -> null
            }
        }
      module = StripeSdkModule(context)
      paymentsModule = StripePaymentsModule(context)
      return ModuleFixture(context, module, paymentsModule).also {
        fixtures.add(it)
        host?.let(context::onHostResume)
      }
    }

    fun reactActivity(): ReactActivity = Robolectric.buildActivity(FakeReactActivity::class.java).get()

    fun stripeActivity() = FakeStripeActivity().also { stripeActivities.add(it) }

    fun dispatchActivityCreated(activity: Activity, savedInstanceState: Bundle? = null) {
      ReflectionHelpers.callInstanceMethod<Unit>(
        application,
        "dispatchActivityCreated",
        ClassParameter.from(Activity::class.java, activity),
        ClassParameter.from(Bundle::class.java, savedInstanceState),
      )
    }

    fun destroy() {
      fixtures.forEach { fixture ->
        fixture.onrampModules.forEach { it.invalidate() }
        fixture.module.invalidate()
        fixture.paymentsModule.invalidate()
      }
      shadowOf(Looper.getMainLooper()).idle()
      fixtures.forEach {
        it.clearHost()
        it.context.destroy()
      }
      PushProvisioningProxy.resetForTests()
      StripeClientHolder.clear()
    }

    fun ensureAllEventsConsumed() {
      stripeActivities.forEach { it.finishCalls.ensureAllEventsConsumed() }
    }
  }

  private class ModuleFixture(
    val context: BridgeReactContext,
    val module: StripeSdkModule,
    val paymentsModule: StripePaymentsModule,
  ) {
    val onrampModules = mutableListOf<OnrampSdkModule>()

    suspend fun initialize() {
      val promise = FakePromise()
      module.initialise(
        JavaOnlyMap.of("publishableKey", "pk_test_lifecycle", "appInfo", JavaOnlyMap()),
        promise,
      )
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
    }

    fun installScopedClient() {
      val application = RuntimeEnvironment.getApplication()
      StripeClientHolder.install(
        application,
        Stripe(application, "pk_test_lifecycle"),
        "pk_test_lifecycle",
        null,
      )
    }

    fun initPaymentSheet() {
      paymentsModule.initPaymentSheet(
        JavaOnlyMap.of("merchantDisplayName", "Lifecycle"),
        FakePromise(),
      )
      shadowOf(Looper.getMainLooper()).idle()
    }

    fun bindInstalledClientConcurrently() {
      val workers = 8
      val start = CyclicBarrier(workers)
      val pool = Executors.newFixedThreadPool(workers)
      try {
        val futures =
          List(workers) {
            pool.submit {
              start.await(5, TimeUnit.SECONDS)
              module.bindInstalledClient()
            }
          }
        futures.forEach { it.get(5, TimeUnit.SECONDS) }
      } finally {
        pool.shutdownNow()
      }
    }

    fun presentPaymentSheet() {
      paymentsModule.presentPaymentSheet(JavaOnlyMap(), FakePromise())
      shadowOf(Looper.getMainLooper()).idle()
    }

    fun createCheckout() {
      paymentsModule.createCheckout(
        JavaOnlyMap.of("clientSecret", "cs_test_lifecycle"),
        "lifecycle-checkout",
        null,
        false,
        FakePromise(),
      )
      shadowOf(Looper.getMainLooper()).idle()
    }

    fun configureEmbeddedPaymentElement() {
      val manager = EmbeddedPaymentElementViewManager()
      val view = EmbeddedPaymentElementView(themedContext())
      view.configure(
        manager.parseElementConfiguration(
          JavaOnlyMap.of("merchantDisplayName", "Lifecycle"),
          view.context,
        ),
        manager.parseIntentConfiguration(
          JavaOnlyMap.of(
            "mode",
            JavaOnlyMap.of(
              "type",
              "payment",
              "amount",
              1000,
              "currencyCode",
              "usd",
            ),
          ),
        ),
      )
    }

    fun showAddressSheet() {
      val view = AddressSheetView(themedContext())
      view.setVisible(true)
      view.onAfterUpdateTransaction()
      shadowOf(Looper.getMainLooper()).idle()
    }

    suspend fun openAuthenticatedWebView() {
      val promise = FakePromise()
      module.openAuthenticatedWebView("id", "https://example.com", promise)
      shadowOf(Looper.getMainLooper()).idle()
      assertThat(promise.resolveCalls.awaitItem().value).isNull()
      promise.ensureAllEventsConsumed()
    }

    fun clickAddToWallet() {
      val view = AddToWalletButtonView(themedContext())
      view.setCardDetails(JavaOnlyMap.of("description", "Visa 4242"))
      view.setEphemeralKey(
        JavaOnlyMap.of(
          "id",
          "eph_test",
          "object",
          "ephemeral_key",
          "secret",
          "ek_test",
        ),
      )
      view.performClick()
      shadowOf(Looper.getMainLooper()).idle()
    }

    fun presentOnramp() {
      val onramp = OnrampSdkModule(context)
      onrampModules.add(onramp)
      onramp.presentUserAttestation(FakePromise())
      shadowOf(Looper.getMainLooper()).idle()
    }

    private fun themedContext(): ThemedReactContext {
      val application = RuntimeEnvironment.getApplication()
      val themed =
        ContextThemeWrapper(application, com.google.android.material.R.style.Theme_MaterialComponents_Light)
      return ThemedReactContext(context, themed, null, -1)
    }

    fun clearHost() {
      context.onHostPause()
      context.onHostDestroy()
      assertThat(context.currentActivity).isNull()
    }
  }

  private class FakeReactActivity : ReactActivity() {
    // These callback tests do not mount React content or initialize its UI.
    override fun <T : View> findViewById(id: Int): T? = null
  }
}
