package com.reactnativestripesdk

import android.os.Looper
import android.view.ContextThemeWrapper
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.NativeModule
import com.facebook.react.uimanager.ThemedReactContext
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController

@RunWith(RobolectricTestRunner::class)
class StripeAbstractComposeViewTest {
  @Test
  fun attachingWithoutRootInitialiseInstallsTheComposeCompatView() {
    withResumedHost { host, context, module ->
      assertNull(module.composeCompatView)

      val view = TestComposeView(context)
      host.addContent(view)
      shadowOf(Looper.getMainLooper()).idle()

      assertNotNull(
        "Attaching a compose view must create composeCompatView when root initialise has not run.",
        module.composeCompatView,
      )
      assertTrue(module.composeCompatView!!.isAttachedToWindow)
    }
  }

  @Test
  fun rootInitialiseStillInstallsTheComposeCompatView() {
    withResumedHost { _, _, module ->
      module.initialise(
        JavaOnlyMap.of("publishableKey", "pk_test_compose", "appInfo", JavaOnlyMap()),
        FakePromise(),
      )
      shadowOf(Looper.getMainLooper()).idle()

      assertNotNull(module.composeCompatView)
      assertTrue(module.composeCompatView!!.isAttachedToWindow)
    }
  }

  @Test
  fun attachingAfterRootInitialiseReusesTheComposeCompatView() {
    withResumedHost { host, context, module ->
      module.initialise(
        JavaOnlyMap.of("publishableKey", "pk_test_compose", "appInfo", JavaOnlyMap()),
        FakePromise(),
      )
      shadowOf(Looper.getMainLooper()).idle()
      val installed = module.composeCompatView
      assertNotNull(installed)

      host.addContent(TestComposeView(context))
      shadowOf(Looper.getMainLooper()).idle()

      assertSame(installed, module.composeCompatView)
    }
  }

  private fun withResumedHost(
    block: (
      host: ComponentActivity,
      context: ThemedReactContext,
      module: StripeSdkModule,
    ) -> Unit,
  ) {
    val activityController: ActivityController<ComponentActivity> =
      Robolectric.buildActivity(ComponentActivity::class.java).setup()
    val host = activityController.get()
    val content = host.findViewById<ViewGroup>(android.R.id.content)
    listOf(host.window.decorView, content).forEach { root ->
      root.setViewTreeLifecycleOwner(host)
      root.setViewTreeSavedStateRegistryOwner(host)
      root.setViewTreeViewModelStoreOwner(host)
    }
    assertSame(Lifecycle.State.RESUMED, host.lifecycle.currentState)

    val app = RuntimeEnvironment.getApplication()
    lateinit var module: StripeSdkModule
    lateinit var paymentsModule: StripePaymentsModule
    val bridgeContext =
      object : BridgeReactContext(app) {
        override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? =
          when {
            nativeModuleInterface.isInstance(module) -> nativeModuleInterface.cast(module)
            nativeModuleInterface.isInstance(paymentsModule) ->
              nativeModuleInterface.cast(paymentsModule)
            else -> null
          }
      }
    module = StripeSdkModule(bridgeContext)
    paymentsModule = StripePaymentsModule(bridgeContext)
    bridgeContext.onHostResume(host)

    val themed =
      ContextThemeWrapper(host, com.google.android.material.R.style.Theme_MaterialComponents_Light)
    val themedContext = ThemedReactContext(bridgeContext, themed, null, -1)
    try {
      block(host, themedContext, module)
    } finally {
      module.invalidate()
      bridgeContext.onHostPause()
      bridgeContext.onHostDestroy()
      bridgeContext.destroy()
      activityController.pause().stop().destroy()
    }
  }

  private fun ComponentActivity.addContent(view: ViewGroup) {
    findViewById<ViewGroup>(android.R.id.content).addView(
      view,
      FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT,
      ),
    )
  }

  private class TestComposeView(
    context: ThemedReactContext,
  ) : StripeAbstractComposeView(context) {
    @Composable
    override fun Content() {
      // Empty content still creates the inner ComposeView, which is enough to
      // require the SavedStateRegistryOwner copied from composeCompatView.
    }
  }
}
