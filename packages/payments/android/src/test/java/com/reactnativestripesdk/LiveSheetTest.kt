package com.reactnativestripesdk

import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.BridgeReactContext
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController

@RunWith(RobolectricTestRunner::class)
class LiveSheetTest {
  // LiveSheet keeps its owner weakly. A field keeps this one alive for the whole test.
  private val firstOwner = Any()

  @After
  fun tearDown() {
    LiveSheet.reset()
  }

  @Test
  fun secondSheetFailsWhileTheHostIsPaused() {
    val first = resumedActivity()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(first.get())
    assertTrue(LiveSheet.tryTakeSheet(firstOwner, first.get(), context))

    first.pause()
    assertFalse(LiveSheet.tryTakeSheet(Any(), first.get(), context))
    first.destroy()
  }

  @Test
  fun laterSheetStartsAfterTheHostIsResumedAgain() {
    val first = resumedActivity()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(first.get())
    val owner = Any()
    assertTrue(LiveSheet.tryTakeSheet(owner, first.get(), context))
    first.pause()
    first.resume()
    assertTrue(LiveSheet.tryTakeSheet(Any(), first.get(), context))
    first.destroy()
  }

  @Test
  fun destroyedHostDoesNotBlockALaterSheet() {
    val first = resumedActivity()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(first.get())
    assertTrue(LiveSheet.tryTakeSheet(Any(), first.get(), context))
    first.pause().stop().destroy()
    val next = resumedActivity()
    context.onHostResume(next.get())
    assertTrue(LiveSheet.tryTakeSheet(Any(), next.get(), context))
    next.destroy()
  }

  @Test
  fun secondEmbeddedViewFailsWhileTheFirstIsAttached() {
    val activity = resumedActivity()
    val root = contentRoot(activity.get())
    val first = attachedView(root)
    val second = attachedView(root)
    assertTrue(LiveSheet.tryTakeEmbedded(first))
    assertFalse(LiveSheet.tryTakeEmbedded(second))
    assertTrue(LiveSheet.tryTakeEmbedded(first))
    activity.destroy()
  }

  @Test
  fun laterEmbeddedViewStartsAfterTheFirstDetaches() {
    val activity = resumedActivity()
    val root = contentRoot(activity.get())
    val first = attachedView(root)
    val second = attachedView(root)
    assertTrue(LiveSheet.tryTakeEmbedded(first))
    root.removeView(first)
    assertTrue(LiveSheet.tryTakeEmbedded(second))
    activity.destroy()
  }

  @Test
  fun sheetWaitsOnceForAnEmbeddedViewToLeave() {
    val activity = resumedActivity()
    val context = BridgeReactContext(RuntimeEnvironment.getApplication())
    context.onHostResume(activity.get())
    val root = contentRoot(activity.get())
    val embedded = attachedView(root)
    assertTrue(LiveSheet.tryTakeEmbedded(embedded))

    var result: Boolean? = null
    LiveSheet.takeSheetOrWait(Any(), activity.get(), context) { result = it }
    assertTrue(result == null)
    root.removeView(embedded)
    shadowOf(Looper.getMainLooper())
      .idleFor(LiveSheet.EMBEDDED_LEAVE_WAIT_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
    assertTrue(result == true)
    activity.destroy()
  }

  private fun resumedActivity(): ActivityController<FragmentActivity> =
    Robolectric.buildActivity(FragmentActivity::class.java).setup()

  private fun contentRoot(activity: FragmentActivity): FrameLayout {
    val root = FrameLayout(activity)
    activity.setContentView(root)
    return root
  }

  private fun attachedView(root: FrameLayout): View {
    val view = View(root.context)
    root.addView(view)
    return view
  }
}
