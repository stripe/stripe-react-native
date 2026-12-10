package com.reactnativestripesdk.customersheet

import com.google.common.truth.Truth.assertThat
import com.reactnativestripesdk.CustomerAdapterResults
import com.stripe.android.model.PaymentMethod
import kotlinx.coroutines.CompletableDeferred
import org.junit.Test

class ReactNativeCustomerAdapterTest {
  @Test
  fun drop_removesTheSlotSoTheNextPollIsTheLiveSheet() {
    val results = CustomerAdapterResults()
    val older = CompletableDeferred<List<PaymentMethod>>()
    val newer = CompletableDeferred<List<PaymentMethod>>()
    val olderOwner = Any()
    val newerOwner = Any()

    results.beginFetch(olderOwner, older)
    results.drop(olderOwner)

    assertThat(results.pollFetch()).isNull()
    assertThat(older.isCancelled).isTrue()
    assertThat(older.complete(emptyList())).isFalse()

    results.beginFetch(newerOwner, newer)
    assertThat(newer.isCompleted).isFalse()
    assertThat(results.pollFetch()?.deferred).isSameInstanceAs(newer)
    assertThat(results.pollFetch()).isNull()
  }

  @Test
  fun drop_leavesADifferentSheetsSlotInPlace() {
    val results = CustomerAdapterResults()
    val older = CompletableDeferred<PaymentMethod>()
    val newer = CompletableDeferred<PaymentMethod>()
    val olderOwner = Any()
    val newerOwner = Any()

    results.beginAttach(olderOwner, older)
    results.beginAttach(newerOwner, newer)
    results.drop(olderOwner)

    assertThat(older.isCancelled).isTrue()
    assertThat(results.pollAttach()?.deferred).isSameInstanceAs(newer)
    assertThat(newer.isCompleted).isFalse()
  }

  @Test
  fun drop_removesEveryAdapterQueue() {
    val results = CustomerAdapterResults()
    val owner = Any()
    val fetch = CompletableDeferred<List<PaymentMethod>>()
    val attach = CompletableDeferred<PaymentMethod>()
    val detach = CompletableDeferred<PaymentMethod>()
    val selected = CompletableDeferred<Unit>()
    val fetchSelected = CompletableDeferred<String?>()
    val setupIntent = CompletableDeferred<String>()

    results.beginFetch(owner, fetch)
    results.beginAttach(owner, attach)
    results.beginDetach(owner, detach)
    results.beginSetSelected(owner, selected)
    results.beginFetchSelected(owner, fetchSelected)
    results.beginSetupIntent(owner, setupIntent)
    results.drop(owner)

    assertThat(results.pollFetch()).isNull()
    assertThat(results.pollAttach()).isNull()
    assertThat(results.pollDetach()).isNull()
    assertThat(results.pollSetSelected()).isNull()
    assertThat(results.pollFetchSelected()).isNull()
    assertThat(results.pollSetupIntent()).isNull()
    assertThat(fetch.isCancelled).isTrue()
    assertThat(attach.isCancelled).isTrue()
    assertThat(detach.isCancelled).isTrue()
    assertThat(selected.isCancelled).isTrue()
    assertThat(fetchSelected.isCancelled).isTrue()
    assertThat(setupIntent.isCancelled).isTrue()
  }
}
