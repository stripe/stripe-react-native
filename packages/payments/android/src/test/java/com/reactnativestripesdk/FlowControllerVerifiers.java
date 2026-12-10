package com.reactnativestripesdk;

import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.stripe.android.paymentsheet.PaymentSheet;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatchers;

/**
 * Kotlin null-checks a null matcher before Mockito can record it. These verifies run in Java,
 * where that check does not exist.
 */
public final class FlowControllerVerifiers {
  private FlowControllerVerifiers() {}

  public static void verifyConfigure(
      PaymentSheet.FlowController controller,
      int count,
      ArgumentCaptor<PaymentSheet.IntentConfiguration> intents) {
    verify(controller, times(count))
        .configureWithIntentConfiguration(
            intents.capture(),
            ArgumentMatchers.any(PaymentSheet.Configuration.class),
            ArgumentMatchers.any(PaymentSheet.FlowController.ConfigCallback.class));
  }

  public static void verifyConfigure(
      PaymentSheet.FlowController controller, int count) {
    verify(controller, times(count))
        .configureWithIntentConfiguration(
            ArgumentMatchers.any(PaymentSheet.IntentConfiguration.class),
            ArgumentMatchers.any(PaymentSheet.Configuration.class),
            ArgumentMatchers.any(PaymentSheet.FlowController.ConfigCallback.class));
  }
}
