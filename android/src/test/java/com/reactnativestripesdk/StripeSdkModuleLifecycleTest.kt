package com.reactnativestripesdk

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.BridgeReactContext
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.Stripe
import com.stripe.android.testing.FakeStripeActivity
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.mockito.ArgumentMatchers.any
import org.mockito.Mockito.mock
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import org.robolectric.util.ReflectionHelpers.ClassParameter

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
  fun holderGettersReadStripeClientHolder() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val savedStripe = StripeClientHolder.stripe
    val savedKey = StripeClientHolder.publishableKey
    val savedAccount = StripeClientHolder.stripeAccountId
    val savedScheme = StripeClientHolder.urlScheme
    val savedGeneration = ReflectionHelpers.getField<Int>(StripeClientHolder, "generation")
    val installed = mock(Stripe::class.java)
    try {
      StripeClientHolder.stripe = installed
      StripeClientHolder.publishableKey = "pk_test_holder_read"
      StripeClientHolder.stripeAccountId = "acct_holder_read"
      StripeClientHolder.urlScheme = "holder-read-scheme"

      assertThat(module.urlScheme).isEqualTo("holder-read-scheme")
      assertThat(getter(module, "getPublishableKey")).isEqualTo("pk_test_holder_read")
      assertThat(getter(module, "getStripeAccountId")).isEqualTo("acct_holder_read")
      assertThat(getter(module, "getStripe")).isSameInstanceAs(installed)

      StripeClientHolder.stripe = null
      StripeClientHolder.publishableKey = null
      StripeClientHolder.stripeAccountId = null
      StripeClientHolder.urlScheme = null

      assertThat(module.urlScheme).isNull()
      assertThat(getter(module, "getStripeAccountId")).isNull()
      assertUnsetHolder(module, "getPublishableKey")
      assertUnsetHolder(module, "getStripe")
    } finally {
      StripeClientHolder.stripe = savedStripe
      StripeClientHolder.publishableKey = savedKey
      StripeClientHolder.stripeAccountId = savedAccount
      StripeClientHolder.urlScheme = savedScheme
      ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
      module.invalidate()
    }
  }

  @Test
  fun bindInstalledClientRegistersLifecycleCallbacksOncePerGeneration() {
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    val module = StripeSdkModule(context)
    val app = mock(Application::class.java)
    ReflectionHelpers.setField(module, "application", app)
    try {
      module.bindInstalledClient()
      module.bindInstalledClient()
      verify(app, times(1)).registerActivityLifecycleCallbacks(
        any(Application.ActivityLifecycleCallbacks::class.java),
      )
      StripeClientHolder.markInstalled()
      module.bindInstalledClient()
      verify(app, times(2)).registerActivityLifecycleCallbacks(
        any(Application.ActivityLifecycleCallbacks::class.java),
      )
    } finally {
      resetInstalledClient()
      module.invalidate()
    }
  }

  @Test
  fun installedClientAddsOneCompatViewAndRemovesItWhenTheHostIsDestroyed() = runScenario {
    val controller = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val host = controller.get()
    val fixture = newModule(host)
    StripeClientHolder.markInstalled()

    fixture.initialize()
    shadowOf(Looper.getMainLooper()).idle()
    val content = host.requireViewById<ViewGroup>(android.R.id.content)
    assertThat(compatViews(content)).hasSize(1)

    fixture.initialize()
    shadowOf(Looper.getMainLooper()).idle()
    assertThat(compatViews(content)).hasSize(1)

    controller.destroy()
    shadowOf(Looper.getMainLooper()).idle()
    assertThat(compatViews(content)).isEmpty()
  }

  @Test
  fun bindingBeforeInstallAddsNoCompatViewUntilTheClientIsInstalled() = runScenario {
    val host = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    val fixture = newModule(host)
    val content = host.requireViewById<ViewGroup>(android.R.id.content)

    fixture.initialize()
    shadowOf(Looper.getMainLooper()).idle()
    assertThat(compatViews(content)).isEmpty()

    StripeClientHolder.markInstalled()
    fixture.initialize()
    shadowOf(Looper.getMainLooper()).idle()
    assertThat(compatViews(content)).hasSize(1)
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

    fun newModule(host: Activity? = null): ModuleFixture {
      val context = BridgeReactContext(application)
      return ModuleFixture(context, StripeSdkModule(context)).also {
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
      fixtures.forEach { it.module.invalidate() }
      shadowOf(Looper.getMainLooper()).idle()
      fixtures.forEach {
        it.clearHost()
        it.context.destroy()
      }
      resetInstalledClient()
    }

    fun ensureAllEventsConsumed() {
      stripeActivities.forEach { it.finishCalls.ensureAllEventsConsumed() }
    }
  }

  private class ModuleFixture(
    val context: BridgeReactContext,
    val module: StripeSdkModule,
  ) {
    fun initialize() {
      module.bindInstalledClient()
    }

    fun clearHost() {
      context.onHostPause()
      context.onHostDestroy()
      assertThat(context.currentActivity).isNull()
    }
  }

  private fun getter(module: StripeSdkModule, methodName: String): Any? {
    val method = StripeSdkModule::class.java.getDeclaredMethod(methodName)
    method.isAccessible = true
    return method.invoke(module)
  }

  private fun assertUnsetHolder(module: StripeSdkModule, methodName: String) {
    try {
      getter(module, methodName)
      throw AssertionError("$methodName should throw when the holder is unset")
    } catch (error: java.lang.reflect.InvocationTargetException) {
      assertThat(error.cause).isInstanceOf(IllegalStateException::class.java)
    }
  }

  private fun compatViews(content: ViewGroup): List<StripeAbstractComposeView.CompatView> {
    val views = mutableListOf<StripeAbstractComposeView.CompatView>()
    for (index in 0 until content.childCount) {
      (content.getChildAt(index) as? StripeAbstractComposeView.CompatView)?.let(views::add)
    }
    return views
  }

  private class FakeReactActivity : ReactActivity() {
    // These callback tests do not mount React content or initialize its UI.
    override fun <T : View> findViewById(id: Int): T? = null
  }
}

private fun resetInstalledClient() {
  StripeClientHolder.stripe = null
  StripeClientHolder.publishableKey = null
  StripeClientHolder.stripeAccountId = null
  StripeClientHolder.urlScheme = null
  ReflectionHelpers.setField(StripeClientHolder, "generation", 0)
}
