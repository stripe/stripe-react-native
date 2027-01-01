package com.reactnativestripesdk

import android.annotation.SuppressLint
import androidx.activity.ComponentActivity
import androidx.compose.ui.graphics.Color
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.lifecycleScope
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.utils.ErrorType
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.mapFromPaymentMethod
import com.stripe.android.link.LinkAppearance
import com.stripe.android.link.LinkController
import com.stripe.android.link.LinkControllerPreview
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicBoolean

internal const val LINK_CONTROLLER_NOT_INITIALIZED_ERROR =
    "LinkController has not been initialized. Call initLinkController or createLinkController first."

internal const val LINK_CONTROLLER_DESTROYED_ERROR = "LinkController was destroyed."

internal const val LINK_PRESENT_IN_PROGRESS_ERROR = "A Link presentation is already in progress."

internal const val LINK_CONFIRM_IN_PROGRESS_ERROR =
    "A Link SetupIntent confirmation is already in progress."

internal const val LINK_CONFIRM_UNKNOWN_ERROR =
    "The Link SetupIntent confirmation ended before its result was known. Check the SetupIntent status before retrying."

internal const val LINK_CONFIGURE_INTERRUPTED_ERROR = "Activity is not available. Retry this method."

/**
 * Manages [LinkController] initialization and presentation for the React Native bridge.
 *
 * @PrivatePreview
 */
