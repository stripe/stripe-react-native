package com.google.android.gms.tapandpay.issuer;

public final class HasEligibleTokenizationTargetRequest {
  public final String identifier;
  public final int network;
  public final int tokenServiceProvider;
  public final String issuerName;

  private HasEligibleTokenizationTargetRequest(
    String identifier,
    int network,
    int tokenServiceProvider,
    String issuerName
  ) {
    this.identifier = identifier;
    this.network = network;
    this.tokenServiceProvider = tokenServiceProvider;
    this.issuerName = issuerName;
  }

  public static final class Builder {
    public static boolean buildReturnsNull = false;
    private String identifier;
    private int network;
    private int tokenServiceProvider;
    private String issuerName;

    public Builder setIdentifier(String identifier) {
      this.identifier = identifier;
      return this;
    }

    public Builder setNetwork(Integer network) {
      this.network = network == null ? 0 : network;
      return this;
    }

    public Builder setTokenServiceProvider(Integer tokenServiceProvider) {
      this.tokenServiceProvider = tokenServiceProvider == null ? 0 : tokenServiceProvider;
      return this;
    }

    public Builder setIssuerName(String issuerName) {
      this.issuerName = issuerName;
      return this;
    }

    public HasEligibleTokenizationTargetRequest build() {
      if (buildReturnsNull) {
        return null;
      }
      return new HasEligibleTokenizationTargetRequest(
        identifier,
        network,
        tokenServiceProvider,
        issuerName
      );
    }
  }
}
