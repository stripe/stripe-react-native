package com.reactnativestripe.core

import android.net.Uri
import androidx.appcompat.app.AppCompatActivity
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.systeminfo.ReactNativeVersion
import com.stripe.android.PaymentAuthConfig
import com.stripe.android.Stripe
import com.stripe.android.core.ApiVersion
import com.stripe.android.core.AppInfo
import com.stripe.android.core.exception.APIException
import com.stripe.android.core.exception.AuthenticationException
import com.stripe.android.core.exception.InvalidRequestException
import com.stripe.android.core.exception.StripeException
import com.stripe.android.core.reactnative.ReactNativeAnalytics
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.exception.CardException
import com.stripe.android.model.RadarSession

@ReactModule(name = StripeSdkModule.NAME)
@OptIn(ReactNativeSdkInternal::class)
class StripeSdkModule(
  reactContext: ReactApplicationContext,
) : NativeStripeCoreSdkModuleSpec(reactContext) {
  @Volatile
  private var runtimeInvalidated: Boolean = false

  init {
    // A new module instance is a new JS runtime. The holder survives reload.
    // Clear only a leftover client or one whose owner runtime is already gone.
    StripeClientHolder.clearIfUnownedOrInvalidated()
  }

  override fun invalidate() {
    // The holder records the dead owner and drops its client under one lock.
    StripeClientHolder.markRuntimeInvalidated(this)
    runtimeInvalidated = true
    super.invalidate()
  }

  override fun getTypedExportedConstants(): MutableMap<String, Any> {
    val packageInfo =
      try {
        reactApplicationContext.packageManager.getPackageInfo(
          reactApplicationContext.packageName,
          0,
        )
      } catch (_: Exception) {
        null
      }
    val issuing =
      try {
        Class
          .forName("com.stripe.android.pushProvisioning.PushProvisioningActivity")
          .getField("API_VERSION")
          .get(null) as? String ?: ""
      } catch (_: Throwable) {
        ""
      }
    return mutableMapOf(
      "API_VERSIONS" to
        mapOf(
          "CORE" to ApiVersion.API_VERSION_CODE,
          "ISSUING" to issuing,
        ),
      "SYSTEM_INFO" to
        mapOf(
          "sdkVersion" to Stripe.VERSION_NAME,
          "osVersion" to android.os.Build.VERSION.RELEASE,
          "deviceType" to "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}",
          "appName" to (
            reactApplicationContext.applicationInfo
              .loadLabel(
                reactApplicationContext.packageManager,
              ).toString()
          ),
          "appVersion" to (packageInfo?.versionName ?: ""),
          "isNewArchitecture" to true,
          "reactNativeVersion" to
            with(ReactNativeVersion.VERSION) {
              "${get("major")}.${get("minor")}.${get("patch")}"
            },
        ),
    )
  }

  @Suppress("TooGenericExceptionCaught", "LongMethod")
  override fun initialise(
    params: ReadableMap,
    promise: Promise,
  ) {
    try {
      // A module is not reused after invalidate. A late initialise must not install again.
      if (runtimeInvalidated) {
        promise.resolve(missingInitError())
        return
      }

      val publishableKey = stringOrNull(params, "publishableKey")
      val appInfo = params.getMap("appInfo")
      if (publishableKey == null || appInfo == null) {
        promise.resolve(
          errorMap(
            "Failed",
            "publishableKey and appInfo are required.",
            "publishableKey and appInfo are required.",
            null,
            null,
            null,
            null,
          ),
        )
        return
      }
      val stripeAccountId = stringOrNull(params, "stripeAccountId")?.takeIf { it.isNotBlank() }

      val stripe =
        try {
          Stripe(reactApplicationContext, publishableKey, stripeAccountId)
        } catch (error: Exception) {
          promise.resolve(failed(error))
          return
        }
      val wrote =
        try {
          StripeClientHolder.install(
            reactApplicationContext,
            stripe,
            publishableKey,
            stripeAccountId,
            owner = this,
          )
        } catch (error: Exception) {
          promise.resolve(failed(error))
          return
        }
      if (!wrote) {
        promise.resolve(missingInitError())
        return
      }

      val name = stringOrNull(appInfo, "name") ?: ""
      val partnerId = stringOrNull(appInfo, "partnerId") ?: ""
      val version = stringOrNull(appInfo, "version") ?: ""
      val url = stringOrNull(appInfo, "url") ?: ""
      Stripe.appInfo = AppInfo.create(name, version, url, partnerId)

      ReactNativeAnalytics.isNewArchitecture = true
      ReactNativeAnalytics.reactNativeVersion =
        with(ReactNativeVersion.VERSION) {
          "${get("major")}.${get("minor")}.${get("patch")}"
        }
      promise.resolve(null)
    } catch (error: Exception) {
      promise.resolve(failed(error))
    }
  }

  @Suppress("TooGenericExceptionCaught")
  override fun configure(
    params: ReadableMap,
    promise: Promise,
  ) {
    try {
      if (params.hasKey("advancedFraudSignalsEnabled")) {
        Stripe.advancedFraudSignalsEnabled = params.getBoolean("advancedFraudSignalsEnabled")
      }

      params.getMap("threeDSecureParams")?.let { configure3dSecure(it) }
      promise.resolve(null)
    } catch (error: Exception) {
      promise.resolve(failed(error))
    }
  }

  @Suppress("TooGenericExceptionCaught")
  override fun createRadarSession(
    client: ReadableMap?,
    promise: Promise,
  ) {
    try {
      val installed = StripeClientHolder.installed()
      val processStripe = installed.stripe
      if (processStripe == null) {
        promise.resolve(missingInitError())
        return
      }

      val activity = currentActivity(promise) ?: return
      val callKey = stringOrNull(client, "publishableKey")
      val callAccount = stringOrNull(client, "stripeAccountId")?.takeIf { it.isNotBlank() }
      val differs =
        callKey != null &&
          (
            callKey != installed.publishableKey ||
              (callAccount ?: "") != (installed.stripeAccountId ?: "")
          )
      val stripe =
        if (differs) {
          Stripe(reactApplicationContext, callKey!!, callAccount)
        } else {
          processStripe
        }
      stripe.createRadarSession(
        stripeAccountId = if (differs) callAccount else installed.stripeAccountId,
        callback =
          object : com.stripe.android.ApiResultCallback<RadarSession> {
            override fun onSuccess(result: RadarSession) {
              val response = Arguments.createMap()
              response.putString("id", result.id)
              promise.resolve(response)
            }

            override fun onError(e: Exception) {
              promise.resolve(failed(e))
            }
          },
        activity = activity as? AppCompatActivity,
      )
    } catch (error: Exception) {
      promise.resolve(failed(error))
    }
  }

  override fun handleURLCallback(
    url: String,
    promise: Promise,
  ) {
    UiThreadUtil.runOnUiThread {
      try {
        val uri = Uri.parse(url)
        if (url.isBlank() || uri.scheme.isNullOrEmpty()) {
          promise.resolve(false)
          return@runOnUiThread
        }
        promise.resolve(StripeURLCallbackHandler.handle(uri))
      } catch (_: Exception) {
        promise.resolve(false)
      }
    }
  }

  private fun configure3dSecure(params: ReadableMap) {
    // A map without timeout must not replace the installed timeout with
    // builder defaults. UI customization still applies on that path.
    val timeout = intOrNull(params, "timeout") ?: installed3dsTimeout()
    val uiCustomization = mapToUICustomization(params)
    PaymentAuthConfig.init(
      PaymentAuthConfig
        .Builder()
        .set3ds2Config(
          PaymentAuthConfig.Stripe3ds2Config
            .Builder()
            .setTimeout(timeout)
            .setUiCustomization(uiCustomization)
            .build(),
        ).build(),
    )
  }

  private fun installed3dsTimeout(): Int {
    val config = PaymentAuthConfig.get()
    val threeDs =
      config.javaClass
        .getMethod("getStripe3ds2Config\$payments_core_release")
        .invoke(config)
    return threeDs.javaClass
      .getMethod("getTimeout\$payments_core_release")
      .invoke(threeDs) as Int
  }

  private fun currentActivity(promise: Promise): FragmentActivity? {
    (reactApplicationContext.currentActivity as? FragmentActivity)?.let { return it }
    promise.resolve(
      errorMap(
        "Failed",
        "Activity doesn't exist yet. You can safely retry this method.",
        null,
        null,
        null,
        null,
        null,
      ),
    )
    return null
  }

  companion object {
    const val NAME = NativeStripeCoreSdkModuleSpec.NAME
  }
}

