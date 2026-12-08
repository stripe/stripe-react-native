// This needs to be in the same package as StripeSdkModule to access protected methods.
package com.reactnativestripesdk

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.stripe.android.customersheet.CustomerAdapter
import com.stripe.android.model.PaymentMethod
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred

class ReactNativeCustomerAdapter(
  val context: ReactApplicationContext,
  private val adapter: CustomerAdapter,
  private val overridesFetchPaymentMethods: Boolean,
  private val overridesAttachPaymentMethod: Boolean,
  private val overridesDetachPaymentMethod: Boolean,
  private val overridesSetSelectedPaymentOption: Boolean,
  private val overridesFetchSelectedPaymentOption: Boolean,
  private val overridesSetupIntentClientSecretForCustomerAttach: Boolean,
) : CustomerAdapter by adapter {
  private val stripeSdkModule = context.getNativeModule(StripeSdkModule::class.java)

  internal var fetchPaymentMethodsCallback: CompletableDeferred<List<PaymentMethod>>? = null
  internal var attachPaymentMethodCallback: CompletableDeferred<PaymentMethod>? = null
  internal var detachPaymentMethodCallback: CompletableDeferred<PaymentMethod>? = null
  internal var setSelectedPaymentOptionCallback: CompletableDeferred<Unit>? = null
  internal var fetchSelectedPaymentOptionCallback: CompletableDeferred<String?>? = null
  internal var setupIntentClientSecretForCustomerAttachCallback: CompletableDeferred<String>? = null

  internal fun abandon() {
    stripeSdkModule?.customerAdapterResults?.drop(this)
  }

  override suspend fun retrievePaymentMethods(): CustomerAdapter.Result<List<PaymentMethod>> {
    if (overridesFetchPaymentMethods) {
      CompletableDeferred<List<PaymentMethod>>().also {
        fetchPaymentMethodsCallback = it
        stripeSdkModule?.customerAdapterResults?.beginFetch(this, it)
        stripeSdkModule?.eventEmitter?.emitOnCustomerAdapterFetchPaymentMethodsCallback()
        return awaitAdapterResult(it)
      }
    }

    return adapter.retrievePaymentMethods()
  }

  override suspend fun attachPaymentMethod(paymentMethodId: String): CustomerAdapter.Result<PaymentMethod> {
    if (overridesAttachPaymentMethod) {
      CompletableDeferred<PaymentMethod>().also {
        attachPaymentMethodCallback = it
        stripeSdkModule?.customerAdapterResults?.beginAttach(this, it)
        val params = Arguments.createMap().also { it.putString("paymentMethodId", paymentMethodId) }
        stripeSdkModule?.eventEmitter?.emitOnCustomerAdapterAttachPaymentMethodCallback(params)
        return awaitAdapterResult(it)
      }
    }

    return adapter.attachPaymentMethod(paymentMethodId)
  }

  override suspend fun detachPaymentMethod(paymentMethodId: String): CustomerAdapter.Result<PaymentMethod> {
    if (overridesDetachPaymentMethod) {
      CompletableDeferred<PaymentMethod>().also {
        detachPaymentMethodCallback = it
        stripeSdkModule?.customerAdapterResults?.beginDetach(this, it)
        val params = Arguments.createMap().also { it.putString("paymentMethodId", paymentMethodId) }
        stripeSdkModule?.eventEmitter?.emitOnCustomerAdapterDetachPaymentMethodCallback(params)
        return awaitAdapterResult(it)
      }
    }

    return adapter.detachPaymentMethod(paymentMethodId)
  }

  override suspend fun setSelectedPaymentOption(
    paymentOption: CustomerAdapter.PaymentOption?
  ): CustomerAdapter.Result<Unit> {
    if (overridesSetSelectedPaymentOption) {
      CompletableDeferred<Unit>().also {
        setSelectedPaymentOptionCallback = it
        stripeSdkModule?.customerAdapterResults?.beginSetSelected(this, it)
        val params = Arguments.createMap().also { it.putString("paymentOption", paymentOption?.id) }
        stripeSdkModule?.eventEmitter?.emitOnCustomerAdapterSetSelectedPaymentOptionCallback(params)
        return awaitAdapterResult(it)
      }
    }

    return adapter.setSelectedPaymentOption(paymentOption)
  }

  override suspend fun retrieveSelectedPaymentOption(): CustomerAdapter.Result<CustomerAdapter.PaymentOption?> {
    if (overridesFetchSelectedPaymentOption) {
      CompletableDeferred<String?>().also {
        fetchSelectedPaymentOptionCallback = it
        stripeSdkModule?.customerAdapterResults?.beginFetchSelected(this, it)
        stripeSdkModule?.eventEmitter?.emitOnCustomerAdapterFetchSelectedPaymentOptionCallback()
        val resultFromJavascript =
          try {
            it.await()
          } catch (error: CancellationException) {
            throw error
          } catch (@Suppress("TooGenericExceptionCaught") error: Exception) {
            return CustomerAdapter.Result.failure(error, error.message)
          }
        return CustomerAdapter.Result.success(
          if (resultFromJavascript != null) {
            CustomerAdapter.PaymentOption.fromId(resultFromJavascript)
          } else {
            null
          },
        )
      }
    }

    return adapter.retrieveSelectedPaymentOption()
  }

  override suspend fun setupIntentClientSecretForCustomerAttach(): CustomerAdapter.Result<String> {
    if (overridesSetupIntentClientSecretForCustomerAttach) {
      CompletableDeferred<String>().also {
        setupIntentClientSecretForCustomerAttachCallback = it
        stripeSdkModule?.customerAdapterResults?.beginSetupIntent(this, it)
        stripeSdkModule?.eventEmitter?.emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback()
        return awaitAdapterResult(it)
      }
    }

    return adapter.setupIntentClientSecretForCustomerAttach()
  }

  private suspend fun <T> awaitAdapterResult(deferred: CompletableDeferred<T>): CustomerAdapter.Result<T> =
    try {
      CustomerAdapter.Result.success(deferred.await())
    } catch (error: CancellationException) {
      throw error
    } catch (@Suppress("TooGenericExceptionCaught") error: Exception) {
      CustomerAdapter.Result.failure(error, error.message)
    }
}

