package com.reactnativestripe.issuing

import android.app.Activity
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.WritableMap
import com.google.android.gms.tapandpay.TapAndPay
import com.google.android.gms.tapandpay.TapAndPayClient
import com.google.android.gms.tapandpay.issuer.TokenInfo
import com.reactnativestripe.core.publishedIssuingApiVersion
import com.stripe.android.pushProvisioning.PushProvisioningActivity
import java.lang.ref.WeakReference
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class StripeIssuingModuleTest {
  @Before
  fun resetProbes() {
    IssuingMaps.create = { JavaOnlyMap() }
    TapAndPayClient.reset()
    restoreProbes()
  }

  @After
  fun restore() {
    IssuingMaps.create = { com.facebook.react.bridge.Arguments.createMap() }
    TapAndPayClient.reset()
    restoreProbes()
  }

  @Test
  fun apiVersionIsThePushProvisioningConstant() {
    publishedIssuingApiVersion = ""
    assertEquals(PushProvisioningActivity.API_VERSION, issuingApiVersion())
    publishIssuingApiVersion()
    assertEquals(PushProvisioningActivity.API_VERSION, publishedIssuingApiVersion)

    @Suppress("UNCHECKED_CAST")
    val versions =
      module().getTypedExportedConstants()["API_VERSIONS"] as Map<String, Any?>
    assertEquals(PushProvisioningActivity.API_VERSION, versions["ISSUING"])
    assertEquals(PushProvisioningActivity.API_VERSION, publishedIssuingApiVersion)
  }

  @Test
  fun blankCardFieldsRejectBeforeTheWalletProbe() {
    val module = module()
    val missingLast4 = RecordingPromise()
    module.canAddCardToWallet(JavaOnlyMap.of("cardBrand", "Visa"), missingLast4)
    assertEquals("Failed" to "You must provide cardLastFour", missingLast4.rejected)

    val blankLast4 = RecordingPromise()
    module.canAddCardToWallet(
      JavaOnlyMap.of("cardLastFour", "  ", "cardBrand", "Visa"),
      blankLast4,
    )
    assertEquals("Failed" to "You must provide cardLastFour", blankLast4.rejected)

    val blankBrand = RecordingPromise()
    module.canAddCardToWallet(JavaOnlyMap.of("cardLastFour", "4242", "cardBrand", ""), blankBrand)
    assertEquals("Failed" to "You must provide cardBrand", blankBrand.rejected)
    assertNull(blankBrand.resolved)
  }

  @Test
  fun supportsTapToPayDefaultsToTrueAndSkipsTheTargetProbeWithoutNfc() {
    var probed = false
    IssuingProbes.nfcEnabled = { false }
    IssuingProbes.tapAndPayAvailable = { true }
    IssuingProbes.hasTarget = { _, _, _, _, _ ->
      probed = true
    }
    val module = module()
    val promise = RecordingPromise()
    module.canAddCardToWallet(cardParams(), promise)
    assertEquals(false, probed)
    val resolved = promise.resolved as WritableMap
    assertEquals(false, resolved.getBoolean("canAddCard"))
    assertEquals("UNSUPPORTED_DEVICE", resolved.getMap("details")!!.getString("status"))
  }

  @Test
  fun probeOverridesResolveStatusOrRejectTheFailure() {
    IssuingProbes.nfcEnabled = { false }
    IssuingProbes.tapAndPayAvailable = { true }
    var seenLast4: String? = null
    var seenBrand: String? = null
    IssuingProbes.hasTarget = { _, last4, brand, onResult, _ ->
      seenLast4 = last4
      seenBrand = brand
      onResult(WalletTarget(eligible = true))
    }
    val context = bridge()
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    setCurrentActivity(context, activity)
    val module = StripeIssuingModule(context)
    val withoutNfc = JavaOnlyMap.of("cardLastFour", "4242", "cardBrand", "Visa")
    withoutNfc.putBoolean("supportsTapToPay", false)
    val ready = RecordingPromise()
    module.canAddCardToWallet(withoutNfc, ready)
    assertEquals("4242", seenLast4)
    assertEquals("Visa", seenBrand)
    val resolved = ready.resolved as WritableMap
    assertEquals(true, resolved.getBoolean("canAddCard"))
    assertFalseStatus(resolved)

    IssuingProbes.nfcEnabled = { true }
    IssuingProbes.tapAndPayAvailable = { false }
    IssuingProbes.hasTarget = { _, _, _, _, _ ->
      throw AssertionError("hasTarget")
    }
    val failed = RecordingPromise()
    module.canAddCardToWallet(cardParams(), failed)
    assertNull(failed.rejected)
    val missingSdk = failed.resolved as WritableMap
    assertEquals(false, missingSdk.getBoolean("canAddCard"))
    assertEquals("MISSING_CONFIGURATION", missingSdk.getMap("details")!!.getString("status"))

    IssuingProbes.tapAndPayAvailable = { true }
    IssuingProbes.hasTarget = { _, _, _, onResult, _ -> onResult(WalletTarget(eligible = false)) }
    val exists = RecordingPromise()
    module.canAddCardToWallet(cardParams(), exists)
    val absent = exists.resolved as WritableMap
    assertEquals(false, absent.getBoolean("canAddCard"))
    assertFalse(absent.getMap("details")!!.hasKey("status"))

    val yellow =
      JavaOnlyMap.of(
        "id",
        "tok_yellow",
        "status",
        "TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION",
      )
    IssuingProbes.hasTarget = { _, _, _, onResult, _ ->
      onResult(WalletTarget(eligible = false, token = yellow))
    }
    val resume = RecordingPromise()
    module.canAddCardToWallet(cardParams(), resume)
    val resumed = resume.resolved as WritableMap
    assertEquals(true, resumed.getBoolean("canAddCard"))
    assertFalse(resumed.getMap("details")!!.hasKey("status"))
    assertEquals("tok_yellow", resumed.getMap("details")!!.getMap("token")!!.getString("id"))

    setCurrentActivity(context, null)
    val inactive = RecordingPromise()
    module.canAddCardToWallet(cardParams(), inactive)
    assertNull(inactive.rejected)
    val missingActivity = inactive.resolved as WritableMap
    assertFalse(missingActivity.hasKey("canAddCard"))
    assertEquals("Failed", missingActivity.getMap("error")!!.getString("code"))
    assertEquals(
      "Activity doesn't exist yet. You can safely retry this method.",
      missingActivity.getMap("error")!!.getString("message"),
    )
    context.destroy()
  }

  @Test
  fun defaultProbeResolvesFromTheTaskListenerAndRejectsAThrownResult() {
    IssuingProbes.nfcEnabled = { true }
    val context = bridge()
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    setCurrentActivity(context, activity)
    val module = StripeIssuingModule(context)

    TapAndPayClient.deliverResult = false
    TapAndPayClient.eligible = true
    val pending = RecordingPromise()
    module.canAddCardToWallet(cardParams(), pending)
    assertNull(pending.resolved)
    assertNull(pending.rejected)
    assertEquals(0, TapAndPayClient.getResultCalls)
    TapAndPayClient.completePending()
    val resolved = pending.resolved as WritableMap
    assertEquals(true, resolved.getBoolean("canAddCard"))
    assertEquals("4242", TapAndPayClient.lastRequest.identifier)
    assertEquals(TapAndPay.CARD_NETWORK_VISA, TapAndPayClient.lastRequest.network)
    assertEquals(TapAndPay.TOKEN_PROVIDER_VISA, TapAndPayClient.lastRequest.tokenServiceProvider)
    assertEquals("Stripe", TapAndPayClient.lastRequest.issuerName)
    assertEquals(1, TapAndPayClient.getResultCalls)

    TapAndPayClient.throwOnGetResult = true
    TapAndPayClient.deliverResult = true
    val thrown = RecordingPromise()
    module.canAddCardToWallet(cardParams(), thrown)
    assertNull(thrown.rejected)
    val missingTask = thrown.resolved as WritableMap
    assertEquals(false, missingTask.getBoolean("canAddCard"))
    assertEquals("MISSING_CONFIGURATION", missingTask.getMap("details")!!.getString("status"))

    TapAndPayClient.throwOnGetResult = false
    TapAndPayClient.tokens =
      listOf(
        TokenInfo(
          "iss_tok",
          "4242",
          "9999",
          "Stripe",
          TapAndPay.TOKEN_STATE_ACTIVE,
          TapAndPay.CARD_NETWORK_VISA,
          TapAndPay.TOKEN_PROVIDER_VISA,
        ),
      )
    val withToken = RecordingPromise()
    module.canAddCardToWallet(cardParams(), withToken)
    val tokenDetails = (withToken.resolved as WritableMap).getMap("details")!!
    assertEquals("iss_tok", tokenDetails.getMap("token")!!.getString("id"))
    assertEquals(false, tokenDetails.hasKey("status"))

    TapAndPayClient.unsuccessful = true
    val readsBeforeFallback = TapAndPayClient.getResultCalls
    val fallback = RecordingPromise()
    module.canAddCardToWallet(cardParams(), fallback)
    val already = fallback.resolved as WritableMap
    assertEquals(false, already.getBoolean("canAddCard"))
    assertEquals("CARD_ALREADY_EXISTS", already.getMap("details")!!.getString("status"))
    assertEquals("iss_tok", already.getMap("details")!!.getMap("token")!!.getString("id"))
    assertEquals(readsBeforeFallback, TapAndPayClient.getResultCalls)
    context.destroy()
  }

  @Test
  fun realNfcProbeGatesOnTheNfcFeatureAndTheAdapterState() {
    IssuingProbes.tapAndPayAvailable = { true }
    val probed = mutableListOf<String>()
    IssuingProbes.hasTarget = { _, last4, _, onResult, _ ->
      probed.add(last4)
      onResult(WalletTarget(eligible = true))
    }
    val app = RuntimeEnvironment.getApplication()
    val context = bridge()
    setCurrentActivity(context, Robolectric.buildActivity(Activity::class.java).setup().get())
    val module = StripeIssuingModule(context)

    shadowOf(app.packageManager).setSystemFeature(PackageManager.FEATURE_NFC, false)
    val noFeature = RecordingPromise()
    module.canAddCardToWallet(cardParams(), noFeature)
    val unsupported = noFeature.resolved as WritableMap
    assertEquals(false, unsupported.getBoolean("canAddCard"))
    assertEquals("UNSUPPORTED_DEVICE", unsupported.getMap("details")!!.getString("status"))

    shadowOf(app.packageManager).setSystemFeature(PackageManager.FEATURE_NFC, true)
    shadowOf(NfcAdapter.getDefaultAdapter(app)).setEnabled(false)
    val disabled = RecordingPromise()
    module.canAddCardToWallet(cardParams(), disabled)
    val off = disabled.resolved as WritableMap
    assertEquals(false, off.getBoolean("canAddCard"))
    assertEquals("UNSUPPORTED_DEVICE", off.getMap("details")!!.getString("status"))
    assertEquals(emptyList<String>(), probed)

    shadowOf(NfcAdapter.getDefaultAdapter(app)).setEnabled(true)
    val enabled = RecordingPromise()
    module.canAddCardToWallet(cardParams(), enabled)
    assertEquals(true, (enabled.resolved as WritableMap).getBoolean("canAddCard"))
    assertEquals(listOf("4242"), probed)
    context.destroy()
  }

  private fun assertFalseStatus(resolved: WritableMap) {
    val details = resolved.getMap("details")!!
    assertEquals(false, details.hasKey("status"))
  }

  private fun cardParams(): JavaOnlyMap = JavaOnlyMap.of("cardLastFour", "4242", "cardBrand", "Visa")

  private fun module(): StripeIssuingModule = StripeIssuingModule(bridge())

  private fun bridge(): BridgeReactContext = BridgeReactContext(RuntimeEnvironment.getApplication())

  private fun setCurrentActivity(
    context: ReactContext,
    activity: Activity?,
  ) {
    val field = ReactContext::class.java.getDeclaredField("mCurrentActivity")
    field.isAccessible = true
    field.set(context, activity?.let { WeakReference(it) })
  }

  private fun restoreProbes() {
    IssuingProbes.nfcEnabled = ::nfcEnabled
    IssuingProbes.tapAndPayAvailable = {
      try {
        Class.forName("com.google.android.gms.tapandpay.TapAndPay")
        true
      } catch (_: ClassNotFoundException) {
        false
      }
    }
    IssuingProbes.hasTarget = ::defaultHasTarget
  }
}

private class RecordingPromise : Promise {
  var resolved: Any? = null
  var rejected: Pair<String?, String?>? = null

  override fun resolve(value: Any?) {
    resolved = value
  }

  override fun reject(code: String?, message: String?) {
    rejected = code to message
  }

  override fun reject(code: String?, throwable: Throwable?) = unexpected()

  override fun reject(code: String?, message: String?, throwable: Throwable?) = unexpected()

  override fun reject(throwable: Throwable) = unexpected()

  override fun reject(throwable: Throwable, userInfo: WritableMap) = unexpected()

  override fun reject(code: String?, userInfo: WritableMap) = unexpected()

  override fun reject(code: String?, throwable: Throwable?, userInfo: WritableMap) = unexpected()

  override fun reject(code: String?, message: String?, userInfo: WritableMap) = unexpected()

  override fun reject(
    code: String?,
    message: String?,
    throwable: Throwable?,
    userInfo: WritableMap?,
  ) = unexpected()

  @Deprecated("Use reject(code, message) instead.")
  override fun reject(message: String) = unexpected()

  private fun unexpected(): Nothing = throw AssertionError("unexpected promise rejection")
}
