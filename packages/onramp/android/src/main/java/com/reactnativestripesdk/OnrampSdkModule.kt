@file:OptIn(ExperimentalCryptoOnramp::class, LinkControllerPreview::class)

package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.app.Application
import androidx.activity.ComponentActivity
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.SavedStateHandle
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableNativeMap
import com.facebook.react.module.annotations.ReactModule
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.crypto.onramp.ExperimentalCryptoOnramp
import com.stripe.android.crypto.onramp.OnrampCoordinator
import com.stripe.android.crypto.onramp.exception.SDKVersion
import com.stripe.android.crypto.onramp.model.CryptoNetwork
import com.stripe.android.crypto.onramp.model.OnrampAttachKycInfoResult
import com.stripe.android.crypto.onramp.model.OnrampAuthorizeResult
import com.stripe.android.crypto.onramp.model.OnrampCallbacks
import com.stripe.android.crypto.onramp.model.OnrampCheckoutResult
import com.stripe.android.crypto.onramp.model.OnrampCollectPaymentMethodResult
import com.stripe.android.crypto.onramp.model.OnrampConfigurationResult
import com.stripe.android.crypto.onramp.model.OnrampCreateCryptoPaymentTokenResult
import com.stripe.android.crypto.onramp.model.OnrampDeleteWalletAddressResult
import com.stripe.android.crypto.onramp.model.OnrampGetWalletOwnershipChallengeResult
import com.stripe.android.crypto.onramp.model.OnrampHasLinkAccountResult
import com.stripe.android.crypto.onramp.model.OnrampLogOutResult
import com.stripe.android.crypto.onramp.model.OnrampRegisterLinkUserResult
import com.stripe.android.crypto.onramp.model.OnrampRegisterWalletAddressResult
import com.stripe.android.crypto.onramp.model.OnrampRetrieveMissingIdentifiersResult
import com.stripe.android.crypto.onramp.model.OnrampSubmitIdentifiersResult
import com.stripe.android.crypto.onramp.model.OnrampSubmitWalletOwnershipSignatureResult
import com.stripe.android.crypto.onramp.model.OnrampTokenAuthenticationResult
import com.stripe.android.crypto.onramp.model.OnrampUpdatePhoneNumberResult
import com.stripe.android.crypto.onramp.model.OnrampUserAttestationResult
import com.stripe.android.crypto.onramp.model.OnrampVerifyIdentityResult
import com.stripe.android.crypto.onramp.model.OnrampVerifyKycInfoResult
import com.stripe.android.link.LinkController.PaymentMethodPreview
import com.stripe.android.link.LinkControllerPreview
import com.stripe.android.link.PaymentMethodPreviewDetails
import com.stripe.android.model.CardBrand
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

private const val CHANGED_CLIENT_RESTORED =
  "Onramp configure changed PaymentConfiguration, so the SDK set it back to the installed client."
private const val CONFIGURED_CLIENT_REPLACED =
  "Another client was installed after configureOnramp. Call configureOnramp again for the installed client."
private const val REPLACED_BY_NEWER_CALL = "A newer call to the same Onramp method replaced this one."
private const val CHECKOUT_CLIENT_SECRET_FAILED = "Failed to provide checkout client secret"

