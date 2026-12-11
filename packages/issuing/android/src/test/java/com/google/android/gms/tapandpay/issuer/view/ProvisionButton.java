package com.google.android.gms.tapandpay.issuer.view;

import android.content.Context;
import android.widget.FrameLayout;

public class ProvisionButton extends FrameLayout {
  public int displayMode = -1;

  public ProvisionButton(Context context) {
    super(context);
  }

  public void setDisplayMode(int displayMode) {
    this.displayMode = displayMode;
  }
}
