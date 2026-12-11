package com.reactnativestripe.issuing

import android.app.Activity
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.reactnativestripe.core.publishedIssuingApiVersion
import com.stripe.android.pushProvisioning.PushProvisioningActivity
import java.lang.reflect.InvocationHandler
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method
import java.lang.reflect.Proxy

private const val TAG = "StripeIssuing"
private const val FALLBACK_MASTERCARD_CONSTANT = 3
private const val FALLBACK_VISA_CONSTANT = 4

internal fun issuingApiVersion(): String = PushProvisioningActivity.API_VERSION

internal fun publishIssuingApiVersion() {
  publishedIssuingApiVersion = issuingApiVersion()
}

internal fun nfcEnabled(context: ReactApplicationContext): Boolean {
  if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC)) {
    return false
  }
  return NfcAdapter.getDefaultAdapter(context)?.isEnabled == true
}

internal object TapAndPayHandles {
  val tapAndPayClass: Class<*> by lazy { Class.forName("com.google.android.gms.tapandpay.TapAndPay") }
  val getClient: Method by lazy { tapAndPayClass.getMethod("getClient", Activity::class.java) }
  val clientClass: Class<*> by lazy { Class.forName("com.google.android.gms.tapandpay.TapAndPayClient") }
  val tokenize: Method by lazy {
    clientClass.getMethod(
      "tokenize",
      Activity::class.java,
      String::class.java,
      Int::class.javaPrimitiveType,
      String::class.java,
      Int::class.javaPrimitiveType,
      Int::class.javaPrimitiveType,
    )
  }
  val requestClass: Class<*> by lazy {
    Class.forName("com.google.android.gms.tapandpay.issuer.HasEligibleTokenizationTargetRequest")
  }
  val hasEligible: Method by lazy {
    clientClass.getMethod("hasEligibleTokenizationTarget", requestClass)
  }
  val listTokens: Method by lazy { clientClass.getMethod("listTokens") }
  private val addComplete = mutableMapOf<Class<*>, Method>()
  private val isSuccessful = mutableMapOf<Class<*>, Method?>()
  private val getResult = mutableMapOf<Class<*>, Method?>()
  private val getException = mutableMapOf<Class<*>, Method?>()

  fun onCompleteMethod(task: Any): Method =
    addComplete.getOrPut(task.javaClass) {
      val matches =
        task.javaClass.methods.filter { candidate ->
          candidate.name == "addOnCompleteListener" &&
            candidate.parameterTypes.size == 1 &&
            candidate.parameterTypes[0].isInterface
        }
      matches.firstOrNull { candidate ->
        candidate.parameterTypes[0].name == "com.google.android.gms.tasks.OnCompleteListener"
      } ?: matches.first()
    }

  fun isSuccessful(task: Any): Boolean {
    val method =
      isSuccessful.getOrPut(task.javaClass) {
        task.javaClass.methods.firstOrNull { candidate ->
          candidate.name == "isSuccessful" && candidate.parameterTypes.isEmpty()
        }
      }
    return method?.invoke(task) as? Boolean ?: false
  }

  fun readBoolean(task: Any): Boolean = resultMethod(task)?.invoke(task) as? Boolean ?: false

  fun readList(task: Any): List<*> = resultMethod(task)?.invoke(task) as? List<*> ?: emptyList<Any>()

  fun readException(task: Any): Any? {
    val method =
      getException.getOrPut(task.javaClass) {
        task.javaClass.methods.firstOrNull { candidate ->
          candidate.name == "getException" && candidate.parameterTypes.isEmpty()
        }
      }
    return method?.invoke(task)
  }

  private fun resultMethod(task: Any): Method? =
    getResult.getOrPut(task.javaClass) {
      task.javaClass.methods.firstOrNull { candidate ->
        candidate.name == "getResult" && candidate.parameterTypes.isEmpty()
      }
    }
}

internal data class WalletTarget(
  val eligible: Boolean,
  val token: WritableMap? = null,
)

internal object IssuingProbes {
  var nfcEnabled: (ReactApplicationContext) -> Boolean = ::nfcEnabled
  var tapAndPayAvailable: () -> Boolean = {
    try {
      TapAndPayHandles.tapAndPayClass
      true
    } catch (_: ClassNotFoundException) {
      false
    } catch (_: LinkageError) {
      false
    }
  }
  var hasTarget: (Activity, String, String, (WalletTarget) -> Unit, (String) -> Unit) -> Unit =
    ::defaultHasTarget
}