@Suppress("TooManyFunctions")
internal class CustomerAdapterResults {
  class Slot<T>(
    val owner: Any,
    val deferred: CompletableDeferred<T>,
  ) {
    var dropped: Boolean = false
  }

  private val lock = Any()
  private val fetch = ArrayDeque<Slot<List<PaymentMethod>>>()
  private val attach = ArrayDeque<Slot<PaymentMethod>>()
  private val detach = ArrayDeque<Slot<PaymentMethod>>()
  private val setSelected = ArrayDeque<Slot<Unit>>()
  private val fetchSelected = ArrayDeque<Slot<String?>>()
  private val setupIntent = ArrayDeque<Slot<String>>()

  fun beginFetch(owner: Any, deferred: CompletableDeferred<List<PaymentMethod>>) = begin(fetch, owner, deferred)

  fun beginAttach(owner: Any, deferred: CompletableDeferred<PaymentMethod>) = begin(attach, owner, deferred)

  fun beginDetach(owner: Any, deferred: CompletableDeferred<PaymentMethod>) = begin(detach, owner, deferred)

  fun beginSetSelected(owner: Any, deferred: CompletableDeferred<Unit>) = begin(setSelected, owner, deferred)

  fun beginFetchSelected(owner: Any, deferred: CompletableDeferred<String?>) = begin(fetchSelected, owner, deferred)

  fun beginSetupIntent(owner: Any, deferred: CompletableDeferred<String>) = begin(setupIntent, owner, deferred)

  fun pollFetch() = poll(fetch)

  fun pollAttach() = poll(attach)

  fun pollDetach() = poll(detach)

  fun pollSetSelected() = poll(setSelected)

  fun pollFetchSelected() = poll(fetchSelected)

  fun pollSetupIntent() = poll(setupIntent)

  fun drop(owner: Any) {
    synchronized(lock) {
      dropQueue(fetch, owner)
      dropQueue(attach, owner)
      dropQueue(detach, owner)
      dropQueue(setSelected, owner)
      dropQueue(fetchSelected, owner)
      dropQueue(setupIntent, owner)
    }
  }

  private fun <T> dropQueue(
    queue: ArrayDeque<Slot<T>>,
    owner: Any,
  ) {
    queue.removeAll { slot ->
      if (slot.owner !== owner) return@removeAll false
      slot.dropped = true
      if (!slot.deferred.isCompleted) slot.deferred.cancel()
      true
    }
  }

  private fun <T> begin(
    queue: ArrayDeque<Slot<T>>,
    owner: Any,
    deferred: CompletableDeferred<T>,
  ) {
    synchronized(lock) { queue.add(Slot(owner, deferred)) }
  }

  private fun <T> poll(queue: ArrayDeque<Slot<T>>): Slot<T>? {
    synchronized(lock) {
      while (true) {
        val slot = queue.removeFirstOrNull() ?: return null
        if (!slot.dropped) return slot
      }
    }
  }
}
