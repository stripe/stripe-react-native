package com.reactnativestripe.payments

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

fun paymentsModule(
  name: String,
  reactContext: ReactApplicationContext,
  legacyRootAlsoInstalled: Boolean,
): NativeModule? =
  if (!legacyRootAlsoInstalled && name == StripePaymentsModule.NAME) {
    StripePaymentsModule(reactContext)
  } else {
    null
  }

fun paymentsModuleInfos(legacyRootAlsoInstalled: Boolean): Map<String, ReactModuleInfo> {
  if (legacyRootAlsoInstalled) {
    return emptyMap()
  }
  val reactModule = StripePaymentsModule::class.java.getAnnotation(ReactModule::class.java)
  val info =
    ReactModuleInfo(
      reactModule?.name ?: StripePaymentsModule.NAME,
      StripePaymentsModule::class.java.name,
      false,
      reactModule?.needsEagerInit ?: false,
      reactModule?.isCxxModule ?: false,
      true,
    )
  return mapOf(info.name to info)
}

class StripePaymentsPackage : BaseReactPackage() {
  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? = paymentsModule(name, reactContext, BuildConfig.LEGACY_ROOT_ALSO_INSTALLED)

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val infos = paymentsModuleInfos(BuildConfig.LEGACY_ROOT_ALSO_INSTALLED)
    return ReactModuleInfoProvider { infos }
  }
}