internal fun defaultHasTarget(
  activity: Activity,
  last4: String,
  brand: String,
  onResult: (WalletTarget) -> Unit,
  onError: (String) -> Unit,
) {
  try {
    val client = TapAndPayHandles.getClient.invoke(null, activity)
    val request = buildEligibilityRequest(last4, brand)
    val task = TapAndPayHandles.hasEligible.invoke(client, request) ?: return fallbackToListTokens(
      activity,
      last4,
      onResult,
      onError,
    )
    try {
      listen(task) { completed ->
        handleEligibilityTask(activity, last4, completed, onResult, onError)
      }
    } catch (error: InvocationTargetException) {
      onError(error.targetException?.message ?: "Google TapAndPay dependency not found.")
    }
  } catch (error: Exception) {
    Log.e(
      TAG,
      "There was a problem calling hasEligibleTokenizationTarget with Google TapAndPay: " + error.message,
    )
    fallbackToListTokens(activity, last4, onResult, onError)
  }
}

private fun handleEligibilityTask(
  activity: Activity,
  last4: String,
  completed: Any,
  onResult: (WalletTarget) -> Unit,
  onError: (String) -> Unit,
) {
  try {
    if (!TapAndPayHandles.isSuccessful(completed)) {
      Log.w(
        TAG,
        "hasEligibleTokenizationTarget failed, falling back to listTokens: " +
          TapAndPayHandles.readException(completed),
      )
      fallbackToListTokens(activity, last4, onResult, onError)
      return
    }
    val hasTarget = TapAndPayHandles.readBoolean(completed)
    findExistingToken(activity, last4) { _, token, _ ->
      onResult(WalletTarget(hasTarget, token))
    }
  } catch (error: InvocationTargetException) {
    onError(error.targetException?.message ?: "Google TapAndPay dependency not found.")
  } catch (error: Exception) {
    onError(error.message ?: "Google TapAndPay dependency not found.")
  }
}

private fun fallbackToListTokens(
  activity: Activity,
  cardLastFour: String,
  onResult: (WalletTarget) -> Unit,
  onError: (String) -> Unit,
) {
  findExistingToken(activity, cardLastFour) { inWallet, token, error ->
    if (error != null) {
      onError(error)
    } else {
      onResult(WalletTarget(!inWallet, token))
    }
  }
}

private fun findExistingToken(
  activity: Activity,
  cardLastFour: String,
  callback: (inWallet: Boolean, token: WritableMap?, error: String?) -> Unit,
) {
  val tokens = listWalletTokens(activity)
  if (tokens == null) {
    callback(false, null, "Google TapAndPay dependency not found.")
    return
  }
  listen(tokens) { task -> deliverListedTokens(task, cardLastFour, callback) }
}

private fun deliverListedTokens(
  task: Any,
  cardLastFour: String,
  callback: (inWallet: Boolean, token: WritableMap?, error: String?) -> Unit,
) {
  try {
    val listed = if (TapAndPayHandles.isSuccessful(task)) TapAndPayHandles.readList(task) else null
    if (listed == null) {
      Log.e(TAG, "Unable to fetch existing tokens from Google TapAndPay.")
      callback(false, null, null)
      return
    }
    val match = listed.firstOrNull { token -> token != null && isTokenInWallet(token, cardLastFour) }
    if (match != null) {
      callback(true, mapFromTokenInfo(match), null)
    } else {
      callback(false, null, null)
    }
  } catch (error: InvocationTargetException) {
    callback(false, null, error.targetException?.message ?: "Google TapAndPay dependency not found.")
  } catch (error: Exception) {
    callback(false, null, error.message ?: "Google TapAndPay dependency not found.")
  }
}

private fun listWalletTokens(activity: Activity): Any? =
  try {
    val client = TapAndPayHandles.getClient.invoke(null, activity)
    TapAndPayHandles.listTokens.invoke(client)
  } catch (error: Exception) {
    Log.e(TAG, "There was a problem listing tokens with Google TapAndPay: " + error.message)
    null
  }

private fun isTokenInWallet(
  token: Any,
  newLastFour: String,
): Boolean =
  try {
    val existingFpanLastFour =
      Class
        .forName("com.google.android.gms.tapandpay.issuer.TokenInfo")
        .getMethod("getFpanLastFour")
        .invoke(token) as String
    existingFpanLastFour == newLastFour
  } catch (error: Exception) {
    Log.e(TAG, "There was a problem getting the FPAN with Google TapAndPay: " + error.message)
    false
  }

