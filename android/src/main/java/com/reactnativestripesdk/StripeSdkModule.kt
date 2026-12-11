package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import androidx.core.net.toUri
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.findViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.findViewTreeSavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.facebook.react.ReactActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.modules.systeminfo.ReactNativeVersion
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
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
import com.reactnativestripesdk.utils.getValOr
import com.reactnativestripesdk.utils.mapFromPaymentIntentResult
import com.reactnativestripesdk.utils.mapFromSetupIntentResult
import com.reactnativestripesdk.utils.mapToPaymentMethodType
import com.reactnativestripesdk.utils.mapToPreCollectedConsent
import com.stripe.android.ApiResultCallback
import com.stripe.android.Stripe
import com.stripe.android.core.ApiVersion
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.PaymentMethod
import com.stripe.android.model.SetupIntent
import com.stripe.android.payments.bankaccount.CollectBankAccountConfiguration
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

@ReactModule(name = StripeSdkModule.NAME)
@OptIn(ReactNativeSdkInternal::class)
class StripeSdkModule(
  reactContext: ReactApplicationContext,
) : NativeStripeSdkModuleSpec(reactContext) {

  private val application = reactContext.applicationContext as Application

  private data class InstalledCall(
    val stripe: Stripe,
    val publishableKey: String,
    val stripeAccountId: String?,
  )

  private fun tokenStripeAndAccount(
    callClient: ProcessClientGuard.CallClient?,
    installed: StripeClientHolder.Installed,
  ): Pair<Stripe, String?>? {
    val processStripe = installed.stripe ?: return null
    return if (callClient != null) {
      CallStripeInstances.stripe(reactApplicationContext, callClient) to callClient.stripeAccountId
    } else {
      processStripe to installed.stripeAccountId
    }
  }

  private fun installedCall(
    client: ReadableMap?,
    promise: Promise,
  ): InstalledCall? {
    val installed = StripeClientHolder.installed()
    val callClient = ProcessClientGuard.callClientOrNull(client, installed)
    val (stripe, account) =
      tokenStripeAndAccount(callClient, installed) ?: run {
        promise.resolve(createMissingInitError())
        return null
      }
    val publishableKey =
      callClient?.publishableKey ?: installed.publishableKey ?: run {
        promise.resolve(createMissingInitError())
        return null
      }
    return InstalledCall(stripe, publishableKey, account)
  }

  private var boundClientGeneration = -1

  private val stripeUIManagers = mutableListOf<StripeUIManager>()
  private var collectBankAccountLauncherManager: CollectBankAccountLauncherManager? = null
  private var financialConnectionsSheetManager: FinancialConnectionsSheetManager? = null

  internal var composeCompatView: StripeAbstractComposeView.CompatView? = null

  // Storage for pending stripe-connect:// deep link URLs to prevent Expo Router from receiving them
  private val pendingStripeConnectUrls = mutableListOf<String>()
  private val pendingUrlsLock = Any()

  val eventEmitter: EventEmitterCompat by lazy { EventEmitterCompat(reactApplicationContext) }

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
          "isNewArchitecture" to true,
          "reactNativeVersion" to
            with(ReactNativeVersion.VERSION) {
              "${get("major")}.${get("minor")}.${get("patch")}"
            },
        ),
    )
  }

  @ReactMethod
  override fun canAddCardToWallet(
    params: ReadableMap,
    promise: Promise,
  ) {
    bindInstalledClient()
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
    bindInstalledClient()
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
    client: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val paymentMethodData = params.getMap("paymentMethodData")
    val paymentMethodType = mapToPaymentMethodType(getValOr(params, "paymentMethodType", null))
    val billingDetails = paymentMethodData?.getMap("billingDetails")
    val accountName = billingDetails?.getString("name")
    if (paymentMethodType == PaymentMethod.Type.USBankAccount && accountName.isNullOrEmpty()) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "You must provide a name when collecting US bank account details.",
        ),
      )
      return
    }
    val call = installedCall(client, promise) ?: return
    if (paymentMethodType != PaymentMethod.Type.USBankAccount) {
      promise.resolve(
        createError(
          ErrorType.Failed.toString(),
          "collectBankAccount currently only accepts the USBankAccount payment method type.",
        ),
      )
      return
    }

    val collectParams =
      CollectBankAccountConfiguration.USBankAccount(
        accountName ?: "",
        billingDetails?.getString("email"),
      )

    val preCollectedConsent =
      mapToPreCollectedConsent(params).getOrElse {
        promise.resolve(createError(ErrorType.Failed.toString(), it.message))
        return
      }

    unregisterStripeUIManager(collectBankAccountLauncherManager)
    collectBankAccountLauncherManager =
      CollectBankAccountLauncherManager(
        context = reactApplicationContext,
        publishableKey = call.publishableKey,
        stripeAccountId = call.stripeAccountId,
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
  @Suppress("LongMethod")
  override fun verifyMicrodeposits(
    isPaymentIntent: Boolean,
    clientSecret: String,
    params: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val call = installedCall(client, promise) ?: return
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

    amounts?.let {
      if (it.size() != 2) {
        promise.resolve(
          createError(
            ErrorType.Failed.toString(),
            "Expected 2 integers in the amounts array, but received ${it.size()}",
          ),
        )
        return
      }

      if (isPaymentIntent) {
        call.stripe.verifyPaymentIntentWithMicrodeposits(
          clientSecret,
          it.getInt(0),
          it.getInt(1),
          paymentCallback,
        )
      } else {
        call.stripe.verifySetupIntentWithMicrodeposits(
          clientSecret,
          it.getInt(0),
          it.getInt(1),
          setupCallback,
        )
      }
    } ?: descriptorCode?.let {
      if (isPaymentIntent) {
        call.stripe.verifyPaymentIntentWithMicrodeposits(
          clientSecret,
          it,
          paymentCallback,
        )
      } else {
        call.stripe.verifySetupIntentWithMicrodeposits(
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
    client: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val preCollectedConsent =
      mapToPreCollectedConsent(params).getOrElse {
        promise.resolve(createError(ErrorType.Failed.toString(), it.message))
        return
      }
    val call = installedCall(client, promise) ?: return

    // Use connectedAccountId from params if provided, otherwise fall back to the call's or global stripeAccountId
    val accountId = getValOr(params, "connectedAccountId", null) ?: call.stripeAccountId

    unregisterStripeUIManager(financialConnectionsSheetManager)
    financialConnectionsSheetManager =
      FinancialConnectionsSheetManager(
        context = reactApplicationContext,
        clientSecret = clientSecret,
        mode = FinancialConnectionsSheetManager.Mode.ForToken,
        publishableKey = call.publishableKey,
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
    client: ReadableMap?,
    promise: Promise,
  ) {
    bindInstalledClient()
    val call = installedCall(client, promise) ?: return

    // Use connectedAccountId from params if provided, otherwise fall back to the call's or global stripeAccountId
    val accountId = getValOr(params, "connectedAccountId", null) ?: call.stripeAccountId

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
        publishableKey = call.publishableKey,
        stripeAccountId = accountId,
        preCollectedConsent = preCollectedConsent,
      ).also {
        registerStripeUIManager(it)
        it.present(promise)
      }
  }

  @ReactMethod
  override fun setFinancialConnectionsForceNativeFlow(
    enabled: Boolean,
    promise: Promise,
  ) {
    bindInstalledClient()
    // noop, iOS only
  }

  @ReactMethod
  override fun openAuthenticatedWebView(
    id: String,
    url: String,
    promise: Promise,
  ) {
    bindInstalledClient()
    isAuthWebViewActive = true
    val activity = getCurrentActivityOrResolveWithError(promise) ?: return

    UiThreadUtil.runOnUiThread {
      try {
        val uri = url.toUri()
        val builder =
          androidx.browser.customtabs.CustomTabsIntent
            .Builder()

        // Set toolbar color for better UX
        builder.setShowTitle(true)
        builder.setUrlBarHidingEnabled(true)

        val customTabsIntent = builder.build()

        // NOTE: We intentionally do NOT use FLAG_ACTIVITY_NO_HISTORY here.
        // That flag can cause React Native's state restoration to fail when returning from Custom Tabs,
        // resulting in the navigation stack being reset and the previous screen being dismissed.
        // Custom Tabs will be properly cleaned up when the user navigates back or the session completes.

        // Note: Custom Tabs doesn't have built-in redirect handling like iOS ASWebAuthenticationSession.
        // The redirect will be handled via deep linking when the auth server redirects to stripe-connect://
        // The React Native Linking module will capture the deep link and pass it back to the JS layer.
        customTabsIntent.launchUrl(activity, uri)

        // Fallback: Reset after timeout if JavaScript doesn't call authWebViewDeepLinkHandled
        Handler(Looper.getMainLooper()).postDelayed({
          if (isAuthWebViewActive) {
            isAuthWebViewActive = false
          }
        }, AUTH_WEBVIEW_FALLBACK_TIMEOUT_MS)

        promise.resolve(null)
      } catch (e: Exception) {
        isAuthWebViewActive = false
        promise.resolve(createError("Failed", e))
      }
    }
  }

  @ReactMethod
  override fun downloadAndShareFile(
    url: String,
    filename: String?,
    promise: Promise,
  ) {
    bindInstalledClient()
    CoroutineScope(Dispatchers.IO).launch {
      try {
        // Download file
        val client = okhttp3.OkHttpClient()
        val request =
          okhttp3.Request
            .Builder()
            .url(url)
            .build()
        val response = client.newCall(request).execute()

        if (!response.isSuccessful) {
          promise.resolve(
            Arguments.createMap().apply {
              putBoolean("success", false)
              putString("error", "NetworkError")
              putString("message", "HTTP ${response.code}")
            },
          )
          return@launch
        }

        // Save to cache directory
        val exportsDir = java.io.File(reactApplicationContext.cacheDir, "stripe-exports")
        exportsDir.mkdirs()

        val file = java.io.File(exportsDir, "export-${java.util.UUID.randomUUID()}.csv")

        response.body?.byteStream()?.use { input ->
          file.outputStream().use { output ->
            input.copyTo(output)
          }
        }

        // Share on main thread
        UiThreadUtil.runOnUiThread {
          shareFile(file, promise)
        }
      } catch (e: Exception) {
        promise.resolve(
          Arguments.createMap().apply {
            putBoolean("success", false)
            putString("error", "DownloadFailed")
            putString("message", e.message ?: "Unknown error")
          },
        )
      }
    }
  }

  private fun shareFile(
    file: java.io.File,
    promise: Promise,
  ) {
    val activity = reactApplicationContext.getCurrentActivity()
    if (activity == null) {
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", false)
          putString("error", "NoActivity")
          putString("message", "No activity available")
        },
      )
      return
    }

    try {
      val uri =
        androidx.core.content.FileProvider.getUriForFile(
          reactApplicationContext,
          "${reactApplicationContext.packageName}.fileprovider",
          file,
        )

      val shareIntent =
        Intent(Intent.ACTION_SEND).apply {
          type = "text/csv"
          putExtra(Intent.EXTRA_STREAM, uri)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

      val chooser = Intent.createChooser(shareIntent, "Share CSV Export")
      activity.startActivity(chooser)

      // Schedule cleanup
      android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
        file.delete()
      }, FILE_CLEANUP_DELAY_MS)

      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", true)
        },
      )
    } catch (e: Exception) {
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("success", false)
          putString("error", "ShareFailed")
          putString("message", e.message ?: "Unknown error")
        },
      )
    }
  }

  @ReactMethod
  override fun authWebViewDeepLinkHandled(
    id: String,
    promise: Promise,
  ) {
    bindInstalledClient()
    isAuthWebViewActive = false
    promise.resolve(null)
  }

  /**
   * Store a stripe-connect:// deep link URL for later retrieval.
   * This prevents the URL from being broadcast to Expo Router.
   */
  @ReactMethod
  override fun storeStripeConnectDeepLink(
    url: String,
    promise: Promise,
  ) {
    bindInstalledClient()
    synchronized(pendingUrlsLock) {
      pendingStripeConnectUrls.add(url)
    }
    promise.resolve(null)
  }

  /**
   * Poll for pending stripe-connect:// deep link URLs.
   * Returns all pending URLs and clears the queue.
   *
   * URLs are captured by StripeConnectDeepLinkInterceptor Activity, which prevents
   * Expo Router from receiving the URLs and dismissing the current screen.
   */
  @ReactMethod
  override fun pollAndClearPendingStripeConnectUrls(promise: Promise) {
    bindInstalledClient()
    try {
      val urlsArray = Arguments.createArray()

      // Get URLs from SDK's internal storage (set by StripeConnectDeepLinkInterceptor)
      val sdkUrls = retrieveAndClearPendingUrls()
      sdkUrls.forEach { url ->
        urlsArray.pushString(url)
      }

      // Legacy: Support old MainActivity pattern (deprecated, will be removed in future version)
      // This maintains backward compatibility for apps that implemented the manual pattern
      try {
        val mainActivityClass = Class.forName("com.stripe.examplestripeconnect.MainActivity")
        val getPendingUrlsMethod = mainActivityClass.getMethod("getPendingUrls")

        @Suppress("UNCHECKED_CAST")
        val mainActivityUrls = getPendingUrlsMethod.invoke(null) as? List<String>
        if (!mainActivityUrls.isNullOrEmpty()) {
          Log.w(
            TAG,
            "Using deprecated MainActivity.getPendingUrls() pattern. " +
              "This pattern is no longer needed and will be removed in a future version. " +
              "The SDK now handles stripe-connect:// URLs automatically.",
          )
          mainActivityUrls.forEach { url ->
            urlsArray.pushString(url)
          }
        }
      } catch (e: Exception) {
        // Expected when not using deprecated pattern - this is fine
      }

      promise.resolve(urlsArray)
    } catch (e: Exception) {
      Log.e(TAG, "Error polling URLs", e)
      promise.reject("PollError", "Failed to poll pending Stripe Connect URLs: ${e.message}", e)
    }
  }

  override fun addListener(eventType: String?) {
    // noop, iOS only
  }

  override fun removeListeners(count: Double) {
    // noop, iOS only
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

  private var isRecreatingReactActivity = false
  private var isAuthWebViewActive = false
  private val activityLifecycleCallbacks =
    object : DefaultActivityLifecycleCallbacks() {
      override fun onActivityCreated(
        activity: Activity,
        savedInstanceState: Bundle?,
      ) {
        // Only set flag when ReactActivity is actually being recreated (savedInstanceState != null)
        // savedInstanceState != null means this is a recreation, not first creation
        if (activity is ReactActivity && savedInstanceState != null) {
          isRecreatingReactActivity = true
        }

        // Don't finish Stripe activities during auth webview flow to prevent dismissing the previous screen
        val isStripeActivity = activity.javaClass.name.startsWith("com.stripe.android")
        val shouldFinish = isRecreatingReactActivity && isStripeActivity && !isAuthWebViewActive

        if (shouldFinish) {
          activity.finish()
        }

        // Reset flag after finishing Stripe activities
        if (isRecreatingReactActivity && shouldFinish) {
          Handler(Looper.getMainLooper()).post {
            isRecreatingReactActivity = false
          }
        }
      }
    }

  // LinkController - Private Preview

  /**
   * React native apps do not properly handle activity re-creation so make
   * sure to dismiss any stripe ui when that happens to make sure apps stay
   * in a consistent state.
   *
   * Note that because of some restrictions on some system ui like google
   * pay this might not always work.
   */
  internal fun bindInstalledClient() {
    // A repeated bind for the same client still means initialization finished, so a
    // host recreation observed before this call must not dismiss the next Stripe UI.
    isRecreatingReactActivity = false
    val snapshot = StripeClientHolder.snapshot()
    if (boundClientGeneration == snapshot.generation) {
      return
    }
    boundClientGeneration = snapshot.generation
    preventActivityRecreation()
    if (!snapshot.cleared) {
      setupComposeCompatView()
    }
  }

  private fun preventActivityRecreation() {
    application.unregisterActivityLifecycleCallbacks(activityLifecycleCallbacks)
    application.registerActivityLifecycleCallbacks(activityLifecycleCallbacks)
  }

  private fun setupComposeCompatView() {
    val install = Runnable { installComposeCompatView() }
    if (Looper.myLooper() == Looper.getMainLooper()) {
      install.run()
    } else {
      UiThreadUtil.runOnUiThread(install)
    }
  }

  private fun installComposeCompatView() {
    val activity = reactApplicationContext.currentActivity
    val contentView =
      activity?.findViewById<ViewGroup>(android.R.id.content) ?: return
    if (activity is LifecycleOwner && contentView.findViewTreeLifecycleOwner() == null) {
      contentView.setViewTreeLifecycleOwner(activity)
    }
    if (activity is SavedStateRegistryOwner &&
      contentView.findViewTreeSavedStateRegistryOwner() == null
    ) {
      contentView.setViewTreeSavedStateRegistryOwner(activity)
    }
    val lifecycleOwner = contentView.findViewTreeLifecycleOwner() ?: return
    if (contentView.findViewTreeSavedStateRegistryOwner() == null) {
      return
    }
    if (composeCompatView != null) {
      return
    }
    val compatView =
      StripeAbstractComposeView.CompatView(
        context = reactApplicationContext,
      )
    contentView.addView(compatView)
    composeCompatView = compatView
    // Compose reads its cached view-tree owners on detach, after the activity lifecycle has
    // already dispatched ON_DESTROY and dropped them. Detach while those owners are still set.
    lifecycleOwner.lifecycle.addObserver(
      object : DefaultLifecycleObserver {
        override fun onDestroy(owner: LifecycleOwner) {
          owner.lifecycle.removeObserver(this)
          (compatView.parent as? ViewGroup)?.removeView(compatView)
        }
      },
    )
  }

  companion object {
    const val NAME = NativeStripeSdkModuleSpec.NAME
    private const val TAG = "StripeSdkModule"

    // Read the Stripe Android SDK version from gradle.properties at build time
    private val STRIPE_ANDROID_SDK_VERSION = BuildConfig.STRIPE_ANDROID_SDK_VERSION

    // Timeout for auth webview fallback (if JavaScript doesn't call authWebViewDeepLinkHandled)
    private const val AUTH_WEBVIEW_FALLBACK_TIMEOUT_MS = 60_000L

    private const val FILE_CLEANUP_DELAY_MS = 3_000L

    // SDK-managed storage for pending stripe-connect:// URLs
    // This is static because deep links can arrive before ReactContext is available
    private val pendingConnectUrls = mutableListOf<String>()
    private val urlsLock = Any()

    /**
     * Store a stripe-connect:// deep link URL.
     * Called automatically by StripeConnectDeepLinkInterceptor.
     * Can also be called manually from MainActivity if users implement custom handling.
     *
     * This method is thread-safe and can be called from any thread.
     *
     * @param url The stripe-connect:// URL to store
     */
    @JvmStatic
    fun storeStripeConnectDeepLink(url: String) {
      synchronized(urlsLock) {
        pendingConnectUrls.add(url)
      }
    }

    /**
     * Retrieve and clear pending URLs.
     * Internal method used by pollAndClearPendingStripeConnectUrls() bridge method.
     *
     * @return List of pending stripe-connect:// URLs
     */
    @JvmStatic
    internal fun retrieveAndClearPendingUrls(): List<String> {
      synchronized(urlsLock) {
        val urls = pendingConnectUrls.toList()
        pendingConnectUrls.clear()
        return urls
      }
    }
  }
}
