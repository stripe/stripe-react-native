package com.reactnativestripesdk;

import androidx.compose.runtime.Composer;
import com.stripe.android.paymentelement.EmbeddedPaymentElement;
import com.stripe.android.paymentelement.EmbeddedPaymentElementKtxKt;
import org.mockito.MockedStatic;
import org.mockito.Mockito;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;

/** Calls the composable from Java so a static stub can match its real signature. */
final class EmbeddedPaymentElementKtxStub {
  private EmbeddedPaymentElementKtxStub() {}

  static void compose(EmbeddedPaymentElement element, Runnable body) {
    try (MockedStatic<EmbeddedPaymentElementKtxKt> mocked =
      Mockito.mockStatic(EmbeddedPaymentElementKtxKt.class)) {
      stubRemember(mocked, element);
      body.run();
    }
  }

  private static void stubRemember(
    MockedStatic<EmbeddedPaymentElementKtxKt> mocked,
    EmbeddedPaymentElement element
  ) {
    mocked
      .when(
        () ->
          EmbeddedPaymentElementKtxKt.rememberEmbeddedPaymentElement(
            any(EmbeddedPaymentElement.Builder.class),
            any(Composer.class),
            anyInt()
          )
      )
      .thenReturn(element);
  }
}
