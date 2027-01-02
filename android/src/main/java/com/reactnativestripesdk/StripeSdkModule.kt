package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.appcompat.app.AppCompatActivity
import androidx.fragment.app.FragmentActivity
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.bridge.WritableNativeMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.systeminfo.ReactNativeVersion
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripe.core.mapToUICustomization
import com.reactnativestripesdk.addresssheet.AddressLauncherManager
import com.reactnativestripesdk.pushprovisioning.PushProvisioningProxy
import com.reactnativestripesdk.pushprovisioning.TapAndPayProxy
import com.reactnativestripesdk.utils.DefaultActivityLifecycleCallbacks
import com.reactnativestripesdk.utils.ErrorType
import com.reactnativestripesdk.utils.StripeUIManager
import com.reactnativestripesdk.utils.createCanAddCardResult
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.createMissingActivityError
import com.reactnativestripesdk.utils.createMissingInitError
import com.reactnativestripesdk.utils.createResult
import com.reactnativestripesdk.utils.getBooleanOr
import com.reactnativestripesdk.utils.getIntOrNull
import com.reactnativestripesdk.utils.getValOr
import com.reactnativestripesdk.utils.mapFromPaymentIntentResult
import com.reactnativestripesdk.utils.mapFromSetupIntentResult
import com.reactnativestripesdk.utils.mapToPaymentMethodType
import com.reactnativestripesdk.utils.mapToPreCollectedConsent
import com.stripe.android.ApiResultCallback
import com.stripe.android.PaymentAuthConfig
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import com.stripe.android.core.ApiVersion
import com.stripe.android.core.AppInfo
import com.stripe.android.core.reactnative.ReactNativeAnalytics
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.RadarSession
import com.stripe.android.model.SetupIntent
import com.stripe.android.payments.bankaccount.CollectBankAccountConfiguration