@SuppressLint("RestrictedApi")
@OptIn(ExperimentalCryptoOnramp::class, LinkControllerPreview::class)
@ReactModule(name = NativeOnrampSdkModuleSpec.NAME)
class OnrampSdkModule(
  reactContext: ReactApplicationContext,
) : NativeOnrampSdkModuleSpec(reactContext), LifecycleEventListener {
  private val eventEmitterCompat = OnrampEventEmitter(reactContext)
  private var reactNativeSdkVersion: String? = null
  private lateinit var publishableKey: String
  private var stripeAccountId: String? = null

  private var onrampCoordinator: OnrampCoordinator? = null
  @Volatile private var configuredOnrampClient: ProcessClientGuard.CallClient? = null
  private val configureGeneration = AtomicInteger()
  private var onrampCallbacks: OnrampCallbacks? = null
  private var onrampPresenter: OnrampCoordinator.Presenter? = null

  private var presenterActivity: ComponentActivity? = null
  private var isOnrampConfigured = false
  private val presenterLifecycleObserver =
    object : DefaultLifecycleObserver {
      override fun onDestroy(owner: LifecycleOwner) {
        if (presenterActivity === owner) {
          clearOnrampPresenter()
        }
      }
    }

  private var authenticateUserPromise: Promise? = null
  private var identityVerificationPromise: Promise? = null
  private var collectPaymentPromise: Promise? = null
  private var authorizePromise: Promise? = null
  private var checkoutPromise: Promise? = null
  private var verifyKycPromise: Promise? = null
  private var userAttestationPromise: Promise? = null
  private var fulfillKycRequirementsPromise: Promise? = null
  private var termsAndConditionsPromise: Promise? = null
  private var termsOfServicePromise: Promise? = null
  private var samsungPayAvailability = CompletableDeferred(false)

  private val checkoutClientSecretDeferred = AtomicReference<CompletableDeferred<String>?>(null)
  private val rnScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

  @ReactMethod
  override fun initialise(
    params: ReadableMap,
    promise: Promise,
  ) {
    // Note: This method depends on `StripeSdkModule#initialise()` being called as well.
    val publishableKey = getValOr(params, "publishableKey", null) as String
    reactNativeSdkVersion =
      params.getMap("appInfo")
        ?.getString("version")
        ?.takeIf { it.isNotBlank() }
    this.stripeAccountId = getValOr(params, "stripeAccountId", null)
    this.publishableKey = publishableKey

    promise.resolve(null)
  }

  init {
    reactContext.addLifecycleEventListener(this)
  }

  override fun invalidate() {
    super.invalidate()
    reactApplicationContext.removeLifecycleEventListener(this)
    rnScope.cancel()
    failPendingCheckoutClientSecret()
    UiThreadUtil.runOnUiThread {
      clearOnrampPresenter()
      isOnrampConfigured = false
      configuredOnrampClient = null
    }
  }

  override fun onHostResume() {
    rnScope.launch {
      // Re-register result handlers even if JS does not make another presentation call.
      if (isOnrampConfigured) getOnrampPresenter(null)
    }
  }

  override fun onHostPause() = Unit

  // The presenter's actual Activity owns cleanup. RN host callbacks may refer to a
  // different Activity, and pausing the host is normal while Link is on screen.
  override fun onHostDestroy() = Unit

  private fun clearOnrampPresenter() {
    presenterActivity?.lifecycle?.removeObserver(presenterLifecycleObserver)
    presenterActivity = null
    onrampPresenter = null
  }

  @ReactMethod
  override fun configureOnramp(
    config: ReadableMap,
    client: ReadableMap?,
    promise: Promise,
  ) {
    if (!::publishableKey.isInitialized) {
      promise.resolve(createMissingInitError())
      return
    }
    onrampClientMismatch(client)?.let {
      promise.resolve(createClientMismatchError(it))
      return
    }

    samsungPayAvailability =
      if (mapSamsungPayConfig(config.getMap("samsungPay")) == null) {
        CompletableDeferred(false)
      } else {
        CompletableDeferred()
      }

    val application =
      reactApplicationContext.currentActivity?.application ?: (reactApplicationContext.applicationContext as? Application)
    if (application == null) {
      promise.resolve(createMissingActivityError())
      return
    }

    val onrampCallbacks = createOnrampCallbacks()

    this.onrampCallbacks = onrampCallbacks

    val coordinator =
      onrampCoordinator ?: OnrampCoordinator
        .Builder()
        .build(application, SavedStateHandle(), onrampCallbacks)
        .also { this.onrampCoordinator = it }

    configuredOnrampClient = null
    failPendingCheckoutClientSecret()
    val configuringClient = ProcessClientGuard.CallClient(publishableKey, stripeAccountId)
    // The coordinator is shared, so only the latest configure may record its client.
    val generation = configureGeneration.incrementAndGet()
    CoroutineScope(Dispatchers.IO).launch {
      val configuration = mapConfig(config, configuringClient.publishableKey, onrampAdditionalSdkVersions())
      val configureResult = coordinator.configure(configuration)

      rnScope.launch {
        val changed = restoreInstalledClientAfterConfigure()
        when {
          changed != null -> promise.resolve(createClientMismatchError(changed))
          configureResult is OnrampConfigurationResult.Completed -> {
            if (generation == configureGeneration.get()) configuredOnrampClient = configuringClient
            createOnrampPresenter(promise)
          }
          configureResult is OnrampConfigurationResult.Failed ->
            promise.resolve(createOnrampFailedError(configureResult.error))
        }
      }
    }
  }

  // Configure is allowed only when Onramp's key equals the process client's key and the process
  // client has no stripeAccountId (Onramp's PaymentConfiguration rewrite drops it). Under that invariant,
  // stripe-android's PaymentConfiguration rewrite is the same value. Remove when Onramp stops
  // writing PaymentConfiguration or takes ApiConfiguration in the pinned stripe-android.
  // One OnrampCoordinator at a time: configuring again replaces the previous session.
  private fun onrampClientMismatch(client: ReadableMap?): ProcessClientGuard.ClientMismatch? {
    val context = reactApplicationContext
    ProcessClientGuard.mismatch(context, "Onramp", ProcessClientGuard.callClientOrNull(client))?.let { return it }
    ProcessClientGuard
      .mismatch(context, "Onramp", ProcessClientGuard.CallClient(publishableKey, stripeAccountId))
      ?.let { return it }
    val account = StripeClientHolder.stripeAccountId?.takeIf { it.isNotEmpty() } ?: return null
    return ProcessClientGuard.ClientMismatch(
      notInitialized = false,
      message =
        "Onramp on Android can only use the installed Stripe client. " +
          "The installed client has stripeAccountId $account, and Onramp configure would replace it " +
          "with a client that has none. Use a root StripeClientProvider client without a stripeAccountId, " +
          "and pass a per-call client for connected-account work.",
    )
  }

  // Session and presenter methods compare the client the coordinator was configured with to the
  // installed client (publishable key and stripeAccountId; nil equals empty). Install overwrites
  // the module's own key, so only the client recorded by a completed configure can differ. With no
  // recorded client there is nothing to compare, so the call reports Onramp as not configured.
  private fun rejectConfiguredOnrampClientMismatch(promise: Promise): Boolean {
    val configured =
      configuredOnrampClient ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return true
      }
    val mismatch =
      ProcessClientGuard.mismatch(reactApplicationContext, "Onramp", configured, CONFIGURED_CLIENT_REPLACED)
        ?: return false
    promise.resolve(createClientMismatchError(mismatch))
    return true
  }

  // stripe-android may write PaymentConfiguration before configure finishes (success or failure).
  // With the pre-configure invariant above, that write should match the process client; this
  // restore only catches an install that ran during configure. Runs for both results.
  // Key and account come from one snapshot. A newer install has already written
  // PaymentConfiguration, and this restore does not replace that write.
  private fun restoreInstalledClientAfterConfigure(): ProcessClientGuard.ClientMismatch? {
    val changed =
      ProcessClientGuard.mismatch(reactApplicationContext, "Onramp", null, CHANGED_CLIENT_RESTORED) ?: return null
    val installed = StripeClientHolder.installed()
    if (!changed.notInitialized && installed.publishableKey != null) {
      StripeClientHolder.restorePaymentConfiguration(reactApplicationContext, installed)
    }
    return changed
  }

  private fun createOnrampCallbacks(): OnrampCallbacks =
    OnrampCallbacks()
      .verifyIdentityCallback { result ->
        identityVerificationPromise?.let {
          identityVerificationPromise = null
          handleOnrampIdentityVerificationResult(result, it)
        }
      }.collectPaymentCallback { result ->
        collectPaymentPromise?.let {
          collectPaymentPromise = null
          handleOnrampCollectPaymentResult(result, it)
        }
      }.authorizeCallback { result ->
        authorizePromise?.let {
          authorizePromise = null
          handleOnrampAuthorizationResult(result, it)
        }
      }.checkoutCallback { result ->
        checkoutPromise?.let {
          checkoutPromise = null
          handleOnrampCheckoutResult(result, it)
        }
      }.verifyKycCallback { result ->
        verifyKycPromise?.let {
          verifyKycPromise = null
          handleOnrampKycVerificationResult(result, it)
        }
      }.userAttestationCallback { result ->
        userAttestationPromise?.let {
          userAttestationPromise = null
          handleUserAttestationResult(result, it)
        }
      }.kycCallback { result ->
        fulfillKycRequirementsPromise?.resolve(mapFromOnrampKycResult(result))
        fulfillKycRequirementsPromise = null
      }.termsAndConditionsCallback { result ->
        termsAndConditionsPromise?.resolve(mapFromOnrampPartnerTermsResult(result))
        termsAndConditionsPromise = null
      }.termsOfServiceCallback { result ->
        termsOfServicePromise?.resolve(mapFromOnrampPartnerTermsResult(result))
        termsOfServicePromise = null
      }.samsungPayIsReadyCallback { isReady, _ ->
        samsungPayAvailability.complete(isReady)
      }.onrampSessionClientSecretProvider { sessionId -> requestCheckoutClientSecret(sessionId) }

  // The wait is installed before JS is asked, so an answer given while the event is still being
  // emitted completes it. A newer request fails the one it replaces.
  internal suspend fun requestCheckoutClientSecret(
    sessionId: String,
    emit: (ReadableMap) -> Unit = eventEmitterCompat::emitOnCheckoutClientSecretRequested,
  ): String {
    val deferred = CompletableDeferred<String>()
    checkoutClientSecretDeferred.getAndSet(deferred)?.completeExceptionally(
      RuntimeException(CHECKOUT_CLIENT_SECRET_FAILED),
    )

    val params = Arguments.createMap()
    params.putString("onrampSessionId", sessionId)
    emit(params)

    return deferred.await()
  }

  @ReactMethod
  override fun isSamsungPaySupported(promise: Promise) {
    rnScope.launch {
      val isSupported =
        withTimeoutOrNull(15_000L) {
          samsungPayAvailability.await()
        } ?: false
      promise.resolve(isSupported)
    }
  }

  private fun createOnrampPresenter(promise: Promise) {
    isOnrampConfigured = true
    if (getOnrampPresenter(promise) != null) promise.resolveVoid()
  }

  // Called only on Main, so the host cannot be destroyed between validation and launch.
  @Suppress("TooGenericExceptionCaught") // Convert SDK construction failures to bridge errors.
  private fun getOnrampPresenter(promise: Promise?): OnrampCoordinator.Presenter? {
    val coordinator = onrampCoordinator
    if (!isOnrampConfigured || coordinator == null) {
      promise?.resolve(createOnrampNotConfiguredError())
      return null
    }
    val activity = reactApplicationContext.currentActivity as? FragmentActivity
    if (activity == null || activity.isFinishing || activity.isDestroyed ||
      !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.CREATED)
    ) {
      promise?.resolve(createMissingActivityError())
      return null
    }
    if (presenterActivity === activity) return onrampPresenter

    clearOnrampPresenter()
    return try {
      // Finishing the previous host removes the SDK callback registration. Building
      // again restores it while retaining the SDK's existing coordinator and session.
      // This is a temporary fix until the native SDK handles this better.
      onrampCallbacks?.let { callbacks ->
        OnrampCoordinator.Builder().build(activity.application, SavedStateHandle(), callbacks)
      }
      coordinator.createPresenter(activity).also {
        onrampPresenter = it
        presenterActivity = activity
        activity.lifecycle.addObserver(presenterLifecycleObserver)
      }
    } catch (error: Exception) {
      promise?.resolve(createOnrampFailedError(error))
      null
    }
  }

  // Each presenter flow reports through one callback, so a newer call takes the pending slot and
  // the call it replaces resolves as canceled instead of never settling.
  private fun cancelReplaced(previous: Promise?) {
    previous?.resolve(createCanceledError(REPLACED_BY_NEWER_CALL))
  }

  private fun withOnrampPresenter(
    promise: Promise,
    present: (OnrampCoordinator.Presenter) -> Unit,
  ) {
    rnScope.launch {
      val presenter = getOnrampPresenter(promise) ?: return@launch
      if (presenterActivity?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) != true) {
        promise.resolve(createMissingActivityError())
        return@launch
      }
      present(presenter)
    }
  }

  @ReactMethod
  override fun hasLinkAccount(
    email: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      when (val result = coordinator.hasLinkAccount(email)) {
        is OnrampHasLinkAccountResult.Completed -> {
          promise.resolveBoolean("hasLinkAccount", result.hasLinkAccount)
        }
        is OnrampHasLinkAccountResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun registerLinkUser(
    info: ReadableMap,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      try {
        val result = coordinator.registerLinkUser(mapToLinkUserInfo(info))
        when (result) {
          is OnrampRegisterLinkUserResult.Completed -> {
            promise.resolveString("customerId", result.customerId)
          }
          is OnrampRegisterLinkUserResult.Failed -> {
            promise.resolve(createOnrampFailedError(result.error))
          }
        }
      } catch (error: CancellationException) {
        throw error
      } catch (error: Throwable) {
        // WritableNativeMap construction can throw Error (e.g. NativeLoader) when the bridge is unavailable.
        try {
          promise.resolve(createOnrampFailedError(error))
        } catch (_: Throwable) {
        }
      }
    }
  }

  @ReactMethod
  override fun registerWalletAddress(
    walletAddress: String,
    network: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      val cryptoNetwork = enumValues<CryptoNetwork>().firstOrNull { it.value == network }
      if (cryptoNetwork == null) {
        promise.resolve(createError(ErrorType.Unknown.toString(), "Invalid network: $network"))
        return@launch
      }

      when (val result = coordinator.registerWalletAddress(walletAddress, cryptoNetwork)) {
        is OnrampRegisterWalletAddressResult.Completed -> {
          promise.resolveVoid()
        }
        is OnrampRegisterWalletAddressResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun deleteWalletAddress(
    walletId: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      when (val result = coordinator.deleteWalletAddress(walletId)) {
        is OnrampDeleteWalletAddressResult.Completed -> {
          promise.resolveVoid()
        }
        is OnrampDeleteWalletAddressResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun getWalletOwnershipChallenge(
    walletAddress: String,
    network: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      val cryptoNetwork = enumValues<CryptoNetwork>().firstOrNull { it.value == network }
      if (cryptoNetwork == null) {
        promise.resolve(createError(ErrorType.Unknown.toString(), "Invalid network: $network"))
        return@launch
      }

      when (val result = coordinator.getWalletOwnershipChallenge(walletAddress, cryptoNetwork)) {
        is OnrampGetWalletOwnershipChallengeResult.Completed -> {
          promise.resolve(
            WritableNativeMap().apply {
              putMap("challenge", mapFromWalletOwnershipChallenge(result.challenge))
            },
          )
        }
        is OnrampGetWalletOwnershipChallengeResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun submitWalletOwnershipSignature(
    challengeId: String,
    signature: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      when (val result = coordinator.submitWalletOwnershipSignature(challengeId, signature)) {
        is OnrampSubmitWalletOwnershipSignatureResult.Completed -> {
          promise.resolve(
            WritableNativeMap().apply {
              putMap("consumerWallet", mapFromCryptoConsumerWallet(result.consumerWallet))
            },
          )
        }
        is OnrampSubmitWalletOwnershipSignatureResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun attachKycInfo(
    kycInfo: ReadableMap,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      val kycInfoObj = mapToKycInfo(kycInfo)

      when (val result = coordinator.attachKycInfo(kycInfoObj)) {
        is OnrampAttachKycInfoResult.Completed -> {
          promise.resolveVoid()
        }
        is OnrampAttachKycInfoResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun retrieveMissingIdentifiers(promise: Promise) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }

    CoroutineScope(Dispatchers.IO).launch {
      when (val result = coordinator.retrieveMissingIdentifiers()) {
        is OnrampRetrieveMissingIdentifiersResult.Completed -> {
          promise.resolve(mapFromComplianceIdentifierRequirements(result.requirements))
        }
        is OnrampRetrieveMissingIdentifiersResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun submitIdentifiers(
    identifiers: ReadableArray,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }

    val complianceIdentifiers =
      try {
        mapToComplianceIdentifiers(identifiers)
      } catch (error: IllegalArgumentException) {
        val errorType =
          if (error is ComplianceIdentifierFieldException) {
            ErrorType.Unknown
          } else {
            ErrorType.Failed
          }
        promise.resolve(createError(errorType.toString(), error.message ?: "Invalid identifiers"))
        return
      }

    CoroutineScope(Dispatchers.IO).launch {
      when (val result = coordinator.submitIdentifiers(complianceIdentifiers)) {
        is OnrampSubmitIdentifiersResult.Completed -> {
          promise.resolve(mapFromSubmitIdentifiersResult(result.result))
        }
        is OnrampSubmitIdentifiersResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun presentUserAttestation(promise: Promise) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      cancelReplaced(userAttestationPromise)
      userAttestationPromise = promise
      presenter.presentUserAttestation()
    }
  }

  @ReactMethod
  override fun fulfillKycRequirements(promise: Promise) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      cancelReplaced(fulfillKycRequirementsPromise)
      fulfillKycRequirementsPromise = promise
      presenter.fulfillKycRequirements()
    }
  }

  @ReactMethod
  override fun presentTermsAndConditionsIfNeeded(promise: Promise) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      cancelReplaced(termsAndConditionsPromise)
      termsAndConditionsPromise = promise
      presenter.presentTermsAndConditionsIfNeeded()
    }
  }

  @ReactMethod
  override fun presentTermsOfServiceIfNeeded(promise: Promise) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      cancelReplaced(termsOfServicePromise)
      termsOfServicePromise = promise
      presenter.presentTermsOfServiceIfNeeded()
    }
  }

  @ReactMethod
  override fun updatePhoneNumber(
    phone: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }
    CoroutineScope(Dispatchers.IO).launch {
      when (val result = coordinator.updatePhoneNumber(phone)) {
        is OnrampUpdatePhoneNumberResult.Completed -> {
          promise.resolveVoid()
        }
        is OnrampUpdatePhoneNumberResult.Failed -> {
          promise.resolve(createOnrampFailedError(result.error))
        }
      }
    }
  }

  @ReactMethod
  override fun verifyIdentity(promise: Promise) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      cancelReplaced(identityVerificationPromise)
      identityVerificationPromise = promise

      presenter.verifyIdentity()
    }
  }

  @ReactMethod
  override fun presentKycInfoVerification(
    updatedAddress: ReadableMap?,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      val address = mapToPaymentSheetAddress(updatedAddress)

      cancelReplaced(verifyKycPromise)
      verifyKycPromise = promise
      presenter.verifyKycInfo(address)
    }
  }

  @ReactMethod
  override fun collectPaymentMethod(
    paymentMethod: String,
    platformPayParams: ReadableMap,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      val method =
        try {
          mapOnrampPaymentMethodSelection(paymentMethod, platformPayParams)
        } catch (error: IllegalArgumentException) {
          promise.resolve(createOnrampFailedError(error))
          return@withOnrampPresenter
        }

      cancelReplaced(collectPaymentPromise)
      collectPaymentPromise = promise

      presenter.collectPaymentMethod(method)
    }
  }

  @ReactMethod
  override fun createCryptoPaymentToken(promise: Promise) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }

    CoroutineScope(Dispatchers.IO).launch {
      val result = coordinator.createCryptoPaymentToken()
      CoroutineScope(Dispatchers.Main).launch {
        handleOnrampCreateCryptoPaymentTokenResult(result, promise)
      }
    }
  }

  @ReactMethod
  override fun performCheckout(
    onrampSessionId: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      cancelReplaced(checkoutPromise)
      checkoutPromise = promise

      presenter.performCheckout(onrampSessionId)
    }
  }

  @ReactMethod
  override fun provideCheckoutClientSecret(clientSecret: String?) {
    if (clientSecret != null) {
      checkoutClientSecretDeferred.getAndSet(null)?.complete(clientSecret)
    } else {
      failPendingCheckoutClientSecret()
    }
  }

  // A checkout waiting for its client secret has no JS left to answer it after a reload or a
  // new configure, so it fails instead of waiting forever.
  private fun failPendingCheckoutClientSecret() {
    checkoutClientSecretDeferred.getAndSet(null)?.completeExceptionally(
      RuntimeException(CHECKOUT_CLIENT_SECRET_FAILED),
    )
  }

  @ReactMethod
  override fun onrampAuthorize(
    linkAuthIntentId: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    withOnrampPresenter(promise) { presenter ->
      cancelReplaced(authorizePromise)
      authorizePromise = promise

      presenter.authorize(linkAuthIntentId)
    }
  }

  @ReactMethod
  override fun getCryptoTokenDisplayData(
    token: ReadableMap,
    promise: Promise,
  ) {
    val context = reactApplicationContext

    val paymentDetails: PaymentMethodPreview? =
      when {
        token.hasKey("card") -> {
          val cardMap = token.getMap("card")
          if (cardMap != null) {
            val brand = cardMap.getString("brand") ?: ""
            val funding = cardMap.getString("funding") ?: ""
            val last4 = cardMap.getString("last4") ?: ""
            val cardBrand = CardBrand.fromCode(brand)

            PaymentMethodPreview.create(
              context = context,
              details =
                PaymentMethodPreviewDetails.Card(
                  brand = cardBrand,
                  funding = funding,
                  last4 = last4,
                ),
            )
          } else {
            null
          }
        }

        token.hasKey("us_bank_account") -> {
          val bankMap = token.getMap("us_bank_account")
          if (bankMap != null) {
            val bankName = bankMap.getString("bank_name")
            val last4 = bankMap.getString("last4") ?: ""
            PaymentMethodPreview.create(
              context = context,
              details =
                PaymentMethodPreviewDetails.BankAccount(
                  bankIconCode = null,
                  bankName = bankName,
                  last4 = last4,
                ),
            )
          } else {
            null
          }
        }

        else -> null
      }

    if (paymentDetails == null) {
      promise.resolve(
        createOnrampFailedError(
          IllegalArgumentException("Unsupported payment method"),
        ),
      )
      return
    }
    rnScope.launch {
      val iconDataUri: String =
        try {
          val base64 =
            withContext(Dispatchers.Default) {
              val drawable =
                withTimeout(5_000L) {
                  withContext(Dispatchers.IO) {
                    paymentDetails.imageLoader()
                  }
                }

              getBitmapFromDrawable(drawable)?.let { bitmap ->
                getBase64FromBitmap(bitmap)
              } ?: ""
            }

          if (base64.isNotEmpty()) "data:image/png;base64,$base64" else ""
        } catch (_: Exception) {
          ""
        }

      val displayData = Arguments.createMap()
      displayData.putString("icon", iconDataUri)
      displayData.putString("label", paymentDetails.label)
      displayData.putString("sublabel", paymentDetails.sublabel)

      if (token.hasKey("card")) {
        displayData.putString("type", "Card")
      } else if (token.hasKey("us_bank_account")) {
        displayData.putString("type", "BankAccount")
      }

      promise.resolve(createResult("displayData", displayData))
    }
  }

  @ReactMethod
  override fun logout(promise: Promise) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }

    configuredOnrampClient = null
    CoroutineScope(Dispatchers.IO).launch {
      val result = coordinator.logOut()
      CoroutineScope(Dispatchers.Main).launch {
        handleLogOutResult(result, promise)
      }
    }
  }

  @ReactMethod
  override fun authenticateUserWithToken(
    token: String,
    promise: Promise,
  ) {
    if (rejectConfiguredOnrampClientMismatch(promise)) return
    val coordinator =
      onrampCoordinator ?: run {
        promise.resolve(createOnrampNotConfiguredError())
        return
      }

    CoroutineScope(Dispatchers.IO).launch {
      val result = coordinator.authenticateUserWithToken(token)

      withContext(Dispatchers.Main) {
        handleAuthenticateUserWithTokenResult(result, promise)
      }
    }
  }

  @ReactMethod
  override fun addListener(eventType: String?) {
    // noop, iOS only
  }

  @ReactMethod
  override fun removeListeners(count: Double) {
    // noop, iOS only
  }

  private fun handleOnrampIdentityVerificationResult(
    result: OnrampVerifyIdentityResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampVerifyIdentityResult.Completed -> {
        promise.resolveVoid()
      }
      is OnrampVerifyIdentityResult.Cancelled -> {
        promise.resolve(createCanceledError("Identity verification was cancelled"))
      }
      is OnrampVerifyIdentityResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun handleOnrampKycVerificationResult(
    result: OnrampVerifyKycInfoResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampVerifyKycInfoResult.Confirmed -> {
        promise.resolve(
          WritableNativeMap().apply { putString("status", "Confirmed") },
        )
      }
      is OnrampVerifyKycInfoResult.UpdateAddress -> {
        promise.resolve(
          WritableNativeMap().apply { putString("status", "UpdateAddress") },
        )
      }
      is OnrampVerifyKycInfoResult.Cancelled -> {
        promise.resolve(createCanceledError("KYC verification was cancelled"))
      }
      is OnrampVerifyKycInfoResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun handleUserAttestationResult(
    result: OnrampUserAttestationResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampUserAttestationResult.Confirmed -> {
        promise.resolve(
          WritableNativeMap().apply { putString("status", "Confirmed") },
        )
      }
      is OnrampUserAttestationResult.Cancelled -> {
        promise.resolve(createCanceledError("User attestation was canceled"))
      }
      is OnrampUserAttestationResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun handleOnrampCollectPaymentResult(
    result: OnrampCollectPaymentMethodResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampCollectPaymentMethodResult.Completed -> {
        rnScope.launch {
          val iconDataUri =
            try {
              val base64 =
                withContext(Dispatchers.Default) {
                  val drawable =
                    withTimeout(5_000L) {
                      withContext(Dispatchers.IO) {
                        result.displayData.imageLoader()
                      }
                    }

                  getBitmapFromDrawable(drawable)?.let { bitmap ->
                    getBase64FromBitmap(bitmap)
                  } ?: ""
                }

              if (base64.isNotEmpty()) "data:image/png;base64,$base64" else ""
            } catch (_: Exception) {
              ""
            }

          val displayData = Arguments.createMap()
          displayData.putString("icon", iconDataUri)
          displayData.putString("label", result.displayData.label)
          result.displayData.sublabel?.let { displayData.putString("sublabel", it) }
          displayData.putString("type", mapPaymentDetailsType(result.displayData.type))

          val map = Arguments.createMap()
          map.putMap("displayData", displayData)
          result.kycInfo?.let { map.putMap("kycInfo", mapFromKycInfo(it)) }
          promise.resolve(map)
        }
      }

      is OnrampCollectPaymentMethodResult.Cancelled -> {
        promise.resolve(createCanceledError("Payment collection was cancelled"))
      }

      is OnrampCollectPaymentMethodResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun handleOnrampAuthorizationResult(
    result: OnrampAuthorizeResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampAuthorizeResult.Consented -> {
        promise.resolve(
          WritableNativeMap().apply {
            putString("status", "Consented")
            putString("customerId", result.customerId)
          },
        )
      }
      is OnrampAuthorizeResult.Denied -> {
        promise.resolve(
          WritableNativeMap().apply {
            putString("status", "Denied")
          },
        )
      }
      is OnrampAuthorizeResult.Canceled -> {
        promise.resolve(createCanceledError("Authorization was cancelled"))
      }
      is OnrampAuthorizeResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun handleOnrampCheckoutResult(
    result: OnrampCheckoutResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampCheckoutResult.Completed -> {
        promise.resolveVoid()
      }
      is OnrampCheckoutResult.Canceled -> {
        promise.resolve(createCanceledError("Checkout was cancelled"))
      }
      is OnrampCheckoutResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun handleOnrampCreateCryptoPaymentTokenResult(
    result: OnrampCreateCryptoPaymentTokenResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampCreateCryptoPaymentTokenResult.Completed -> {
        promise.resolveString("cryptoPaymentToken", result.cryptoPaymentToken)
      }
      is OnrampCreateCryptoPaymentTokenResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun handleLogOutResult(
    result: OnrampLogOutResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampLogOutResult.Completed -> {
        promise.resolveVoid()
      }
      is OnrampLogOutResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun handleAuthenticateUserWithTokenResult(
    result: OnrampTokenAuthenticationResult,
    promise: Promise,
  ) {
    when (result) {
      is OnrampTokenAuthenticationResult.Completed -> {
        promise.resolveVoid()
      }
      is OnrampTokenAuthenticationResult.Failed -> {
        promise.resolve(createOnrampFailedError(result.error))
      }
    }
  }

  private fun Promise.resolveVoid() {
    resolve(createEmptyResult())
  }

  private fun Promise.resolveString(
    key: String,
    value: String,
  ) {
    resolve(WritableNativeMap().apply { putString(key, value) })
  }

  private fun Promise.resolveBoolean(
    key: String,
    value: Boolean,
  ) {
    resolve(WritableNativeMap().apply { putBoolean(key, value) })
  }

  private fun onrampAdditionalSdkVersions(): List<SDKVersion> =
    reactNativeSdkVersion?.let {
      listOf(
        SDKVersion(
          name = "stripe-react-native",
          version = it,
        ),
      )
    } ?: emptyList()
}
