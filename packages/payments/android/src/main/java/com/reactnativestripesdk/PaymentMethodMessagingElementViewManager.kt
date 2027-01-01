package com.reactnativestripesdk

import com.facebook.react.bridge.Dynamic
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.viewmanagers.PaymentMethodMessagingElementViewManagerDelegate
import com.facebook.react.viewmanagers.PaymentMethodMessagingElementViewManagerInterface
import com.reactnativestripesdk.utils.asMapOrNull
import com.stripe.android.paymentmethodmessaging.element.PaymentMethodMessagingElementPreview

@OptIn(PaymentMethodMessagingElementPreview::class)
@ReactModule(name = PaymentMethodMessagingElementViewManager.NAME)
class PaymentMethodMessagingElementViewManager :
  ViewGroupManager<PaymentMethodMessagingElementView>(),
  PaymentMethodMessagingElementViewManagerInterface<PaymentMethodMessagingElementView> {
  companion object {
    const val NAME = "PaymentMethodMessagingElementView"
  }

  private val delegate = PaymentMethodMessagingElementViewManagerDelegate(this)

  override fun getName() = NAME

  override fun getDelegate() = delegate

  override fun createViewInstance(ctx: ThemedReactContext): PaymentMethodMessagingElementView =
    PaymentMethodMessagingElementView(ctx)

  override fun getExportedCustomDirectEventTypeConstants() =
    mutableMapOf(
      "topConfigureResult" to mutableMapOf("registrationName" to "onConfigureResult"),
      "topHeightChanged" to mutableMapOf("registrationName" to "onHeightChanged"),
    )

  override fun onDropViewInstance(view: PaymentMethodMessagingElementView) {
    super.onDropViewInstance(view)

    view.handleOnDropViewInstance()
  }

  override fun needsCustomLayoutForChildren(): Boolean = true

  @ReactProp(name = "appearance")
  override fun setAppearance(
    view: PaymentMethodMessagingElementView?,
    value: Dynamic?,
  ) {
    val readableMap = value?.asMapOrNull() ?: return
    val target = view ?: return

    runCatching { parseAppearance(readableMap, target.context) }
      .onSuccess { target.appearance(it) }
      .onFailure { error -> target.reportConfigureFailed(error) }
  }

  @ReactProp(name = "configuration")
  override fun setConfiguration(
    view: PaymentMethodMessagingElementView,
    cfg: Dynamic,
  ) {
    val readableMap = cfg.asMapOrNull() ?: return

    val client = readableMap.getMap("client")
    if (client != null) {
      val module =
        (view.context as ThemedReactContext).getNativeModule(StripePaymentsModule::class.java)
      val mismatch = module?.errorIfCallClientCannotRun(client, "createPaymentMethodMessaging")
      if (mismatch != null) {
        view.reportCallClientError(mismatch)
        return
      }
    }

    runCatching { parseElementConfiguration(readableMap) }
      .onSuccess { elementConfig ->
        view.latestElementConfig = elementConfig
        view.configure(elementConfig)
        view.post {
          view.requestLayout()
          view.invalidate()
        }
      }.onFailure { error -> view.reportConfigureFailed(error) }
  }
}