@ReactModule(name = StripeSdkModule.NAME)
@OptIn(ReactNativeSdkInternal::class)
class StripeSdkModule(
  reactContext: ReactApplicationContext,
) : NativeStripeSdkModuleSpec(reactContext) {

  private val application = reactContext.applicationContext as Application

  private fun paymentsModuleOrNull(): StripePaymentsModule? =
    try {
      reactApplicationContext.getNativeModule(StripePaymentsModule::class.java)
    } catch (_: IllegalStateException) {
      null
    }

  private lateinit var stripe: Stripe
  private lateinit var publishableKey: String
  private var stripeAccountId: String? = null
  private var clientReady = false
  private var clientCopiedFromHolder = false
  private var boundGeneration = -1
  private val clientLock = Any()

  private val stripeUIManagers = mutableListOf<StripeUIManager>()
  private var collectBankAccountLauncherManager: CollectBankAccountLauncherManager? = null
  private var financialConnectionsSheetManager: FinancialConnectionsSheetManager? = null
  internal val composeCompatView: StripeAbstractComposeView.CompatView?
    get() = paymentsModuleOrNull()?.composeCompatView

  val eventEmitter: EventEmitterCompat by lazy { EventEmitterCompat(reactApplicationContext) }

  private fun hasClient(): Boolean =
    synchronized(clientLock) {
      hasClientLocked()
    }

  private fun hasClientLocked(): Boolean =
    clientReady && ::stripe.isInitialized && ::publishableKey.isInitialized

  /**
   * Copies the process client installed by StripeCoreSdk onto this module.
   * A later [StripeClientHolder.install] publishes a new generation, and this
   * copies that client. After the holder is cleared, a client copied from it
   * is dropped. A client set by root [initialise] stays until a later install.
   *
   * A successful bind also registers the activity-recreation callbacks and the
   * compose dummy view, which root [initialise] also does. A repeated bind for
   * the same generation returns before registering again.
   */
  fun bindInstalledClient() {
    // A repeated bind for the same client still means initialization finished, so a
    // host recreation observed before this call must not dismiss the next Stripe UI.
    clearHostRecreationFlag()
    val registeredCallbacks =
      synchronized(clientLock) {
        val snapshot = StripeClientHolder.snapshot()
        if (snapshot.cleared) {
          if (clientCopiedFromHolder) {
            clientReady = false
            clientCopiedFromHolder = false
            AddressLauncherManager.publishableKey = null
          }
          return@synchronized false
        }
        if (hasClientLocked() && snapshot.generation == boundGeneration) {
          return@synchronized false
        }
        val installed = StripeClientHolder.installed()
        val nextStripe = installed.stripe ?: return@synchronized false
        val nextKey = installed.publishableKey ?: return@synchronized false
        stripe = nextStripe
        publishableKey = nextKey
        stripeAccountId = installed.stripeAccountId
        AddressLauncherManager.publishableKey = nextKey
        boundGeneration = snapshot.generation
        clientCopiedFromHolder = true
        clientReady = true
        // Keep registration inside the lock so two first binds cannot both
        // pass the generation check and register the callbacks twice.
        preventActivityRecreation()
        true
      }
    // setupComposeCompatView may post to the UI thread. Do not hold clientLock
    // across that hop: a view bind on the UI thread would wait for this lock.
    if (registeredCallbacks) {
      setupComposeCompatView()
    }
  }

  private fun bindClientOrResolveMissing(promise: Promise): Boolean {
    bindInstalledClient()
    if (!hasClient()) {
      promise.resolve(createMissingInitError())
      return false
    }
    return true
  }

  override fun invalidate() {
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    super.invalidate()

    stripeUIManagers.forEach { it.destroy() }
    stripeUIManagers.clear()
  }

  private fun registerStripeUIManager(uiManager: StripeUIManager) {
    uiManager.create()
    stripeUIManagers.add(uiManager)
  }

  private fun unregisterStripeUIManager(uiManager: StripeUIManager?) {
    val uiManager = uiManager ?: return
    uiManager.destroy()
    stripeUIManagers.remove(uiManager)
  }

  private fun configure3dSecure(params: ReadableMap) {
    val stripe3dsConfigBuilder = PaymentAuthConfig.Stripe3ds2Config.Builder()
    params.getIntOrNull("timeout")?.let { stripe3dsConfigBuilder.setTimeout(it) }
    val uiCustomization = mapToUICustomization(params)

    PaymentAuthConfig.init(
      PaymentAuthConfig
        .Builder()
        .set3ds2Config(
          stripe3dsConfigBuilder
            .setUiCustomization(uiCustomization)
            .build(),
        ).build(),
    )
  }

  @SuppressLint("RestrictedApi")
  override fun getTypedExportedConstants(): Map<String, Any> {
    val packageInfo =
      try {
        reactApplicationContext.packageManager.getPackageInfo(
          reactApplicationContext.packageName,
          0,
        )
      } catch (e: Exception) {
        null
      }

    return mapOf(
      "API_VERSIONS" to
        mapOf(
          "CORE" to ApiVersion.API_VERSION_CODE,
          "ISSUING" to PushProvisioningProxy.getApiVersion(),
        ),
      "SYSTEM_INFO" to
        mapOf(
          "sdkVersion" to STRIPE_ANDROID_SDK_VERSION,
          "osVersion" to android.os.Build.VERSION.RELEASE,
          "deviceType" to "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}",
          "appName" to (
            reactApplicationContext.applicationInfo
              .loadLabel(
                reactApplicationContext.packageManager,
              ).toString()
          ),
          "appVersion" to (packageInfo?.versionName ?: ""),
          "applicationId" to reactApplicationContext.packageName,
          "isNewArchitecture" to true,
          "reactNativeVersion" to
            with(ReactNativeVersion.VERSION) {
              "${get("major")}.${get("minor")}.${get("patch")}"
            },
        ),
    )
  }

  @SuppressLint("RestrictedApi")
  @ReactMethod
  override fun initialise(
    params: ReadableMap,
    promise: Promise,
  ) {
    val publishableKey = getValOr(params, "publishableKey", null) as String
    val appInfo = params.getMap("appInfo") as ReadableMap
    val stripeAccountId = getValOr(params, "stripeAccountId", null)

    params.getMap("threeDSecureParams")?.let {
      configure3dSecure(it)
    }

    val name = getValOr(appInfo, "name", "") as String
    val partnerId = getValOr(appInfo, "partnerId", "")
    val version = getValOr(appInfo, "version", "")

    val url = getValOr(appInfo, "url", "")
    Stripe.appInfo = AppInfo.create(name, version, url, partnerId)
    synchronized(clientLock) {
      this.stripeAccountId = stripeAccountId
      this.publishableKey = publishableKey
      AddressLauncherManager.publishableKey = publishableKey
      stripe = Stripe(reactApplicationContext, publishableKey, stripeAccountId)
      clientReady = true
      clientCopiedFromHolder = false
      boundGeneration = StripeClientHolder.snapshot().generation
    }
    paymentsModuleOrNull()?.setClientFromInitialise(stripe, publishableKey, stripeAccountId)

    PaymentConfiguration.init(reactApplicationContext, publishableKey, stripeAccountId)

    ReactNativeAnalytics.isNewArchitecture = true
    ReactNativeAnalytics.reactNativeVersion =
      with(ReactNativeVersion.VERSION) {
        "${get("major")}.${get("minor")}.${get("patch")}"
      }
    synchronized(clientLock) {
      preventActivityRecreation()
    }
    setupComposeCompatView()

    promise.resolve(null)
  }

  @ReactMethod
  override fun canAddCardToWallet(
    params: ReadableMap,
    promise: Promise,
  ) {
    val last4 =
      getValOr(params, "cardLastFour", null) ?: run {
        promise.resolve(createError("Failed", "You must provide cardLastFour"))
        return
      }

    val cardBrand =
      getValOr(params, "cardBrand", null) ?: run {
        promise.resolve(createError("Failed", "You must provide cardBrand"))
        return
      }

    if (params.getBooleanOr("supportsTapToPay", true) &&
      !PushProvisioningProxy.isNFCEnabled(
        reactApplicationContext,
      )
    ) {
      promise.resolve(createCanAddCardResult(false, "UNSUPPORTED_DEVICE"))
      return
    }

    getCurrentActivityOrResolveWithError(promise)?.let { activity ->
      TapAndPayProxy.checkEligibility(activity, last4, cardBrand) { canAdd, token, error ->
        val result =
          error?.let {
            createCanAddCardResult(false, "MISSING_CONFIGURATION")
          } ?: run {
            val status = if (!canAdd) "CARD_ALREADY_EXISTS" else null
            createCanAddCardResult(canAdd, status, token)
          }
        promise.resolve(result)
      }
    }
  }

  @ReactMethod
  override fun isCardInWallet(
    params: ReadableMap,
    promise: Promise,
  ) {
    val last4 =
      getValOr(params, "cardLastFour", null) ?: run {
        promise.resolve(createError("Failed", "You must provide cardLastFour"))
        return
      }
    getCurrentActivityOrResolveWithError(promise)?.let {
      PushProvisioningProxy.isCardInWallet(it, last4) { isCardInWallet, token, error ->
        val result: WritableMap =
          error ?: run {
            val map = Arguments.createMap()
            map.putBoolean("isInWallet", isCardInWallet)
            map.putMap("token", token)
            map
          }
        promise.resolve(result)
      }
    }
  }

  @ReactMethod
  override fun collectBankAccount(
    isPaymentIntent: Boolean,
    clientSecret: String,
    params: ReadableMap,
    promise: Promise,
  ) {
    val paymentMethodData = params.getMap("paymentMethodData")
    val paymentMethodType = mapToPaymentMethodType(getValOr(params, "paymentMethodType", null))
    if (paymentMethodType != PaymentMethod.Type.USBankAccount) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "collectBankAccount currently only accepts the USBankAccount payment method type.",
        ),
      )
      return
    }

    val billingDetails = paymentMethodData?.getMap("billingDetails")

    val name = billingDetails?.getString("name")
    if (name.isNullOrEmpty()) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "You must provide a name when collecting US bank account details.",
        ),
      )
      return
    }

    val collectParams =
      CollectBankAccountConfiguration.USBankAccount(
        name,
        billingDetails.getString("email"),
      )

    val preCollectedConsent =
      mapToPreCollectedConsent(params).getOrElse {
        promise.resolve(createError(ErrorType.Failed.toString(), it.message))
        return
      }

    if (!bindClientOrResolveMissing(promise)) {
      return
    }

    unregisterStripeUIManager(collectBankAccountLauncherManager)
    collectBankAccountLauncherManager =
      CollectBankAccountLauncherManager(
        context = reactApplicationContext,
        publishableKey = publishableKey,
        stripeAccountId = stripeAccountId,
        clientSecret = clientSecret,
        isPaymentIntent = isPaymentIntent,
        collectParams = collectParams,
        preCollectedConsent = preCollectedConsent,
      ).also {
        registerStripeUIManager(it)
        it.present(promise)
      }
  }

  @ReactMethod
  override fun verifyMicrodeposits(
    isPaymentIntent: Boolean,
    clientSecret: String,
    params: ReadableMap,
    promise: Promise,
  ) {
    val amounts = params.getArray("amounts")
    val descriptorCode = params.getString("descriptorCode")

    if ((amounts != null && descriptorCode != null) || (amounts == null && descriptorCode == null)) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "You must provide either amounts OR descriptorCode, not both.",
        ),
      )
      return
    }
    val paymentCallback =
      object : ApiResultCallback<PaymentIntent> {
        override fun onError(e: Exception) {
          promise.resolve(createError(ErrorType.Failed.toString(), e))
        }

        override fun onSuccess(result: PaymentIntent) {
          promise.resolve(createResult("paymentIntent", mapFromPaymentIntentResult(result)))
        }
      }
    val setupCallback =
      object : ApiResultCallback<SetupIntent> {
        override fun onError(e: Exception) {
          promise.resolve(createError(ErrorType.Failed.toString(), e))
        }

        override fun onSuccess(result: SetupIntent) {
          promise.resolve(createResult("setupIntent", mapFromSetupIntentResult(result)))
        }
      }
    if (amounts != null && amounts.size() != 2) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "Expected 2 integers in the amounts array, but received ${amounts.size()}",
        ),
      )
      return
    }
    startMicrodepositVerification(
      isPaymentIntent,
      clientSecret,
      amounts,
      descriptorCode,
      paymentCallback,
      setupCallback,
      promise,
    )
  }

  private fun startMicrodepositVerification(
    isPaymentIntent: Boolean,
    clientSecret: String,
    amounts: ReadableArray?,
    descriptorCode: String?,
    paymentCallback: ApiResultCallback<PaymentIntent>,
    setupCallback: ApiResultCallback<SetupIntent>,
    promise: Promise,
  ) {
    if (!bindClientOrResolveMissing(promise)) {
      return
    }
    amounts?.let {
      if (isPaymentIntent) {
        stripe.verifyPaymentIntentWithMicrodeposits(
          clientSecret,
          it.getInt(0),
          it.getInt(1),
          paymentCallback,
        )
      } else {
        stripe.verifySetupIntentWithMicrodeposits(
          clientSecret,
          it.getInt(0),
          it.getInt(1),
          setupCallback,
        )
      }
    } ?: descriptorCode?.let {
      if (isPaymentIntent) {
        stripe.verifyPaymentIntentWithMicrodeposits(
          clientSecret,
          it,
          paymentCallback,
        )
      } else {
        stripe.verifySetupIntentWithMicrodeposits(
          clientSecret,
          it,
          setupCallback,
        )
      }
    }
  }

  @ReactMethod
  override fun collectBankAccountToken(
    clientSecret: String,
    params: ReadableMap,
    promise: Promise,
  ) {
    if (!bindClientOrResolveMissing(promise)) {
      return
    }

    // Use connectedAccountId from params if provided, otherwise fall back to global stripeAccountId
    val accountId = getValOr(params, "connectedAccountId", null) ?: stripeAccountId

    val preCollectedConsent =
      mapToPreCollectedConsent(params).getOrElse {
        promise.resolve(createError(ErrorType.Failed.toString(), it.message))
        return
      }

    unregisterStripeUIManager(financialConnectionsSheetManager)
    financialConnectionsSheetManager =
      FinancialConnectionsSheetManager(
        context = reactApplicationContext,
        clientSecret = clientSecret,
        mode = FinancialConnectionsSheetManager.Mode.ForToken,
        publishableKey = publishableKey,
        stripeAccountId = accountId,
        preCollectedConsent = preCollectedConsent,
      ).also {
        registerStripeUIManager(it)
        it.present(promise)
      }
  }

  @ReactMethod
  override fun collectFinancialConnectionsAccounts(
    clientSecret: String,
    params: ReadableMap,
    promise: Promise,
  ) {
    if (!bindClientOrResolveMissing(promise)) {
      return
    }

    // Use connectedAccountId from params if provided, otherwise fall back to global stripeAccountId
    val accountId = getValOr(params, "connectedAccountId", null) ?: stripeAccountId

    val preCollectedConsent =
      mapToPreCollectedConsent(params).getOrElse {
        promise.resolve(createError(ErrorType.Failed.toString(), it.message))
        return
      }

    unregisterStripeUIManager(financialConnectionsSheetManager)
    financialConnectionsSheetManager =
      FinancialConnectionsSheetManager(
        context = reactApplicationContext,
        clientSecret = clientSecret,
        mode = FinancialConnectionsSheetManager.Mode.ForSession,
        publishableKey = publishableKey,
        stripeAccountId = accountId,
        preCollectedConsent = preCollectedConsent,
      ).also {
        registerStripeUIManager(it)
        it.present(promise)
      }
  }

  @ReactMethod
  override fun createRadarSession(promise: Promise) {
    if (!bindClientOrResolveMissing(promise)) {
      return
    }

    stripe.createRadarSession(
      stripeAccountId = stripeAccountId,
      callback =
        object : com.stripe.android.ApiResultCallback<RadarSession> {
          override fun onSuccess(result: RadarSession) {
            val response = WritableNativeMap()
            response.putString("id", result.id)
            promise.resolve(response)
          }

          override fun onError(e: Exception) {
            promise.resolve(createError(ErrorType.Failed.toString(), e))
          }
        },
      activity = getCurrentActivityOrResolveWithError(promise) as? AppCompatActivity,
    )
  }

  @ReactMethod
  override fun setFinancialConnectionsForceNativeFlow(
    enabled: Boolean,
    promise: Promise,
  ) {
    // noop, iOS only
  }

  override fun addListener(eventType: String?) {
    // noop, iOS only
  }

  override fun removeListeners(count: Double) {
    // noop, iOS only
  }

  override fun handleURLCallback(
    url: String,
    promise: Promise,
  ) {
    // noop, iOS only.
  }

  /**
   * Safely get and cast the current activity as an AppCompatActivity. If that fails, the promise
   * provided will be resolved with an error message instructing the user to retry the method.
   */
  private fun getCurrentActivityOrResolveWithError(promise: Promise?): FragmentActivity? {
    (reactApplicationContext.currentActivity as? FragmentActivity)?.let {
      return it
    }
    promise?.resolve(createMissingActivityError())
    return null
  }

  private val activityLifecycleCallbacks =
    object : DefaultActivityLifecycleCallbacks() {
      override fun onActivityCreated(
        activity: Activity,
        savedInstanceState: Bundle?,
      ) {
        // Only set flag when ReactActivity is actually being recreated (savedInstanceState != null)
        // savedInstanceState != null means this is a recreation, not first creation
        if (activity is ReactActivity && savedInstanceState != null) {
          markHostRecreation()
        }

        val isStripeActivity = activity.javaClass.name.startsWith("com.stripe.android")
        val shouldFinish = hostIsRecreating() && isStripeActivity

        if (shouldFinish) {
          activity.finish()
        }

        // Reset flag after finishing Stripe activities
        if (hostIsRecreating() && shouldFinish) {
          Handler(Looper.getMainLooper()).post {
            clearHostRecreationFlag()
          }
        }
      }
    }

  /**
   * React native apps do not properly handle activity re-creation so make
   * sure to dismiss any stripe ui when that happens to make sure apps stay
   * in a consistent state.
   *
   * Note that because of some restrictions on some system ui like google
   * pay this might not always work.
   */
  private fun preventActivityRecreation() {
    clearHostRecreationFlag()
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    application.registerActivityLifecycleCallbacks(activityLifecycleCallbacks)
  }

  private fun clearHostRecreationFlag() {
    paymentsModuleOrNull()?.isRecreatingReactActivity = false
  }

  private fun markHostRecreation() {
    paymentsModuleOrNull()?.isRecreatingReactActivity = true
  }

  private fun hostIsRecreating(): Boolean =
    paymentsModuleOrNull()?.isRecreatingReactActivity ?: false

  internal fun setupComposeCompatView() {
    paymentsModuleOrNull()?.setupComposeCompatView()
  }

  companion object {
    const val NAME = NativeStripeSdkModuleSpec.NAME

    // Read the Stripe Android SDK version from gradle.properties at build time
    private val STRIPE_ANDROID_SDK_VERSION = BuildConfig.STRIPE_ANDROID_SDK_VERSION
  }
}
