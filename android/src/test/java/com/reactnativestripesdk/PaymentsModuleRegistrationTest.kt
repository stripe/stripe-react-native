package com.reactnativestripesdk

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.google.common.truth.Truth.assertThat
import com.reactnativestripe.payments.BuildConfig
import com.reactnativestripe.payments.StripePaymentsModule
import com.reactnativestripe.payments.StripePaymentsPackage
import com.reactnativestripe.payments.paymentsModule
import com.reactnativestripe.payments.paymentsModuleInfos
import org.junit.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.verify
import org.mockito.Mockito.verifyNoMoreInteractions

class PaymentsModuleRegistrationTest {
  private val context = mock(ReactApplicationContext::class.java)

  @Test
  fun aPaymentsOnlyInstallPublishesStripePayments() {
    assertThat(paymentsModule("StripePayments", context, false))
      .isInstanceOf(StripePaymentsModule::class.java)
    assertThat(paymentsModule("UnknownPaymentsModule", context, false)).isNull()

    val infos = paymentsModuleInfos(false)
    assertThat(infos.keys).containsExactly("StripePayments")
    val info = infos.getValue("StripePayments")
    assertThat(info.name).isEqualTo("StripePayments")
    assertThat(info.className).isEqualTo(StripePaymentsModule::class.java.name)
    assertThat(info.isTurboModule).isTrue()
    assertThat(info.canOverrideExistingModule).isFalse()
  }

  @Test
  fun theStubCannotReplaceTheRealStripePaymentsModule() {
    val stub = paymentsModuleInfos(false).getValue("StripePayments")
    val real =
      StripeSdkPackage()
        .getReactModuleInfoProvider()
        .getReactModuleInfos()
        .getValue(StripeSdkModule.NAME)

    assertThat(stub.name).isEqualTo("StripePayments")
    assertThat(real.name).isEqualTo(stub.name)
    assertThat(stub.canOverrideExistingModule).isFalse()
    assertThat(real.canOverrideExistingModule).isTrue()
  }

  @Test
  fun theLegacyRootDoesNotRegisterASecondStripePaymentsModule() {
    assertThat(paymentsModule("StripePayments", context, true)).isNull()
    assertThat(paymentsModuleInfos(true)).isEmpty()
  }

  @Test
  fun theExampleBuildDoesNotPublishStripePayments() {
    assertThat(BuildConfig.LEGACY_ROOT_ALSO_INSTALLED).isTrue()
    val paymentsPackage = StripePaymentsPackage()
    assertThat(paymentsPackage.getModule("StripePayments", context)).isNull()
    assertThat(paymentsPackage.getReactModuleInfoProvider().getReactModuleInfos()).isEmpty()
  }

  @Test
  fun isAvailableResolvesTrue() {
    val promise = mock(Promise::class.java)
    StripePaymentsModule(context).isAvailable(promise)
    verify(promise).resolve(true)
    verifyNoMoreInteractions(promise)
  }
}
