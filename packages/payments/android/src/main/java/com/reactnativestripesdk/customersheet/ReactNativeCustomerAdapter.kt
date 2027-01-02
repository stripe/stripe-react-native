package com.reactnativestripesdk

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UnexpectedNativeTypeException
import com.reactnativestripesdk.customersheet.CustomerSheetRequestStore
import com.reactnativestripesdk.customersheet.CustomerSheetRequests
import com.stripe.android.customersheet.CustomerAdapter
import com.stripe.android.model.PaymentMethod
import org.json.JSONException
import org.json.JSONObject

class ReactNativeCustomerAdapter(
  val context: ReactApplicationContext,
  private val adapter: CustomerAdapter,
  private val overridesFetchPaymentMethods: Boolean,
  private val overridesAttachPaymentMethod: Boolean,
  private val overridesDetachPaymentMethod: Boolean,
  private val overridesSetSelectedPaymentOption: Boolean,
  private val overridesFetchSelectedPaymentOption: Boolean,
  private val overridesSetupIntentClientSecretForCustomerAttach: Boolean,
  private val requests: CustomerSheetRequestStore,
  private val usesTypedEvents: Boolean = false,
) : CustomerAdapter by adapter {
  private val stripePaymentsModule = context.getNativeModule(StripePaymentsModule::class.java)

  override suspend fun retrievePaymentMethods(): CustomerAdapter.Result<List<PaymentMethod>> {
    if (overridesFetchPaymentMethods) {
      return askJs({ requestId ->
        emitFetchPaymentMethods(CustomerSheetRequests.payload(requestId))
      }) { response ->
        decodePaymentMethods(response.getArray("paymentMethods"))
      }
    }

    return adapter.retrievePaymentMethods()
  }

  override suspend fun attachPaymentMethod(paymentMethodId: String): CustomerAdapter.Result<PaymentMethod> {
    if (overridesAttachPaymentMethod) {
      return askJs({ requestId ->
        val params =
          CustomerSheetRequests.payload(requestId).also {
            it.putString("paymentMethodId", paymentMethodId)
          }
        emitAttachPaymentMethod(params)
      }) { response ->
        decodePaymentMethod(response.getMap("paymentMethod"))
      }
    }

    return adapter.attachPaymentMethod(paymentMethodId)
  }

  override suspend fun detachPaymentMethod(paymentMethodId: String): CustomerAdapter.Result<PaymentMethod> {
    if (overridesDetachPaymentMethod) {
      return askJs({ requestId ->
        val params =
          CustomerSheetRequests.payload(requestId).also {
            it.putString("paymentMethodId", paymentMethodId)
          }
        emitDetachPaymentMethod(params)
      }) { response ->
        decodePaymentMethod(response.getMap("paymentMethod"))
      }
    }

    return adapter.detachPaymentMethod(paymentMethodId)
  }

  override suspend fun setSelectedPaymentOption(
    paymentOption: CustomerAdapter.PaymentOption?,
  ): CustomerAdapter.Result<Unit> {
    if (overridesSetSelectedPaymentOption) {
      return askJs({ requestId ->
        val params =
          CustomerSheetRequests.payload(requestId).also {
            it.putString("paymentOption", paymentOption?.id)
          }
        emitSetSelectedPaymentOption(params)
      }) {
        Unit
      }
    }

    return adapter.setSelectedPaymentOption(paymentOption)
  }

  override suspend fun retrieveSelectedPaymentOption(): CustomerAdapter.Result<CustomerAdapter.PaymentOption?> {
    if (overridesFetchSelectedPaymentOption) {
      return askJs({ requestId ->
        emitFetchSelectedPaymentOption(CustomerSheetRequests.payload(requestId))
      }) { response ->
        val paymentOption =
          if (response.hasKey("paymentOption") && !response.isNull("paymentOption")) {
            response.getString("paymentOption")
          } else {
            null
          }
        if (paymentOption != null) {
          CustomerAdapter.PaymentOption.fromId(paymentOption)
        } else {
          null
        }
      }
    }

    return adapter.retrieveSelectedPaymentOption()
  }

  override suspend fun setupIntentClientSecretForCustomerAttach(): CustomerAdapter.Result<String> {
    if (overridesSetupIntentClientSecretForCustomerAttach) {
      return askJs({ requestId ->
        emitSetupIntentClientSecretForCustomerAttach(CustomerSheetRequests.payload(requestId))
      }) { response ->
        response.getString("clientSecret")
          ?: throw IllegalArgumentException("Missing SetupIntent client secret")
      }
    }

    return adapter.setupIntentClientSecretForCustomerAttach()
  }

  private fun emitFetchPaymentMethods(payload: ReadableMap) {
    val module = stripePaymentsModule ?: return
    if (usesTypedEvents) {
      module.emitTypedCustomerAdapterFetchPaymentMethods(payload)
    } else {
      module.eventEmitter.emitOnCustomerAdapterFetchPaymentMethodsCallback(payload)
    }
  }

  private fun emitAttachPaymentMethod(payload: ReadableMap) {
    val module = stripePaymentsModule ?: return
    if (usesTypedEvents) {
      module.emitTypedCustomerAdapterAttachPaymentMethod(payload)
    } else {
      module.eventEmitter.emitOnCustomerAdapterAttachPaymentMethodCallback(payload)
    }
  }

  private fun emitDetachPaymentMethod(payload: ReadableMap) {
    val module = stripePaymentsModule ?: return
    if (usesTypedEvents) {
      module.emitTypedCustomerAdapterDetachPaymentMethod(payload)
    } else {
      module.eventEmitter.emitOnCustomerAdapterDetachPaymentMethodCallback(payload)
    }
  }

  private fun emitSetSelectedPaymentOption(payload: ReadableMap) {
    val module = stripePaymentsModule ?: return
    if (usesTypedEvents) {
      module.emitTypedCustomerAdapterSetSelectedPaymentOption(payload)
    } else {
      module.eventEmitter.emitOnCustomerAdapterSetSelectedPaymentOptionCallback(payload)
    }
  }

  private fun emitFetchSelectedPaymentOption(payload: ReadableMap) {
    val module = stripePaymentsModule ?: return
    if (usesTypedEvents) {
      module.emitTypedCustomerAdapterFetchSelectedPaymentOption(payload)
    } else {
      module.eventEmitter.emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(payload)
    }
  }

  private fun emitSetupIntentClientSecretForCustomerAttach(payload: ReadableMap) {
    val module = stripePaymentsModule ?: return
    if (usesTypedEvents) {
      module.emitTypedCustomerAdapterSetupIntentClientSecretForCustomerAttach(payload)
    } else {
      module.eventEmitter.emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(payload)
    }
  }

  private suspend fun <T> askJs(
    emit: (String) -> Unit,
    parse: (ReadableMap) -> T,
  ): CustomerAdapter.Result<T> =
    try {
      val response = CustomerSheetRequests.ask(requests, emit)
      response.getString("error")?.let {
        return CustomerAdapter.Result.failure(Exception(it), it)
      }
      CustomerAdapter.Result.success(parse(response))
    } catch (error: CallbackRegistryException) {
      CustomerAdapter.Result.failure(error, error.message ?: "CustomerSheet was destroyed.")
    } catch (error: IllegalArgumentException) {
      CustomerAdapter.Result.failure(error, error.message ?: UNREADABLE_PAYMENT_METHOD)
    } catch (error: UnexpectedNativeTypeException) {
      CustomerAdapter.Result.failure(error, error.message ?: UNREADABLE_PAYMENT_METHOD)
    } catch (error: ClassCastException) {
      CustomerAdapter.Result.failure(error, error.message ?: UNREADABLE_PAYMENT_METHOD)
    }

  private fun decodePaymentMethods(paymentMethodJsonObjects: ReadableArray?): List<PaymentMethod> {
    if (paymentMethodJsonObjects == null) {
      throw IllegalArgumentException(UNREADABLE_PAYMENT_METHOD)
    }
    val paymentMethods = mutableListOf<PaymentMethod>()
    for (index in 0 until paymentMethodJsonObjects.size()) {
      paymentMethods.add(decodePaymentMethod(paymentMethodJsonObjects.getMap(index)))
    }
    return paymentMethods
  }

  private fun decodePaymentMethod(paymentMethodJson: ReadableMap?): PaymentMethod {
    if (paymentMethodJson == null) {
      throw IllegalArgumentException(UNREADABLE_PAYMENT_METHOD)
    }
    return decodePaymentMethodJson(paymentMethodJson.toHashMap() as HashMap<*, *>)
  }

  private fun decodePaymentMethodJson(paymentMethodJson: HashMap<*, *>): PaymentMethod {
    val decoded =
      try {
        PaymentMethod.fromJson(JSONObject(paymentMethodJson))
      } catch (_: JSONException) {
        null
      } catch (_: IllegalArgumentException) {
        null
      }
    val paymentMethod = decoded ?: throw IllegalArgumentException(UNREADABLE_PAYMENT_METHOD)
    if (paymentMethod.id.isNullOrEmpty()) {
      throw IllegalArgumentException(UNREADABLE_PAYMENT_METHOD)
    }
    return paymentMethod
  }

  companion object {
    internal const val UNREADABLE_PAYMENT_METHOD =
      "There was an error converting Payment Method JSON to a Stripe Payment Method"
  }
}
