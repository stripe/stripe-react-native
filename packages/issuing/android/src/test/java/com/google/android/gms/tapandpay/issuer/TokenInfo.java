package com.google.android.gms.tapandpay.issuer;

public final class TokenInfo {
  public static boolean failIssuerTokenId = false;
  private final String issuerTokenId;
  private final String fpanLastFour;
  private final String dpanLastFour;
  private final String issuerName;
  private final int tokenState;
  private final int network;
  private final int tokenServiceProvider;

  public TokenInfo(
    String issuerTokenId,
    String fpanLastFour,
    String dpanLastFour,
    String issuerName,
    int tokenState,
    int network,
    int tokenServiceProvider
  ) {
    this.issuerTokenId = issuerTokenId;
    this.fpanLastFour = fpanLastFour;
    this.dpanLastFour = dpanLastFour;
    this.issuerName = issuerName;
    this.tokenState = tokenState;
    this.network = network;
    this.tokenServiceProvider = tokenServiceProvider;
  }

  public String getIssuerTokenId() {
    if (failIssuerTokenId) {
      throw new IllegalStateException("token id unavailable");
    }
    return issuerTokenId;
  }

  public String getFpanLastFour() {
    return fpanLastFour;
  }

  public String getDpanLastFour() {
    return dpanLastFour;
  }

  public String getIssuerName() {
    return issuerName;
  }

  public int getTokenState() {
    return tokenState;
  }

  public int getNetwork() {
    return network;
  }

  public int getTokenServiceProvider() {
    return tokenServiceProvider;
  }
}
