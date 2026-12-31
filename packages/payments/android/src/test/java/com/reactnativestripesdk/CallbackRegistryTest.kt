package com.reactnativestripesdk

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertThrows
import org.junit.Test

class CallbackRegistryTest {
  @Test
  fun resolveCompletesTheMatchingWaiter() =
    runBlocking {
      val registry = CallbackRegistry<String>()
      val pending = registry.begin("a")

      assertThat(registry.resolve("a", "ok")).isTrue()
      assertThat(pending.await()).isEqualTo("ok")
    }

  @Test
  fun twoRequestsCompleteInReverseOrder() =
    runBlocking {
      val registry = CallbackRegistry<String>()
      val first = registry.begin("first")
      val second = registry.begin("second")

      assertThat(registry.resolve("second", "B")).isTrue()
      assertThat(registry.resolve("first", "A")).isTrue()
      assertThat(second.await()).isEqualTo("B")
      assertThat(first.await()).isEqualTo("A")
    }

  @Test
  fun unknownIdCompletesNothing() =
    runBlocking {
      val registry = CallbackRegistry<String>()
      val pending = registry.begin("known")

      assertThat(registry.resolve("unknown", "nope")).isFalse()
      assertThat(pending.isCompleted).isFalse()
      assertThat(registry.resolve("known", "ok")).isTrue()
      assertThat(pending.await()).isEqualTo("ok")
    }

  @Test
  fun finishedIdCompletesNothing() =
    runBlocking {
      val registry = CallbackRegistry<String>()
      val pending = registry.begin("a")
      assertThat(registry.resolve("a", "ok")).isTrue()
      assertThat(pending.await()).isEqualTo("ok")

      assertThat(registry.resolve("a", "again")).isFalse()
    }

  @Test
  fun failFailsOnlyTheMatchingWaiter() =
    runBlocking {
      val registry = CallbackRegistry<String>()
      val first = registry.begin("first")
      val second = registry.begin("second")

      assertThat(registry.fail("first", "gone")).isTrue()
      val firstError =
        assertThrows(CallbackRegistryException::class.java) { runBlocking { first.await() } }
      assertThat(firstError.message).isEqualTo("gone")
      assertThat(second.isCompleted).isFalse()
      assertThat(registry.resolve("second", "ok")).isTrue()
      assertThat(second.await()).isEqualTo("ok")
    }

  @Test
  fun failAllFailsEveryWaiter() =
    runBlocking {
      val registry = CallbackRegistry<String>()
      val first = registry.begin("first")
      val second = registry.begin("second")

      registry.failAll("Stripe SDK was invalidated.")

      val firstError =
        assertThrows(CallbackRegistryException::class.java) { runBlocking { first.await() } }
      val secondError =
        assertThrows(CallbackRegistryException::class.java) { runBlocking { second.await() } }
      assertThat(firstError.message).isEqualTo("Stripe SDK was invalidated.")
      assertThat(secondError.message).isEqualTo("Stripe SDK was invalidated.")
      assertThat(registry.resolve("first", "late")).isFalse()
    }
}
