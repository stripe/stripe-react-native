package com.reactnativestripesdk

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UnexpectedNativeTypeException
import com.reactnativestripesdk.customersheet.CustomerSheetRequestStore
import com.reactnativestripesdk.customersheet.CustomerSheetRequests
import com.stripe.android.customersheet.CustomerSheet
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class ReactNativeCustomerSessionProvider(
  val context: ReactApplicationContext,
  val intentConfiguration: CustomerSheet.IntentConfiguration,
  private val requests: CustomerSheetRequestStore,
) : CustomerSheet.CustomerSessionProvider() {
  private val stripePaymentsModule = context.getNativeModule(StripePaymentsModule::class.java)

  private val pendingCustomerSessions =
    ConcurrentHashMap<String, CompletableDeferred<CustomerSheet.CustomerSessionClientSecret>>()
  private var isInvalidated = false

  override suspend fun intentConfiguration(): Result<CustomerSheet.IntentConfiguration> =
    Result.success(intentConfiguration)

  override suspend fun provideSetupIntentClientSecret(customerId: String): Result<String> =
    try {
      val response =
        CustomerSheetRequests.ask(requests) { requestId ->
          stripePaymentsModule?.eventEmitter?.emitOnCustomerSessionProviderSetupIntentClientSecret(
            Arguments.createMap().apply { putString("requestId", requestId) },
          )
        }
      response.getString("error")?.let { return Result.failure(IllegalStateException(it)) }
      val clientSecret = response.getString("clientSecret")
      if (clientSecret.isNullOrEmpty()) {
        Result.failure(IllegalStateException("Missing SetupIntent client secret"))
      } else {
        Result.success(clientSecret)
      }
    } catch (error: CallbackRegistryException) {
      Result.failure(error)
    } catch (error: kotlinx.coroutines.CancellationException) {
      Result.failure(error)
    } catch (error: UnexpectedNativeTypeException) {
      Result.failure(error)
    } catch (error: ClassCastException) {
      Result.failure(error)
    }

  override suspend fun providesCustomerSessionClientSecret(): Result<CustomerSheet.CustomerSessionClientSecret> {
    val requestId = UUID.randomUUID().toString()
    val deferred = CompletableDeferred<CustomerSheet.CustomerSessionClientSecret>()
    return try {
      runCatching {
        // Serialize registration and teardown so a retired sheet cannot add a new request.
        synchronized(pendingCustomerSessions) {
          if (isInvalidated) throw CancellationException("CustomerSheet was destroyed")
          pendingCustomerSessions[requestId] = deferred
          val emitter = checkNotNull(stripePaymentsModule?.eventEmitter) { "StripePayments module is unavailable" }
          emitter.emitOnCustomerSessionProviderCustomerSessionClientSecret(
            Arguments.createMap().apply { putString("requestId", requestId) },
          )
        }
        deferred.await()
      }
    } finally {
      pendingCustomerSessions.remove(requestId)
      deferred.cancel()
    }
  }

  internal fun completeCustomerSessionRequest(
    requestId: String,
    response: ReadableMap,
  ): Boolean {
    val deferred = pendingCustomerSessions.remove(requestId) ?: return false
    val result = runCatching {
      response.getString("error")?.let { throw IllegalStateException(it) }
      val customerId = response.getString("customerId")
      val clientSecret = response.getString("clientSecret")
      require(!customerId.isNullOrEmpty() && !clientSecret.isNullOrEmpty()) {
        "Invalid CustomerSessionClientSecret format"
      }
      CustomerSheet.CustomerSessionClientSecret.create(customerId, clientSecret)
    }
    result.fold(deferred::complete, deferred::completeExceptionally)
    return true
  }

  internal fun invalidate() {
    val requests = synchronized(pendingCustomerSessions) {
      isInvalidated = true
      val requests = pendingCustomerSessions.values.toList()
      pendingCustomerSessions.clear()
      requests
    }
    requests.forEach { it.cancel() }
  }
}