private fun buildEligibilityRequest(
  cardLastFour: String,
  cardBrand: String,
): Any {
  val (network, tokenServiceProvider) = mapBrandToConstants(cardBrand)
  val builderClass =
    Class.forName(
      "com.google.android.gms.tapandpay.issuer.HasEligibleTokenizationTargetRequest\$Builder",
    )
  val builder = builderClass.getDeclaredConstructor().newInstance()
  builderClass.getMethod("setIdentifier", String::class.java).invoke(builder, cardLastFour)
  invokeIntSetter(builderClass, builder, "setNetwork", network)
  invokeIntSetter(builderClass, builder, "setTokenServiceProvider", tokenServiceProvider)
  builderClass.getMethod("setIssuerName", String::class.java).invoke(builder, "Stripe")
  return builderClass.getMethod("build").invoke(builder)
    ?: error("HasEligibleTokenizationTargetRequest.Builder.build returned null")
}

private fun invokeIntSetter(
  builderClass: Class<*>,
  builder: Any,
  name: String,
  value: Int,
) {
  val primitive = Int::class.javaPrimitiveType
  val boxed = Int::class.javaObjectType
  val method =
    builderClass.methods.first { candidate ->
      candidate.name == name &&
        candidate.parameterCount == 1 &&
        (candidate.parameterTypes[0] == primitive || candidate.parameterTypes[0] == boxed)
    }
  method.invoke(builder, value)
}

private fun mapBrandToConstants(cardBrand: String): Pair<Int, Int> {
  try {
    val tapAndPayClass = Class.forName("com.google.android.gms.tapandpay.TapAndPay")
    return if (cardBrand.lowercase() == "mastercard") {
      Pair(
        tapAndPayClass.getField("CARD_NETWORK_MASTERCARD").getInt(null),
        tapAndPayClass.getField("TOKEN_PROVIDER_MASTERCARD").getInt(null),
      )
    } else {
      Pair(
        tapAndPayClass.getField("CARD_NETWORK_VISA").getInt(null),
        tapAndPayClass.getField("TOKEN_PROVIDER_VISA").getInt(null),
      )
    }
  } catch (error: Exception) {
    Log.e(TAG, "There was a problem getting TapAndPay constants: " + error.message)
    return if (cardBrand.lowercase() == "mastercard") {
      Pair(FALLBACK_MASTERCARD_CONSTANT, FALLBACK_MASTERCARD_CONSTANT)
    } else {
      Pair(FALLBACK_VISA_CONSTANT, FALLBACK_VISA_CONSTANT)
    }
  }
}

private fun mapFromTokenInfo(token: Any): WritableMap {
  val result = IssuingMaps.create()
  try {
    val tokenInfoClass = Class.forName("com.google.android.gms.tapandpay.issuer.TokenInfo")
    result.putString("id", tokenInfoClass.getMethod("getIssuerTokenId").invoke(token) as String)
    val fpan = tokenInfoClass.getMethod("getFpanLastFour").invoke(token) as String
    result.putString("cardLastFour", fpan)
    result.putString("fpanLastFour", fpan)
    result.putString("dpanLastFour", tokenInfoClass.getMethod("getDpanLastFour").invoke(token) as String)
    result.putString("issuer", tokenInfoClass.getMethod("getIssuerName").invoke(token) as String)
    result.putString(
      "status",
      mapFromTokenState(tokenInfoClass.getMethod("getTokenState").invoke(token) as Int),
    )
    result.putInt("network", tokenInfoClass.getMethod("getNetwork").invoke(token) as Int)
    result.putInt(
      "serviceProvider",
      tokenInfoClass.getMethod("getTokenServiceProvider").invoke(token) as Int,
    )
  } catch (error: Exception) {
    Log.e(TAG, "There was a problem mapping the token information with Google TapAndPay: " + error.message)
  }
  return result
}