private fun stringOrNull(
  map: ReadableMap?,
  key: String,
): String? =
  if (map?.hasKey(key) == true && map.getType(key) == ReadableType.String) {
    map.getString(key)
  } else {
    null
  }

private fun intOrNull(
  map: ReadableMap?,
  key: String,
): Int? =
  if (map?.hasKey(key) == true && map.getType(key) == ReadableType.Number) {
    map.getInt(key)
  } else {
    null
  }

private fun missingInitError(): WritableMap =
  errorMap(
    "Failed",
    "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
    "Stripe has not been initialized. Mount a StripeClientProvider or call installStripeClient before this call.",
    null,
    null,
    null,
    null,
  )

private fun failed(error: Exception): WritableMap {
  val nativeErrorCode = error::class.java.name
  return when (error) {
    is CardException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
        nativeErrorCode,
      )
    is InvalidRequestException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
        nativeErrorCode,
      )
    is AuthenticationException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
        nativeErrorCode,
      )
    is APIException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
        nativeErrorCode,
      )
    is StripeException ->
      errorMap(
        "Failed",
        error.message,
        error.localizedMessage,
        error.stripeError?.declineCode,
        error.stripeError?.type,
        error.stripeError?.code,
        nativeErrorCode,
      )
    else ->
      errorMap("Failed", error.message, error.localizedMessage, null, null, null, nativeErrorCode)
  }
}

private fun errorMap(
  code: String,
  message: String?,
  localizedMessage: String?,
  declineCode: String?,
  type: String?,
  stripeErrorCode: String?,
  nativeErrorCode: String?,
): WritableMap {
  val map = Arguments.createMap()
  val details = Arguments.createMap()
  details.putString("code", code)
  details.putString("message", message)
  details.putString("localizedMessage", localizedMessage)
  details.putString("declineCode", declineCode)
  details.putString("type", type)
  details.putString("stripeErrorCode", stripeErrorCode)
  details.putString("nativeErrorCode", nativeErrorCode)
  map.putMap("error", details)
  return map
}
