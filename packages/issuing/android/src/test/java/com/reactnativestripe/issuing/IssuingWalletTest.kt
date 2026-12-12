package com.reactnativestripe.issuing

import android.app.Activity
import com.facebook.react.bridge.JavaOnlyMap
import com.google.android.gms.tapandpay.TapAndPay
import com.google.android.gms.tapandpay.TapAndPayClient
import com.google.android.gms.tapandpay.issuer.HasEligibleTokenizationTargetRequest
import com.google.android.gms.tapandpay.issuer.TokenInfo
import com.google.android.gms.tapandpay.issuer.view.ProvisionButton
import com.google.android.gms.tasks.OnCompleteListener
import java.lang.reflect.Proxy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class IssuingWalletTest {
  @Before
  fun resetTapAndPay() {
    IssuingMaps.create = { JavaOnlyMap() }
    TapAndPayClient.reset()
  }

  @After
  fun restoreMaps() {
    IssuingMaps.create = { com.facebook.react.bridge.Arguments.createMap() }
    TapAndPayClient.reset()
  }

  @Test
  fun displayModeIsPrimaryUnlessCondensed() {
    val context = RuntimeEnvironment.getApplication()
    val button = createProvisionButton(context)
    assertTrue(button is ProvisionButton)

    val setter = provisionButtonDisplayModeSetter(button)
    assertEquals(ProvisionButton::class.java.getMethod("setDisplayMode", Int::class.javaPrimitiveType), setter)

    applyProvisionButtonDisplayMode(button, setter, null)
    assertEquals(DISPLAY_MODE_PRIMARY, (button as ProvisionButton).displayMode)
    applyProvisionButtonDisplayMode(button, setter, "primary")
    assertEquals(DISPLAY_MODE_PRIMARY, button.displayMode)
    applyProvisionButtonDisplayMode(button, setter, "condensed")
    assertEquals(DISPLAY_MODE_CONDENSED, button.displayMode)
    applyProvisionButtonDisplayMode(button, setter, "badge")
    assertEquals(DISPLAY_MODE_PRIMARY, button.displayMode)
  }

  @Test
  fun missingProvisionButtonClassFallsBackWithoutThrowing() {
    val context = RuntimeEnvironment.getApplication()
    val plain = createProvisionButton(context, "com.stripe.missing.ProvisionButton")
    assertFalse(plain is ProvisionButton)
    val setter = provisionButtonDisplayModeSetter(plain)
    assertNull(setter)
    applyProvisionButtonDisplayMode(plain, setter, "condensed")
  }

  @Test
  fun decideEligibilityCoversDeviceWalletAndMissingTapAndPay() {
    assertEquals(
      "UNSUPPORTED_DEVICE",
      decideEligibility(
        supportsTapToPay = true,
        nfcEnabled = false,
        tapAndPayAvailable = true,
        hasTarget = true,
      ).status,
    )
    val withoutNfc =
      decideEligibility(
        supportsTapToPay = false,
        nfcEnabled = false,
        tapAndPayAvailable = true,
        hasTarget = true,
      )
    assertTrue(withoutNfc.canAddCard)
    assertNull(withoutNfc.status)

    val missing =
      decideEligibility(
        supportsTapToPay = true,
        nfcEnabled = true,
        tapAndPayAvailable = false,
        hasTarget = false,
      )
    assertFalse(missing.canAddCard)
    assertEquals("MISSING_CONFIGURATION", missing.status)

    val absent =
      decideEligibility(
        supportsTapToPay = true,
        nfcEnabled = true,
        tapAndPayAvailable = true,
        hasTarget = false,
      )
    assertFalse(absent.canAddCard)
    assertNull(absent.status)

    val already =
      decideEligibility(
        supportsTapToPay = true,
        nfcEnabled = true,
        tapAndPayAvailable = true,
        hasTarget = false,
        tokenStatus = "TOKEN_STATE_ACTIVE",
      )
    assertFalse(already.canAddCard)
    assertEquals("CARD_ALREADY_EXISTS", already.status)

    val yellow =
      decideEligibility(
        supportsTapToPay = true,
        nfcEnabled = true,
        tapAndPayAvailable = true,
        hasTarget = false,
        tokenStatus = "TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION",
      )
    assertTrue(yellow.canAddCard)
    assertNull(yellow.status)

    assertTrue(
      decideEligibility(
        supportsTapToPay = true,
        nfcEnabled = true,
        tapAndPayAvailable = true,
        hasTarget = true,
        tokenStatus = "TOKEN_STATE_ACTIVE",
      ).canAddCard,
    )
  }

  @Test
  fun inactiveTokenWithoutAnEligibleTargetCanStillBeAdded() {
    val inactive =
      decideEligibility(
        supportsTapToPay = true,
        nfcEnabled = true,
        tapAndPayAvailable = true,
        hasTarget = false,
        tokenStatus = "TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION",
      )
    assertTrue(inactive.canAddCard)
    assertNull(inactive.status)
  }

  @Test
  fun noTargetAndNoTokenCannotBeAddedAndHasNoStatus() {
    val absent =
      decideEligibility(
        supportsTapToPay = true,
        nfcEnabled = true,
        tapAndPayAvailable = true,
        hasTarget = false,
      )
    assertFalse(absent.canAddCard)
    assertNull(absent.status)
  }

  @Test
  fun defaultHasTargetReadsTheSingleRequestEligibilityApi() {
    val method =
      TapAndPayClient::class.java.getMethod(
        "hasEligibleTokenizationTarget",
        HasEligibleTokenizationTargetRequest::class.java,
      )
    assertEquals(1, method.parameterCount)
    assertFalse(
      TapAndPayClient::class.java.methods.any { candidate ->
        candidate.name == "hasEligibleTokenizationTarget" && candidate.parameterCount == 2
      },
    )

    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    TapAndPayClient.eligible = true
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
    val visa = awaitTarget(activity, "4242", "Visa")
    assertTrue(visa.eligible)
    assertEquals("4242", TapAndPayClient.lastRequest.identifier)
    assertEquals(TapAndPay.CARD_NETWORK_VISA, TapAndPayClient.lastRequest.network)
    assertEquals(TapAndPay.TOKEN_PROVIDER_VISA, TapAndPayClient.lastRequest.tokenServiceProvider)
    assertEquals("Stripe", TapAndPayClient.lastRequest.issuerName)
    assertEquals(1, TapAndPayClient.getResultCalls)
    assertEquals(1, TapAndPayClient.listTokensCalls)
    val token = visa.token
    assertEquals("iss_tok", token?.getString("id"))
    assertEquals("4242", token?.getString("fpanLastFour"))
    assertEquals("4242", token?.getString("cardLastFour"))
    assertEquals("9999", token?.getString("dpanLastFour"))
    assertEquals("Stripe", token?.getString("issuer"))
    assertEquals("TOKEN_STATE_ACTIVE", token?.getString("status"))
    assertEquals(TapAndPay.CARD_NETWORK_VISA, token?.getInt("network"))
    assertEquals(TapAndPay.TOKEN_PROVIDER_VISA, token?.getInt("serviceProvider"))

    TapAndPayClient.eligible = false
    TapAndPayClient.tokens = emptyList()
    val mastercard = awaitTarget(activity, "4242", "Mastercard")
    assertFalse(mastercard.eligible)
    assertNull(mastercard.token)
    assertEquals(TapAndPay.CARD_NETWORK_MASTERCARD, TapAndPayClient.lastRequest.network)
    assertEquals(TapAndPay.TOKEN_PROVIDER_MASTERCARD, TapAndPayClient.lastRequest.tokenServiceProvider)
    assertEquals("Stripe", TapAndPayClient.lastRequest.issuerName)
  }

  @Test
  fun defaultHasTargetWaitsForTheTaskBeforeReadingTheResult() {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    TapAndPayClient.deliverResult = false
    var result: WalletTarget? = null
    var error: String? = null
    defaultHasTarget(
      activity,
      "4242",
      "Visa",
      { value -> result = value },
      { message -> error = message },
    )
    assertNull(result)
    assertNull(error)
    assertEquals(0, TapAndPayClient.getResultCalls)

    TapAndPayClient.completePending()
    assertEquals(true, result?.eligible)
    assertEquals(1, TapAndPayClient.getResultCalls)
  }

  @Test
  fun defaultHasTargetRejectsWhenTheCompletedTaskThrows() {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    TapAndPayClient.throwOnGetResult = true
    var result: WalletTarget? = null
    var error: String? = null
    defaultHasTarget(
      activity,
      "4242",
      "Visa",
      { value -> result = value },
      { message -> error = message },
    )
    assertNull(result)
    assertEquals("Task is not complete", error)
  }

  @Test
  fun unsuccessfulEligibilityFallsBackToListTokensWithoutCallingGetResult() {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    TapAndPayClient.unsuccessful = true
    TapAndPayClient.tokens =
      listOf(
        TokenInfo(
          "iss_tok",
          "4242",
          "9999",
          "Stripe",
          TapAndPay.TOKEN_STATE_SUSPENDED,
          TapAndPay.CARD_NETWORK_VISA,
          TapAndPay.TOKEN_PROVIDER_VISA,
        ),
      )
    val inWallet = awaitTarget(activity, "4242", "Visa")
    assertFalse(inWallet.eligible)
    assertEquals(0, TapAndPayClient.getResultCalls)
    assertEquals(1, TapAndPayClient.listTokensCalls)
    assertEquals("iss_tok", inWallet.token?.getString("id"))
    assertEquals("TOKEN_STATE_SUSPENDED", inWallet.token?.getString("status"))

    TapAndPayClient.tokens = emptyList()
    val missing = awaitTarget(activity, "4242", "Visa")
    assertTrue(missing.eligible)
    assertNull(missing.token)
    assertEquals(0, TapAndPayClient.getResultCalls)
  }

  @Test
  fun listedTokensMapEveryStateAndSkipGarbageOrADifferentLast4() {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    val cases =
      listOf(
        TapAndPay.TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION to "TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION",
        TapAndPay.TOKEN_STATE_PENDING to "TOKEN_STATE_PENDING",
        TapAndPay.TOKEN_STATE_FELICA_PENDING_PROVISIONING to "TOKEN_STATE_FELICA_PENDING_PROVISIONING",
        TapAndPay.TOKEN_STATE_UNTOKENIZED to "TOKEN_STATE_UNTOKENIZED",
        0 to "UNKNOWN",
      )
    for ((state, name) in cases) {
      TapAndPayClient.tokens = listOf(walletToken(state, "4242"))
      assertEquals(name, awaitTarget(activity, "4242", "Visa").token?.getString("status"))
    }

    val mixed = java.util.ArrayList<Any?>()
    mixed.add("not-a-token")
    mixed.add(walletToken(TapAndPay.TOKEN_STATE_ACTIVE, "1111"))
    mixed.add(walletToken(TapAndPay.TOKEN_STATE_PENDING, "4242"))
    @Suppress("UNCHECKED_CAST")
    TapAndPayClient.tokens = mixed as List<TokenInfo>
    val matched = awaitTarget(activity, "4242", "Visa")
    assertEquals("TOKEN_STATE_PENDING", matched.token?.getString("status"))
    assertEquals("4242", matched.token?.getString("fpanLastFour"))
  }

  @Test
  fun tokenMappingKeepsTheWalletResultWhenTheIssuerIdCannotBeRead() {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    TokenInfo.failIssuerTokenId = true
    TapAndPayClient.tokens = listOf(walletToken(TapAndPay.TOKEN_STATE_ACTIVE, "4242"))
    val target = awaitTarget(activity, "4242", "Visa")
    assertTrue(target.eligible)
    assertNull(target.token?.getString("id"))
    assertFalse(target.token!!.hasKey("fpanLastFour"))
  }

  @Test
  fun missingEligibilityOrAFailedTokenListFallsBackWithoutADevice() {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()

    TapAndPayClient.eligibilityReturnsNull = true
    val missingTask = awaitTarget(activity, "4242", "Visa")
    assertTrue(missingTask.eligible)
    assertNull(missingTask.token)

    TapAndPayClient.eligibilityReturnsNull = false
    TapAndPayClient.eligibilityError = IllegalStateException("eligibility down")
    val thrownEligibility = awaitTarget(activity, "4242", "Visa")
    assertTrue(thrownEligibility.eligible)
    assertNull(thrownEligibility.token)

    TapAndPayClient.eligibilityError = null
    TapAndPayClient.listTokensSucceed = false
    val failedList = awaitTarget(activity, "4242", "Visa")
    assertTrue(failedList.eligible)
    assertNull(failedList.token)

    TapAndPayClient.listTokensSucceed = true
    HasEligibleTokenizationTargetRequest.Builder.buildReturnsNull = true
    val nullBuild = awaitTarget(activity, "4242", "Visa")
    assertTrue(nullBuild.eligible)
    assertNull(nullBuild.token)
  }

  @Test
  fun listenerAndTokenListFailuresRejectInsteadOfReportingACard() {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    TapAndPayClient.listenerError = IllegalStateException("listener down")
    var result: WalletTarget? = null
    var error: String? = null
    defaultHasTarget(
      activity,
      "4242",
      "Visa",
      { value -> result = value },
      { message -> error = message },
    )
    assertNull(result)
    assertEquals("listener down", error)

    TapAndPayClient.listenerError = null
    TapAndPayClient.unsuccessful = true
    TapAndPayClient.listTokensError = IllegalStateException("list failed")
    result = null
    error = null
    defaultHasTarget(
      activity,
      "4242",
      "Visa",
      { value -> result = value },
      { message -> error = message },
    )
    assertNull(result)
    assertEquals("Google TapAndPay dependency not found.", error)

    TapAndPayClient.listTokensError = null
    TapAndPayClient.throwOnListResult = true
    result = null
    error = null
    defaultHasTarget(
      activity,
      "4242",
      "Visa",
      { value -> result = value },
      { message -> error = message },
    )
    assertNull(result)
    assertEquals("Task is not complete", error)
  }

  @Test
  fun aThrowingWalletCallbackIsReportedAndTheListenerProxyAnswersObjectMethods() {
    val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    var error: String? = null
    defaultHasTarget(
      activity,
      "4242",
      "Visa",
      { throw IllegalStateException("finish failed") },
      { message -> error = message },
    )
    assertEquals("finish failed", error)

    TapAndPayClient.deliverResult = false
    var result: WalletTarget? = null
    defaultHasTarget(
      activity,
      "4242",
      "Visa",
      { value -> result = value },
      { message -> throw AssertionError(message) },
    )
    val listener = TapAndPayClient.pendingListener
    assertEquals(false, listener.equals(listener))
    assertEquals(0, listener.hashCode())
    assertEquals("OnCompleteListener", listener.toString())
    val handler = Proxy.getInvocationHandler(listener)
    val onComplete = OnCompleteListener::class.java.getMethod("onComplete", Any::class.java)
    assertNull(handler.invoke(listener, onComplete, null))
    @Suppress("UNCHECKED_CAST")
    assertNull(handler.invoke(listener, onComplete, arrayOf<Any?>(null) as Array<Any>))
    val notify = java.lang.Object::class.java.getMethod("notify")
    assertNull(handler.invoke(listener, notify, emptyArray()))
    assertNull(result)
    TapAndPayClient.completePending()
    assertEquals(true, result?.eligible)
  }

  @Test
  fun readsAnAlternateCompleteListenerAndATaskWithNoResultMethods() {
    val method = TapAndPayHandles.onCompleteMethod(RunnableTask())
    assertEquals("addOnCompleteListener", method.name)
    assertEquals(Runnable::class.java, method.parameterTypes[0])

    val task = Any()
    assertFalse(TapAndPayHandles.isSuccessful(task))
    assertFalse(TapAndPayHandles.readBoolean(task))
    assertTrue(TapAndPayHandles.readList(task).isEmpty())
    assertNull(TapAndPayHandles.readException(task))
  }

  private fun walletToken(
    state: Int,
    last4: String,
  ): TokenInfo =
    TokenInfo(
      "iss_tok",
      last4,
      "9999",
      "Stripe",
      state,
      TapAndPay.CARD_NETWORK_VISA,
      TapAndPay.TOKEN_PROVIDER_VISA,
    )

  private class RunnableTask {
    fun addOnCompleteListener(listener: Runnable) {
      listener.run()
    }
  }

  private fun awaitTarget(
    activity: Activity,
    last4: String,
    brand: String,
  ): WalletTarget {
    var result: WalletTarget? = null
    var error: String? = null
    defaultHasTarget(
      activity,
      last4,
      brand,
      { value -> result = value },
      { message -> error = message },
    )
    if (error != null) {
      throw AssertionError(error)
    }
    return result ?: throw AssertionError("hasTarget did not finish")
  }

  @Test
  fun provisionEventMapsPushAndTokenizeResults() {
    val event =
      provisionEvent(
        requestCode = 100,
        resultCode = -1,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = null,
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = null,
      )
    assertEquals(ProvisionEvent.Completed, event)

    val yellow =
      provisionEvent(
        requestCode = 100,
        resultCode = -1,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = "tok_yellow",
        tokenServiceProvider = 4,
        network = 4,
        displayName = "Card",
        errorMessage = null,
      )
    assertEquals(ProvisionEvent.Tokenize("tok_yellow", 4, 4, "Card"), yellow)

    val missingId =
      provisionEvent(
        requestCode = 100,
        resultCode = -1,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = "  ",
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = null,
      )
    assertEquals(
      ProvisionEvent.Failed("Token object passed to `<AddToWalletButton />` is missing the `id` field."),
      missingId,
    )

    val failed =
      provisionEvent(
        requestCode = 100,
        resultCode = 500,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = null,
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = "Issuer rejected the card.",
      )
    assertEquals(ProvisionEvent.Failed("Issuer rejected the card."), failed)

    val failedDefault =
      provisionEvent(
        requestCode = 100,
        resultCode = 500,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = null,
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = null,
      )
    assertEquals(ProvisionEvent.Failed("Push provisioning failed."), failedDefault)

    assertEquals(
      ProvisionEvent.Canceled,
      provisionEvent(
        requestCode = 100,
        resultCode = 0,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = null,
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = null,
      ),
    )
    assertEquals(
      ProvisionEvent.Completed,
      provisionEvent(
        requestCode = 90909,
        resultCode = -1,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = null,
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = null,
      ),
    )
    assertEquals(
      ProvisionEvent.Canceled,
      provisionEvent(
        requestCode = 90909,
        resultCode = 0,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = null,
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = null,
      ),
    )
    assertEquals(
      ProvisionEvent.Failed("Failed to verify identity."),
      provisionEvent(
        requestCode = 90909,
        resultCode = 2,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = null,
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = "Issuer rejected the card.",
        canceledCode = 0,
      ),
    )
    assertEquals(
      ProvisionEvent.Ignore,
      provisionEvent(
        requestCode = 7,
        resultCode = -1,
        pushRequestCode = 100,
        tokenizeRequestCode = 90909,
        pushErrorCode = 500,
        successCode = -1,
        tokenId = null,
        tokenServiceProvider = 0,
        network = 0,
        displayName = "Card",
        errorMessage = null,
      ),
    )
  }
}
