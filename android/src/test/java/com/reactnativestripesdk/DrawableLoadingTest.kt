package com.reactnativestripesdk

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
class DrawableLoadingTest {
  /**
   * Holds each caller that reads [isActive] until a second caller has read it too.
   */
  private class ActiveCheckGate<T>(
    private val continuation: CancellableContinuation<T>,
  ) : CancellableContinuation<T> by continuation {
    private val bothChecked = CountDownLatch(2)

    override val isActive: Boolean
      get() {
        val active = continuation.isActive
        bothChecked.countDown()
        bothChecked.await(5, TimeUnit.SECONDS)
        return active
      }
  }

  /**
   * Finishes loading on another thread while invalidateSelf() runs on the waiting thread.
   */
  private class ConcurrentlyLoadedDrawable : MockAsyncDrawable() {
    override fun invalidateSelf() {
      val callback = checkNotNull(callback)
      gateActiveCheck(callback)
      setLoaded()

      val otherThread = CompletableFuture.runAsync { callback.invalidateDrawable(this) }
      callback.invalidateDrawable(this)
      otherThread.join()
    }

    // The callback has no hook between its isActive check and its resume, so wrap the continuation it captured.
    @Suppress("UNCHECKED_CAST")
    private fun gateActiveCheck(callback: Callback) {
      val field =
        callback.javaClass.declaredFields.single {
          CancellableContinuation::class.java.isAssignableFrom(it.type)
        }
      field.isAccessible = true
      field.set(callback, ActiveCheckGate(field.get(callback) as CancellableContinuation<Drawable>))
    }
  }

  /**
   * Mock drawable that simulates DelegateDrawable's async loading behavior
   */
  open class MockAsyncDrawable : Drawable() {
    private var loaded = false
    private var width = 1
    private var height = 1

    override fun getIntrinsicWidth(): Int = width

    override fun getIntrinsicHeight(): Int = height

    suspend fun simulateLoading(delayMs: Long = 100) {
      delay(delayMs)
      setLoaded()
      invalidateSelf() // Trigger callback
    }

    protected fun setLoaded() {
      width = 150
      height = 100
      loaded = true
    }

    override fun draw(canvas: Canvas) {
      // Draw a simple colored rectangle
      canvas.drawColor(Color.RED)
    }

    override fun setAlpha(alpha: Int) {
      // NO-OP
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
      // NO-OP
    }

    override fun getOpacity(): Int = PixelFormat.OPAQUE
  }

  @Test
  fun `waitForDrawableToLoad returns immediately for already loaded drawable`() =
    runTest {
      val drawable = MockAsyncDrawable()
      // Pre-load the drawable
      drawable.simulateLoading(0)

      val startTime = System.currentTimeMillis()
      val result = waitForDrawableToLoad(drawable, timeoutMs = 3000)
      val elapsed = System.currentTimeMillis() - startTime

      assertNotNull(result)
      assertTrue("Should return quickly (< 100ms)", elapsed < 100)
      assertTrue("Drawable should be loaded", result.intrinsicWidth > 1)
    }

  @Test
  fun `waitForDrawableToLoad waits for drawable to load`() =
    runTest {
      val drawable = MockAsyncDrawable()

      // Start async loading
      launch {
        drawable.simulateLoading(100)
      }

      val result = waitForDrawableToLoad(drawable, timeoutMs = 3000)

      assertNotNull(result)
      assertTrue("Drawable should be loaded after waiting", result.intrinsicWidth > 1)
      assertTrue("Drawable should be loaded after waiting", result.intrinsicHeight > 1)
      assertTrue("Width should be 150", result.intrinsicWidth == 150)
      assertTrue("Height should be 100", result.intrinsicHeight == 100)
    }

  @Test
  fun `waitForDrawableToLoad resumes once when two threads report the drawable as loaded`() =
    runTest {
      val drawable = ConcurrentlyLoadedDrawable()

      val result = waitForDrawableToLoad(drawable, timeoutMs = 3000)

      assertSame(drawable, result)
    }

  @Test
  fun `waitForDrawableToLoad times out gracefully for drawable that never loads`() =
    runTest {
      val drawable = MockAsyncDrawable() // Never call simulateLoading()

      val result = waitForDrawableToLoad(drawable, timeoutMs = 500)

      // Should return the drawable even if timeout (best effort)
      assertNotNull(result)
    }

  @Test
  fun `convertDrawableToBase64 with async drawable returns consistent results`() =
    runTest {
      val drawable1 = MockAsyncDrawable()
      val drawable2 = MockAsyncDrawable()

      // Simulate both loading
      launch { drawable1.simulateLoading(50) }
      launch { drawable2.simulateLoading(100) }

      val result1 = convertDrawableToBase64(drawable1)
      val result2 = convertDrawableToBase64(drawable2)

      assertNotNull("Result1 should not be null", result1)
      assertNotNull("Result2 should not be null", result2)

      // Both should be non-empty and similar length (same dimensions)
      assertTrue("Both results should be non-empty", result1!!.isNotEmpty())
      assertTrue("Both results should be non-empty", result2!!.isNotEmpty())

      // They should be similar length since both are 150x100
      val lengthDiff = kotlin.math.abs(result1.length - result2.length)
      assertTrue(
        "Results should have similar length (both 150x100), diff: $lengthDiff",
        lengthDiff < result1.length * 0.1, // Within 10%
      )
    }

  @Test
  fun `waitForDrawableToLoad handles multiple concurrent calls`() =
    runTest {
      val drawable1 = MockAsyncDrawable()
      val drawable2 = MockAsyncDrawable()
      val drawable3 = MockAsyncDrawable()

      // Start all loading at the same time
      launch { drawable1.simulateLoading(50) }
      launch { drawable2.simulateLoading(75) }
      launch { drawable3.simulateLoading(100) }

      // Wait for all concurrently
      val result1 = waitForDrawableToLoad(drawable1, timeoutMs = 3000)
      val result2 = waitForDrawableToLoad(drawable2, timeoutMs = 3000)
      val result3 = waitForDrawableToLoad(drawable3, timeoutMs = 3000)

      assertNotNull(result1)
      assertNotNull(result2)
      assertNotNull(result3)

      assertTrue("All drawables should be loaded", result1.intrinsicWidth > 1)
      assertTrue("All drawables should be loaded", result2.intrinsicWidth > 1)
      assertTrue("All drawables should be loaded", result3.intrinsicWidth > 1)
    }
}
