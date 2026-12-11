package com.reactnativestripesdk

import android.annotation.SuppressLint
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Dynamic
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.viewmanagers.EmbeddedPaymentElementViewManagerDelegate
import com.facebook.react.viewmanagers.EmbeddedPaymentElementViewManagerInterface
import com.reactnativestripe.core.ProcessClientGuard
import com.reactnativestripe.core.StripeClientHolder
import com.reactnativestripesdk.addresssheet.AddressSheetView
import com.reactnativestripesdk.utils.asMapOrNull
import com.reactnativestripesdk.utils.getBooleanOr
import com.reactnativestripesdk.utils.getIntegerList
import com.reactnativestripesdk.utils.getStringList
import com.reactnativestripesdk.utils.mapToPreferredNetworks
import com.reactnativestripesdk.utils.parseCustomPaymentMethods
import com.stripe.android.ExperimentalAllowsRemovalOfLastSavedPaymentMethodApi
import com.stripe.android.core.ApiConfigurationPreview
import com.stripe.android.paymentelement.EmbeddedPaymentElement
import com.stripe.android.paymentsheet.CardFundingFilteringPrivatePreview
import com.stripe.android.paymentsheet.PaymentSheet
import org.json.JSONArray
import org.json.JSONObject

@ReactModule(name = EmbeddedPaymentElementViewManager.NAME)
@Suppress("TooManyFunctions")
class EmbeddedPaymentElementViewManager :
  ViewGroupManager<EmbeddedPaymentElementView>(),
  EmbeddedPaymentElementViewManagerInterface<EmbeddedPaymentElementView> {
  companion object {
    const val NAME = "EmbeddedPaymentElementView"
  }

  private val delegate = EmbeddedPaymentElementViewManagerDelegate(this)

  override fun getName() = NAME

  override fun getDelegate() = delegate

  override fun createViewInstance(ctx: ThemedReactContext): EmbeddedPaymentElementView = EmbeddedPaymentElementView(ctx)

  override fun onDropViewInstance(view: EmbeddedPaymentElementView) {
    view.abandonConfirmWaiters()
    super.onDropViewInstance(view)

    view.handleOnDropViewInstance()
  }

  override fun needsCustomLayoutForChildren(): Boolean = true

  @ReactProp(name = "client")
  override fun setClient(
    view: EmbeddedPaymentElementView,
    client: Dynamic,
  ) {
    view.callClient = ProcessClientGuard.passedClientOrNull(client.asMapOrNull())
    view.clientPropApplied = true
    view.latestConfigurationMap?.let { applyElementConfiguration(view, it) }
  }

  @ReactProp(name = "configuration")
  override fun setConfiguration(
    view: EmbeddedPaymentElementView,
    cfg: Dynamic,
  ) {
    val readableMap = cfg.asMapOrNull()
    if (readableMap == null) return

    view.latestConfigurationMap = readableMap
    if (readableMap.hasKey("confirmSurfaceId")) {
      view.adoptConfirmSurface(readableMap.getString("confirmSurfaceId"))
    }
    applyElementConfiguration(view, readableMap)
  }

  private fun applyElementConfiguration(
    view: EmbeddedPaymentElementView,
    readableMap: ReadableMap,
  ) {
    if (view.reportUninstalledCallClient()) return

    view.rowSelectionBehaviorType.value = mapToRowSelectionBehaviorType(readableMap)

    runCatching { parseElementConfiguration(readableMap, view) }
      .onSuccess { elementConfig ->
        view.latestElementConfig = elementConfig
        if (configureIfReady(view, elementConfig)) {
          view.post {
            view.requestLayout()
            view.invalidate()
          }
        }
      }.onFailure { error ->
        view.reportConfigurationLoadingFailed(error)
        view.latestElementConfig = null
      }
  }

  @ReactProp(name = "intentConfiguration")
  override fun setIntentConfiguration(
    view: EmbeddedPaymentElementView,
    cfg: Dynamic,
  ) {
    val readableMap = cfg.asMapOrNull() ?: return

    if (readableMap.hasKey("confirmSurfaceId")) {
      view.adoptConfirmSurface(readableMap.getString("confirmSurfaceId"))
    }
    view.setUseConfirmationTokenCallback(readableMap.hasKey("confirmationTokenConfirmHandler"))

    runCatching { parseIntentConfiguration(readableMap) }
      .onSuccess { intentConfig ->
        view.latestIntentConfig = intentConfig
        view.latestElementConfig?.let { configureIfReady(view, it) }
      }.onFailure { error ->
        view.reportConfigurationLoadingFailed(error)
        view.latestIntentConfig = null
      }
  }

  /**
   * Configures the embedded element once the client prop, the element config, and an
   * intent configuration have arrived. Returns
   * `true` when a configure was dispatched.
   */
  private fun configureIfReady(
    view: EmbeddedPaymentElementView,
    elementConfig: EmbeddedPaymentElement.Configuration,
  ): Boolean {
    if (!view.clientPropApplied) return false
    val intentConfiguration = view.latestIntentConfig ?: return false
    return view.configure(elementConfig, intentConfiguration)
  }

  @SuppressLint("RestrictedApi")
  @OptIn(
    ExperimentalAllowsRemovalOfLastSavedPaymentMethodApi::class,
    CardFundingFilteringPrivatePreview::class,
    ApiConfigurationPreview::class,
  )
  fun parseElementConfiguration(
    map: ReadableMap,
    view: EmbeddedPaymentElementView,
  ): EmbeddedPaymentElement.Configuration {
    val context = view.context
    val merchantDisplayName = map.getString("merchantDisplayName").orEmpty()
    val allowsDelayedPaymentMethods = map.getBooleanOr("allowsDelayedPaymentMethods", false)
    val defaultBillingDetails = buildBillingDetails(map.getMap("defaultBillingDetails"))

    val customerConfiguration = buildCustomerConfiguration(map)

    val googlePayConfig = buildGooglePayConfig(map.getMap("googlePay"))
    val linkConfig = buildLinkConfig(map.getMap("link"))
    val shippingDetails =
      map.getMap("defaultShippingDetails")?.let {
        AddressSheetView.buildAddressDetails(it)
      }
    val appearance = buildPaymentSheetAppearance(map.getMap("appearance"), context)
    val billingDetailsConfig =
      buildBillingDetailsCollectionConfiguration(
        map.getMap("billingDetailsCollectionConfiguration"),
      )
    val allowsRemovalOfLastSavedPaymentMethod = map.getBooleanOr("allowsRemovalOfLastSavedPaymentMethod", true)
    val opensCardScannerAutomatically = map.getBooleanOr("opensCardScannerAutomatically", false)
    val primaryButtonLabel = map.getString("primaryButtonLabel")
    val paymentMethodOrder = map.getStringList("paymentMethodOrder")

    val formSheetAction = mapToFormSheetAction(map)

    val configurationBuilder =
      EmbeddedPaymentElement.Configuration
        .Builder(merchantDisplayName)
        .formSheetAction(formSheetAction)
        .allowsDelayedPaymentMethods(allowsDelayedPaymentMethods)
        .defaultBillingDetails(defaultBillingDetails)
        .customer(customerConfiguration)
        .googlePay(googlePayConfig)
        .link(linkConfig)
        .appearance(appearance)
        .shippingDetails(shippingDetails)
        .billingDetailsCollectionConfiguration(billingDetailsConfig)
        .allowsRemovalOfLastSavedPaymentMethod(allowsRemovalOfLastSavedPaymentMethod)
        .opensCardScannerAutomatically(opensCardScannerAutomatically)
        .cardBrandAcceptance(mapToCardBrandAcceptance(map))
        .apply {
          mapToAllowedCardFundingTypes(map)?.let { allowedCardFundingTypes(it) }
        }.embeddedViewDisplaysMandateText(
          map.getBooleanOr("embeddedViewDisplaysMandateText", true),
        ).customPaymentMethods(
          parseCustomPaymentMethods(
            map.getMap("customPaymentMethodConfiguration"),
          ),
        )

    map.getIntegerList("preferredNetworks")?.let {
      configurationBuilder.preferredNetworks(mapToPreferredNetworks(it))
    }

    primaryButtonLabel?.let { configurationBuilder.primaryButtonLabel(it) }
    paymentMethodOrder?.let { configurationBuilder.paymentMethodOrder(it) }
    // Apply the call client's apiConfiguration only after a process client is
    // installed. The call client does not install one.
    view.callClient?.let { callClient ->
      if (!StripeClientHolder.installed().publishableKey.isNullOrEmpty()) {
        configurationBuilder.apiConfiguration(buildApiConfiguration(callClient))
      }
    }

    return configurationBuilder.build()
  }

  fun parseIntentConfiguration(map: ReadableMap): PaymentSheet.IntentConfiguration {
    val intentConfig = buildIntentConfiguration(map)
    return intentConfig ?: throw IllegalArgumentException("IntentConfiguration is null")
  }

  override fun confirm(view: EmbeddedPaymentElementView) {
    view.confirm()
  }

  override fun clearPaymentOption(view: EmbeddedPaymentElementView) {
    view.clearPaymentOption()
  }

  override fun update(
    view: EmbeddedPaymentElementView,
    intentConfigurationJson: String?,
  ) {
    intentConfigurationJson?.let { json ->
      var updateRequestId: String? = null
      runCatching {
        val jsonObject = JSONObject(json)
        updateRequestId =
          if (jsonObject.has("updateRequestId") && !jsonObject.isNull("updateRequestId")) {
            jsonObject.getString("updateRequestId").takeIf { it.isNotEmpty() }
          } else {
            null
          }
        jsonObject.remove("updateRequestId")
        val cfg = jsonToWritableMap(jsonObject)
        parseIntentConfiguration(cfg)
      }.onSuccess { intentConfig ->
        view.update(intentConfig, updateRequestId)
      }.onFailure { error ->
        view.latestIntentConfig = null
        view.reportUpdateLoadingFailed(error, updateRequestId)
      }
    }
  }

  fun jsonToWritableMap(json: JSONObject): WritableMap {
    val map = Arguments.createMap()
    val keys = json.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      when (val value = json.get(key)) {
        is Boolean -> map.putBoolean(key, value)
        is Int -> map.putInt(key, value)
        is Double -> map.putDouble(key, value)
        is Long -> map.putDouble(key, value.toDouble())
        is String -> map.putString(key, value)
        is JSONObject -> map.putMap(key, jsonToWritableMap(value))
        is JSONArray -> map.putArray(key, jsonToWritableArray(value))
        JSONObject.NULL -> map.putNull(key)
        else -> map.putString(key, value.toString())
      }
    }
    return map
  }

  private fun jsonToWritableArray(json: JSONArray): WritableArray {
    val array = Arguments.createArray()
    for (i in 0 until json.length()) {
      when (val value = json.get(i)) {
        is Boolean -> array.pushBoolean(value)
        is Int -> array.pushInt(value)
        is Double -> array.pushDouble(value)
        is Long -> array.pushDouble(value.toDouble())
        is String -> array.pushString(value)
        is JSONObject -> array.pushMap(jsonToWritableMap(value))
        is JSONArray -> array.pushArray(jsonToWritableArray(value))
        JSONObject.NULL -> array.pushNull()
        else -> array.pushString(value.toString())
      }
    }
    return array
  }
}

fun mapToRowSelectionBehaviorType(map: ReadableMap?): RowSelectionBehaviorType {
  val rowSelectionBehavior =
    map
      ?.getMap("rowSelectionBehavior")
      ?.getString("type")
      ?.let { type ->
        when (type) {
          "immediateAction" -> RowSelectionBehaviorType.ImmediateAction
          else -> RowSelectionBehaviorType.Default
        }
      }
      ?: RowSelectionBehaviorType.Default
  return rowSelectionBehavior
}

fun mapToFormSheetAction(map: ReadableMap?): EmbeddedPaymentElement.FormSheetAction {
  val formSheetAction =
    map
      ?.getMap("formSheetAction")
      ?.getString("type")
      ?.let { type ->
        when (type) {
          "confirm" -> EmbeddedPaymentElement.FormSheetAction.Confirm
          else -> EmbeddedPaymentElement.FormSheetAction.Continue
        }
      }
      ?: EmbeddedPaymentElement.FormSheetAction.Continue
  return formSheetAction
}
