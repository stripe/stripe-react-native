package com.reactnativestripesdk

import android.annotation.SuppressLint
import android.app.Activity
import androidx.activity.ComponentActivity
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.reactnativestripesdk.utils.ConfirmPaymentErrorType
import com.reactnativestripesdk.utils.ConfirmSetupIntentErrorType
import com.reactnativestripesdk.utils.StripeUIManager
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.createMissingActivityError
import com.reactnativestripesdk.utils.createResult
import com.reactnativestripesdk.utils.mapFromPaymentIntentResult
import com.reactnativestripesdk.utils.mapFromSetupIntentResult
import com.stripe.android.ApiResultCallback
import com.stripe.android.Stripe
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import com.stripe.android.model.ConfirmPaymentIntentParams
import com.stripe.android.model.ConfirmSetupIntentParams
import com.stripe.android.model.PaymentIntent
import com.stripe.android.model.SetupIntent
import com.stripe.android.model.StripeIntent
import com.stripe.android.payments.paymentlauncher.PaymentLauncher
import com.stripe.android.payments.paymentlauncher.PaymentResult
import java.lang.ref.WeakReference

/** Instances of this class should only be initialized with the companion's helper methods. */
@OptIn(ReactNativeSdkInternal::class)
class PaymentLauncherManager(
  context: ReactApplicationContext,
) : StripeUIManager(context), LifecycleEventListener {
  private lateinit var stripe: Stripe
  private lateinit var publishableKey: String
  private var stripeAccountId: String? = null

  // Used when confirming a payment intent
  private var paymentIntentClientSecret: String? = null
  private var confirmPaymentParams: ConfirmPaymentIntentParams? = null

  // Used when confirming a setup intent
  private var setupIntentClientSecret: String? = null
  private var confirmSetupParams: ConfirmSetupIntentParams? = null

  // Used when handling the next action on a payment intent
  private var handleNextActionPaymentIntentClientSecret: String? = null

  // Used when handling the next action on a setup intent
  private var handleNextActionSetupIntentClientSecret: String? = null
  private lateinit var paymentLauncher: PaymentLauncher
  private val promiseLock = Any()
  private var launcherHost: WeakReference<Activity>? = null
  private var hostDestructionObserver: DefaultLifecycleObserver? = null
  private var observedHost: WeakReference<Activity>? = null

  companion object {
    internal const val HOST_DESTROYED_MESSAGE =
      "The activity was destroyed before the confirmation finished. " +
        "Check the PaymentIntent or SetupIntent status before retrying."

    const val MODULE_TORN_DOWN_MESSAGE = "The Stripe module was torn down."

    private fun create(
      context: ReactApplicationContext,
      stripe: Stripe,
      publishableKey: String,
      stripeAccountId: String?,
      paymentIntentClientSecret: String? = null,
      confirmPaymentParams: ConfirmPaymentIntentParams? = null,
      setupIntentClientSecret: String? = null,
      confirmSetupParams: ConfirmSetupIntentParams? = null,
      handleNextActionPaymentIntentClientSecret: String? = null,
      handleNextActionSetupIntentClientSecret: String? = null,
    ): PaymentLauncherManager {
      val instance = PaymentLauncherManager(context)
      instance.stripe = stripe
      instance.publishableKey = publishableKey
      instance.stripeAccountId = stripeAccountId
      instance.paymentIntentClientSecret = paymentIntentClientSecret
      instance.confirmPaymentParams = confirmPaymentParams
      instance.setupIntentClientSecret = setupIntentClientSecret
      instance.confirmSetupParams = confirmSetupParams
      instance.handleNextActionPaymentIntentClientSecret = handleNextActionPaymentIntentClientSecret
      instance.handleNextActionSetupIntentClientSecret = handleNextActionSetupIntentClientSecret
      return instance
    }

    /** Helper-constructor used for confirming payment intents */
    fun forPayment(
      context: ReactApplicationContext,
      stripe: Stripe,
      publishableKey: String,
      stripeAccountId: String?,
      paymentIntentClientSecret: String,
      confirmPaymentParams: ConfirmPaymentIntentParams,
    ): PaymentLauncherManager {
      val paymentLauncherFragment =
        create(
          context,
          stripe,
          publishableKey,
          stripeAccountId,
          paymentIntentClientSecret = paymentIntentClientSecret,
          confirmPaymentParams = confirmPaymentParams,
        )
      return paymentLauncherFragment
    }

    /** Helper-constructor used for confirming setup intents */
    fun forSetup(
      context: ReactApplicationContext,
      stripe: Stripe,
      publishableKey: String,
      stripeAccountId: String?,
      setupIntentClientSecret: String,
      confirmSetupParams: ConfirmSetupIntentParams,
    ): PaymentLauncherManager {
      val paymentLauncherFragment =
        create(
          context,
          stripe,
          publishableKey,
          stripeAccountId,
          setupIntentClientSecret = setupIntentClientSecret,
          confirmSetupParams = confirmSetupParams,
        )
      return paymentLauncherFragment
    }

    /** Helper-constructor used for handling the next action on a payment intent */
    fun forNextActionPayment(
      context: ReactApplicationContext,
      stripe: Stripe,
      publishableKey: String,
      stripeAccountId: String?,
      handleNextActionPaymentIntentClientSecret: String,
    ): PaymentLauncherManager {
      val paymentLauncherFragment =
        create(
          context,
          stripe,
          publishableKey,
          stripeAccountId,
          handleNextActionPaymentIntentClientSecret = handleNextActionPaymentIntentClientSecret,
        )
      return paymentLauncherFragment
    }

    /** Helper-constructor used for handling the next action on a setup intent */
    fun forNextActionSetup(
      context: ReactApplicationContext,
      stripe: Stripe,
      publishableKey: String,
      stripeAccountId: String?,
      handleNextActionSetupIntentClientSecret: String,
    ): PaymentLauncherManager {
      val paymentLauncherFragment =
        create(
          context,
          stripe,
          publishableKey,
          stripeAccountId,
          handleNextActionSetupIntentClientSecret = handleNextActionSetupIntentClientSecret,
        )
      return paymentLauncherFragment
    }
  }

  override fun present(
    promise: Promise?,
    timeout: Long?,
  ) {
    synchronized(promiseLock) {
      this.promise = promise
    }
    this.timeout = timeout
    observeHostLifecycle(context.currentActivity)
    UiThreadUtil.runOnUiThread { onPresent() }
  }

  fun isAwaitingResult(): Boolean = synchronized(promiseLock) { promise != null }

  internal fun observeHostLifecycle(host: Activity?) {
    if (host != null) {
      recordHost(host)
    }
    context.addLifecycleEventListener(this)
    if (host != null && (host.isDestroyed || host.isFinishing)) {
      abandon(HOST_DESTROYED_MESSAGE)
    }
  }

  fun abandon(message: String) {
    detachHostObserver()
    resolveOnce(createError(ConfirmPaymentErrorType.Failed.toString(), message))
    context.removeLifecycleEventListener(this)
    UiThreadUtil.runOnUiThread { signal.unregister() }
  }

  override fun onHostResume() = Unit

  override fun onHostPause() = Unit

  override fun onHostDestroy() {
    // React Native can emit this before Activity.isDestroyed is set. A host that is
    // still alive keeps the confirmation; its own destruction observer abandons later.
    if (hostStillShowing()) return
    abandon(HOST_DESTROYED_MESSAGE)
  }

  private fun recordHost(host: Activity) {
    launcherHost = WeakReference(host)
    val attach = Runnable { attachHostDestructionObserver(host) }
    if (UiThreadUtil.isOnUiThread()) {
      attach.run()
    } else {
      UiThreadUtil.runOnUiThread(attach)
    }
  }

  private fun attachHostDestructionObserver(host: Activity) {
    if (launcherHost?.get() !== host) return
    if (observedHost?.get() === host && hostDestructionObserver != null) return
    detachHostObserver()
    if (host.isDestroyed || host.isFinishing) {
      abandon(HOST_DESTROYED_MESSAGE)
      return
    }
    val hostAsOwner = host as? LifecycleOwner ?: return
    val observer =
      object : DefaultLifecycleObserver {
        override fun onStop(owner: LifecycleOwner) {
          if (owner !== hostAsOwner || hostStillAlive(host)) return
          abandonRecordedHost(host)
        }

        override fun onDestroy(owner: LifecycleOwner) {
          if (owner !== hostAsOwner) return
          abandonRecordedHost(host)
        }
      }
    hostDestructionObserver = observer
    observedHost = WeakReference(host)
    hostAsOwner.lifecycle.addObserver(observer)
    if (launcherHost?.get() === host && (host.isDestroyed || host.isFinishing)) {
      abandon(HOST_DESTROYED_MESSAGE)
    }
  }

  private fun hostStillAlive(host: Activity): Boolean = !host.isDestroyed && !host.isFinishing

  private fun abandonRecordedHost(host: Activity) {
    val recorded = launcherHost?.get()
    if (recorded != null && recorded !== host) return
    abandon(HOST_DESTROYED_MESSAGE)
  }

  private fun detachHostObserver() {
    val observer = hostDestructionObserver ?: return
    hostDestructionObserver = null
    val host = observedHost?.get()
    observedHost = null
    val remove = Runnable {
      (host as? LifecycleOwner)?.lifecycle?.removeObserver(observer)
    }
    if (UiThreadUtil.isOnUiThread()) {
      remove.run()
    } else {
      UiThreadUtil.runOnUiThread(remove)
    }
  }

  private fun hostStillShowing(): Boolean {
    val host = launcherHost?.get() ?: return false
    return hostStillAlive(host)
  }

  private fun resolveOnce(value: Any?) {
    val pending =
      synchronized(promiseLock) {
        val current = promise ?: return@synchronized null
        promise = null
        current
      } ?: return
    detachHostObserver()
    context.removeLifecycleEventListener(this)
    pending.resolve(value)
  }

  override fun onPresent() {
    val activity = context.currentActivity as? FragmentActivity
    if (activity == null) {
      resolveOnce(createMissingActivityError())
      return
    }
    if (activity.isDestroyed || activity.isFinishing) {
      abandon(HOST_DESTROYED_MESSAGE)
      return
    }
    if (!isAwaitingResult()) return
    recordHost(activity)
    paymentLauncher = createPaymentLauncher(activity)
    if (paymentIntentClientSecret != null && confirmPaymentParams != null) {
      paymentLauncher.confirm(confirmPaymentParams!!)
    } else if (setupIntentClientSecret != null && confirmSetupParams != null) {
      paymentLauncher.confirm(confirmSetupParams!!)
    } else if (handleNextActionPaymentIntentClientSecret != null) {
      paymentLauncher.handleNextActionForPaymentIntent(handleNextActionPaymentIntentClientSecret!!)
    } else if (handleNextActionSetupIntentClientSecret != null) {
      paymentLauncher.handleNextActionForSetupIntent(handleNextActionSetupIntentClientSecret!!)
    } else {
      throw Exception(
        "Invalid parameters provided to PaymentLauncher. Ensure that you are providing the correct client " +
          "secret and setup params (if necessary).",
      )
    }
  }

  private fun createPaymentLauncher(activity: ComponentActivity): PaymentLauncher =
    @SuppressLint("RestrictedApi")
    PaymentLauncher.create(activity, signal, publishableKey, stripeAccountId) { paymentResult ->
      when (paymentResult) {
        is PaymentResult.Completed -> {
          paymentIntentClientSecret?.let {
            retrievePaymentIntent(it, stripeAccountId)
          } ?: handleNextActionPaymentIntentClientSecret?.let {
            retrievePaymentIntent(it, stripeAccountId)
          } ?: setupIntentClientSecret?.let {
            retrieveSetupIntent(it, stripeAccountId)
          } ?: handleNextActionSetupIntentClientSecret?.let {
            retrieveSetupIntent(it, stripeAccountId)
          } ?: throw Exception("Failed to create Payment Launcher. No client secret provided.")
        }
        is PaymentResult.Canceled -> {
          resolveOnce(createError(ConfirmPaymentErrorType.Canceled.toString(), message = null))
        }
        is PaymentResult.Failed -> {
          resolveOnce(
            createError(ConfirmPaymentErrorType.Failed.toString(), paymentResult.throwable),
          )
        }
      }
    }

  private fun retrieveSetupIntent(
    clientSecret: String,
    stripeAccountId: String?,
  ) {
    stripe.retrieveSetupIntent(
      clientSecret,
      stripeAccountId,
      expand = listOf("payment_method"),
      object : ApiResultCallback<SetupIntent> {
        override fun onError(e: Exception) {
          resolveOnce(createError(ConfirmSetupIntentErrorType.Failed.toString(), e))
        }

        override fun onSuccess(result: SetupIntent) {
          when (result.status) {
            StripeIntent.Status.Succeeded,
            StripeIntent.Status.Processing,
            StripeIntent.Status.RequiresConfirmation,
            StripeIntent.Status.RequiresCapture,
            -> {
              resolveOnce(createResult("setupIntent", mapFromSetupIntentResult(result)))
            }
            StripeIntent.Status.RequiresAction -> {
              if (isNextActionSuccessState(result.nextActionType)) {
                resolveOnce(createResult("setupIntent", mapFromSetupIntentResult(result)))
              } else {
                (result.lastSetupError)?.let {
                  resolveOnce(
                    createError(ConfirmSetupIntentErrorType.Canceled.toString(), it),
                  )
                }
                  ?: run {
                    resolveOnce(
                      createError(
                        ConfirmSetupIntentErrorType.Canceled.toString(),
                        "Setup has been canceled",
                      ),
                    )
                  }
              }
            }
            StripeIntent.Status.RequiresPaymentMethod -> {
              resolveOnce(
                createError(
                  ConfirmSetupIntentErrorType.Failed.toString(),
                  result.lastSetupError,
                ),
              )
            }
            StripeIntent.Status.Canceled -> {
              resolveOnce(
                createError(
                  ConfirmSetupIntentErrorType.Canceled.toString(),
                  result.lastSetupError,
                ),
              )
            }
            else -> {
              resolveOnce(
                createError(
                  ConfirmSetupIntentErrorType.Unknown.toString(),
                  "unhandled error: ${result.status}",
                ),
              )
            }
          }
        }
      },
    )
  }

  private fun retrievePaymentIntent(
    clientSecret: String,
    stripeAccountId: String?,
  ) {
    stripe.retrievePaymentIntent(
      clientSecret,
      stripeAccountId,
      expand = listOf("payment_method"),
      object : ApiResultCallback<PaymentIntent> {
        override fun onError(e: Exception) {
          resolveOnce(createError(ConfirmPaymentErrorType.Failed.toString(), e))
        }

        override fun onSuccess(result: PaymentIntent) {
          when (result.status) {
            StripeIntent.Status.Succeeded,
            StripeIntent.Status.Processing,
            StripeIntent.Status.RequiresConfirmation,
            StripeIntent.Status.RequiresCapture,
            -> {
              resolveOnce(createResult("paymentIntent", mapFromPaymentIntentResult(result)))
            }
            StripeIntent.Status.RequiresAction -> {
              if (isNextActionSuccessState(result.nextActionType)) {
                resolveOnce(createResult("paymentIntent", mapFromPaymentIntentResult(result)))
              } else {
                (result.lastPaymentError)?.let {
                  resolveOnce(createError(ConfirmPaymentErrorType.Canceled.toString(), it))
                }
                  ?: run {
                    resolveOnce(
                      createError(
                        ConfirmPaymentErrorType.Canceled.toString(),
                        "The payment has been canceled",
                      ),
                    )
                  }
              }
            }
            StripeIntent.Status.RequiresPaymentMethod -> {
              resolveOnce(
                createError(ConfirmPaymentErrorType.Failed.toString(), result.lastPaymentError),
              )
            }
            StripeIntent.Status.Canceled -> {
              resolveOnce(
                createError(
                  ConfirmPaymentErrorType.Canceled.toString(),
                  result.lastPaymentError,
                ),
              )
            }
            else -> {
              resolveOnce(
                createError(
                  ConfirmPaymentErrorType.Unknown.toString(),
                  "unhandled error: ${result.status}",
                ),
              )
            }
          }
        }
      },
    )
  }

  /**
   * Check if paymentIntent.nextAction is out-of-band, such as voucher-based or waiting on customer
   * verification. If it is, then being in this state is considered "successful".
   */
  private fun isNextActionSuccessState(nextAction: StripeIntent.NextActionType?): Boolean =
    when (nextAction) {
      StripeIntent.NextActionType.DisplayOxxoDetails,
      StripeIntent.NextActionType.DisplayBoletoDetails,
      StripeIntent.NextActionType.DisplayKonbiniDetails,
      StripeIntent.NextActionType.DisplayPayNowDetails,
      StripeIntent.NextActionType.VerifyWithMicrodeposits,
      StripeIntent.NextActionType.DisplayMultibancoDetails,
      StripeIntent.NextActionType.DisplayPayNowDetails,
      StripeIntent.NextActionType.DisplayPromptPayDetails,
      -> true
      StripeIntent.NextActionType.RedirectToUrl,
      StripeIntent.NextActionType.UseStripeSdk,
      StripeIntent.NextActionType.AlipayRedirect,
      StripeIntent.NextActionType.BlikAuthorize,
      StripeIntent.NextActionType.WeChatPayRedirect,
      StripeIntent.NextActionType.CashAppRedirect,
      StripeIntent.NextActionType.SwishRedirect,
      StripeIntent.NextActionType.AwaitAuthorization,
      StripeIntent.NextActionType.MbWayAwaitAuthorization,
      StripeIntent.NextActionType.DisplayPixDetails,
      StripeIntent.NextActionType.DisplayPromptPayDetails,
      null,
      -> false
    }
}
