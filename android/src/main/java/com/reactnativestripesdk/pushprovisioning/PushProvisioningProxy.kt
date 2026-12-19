package com.reactnativestripesdk.pushprovisioning

import android.app.Activity
import android.app.Activity.RESULT_OK
import android.content.Intent
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.util.Log
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.mapError
import com.stripe.android.pushProvisioning.PushProvisioningActivity
import com.stripe.android.pushProvisioning.PushProvisioningActivityStarter

object PushProvisioningProxy {
  private const val TAG = "StripePushProvisioning"

  private class ProvisioningAttempt(
    val token: ReadableMap?,
    val description: String,
    val listener: BaseActivityEventListener,
    val context: ReactApplicationContext,
    val emit: (WritableMap?) -> Unit,
    var settled: Boolean = false,
  )

  private var attempt: ProvisioningAttempt? = null

  internal fun resetForTests() {
    val current = attempt
    attempt = null
    if (current != null) {
      current.context.removeActivityEventListener(current.listener)
    }
  }

  fun getApiVersion(): String =
    try {
      Class.forName("com.stripe.android.pushProvisioning.PushProvisioningActivityStarter")
      PushProvisioningActivity.API_VERSION
    } catch (e: Exception) {
      Log.e(TAG, "PushProvisioning dependency not found")
      ""
    }

  fun isNFCEnabled(context: ReactApplicationContext): Boolean =
    if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC)) {
      val adapter = NfcAdapter.getDefaultAdapter(context)
      adapter?.isEnabled ?: false
    } else {
      false
    }

  fun invoke(
    context: ReactApplicationContext,
    view: AddToWalletButtonView,
    cardDescription: String,
    ephemeralKey: String,
    token: ReadableMap?,
    isBounceProvisioned: Boolean,
    emit: ((WritableMap?) -> Unit)? = null,
  ) {
    val send = emit ?: { error -> view.dispatchEvent(error) }
    try {
      Class.forName("com.stripe.android.pushProvisioning.PushProvisioningActivityStarter")
      if (attempt != null) {
        send(createError("Failed", "A push provisioning attempt is already in progress."))
        return
      }
      val listener = createActivityEventListener(context)
      attempt =
        ProvisioningAttempt(
          token = token,
          description = cardDescription,
          listener = listener,
          context = context,
          emit = send,
        )
      val activity = context.currentActivity
      if (activity == null) {
        dropListener(context, listener)
        send(createError("Failed", "Activity doesn't exist yet. You can safely retry."))
        return
      }
      DefaultPushProvisioningProxy()
        .beginPushProvisioning(activity, cardDescription, EphemeralKeyProvider(ephemeralKey), isBounceProvisioned)
    } catch (e: Exception) {
      Log.e(TAG, "There was a problem using Stripe Android PushProvisioning: " + e.message)
      val current = attempt
      if (current != null) {
        dropListener(current.context, current.listener)
        current.emit(createError("Failed", "Push provisioning failed."))
      }
    }
  }

  fun isCardInWallet(
    activity: Activity,
    cardLastFour: String,
    callback: TokenCheckHandler,
  ) {
    TapAndPayProxy.findExistingToken(activity, cardLastFour, callback)
  }

  private fun createActivityEventListener(context: ReactApplicationContext): BaseActivityEventListener {
    val listener =
      object : BaseActivityEventListener() {
        override fun onActivityResult(
          activity: Activity,
          requestCode: Int,
          resultCode: Int,
          data: Intent?,
        ) {
          super.onActivityResult(activity, requestCode, resultCode, data)
          val current = attempt
          if (current == null || current.listener !== this) {
            return
          }
          if (requestCode == TapAndPayProxy.REQUEST_CODE_TOKENIZE) {
            finishTokenize(current, resultCode)
          } else if (requestCode == PushProvisioningActivityStarter.REQUEST_CODE) {
            if (current.settled) {
              return
            }
            finishPushProvisioning(current, activity, resultCode, data)
          }
        }
      }
    context.addActivityEventListener(listener)
    return listener
  }

  private fun dropListener(
    context: ReactApplicationContext,
    listener: BaseActivityEventListener,
  ) {
    context.removeActivityEventListener(listener)
    if (attempt?.listener === listener) {
      attempt = null
    }
  }

  private fun finishTokenize(
    current: ProvisioningAttempt,
    resultCode: Int,
  ) {
    dropListener(current.context, current.listener)
    val error =
      if (resultCode == RESULT_OK) {
        null
      } else {
        mapError("Failed", "Failed to verify identity.", null, null, null, null)
      }
    current.emit(error)
  }

  private fun finishPushProvisioning(
    current: ProvisioningAttempt,
    activity: Activity,
    resultCode: Int,
    data: Intent?,
  ) {
    if (resultCode == PushProvisioningActivity.RESULT_OK) {
      finishSuccessfulProvisioning(current, activity)
      return
    }
    current.settled = true
    dropListener(current.context, current.listener)
    if (resultCode == Activity.RESULT_CANCELED) {
      current.emit(createError("Canceled", "The user canceled push provisioning."))
      return
    }
    if (resultCode == PushProvisioningActivity.RESULT_ERROR && data != null) {
      val error = PushProvisioningActivityStarter.Error.fromIntent(data)
      current.emit(mapError(error.code.toString(), error.message, null, null, null, null))
      return
    }
    current.emit(createError("Failed", "Push provisioning failed."))
  }

  private fun finishSuccessfulProvisioning(
    current: ProvisioningAttempt,
    activity: Activity,
  ) {
    current.settled = true
    val token = current.token
    if (token == null) {
      dropListener(current.context, current.listener)
      current.emit(null)
      return
    }
    val request = TapAndPayProxy.tokenizeRequest(token, current.description)
    if (request == null) {
      dropListener(current.context, current.listener)
      current.emit(
        mapError(
          "Failed",
          "Token object passed to `<AddToWalletButton />` is missing the `id` field.",
          null,
          null,
          null,
          null,
        ),
      )
      return
    }
    val failure = TapAndPayProxy.tokenize(activity, request)
    if (failure != null) {
      dropListener(current.context, current.listener)
      current.emit(mapError("Failed", failure, null, null, null, null))
    }
  }
}

class DefaultPushProvisioningProxy {
  fun beginPushProvisioning(
    activity: Activity,
    description: String,
    provider: EphemeralKeyProvider,
    isBounceProvisioned: Boolean,
  ) {
    val args = PushProvisioningActivityStarter.Args(description, provider, true)
    args.setIsBounceProvisioned(isBounceProvisioned)
    PushProvisioningActivityStarter(activity, args).startForResult()
  }
}