@OptIn(LinkControllerPreview::class)
class LinkControllerManager(
    private val context: ReactApplicationContext,
    private val publishableKey: String,
    private val stripeAccountId: String?,
) {
    private var linkController: LinkController? = null
    private var linkPresenter: LinkController.Presenter? = null
    private var presentPromise: Promise? = null
    private var presentPreview: Job? = null
    private var confirmSetupIntentPromise: Promise? = null
    private var configureJob: Job? = null
    private var configureSettle: ((Any?) -> Unit)? = null
    private var hostDestructionObserver: DefaultLifecycleObserver? = null
    private var observedHost: WeakReference<ComponentActivity>? = null

    @SuppressLint("RestrictedApi", "VisibleForTests")
    fun configure(params: ReadableMap, settle: (Any?) -> Unit) {
        val email = params.getString("email")
        val merchantDisplayName = params.getString("merchantDisplayName")
        if (merchantDisplayName == null) {
            settle(createError(ErrorType.Failed.toString(), "merchantDisplayName is required."))
            return
        }

        val activity = context.currentActivity as? ComponentActivity
        if (activity == null) {
            settle(createError(ErrorType.Failed.toString(), LINK_CONFIGURE_INTERRUPTED_ERROR))
            return
        }

        val config = buildLinkConfiguration(params, merchantDisplayName, email)

        // Build a new controller if this is the first call or after a reset.
        // SavedStateHandle() is empty — state will not survive process death, which is
        // the same trade-off made by other Stripe RN SDK APIs.
        if (linkController == null) {
            linkController = LinkController.Builder(
                application = activity.application,
                savedStateHandle = SavedStateHandle()
            ).build()
        }

        startConfigure(activity, linkController!!, config, settle)
    }

    @SuppressLint("RestrictedApi", "VisibleForTests")
    private fun startConfigure(
        activity: ComponentActivity,
        controller: LinkController,
        config: LinkController.Configuration,
        settle: (Any?) -> Unit,
    ) {
        val settled = AtomicBoolean(false)
        fun settleOnce(value: Any?) {
            if (settled.compareAndSet(false, true)) {
                configureSettle = null
                settle(value)
            }
        }
        configureSettle = { value -> settleOnce(value) }

        val job = activity.lifecycleScope.launch {
            finishConfigure(activity, controller, config, ::settleOnce)
        }
        configureJob = job
        job.invokeOnCompletion { cause ->
            if (cause is CancellationException) {
                settleOnce(createError(ErrorType.Failed.toString(), LINK_CONFIGURE_INTERRUPTED_ERROR))
            }
        }
    }

    @SuppressLint("RestrictedApi", "VisibleForTests")
    private suspend fun finishConfigure(
        activity: ComponentActivity,
        controller: LinkController,
        config: LinkController.Configuration,
        settleOnce: (Any?) -> Unit,
    ) {
        val result = controller.configure(config)
        if (!isCurrentController(controller)) {
            settleOnce(destroyedError())
            return
        }
        if (result.isSuccess) {
            // Create once: presenter may register ActivityResultLaunchers, which must happen before onStart().
            if (linkPresenter == null) {
                if (!isCurrentController(controller)) {
                    settleOnce(destroyedError())
                    return
                }
                linkPresenter = controller.createPresenter(
                    activity = activity,
                    presentPaymentMethodsCallback = { },
                    authenticationCallback = { },
                    authorizeCallback = { },
                    presentCallback = { presentResult -> handlePresentResult(presentResult) },
                    confirmSetupIntentCallback = { confirmResult -> handleConfirmSetupIntentResult(confirmResult) }
                )
                attachHostDestructionObserver(activity)
            }
            if (!isCurrentController(controller)) {
                settleOnce(destroyedError())
                return
            }
            settleOnce(Arguments.createMap())
        } else {
            settleOnce(
                createError(
                    ErrorType.Failed.toString(),
                    result.exceptionOrNull()?.message ?: "LinkController configuration failed."
                )
            )
        }
    }

    @Suppress("TooGenericExceptionCaught")
    fun present(promise: Promise) {
        val presenter = linkPresenter
        if (presenter == null) {
            promise.resolve(createError(ErrorType.Failed.toString(), LINK_CONTROLLER_NOT_INITIALIZED_ERROR))
            return
        }

        val accepted = synchronized(this) {
            if (presentPromise != null) {
                false
            } else {
                presentPromise = promise
                true
            }
        }
        if (!accepted) {
            promise.resolve(createError(ErrorType.Failed.toString(), LINK_PRESENT_IN_PROGRESS_ERROR))
            return
        }
        try {
            presenter.present()
        } catch (error: Exception) {
            if (claimPresent(promise)) {
                promise.resolve(
                    createError(
                        ErrorType.Failed.toString(),
                        error.message ?: "Link presentation failed.",
                    ),
                )
            }
        }
    }

    @Suppress("TooGenericExceptionCaught")
    fun confirmSetupIntent(clientSecret: String, promise: Promise) {
        val presenter = linkPresenter
        if (presenter == null) {
            promise.resolve(createError(ErrorType.Failed.toString(), LINK_CONTROLLER_NOT_INITIALIZED_ERROR))
            return
        }
        val accepted =
            synchronized(this) {
                if (confirmSetupIntentPromise != null) {
                    false
                } else {
                    confirmSetupIntentPromise = promise
                    true
                }
            }
        if (!accepted) {
            promise.resolve(createError(ErrorType.Failed.toString(), LINK_CONFIRM_IN_PROGRESS_ERROR))
            return
        }

        try {
            presenter.confirmSetupIntent(clientSecret)
        } catch (error: Exception) {
            val pending =
                synchronized(this) {
                    val current = confirmSetupIntentPromise
                    if (current === promise) {
                        confirmSetupIntentPromise = null
                    }
                    current
                }
            if (pending === promise) {
                promise.resolve(
                    createError(
                        ErrorType.Failed.toString(),
                        error.message ?: "Link SetupIntent confirmation failed.",
                    ),
                )
            }
        }
    }

    fun destroy() {
        val present: Promise?
        val confirm: Promise?
        val preview: Job?
        val configure: Job?
        val pendingConfigure: ((Any?) -> Unit)?
        synchronized(this) {
            present = presentPromise
            confirm = confirmSetupIntentPromise
            preview = presentPreview
            configure = configureJob
            pendingConfigure = configureSettle
            presentPromise = null
            confirmSetupIntentPromise = null
            presentPreview = null
            configureJob = null
            configureSettle = null
            linkController = null
            linkPresenter = null
        }
        detachHostObserver()
        preview?.cancel()
        pendingConfigure?.invoke(destroyedError())
        configure?.cancel()
        present?.resolve(destroyedError())
        confirm?.resolve(confirmUnknownError())
    }

    private fun attachHostDestructionObserver(host: ComponentActivity) {
        if (observedHost?.get() === host && hostDestructionObserver != null) {
            return
        }
        detachHostObserver()
        if (host.isDestroyed || host.isFinishing) {
            onHostDestroyed()
            return
        }
        val observer =
            object : DefaultLifecycleObserver {
                override fun onDestroy(owner: LifecycleOwner) {
                    if (owner !== host) {
                        return
                    }
                    onHostDestroyed()
                }
            }
        hostDestructionObserver = observer
        observedHost = WeakReference(host)
        host.lifecycle.addObserver(observer)
        if (host.isDestroyed || host.isFinishing) {
            onHostDestroyed()
        }
    }

    private fun detachHostObserver() {
        val observer = hostDestructionObserver ?: return
        hostDestructionObserver = null
        val host = observedHost?.get()
        observedHost = null
        host?.lifecycle?.removeObserver(observer)
    }

    private fun onHostDestroyed() {
        val preview = synchronized(this) { presentPreview }
        if (preview != null) {
            // The customer already finished. Cancel the preview load so the
            // completion handler can still return the payment method.
            preview.cancel()
            val confirm: Promise?
            synchronized(this) {
                confirm = confirmSetupIntentPromise
                confirmSetupIntentPromise = null
                configureJob?.cancel()
                configureJob = null
                configureSettle = null
                linkController = null
                linkPresenter = null
            }
            detachHostObserver()
            confirm?.resolve(confirmUnknownError())
            return
        }
        destroy()
    }

    private fun isCurrentController(controller: LinkController): Boolean =
        synchronized(this) {
            linkController === controller
        }

    private fun destroyedError() =
        createError(ErrorType.Failed.toString(), LINK_CONTROLLER_DESTROYED_ERROR)

    private fun confirmUnknownError() =
        createError(ErrorType.Failed.toString(), LINK_CONFIRM_UNKNOWN_ERROR)

    private fun claimPresent(promise: Promise): Boolean {
        synchronized(this) {
            if (presentPromise !== promise) {
                return false
            }
            presentPromise = null
            presentPreview = null
            return true
        }
    }

    private fun buildLinkConfiguration(
        params: ReadableMap,
        merchantDisplayName: String,
        email: String?,
    ): LinkController.Configuration {
        val phoneNumber = params.getString("phoneNumber")
        val allowLogout = if (params.hasKey("allowLogout")) params.getBoolean("allowLogout") else true
        val supportedTypes = parseSupportedPaymentMethodTypes(params)
        val paymentMethodTypes = parsePaymentMethodTypes(params)
        return LinkController.Configuration(
            merchantDisplayName = merchantDisplayName,
            publishableKey = publishableKey,
            stripeAccountId = stripeAccountId
        )
            .also { if (email != null) it.email(email) }
            .phoneNumber(phoneNumber)
            .supportedPaymentMethodTypes(supportedTypes)
            .also { if (paymentMethodTypes != null) it.paymentMethodTypes(paymentMethodTypes) }
            .allowLogout(allowLogout)
            .also {
                val billingMap = params.getMap("billingDetailsCollectionConfiguration")
                if (billingMap != null) {
                    it.billingDetailsCollectionConfiguration(
                        buildBillingDetailsCollectionConfiguration(billingMap)
                    )
                }
            }
            .also {
                val appearanceMap = params.getMap("appearance")
                if (appearanceMap != null) {
                    it.appearance(buildLinkAppearance(appearanceMap))
                }
            }
    }

    private fun buildLinkAppearance(appearanceMap: ReadableMap): LinkAppearance {
        val lightColorsMap = appearanceMap.getMap("lightColors")
        val darkColorsMap = appearanceMap.getMap("darkColors")
        val styleStr = appearanceMap.getString("style")
        val primaryButtonMap = appearanceMap.getMap("primaryButton")

        val style = when (styleStr) {
            "ALWAYS_LIGHT" -> LinkAppearance.Style.ALWAYS_LIGHT
            "ALWAYS_DARK" -> LinkAppearance.Style.ALWAYS_DARK
            else -> LinkAppearance.Style.AUTOMATIC
        }

        return LinkAppearance()
            .also { lightColorsMap?.let { m -> it.lightColors(buildLinkColors(m)) } }
            .also { darkColorsMap?.let { m -> it.darkColors(buildLinkColors(m)) } }
            .style(style)
            .also { primaryButtonMap?.let { m -> it.primaryButton(buildPrimaryButton(m)) } }
            .also {
                if (appearanceMap.hasKey("reduceLinkBranding")) {
                    it.reduceLinkBranding(appearanceMap.getBoolean("reduceLinkBranding"))
                }
            }
    }

    private fun buildPrimaryButton(map: ReadableMap): LinkAppearance.PrimaryButton {
        val cornerRadius = if (map.hasKey("cornerRadius")) map.getDouble("cornerRadius").toFloat() else null
        val height = if (map.hasKey("height")) map.getDouble("height").toFloat() else null
        return LinkAppearance.PrimaryButton().cornerRadiusDp(cornerRadius).heightDp(height)
    }

    private fun parseHexColor(hex: String) = Color(android.graphics.Color.parseColor(hex))

    private fun buildLinkColors(map: ReadableMap): LinkAppearance.Colors {
        val colors = LinkAppearance.Colors()
        map.getString("primary")?.let { colors.primary(parseHexColor(it)) }
        map.getString("contentOnPrimary")?.let { colors.contentOnPrimary(parseHexColor(it)) }
        map.getString("borderSelected")?.let { colors.borderSelected(parseHexColor(it)) }
        return colors
    }

    private fun parseSupportedPaymentMethodTypes(params: ReadableMap): List<LinkController.PaymentMethodType>? =
        params.getArray("supportedPaymentMethodTypes")?.let { arr ->
            (0 until arr.size()).mapNotNull { i ->
                when (arr.getString(i)) {
                    "card" -> LinkController.PaymentMethodType.Card
                    "bankAccount" -> LinkController.PaymentMethodType.BankAccount
                    else -> null
                }
            }.ifEmpty { null }
        }

    private fun parsePaymentMethodTypes(params: ReadableMap): List<String>? =
        params.getArray("paymentMethodTypes")?.let { arr ->
            (0 until arr.size()).mapNotNull { i -> arr.getString(i) }.ifEmpty { null }
        }

    private fun handleConfirmSetupIntentResult(result: LinkController.ConfirmSetupIntentResult) {
        val promise =
            synchronized(this) {
                val current = confirmSetupIntentPromise ?: return
                confirmSetupIntentPromise = null
                current
            }
        when (result) {
            is LinkController.ConfirmSetupIntentResult.Success -> {
                promise.resolve(Arguments.createMap())
            }
            is LinkController.ConfirmSetupIntentResult.Canceled -> {
                promise.resolve(createError(ErrorType.Canceled.toString(), "SetupIntent confirmation was canceled."))
            }
            is LinkController.ConfirmSetupIntentResult.Failed -> {
                promise.resolve(createError(ErrorType.Failed.toString(), result.error))
            }
        }
    }

    internal fun handlePresentResult(result: LinkController.PresentResult) {
        val promise = synchronized(this) { presentPromise } ?: return
        when (result) {
            is LinkController.PresentResult.Completed -> {
                resolveCompletedPresent(promise, result)
            }
            is LinkController.PresentResult.Canceled -> {
                if (!claimPresent(promise)) {
                    return
                }
                promise.resolve(
                    createError(
                        ErrorType.Canceled.toString(),
                        "The customer canceled the Link flow."
                    )
                )
            }
            is LinkController.PresentResult.Failed -> {
                if (!claimPresent(promise)) {
                    return
                }
                promise.resolve(createError(ErrorType.Failed.toString(), result.error))
            }
        }
    }

    private fun resolveCompletedPresent(
        promise: Promise,
        result: LinkController.PresentResult.Completed,
    ) {
        val response = Arguments.createMap()
        response.putMap("paymentMethod", mapFromPaymentMethod(result.paymentMethod))
        val activeController = linkController
        val currentScope = (context.currentActivity as? ComponentActivity)?.lifecycleScope
        if (activeController == null || currentScope == null) {
            if (claimPresent(promise)) {
                promise.resolve(response)
            }
            return
        }

        val job = currentScope.launch {
            attachPaymentMethodPreview(activeController, response)
            if (claimPresent(promise)) {
                promise.resolve(response)
            }
        }
        synchronized(this) {
            if (presentPromise === promise) {
                presentPreview = job
            }
        }
        job.invokeOnCompletion { cause ->
            // The customer already finished. If the activity goes away while the
            // preview loads, still return the payment method without the preview.
            if (cause != null && claimPresent(promise)) {
                promise.resolve(response)
            }
        }
    }

    private suspend fun attachPaymentMethodPreview(
        controller: LinkController,
        response: WritableMap,
    ) {
        val preview = controller.paymentMethodPreview.value ?: return
        val iconBase64 = withContext(Dispatchers.IO) {
            try {
                convertDrawableToBase64(preview.icon)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                null
            }
        }
        val previewMap = Arguments.createMap()
        previewMap.putString("label", preview.label)
        preview.sublabel?.let { previewMap.putString("sublabel", it) }
        if (iconBase64 != null) {
            previewMap.putString("icon", "data:image/png;base64,$iconBase64")
        }
        response.putMap("paymentMethodPreview", previewMap)
    }
}
