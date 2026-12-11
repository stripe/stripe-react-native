package com.google.android.gms.tapandpay;

import android.app.Activity;

public final class TapAndPay {
  public static final int CARD_NETWORK_MASTERCARD = 3;
  public static final int CARD_NETWORK_VISA = 4;
  public static final int TOKEN_PROVIDER_MASTERCARD = 3;
  public static final int TOKEN_PROVIDER_VISA = 4;
  public static final int TOKEN_STATE_UNTOKENIZED = 1;
  public static final int TOKEN_STATE_PENDING = 2;
  public static final int TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION = 3;
  public static final int TOKEN_STATE_SUSPENDED = 4;
  public static final int TOKEN_STATE_ACTIVE = 5;
  public static final int TOKEN_STATE_FELICA_PENDING_PROVISIONING = 6;

  private TapAndPay() {}

  public static TapAndPayClient getClient(Activity activity) {
    return new TapAndPayClient();
  }
}
