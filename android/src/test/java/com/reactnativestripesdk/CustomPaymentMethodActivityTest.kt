package com.reactnativestripesdk

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import com.facebook.react.bridge.BridgeReactContext
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class CustomPaymentMethodActivityTest {
  @get:Rule
  internal val reactContextRule = ReactContextRule()

  private val context get() = reactContextRule.context

  @Test
  fun startAndAwaitResume_waitsUntilReactNativeResumesTheActivity() =
    runTest {
      context.onHostResume(buildActivity<Activity>())
      context.onHostPause()

      val wait = launch { CustomPaymentMethodActivity.startAndAwaitResume(context) }
      advanceTimeBy(1_000)

      val started = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
      assertThat(started.component?.className).isEqualTo(CustomPaymentMethodActivity::class.java.name)
      assertThat(wait.isCompleted).isFalse()

      context.onHostResume(buildActivity<CustomPaymentMethodActivity>())
      advanceTimeBy(100)

      assertThat(wait.isCompleted).isTrue()
    }

  @Test
  fun startAndAwaitResume_ignoresTheFinishingActivityOfAnEarlierConfirmation() =
    runTest {
      val earlier = buildActivity<CustomPaymentMethodActivity>()
      context.onHostResume(earlier)
      earlier.finish()

      val wait = launch { CustomPaymentMethodActivity.startAndAwaitResume(context) }
      advanceTimeBy(1_000)
      assertThat(wait.isCompleted).isFalse()

      context.onHostPause()
      context.onHostResume(buildActivity<CustomPaymentMethodActivity>())
      advanceTimeBy(100)

      assertThat(wait.isCompleted).isTrue()
    }

  @Test
  fun startAndAwaitResume_waitsWhileTheActivityIsPaused() =
    runTest {
      val activity = buildActivity<CustomPaymentMethodActivity>()
      context.onHostResume(activity)
      context.onHostPause()

      val wait = launch { CustomPaymentMethodActivity.startAndAwaitResume(context) }
      advanceTimeBy(1_000)
      assertThat(wait.isCompleted).isFalse()

      context.onHostResume(activity)
      advanceTimeBy(100)

      assertThat(wait.isCompleted).isTrue()
    }

  @Test
  fun startAndAwaitResume_stopsWaitingWhenTheActivityNeverResumes() =
    runTest {
      CustomPaymentMethodActivity.startAndAwaitResume(context)

      assertThat(currentTime).isEqualTo(5_000)
    }

  @Test
  fun startAndAwaitResume_doesNotWaitWhenTheActivityCannotStart() =
    runTest {
      val failingContext =
        object : BridgeReactContext(RuntimeEnvironment.getApplication()) {
          override fun startActivity(intent: Intent): Unit = throw ActivityNotFoundException()
        }

      CustomPaymentMethodActivity.startAndAwaitResume(failingContext)

      assertThat(currentTime).isEqualTo(0)
    }

  private inline fun <reified T : Activity> buildActivity(): T = Robolectric.buildActivity(T::class.java).get()
}