private fun mapFromTokenState(status: Int): String {
  try {
    val tapAndPayClass = Class.forName("com.google.android.gms.tapandpay.TapAndPay")
    return when (status) {
      tapAndPayClass.getField("TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION").get(tapAndPayClass) ->
        "TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION"
      tapAndPayClass.getField("TOKEN_STATE_PENDING").get(tapAndPayClass) -> "TOKEN_STATE_PENDING"
      tapAndPayClass.getField("TOKEN_STATE_SUSPENDED").get(tapAndPayClass) ->
        "TOKEN_STATE_SUSPENDED"
      tapAndPayClass.getField("TOKEN_STATE_ACTIVE").get(tapAndPayClass) -> "TOKEN_STATE_ACTIVE"
      tapAndPayClass.getField("TOKEN_STATE_FELICA_PENDING_PROVISIONING").get(tapAndPayClass) ->
        "TOKEN_STATE_FELICA_PENDING_PROVISIONING"
      tapAndPayClass.getField("TOKEN_STATE_UNTOKENIZED").get(tapAndPayClass) ->
        "TOKEN_STATE_UNTOKENIZED"
      else -> "UNKNOWN"
    }
  } catch (error: Exception) {
    Log.e(TAG, "There was a problem mapping the token state with Google TapAndPay: " + error.message)
    return "UNKNOWN"
  }
}

private fun listen(
  task: Any,
  onComplete: (Any) -> Unit,
) {
  val method = TapAndPayHandles.onCompleteMethod(task)
  val listenerType = method.parameterTypes[0]
  val listener =
    Proxy.newProxyInstance(
      listenerType.classLoader ?: task.javaClass.classLoader,
      arrayOf(listenerType),
      object : InvocationHandler {
        override fun invoke(
          proxy: Any?,
          called: Method,
          args: Array<out Any>?,
        ): Any? {
          if (called.name == "onComplete") {
            val completed = args?.firstOrNull()
            if (completed != null) {
              onComplete(completed)
            }
            return null
          }
          return when (called.name) {
            "equals" -> false
            "hashCode" -> 0
            "toString" -> "OnCompleteListener"
            else -> null
          }
        }
      },
    )
  method.invoke(task, listener)
}

@ReactModule(name = StripeIssuingModule.NAME)
class StripeIssuingModule(
  reactContext: ReactApplicationContext,
) : NativeStripeIssuingModuleSpec(reactContext) {
  public override fun getTypedExportedConstants(): MutableMap<String, Any> {
    publishIssuingApiVersion()
    return mutableMapOf(
      "API_VERSIONS" to mapOf("ISSUING" to publishedIssuingApiVersion),
    )
  }

  override fun canAddCardToWallet(
    params: ReadableMap,
    promise: Promise,
  ) {
    val last4 = params.getString("cardLastFour")
    if (last4.isNullOrBlank()) {
      promise.reject("Failed", "You must provide cardLastFour")
      return
    }
    val brand = params.getString("cardBrand")
    if (brand.isNullOrBlank()) {
      promise.reject("Failed", "You must provide cardBrand")
      return
    }
    val supportsTapToPay =
      if (params.hasKey("supportsTapToPay")) params.getBoolean("supportsTapToPay") else true
    val nfc = IssuingProbes.nfcEnabled(reactApplicationContext)
    val available = IssuingProbes.tapAndPayAvailable()
    val activity = reactApplicationContext.currentActivity

    fun finish(target: WalletTarget) {
      val decision =
        decideEligibility(
          supportsTapToPay,
          nfc,
          available,
          target.eligible,
          target.token?.getString("status"),
        )
      val map = IssuingMaps.create()
      map.putBoolean("canAddCard", decision.canAddCard)
      val details = IssuingMaps.create()
      if (decision.status != null) {
        details.putString("status", decision.status)
      }
      if (target.token != null) {
        details.putMap("token", target.token)
      }
      map.putMap("details", details)
      promise.resolve(map)
    }

    if (supportsTapToPay && !nfc) {
      finish(WalletTarget(eligible = false))
      return
    }
    if (activity == null) {
      val error = IssuingMaps.create()
      error.putString("code", "Failed")
      error.putString(
        "message",
        "Activity doesn't exist yet. You can safely retry this method.",
      )
      val map = IssuingMaps.create()
      map.putMap("error", error)
      promise.resolve(map)
      return
    }
    if (!available) {
      finish(WalletTarget(eligible = false))
      return
    }
    IssuingProbes.hasTarget(
      activity,
      last4,
      brand,
      ::finish,
    ) { _ ->
      val map = IssuingMaps.create()
      map.putBoolean("canAddCard", false)
      val details = IssuingMaps.create()
      details.putString("status", "MISSING_CONFIGURATION")
      map.putMap("details", details)
      promise.resolve(map)
    }
  }

  companion object {
    const val NAME = NativeStripeIssuingModuleSpec.NAME
  }
}
