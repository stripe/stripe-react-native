package com.google.android.gms.tapandpay;

import android.app.Activity;
import com.google.android.gms.tapandpay.issuer.HasEligibleTokenizationTargetRequest;
import com.google.android.gms.tapandpay.issuer.TokenInfo;
import com.google.android.gms.tasks.OnCompleteListener;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

public class TapAndPayClient {
  public static HasEligibleTokenizationTargetRequest lastRequest;
  public static boolean eligible = true;
  public static boolean deliverResult = true;
  public static boolean unsuccessful = false;
  public static boolean throwOnGetResult = false;
  public static int getResultCalls = 0;
  public static int listTokensCalls = 0;
  public static boolean listTokensSucceed = true;
  public static List<TokenInfo> tokens = new ArrayList<>();
  public static OnCompleteListener pendingListener;
  public static EligibleResult pendingTask;
  public static RuntimeException tokenizeError;
  public static boolean eligibilityReturnsNull = false;
  public static RuntimeException eligibilityError;
  public static RuntimeException listenerError;
  public static RuntimeException listTokensError;
  public static boolean throwOnListResult = false;
  public static List<Object> lastTokenizeArguments;
  public static String tokenizedId;
  public static int tokenizedProvider;
  public static String tokenizedName;
  public static int tokenizedNetwork;
  public static int tokenizedRequest;

  public static void reset() {
    lastRequest = null;
    eligible = true;
    deliverResult = true;
    unsuccessful = false;
    throwOnGetResult = false;
    getResultCalls = 0;
    listTokensCalls = 0;
    listTokensSucceed = true;
    tokens = new ArrayList<>();
    pendingListener = null;
    pendingTask = null;
    tokenizeError = null;
    eligibilityReturnsNull = false;
    eligibilityError = null;
    listenerError = null;
    listTokensError = null;
    throwOnListResult = false;
    HasEligibleTokenizationTargetRequest.Builder.buildReturnsNull = false;
    TokenInfo.failIssuerTokenId = false;
    lastTokenizeArguments = null;
    tokenizedId = null;
    tokenizedProvider = 0;
    tokenizedName = null;
    tokenizedNetwork = 0;
    tokenizedRequest = 0;
  }

  public static void completePending() {
    OnCompleteListener listener = pendingListener;
    EligibleResult task = pendingTask;
    pendingListener = null;
    pendingTask = null;
    listener.onComplete(task);
  }

  public EligibleResult hasEligibleTokenizationTarget(HasEligibleTokenizationTargetRequest request) {
    if (eligibilityReturnsNull) {
      return null;
    }
    if (eligibilityError != null) {
      throw eligibilityError;
    }
    lastRequest = request;
    return new EligibleResult(eligible);
  }

  public ListResult listTokens() {
    if (listTokensError != null) {
      throw listTokensError;
    }
    listTokensCalls += 1;
    return new ListResult(tokens, listTokensSucceed);
  }

  public void tokenize(
    Activity activity,
    String tokenId,
    int tokenServiceProvider,
    String displayName,
    int network,
    int requestCode
  ) {
    if (tokenizeError != null) {
      throw tokenizeError;
    }
    tokenizedId = tokenId;
    tokenizedProvider = tokenServiceProvider;
    tokenizedName = displayName;
    tokenizedNetwork = network;
    tokenizedRequest = requestCode;
    lastTokenizeArguments =
      Arrays.asList(activity, tokenId, tokenServiceProvider, displayName, network, requestCode);
  }

  public static class EligibleResult {
    private final boolean value;

    public EligibleResult(boolean value) {
      this.value = value;
    }

    public void addOnCompleteListener(OnCompleteListener listener) {
      if (listenerError != null) {
        throw listenerError;
      }
      if (deliverResult) {
        listener.onComplete(this);
        return;
      }
      pendingListener = listener;
      pendingTask = this;
    }

    public boolean isSuccessful() {
      return !unsuccessful;
    }

    public IllegalStateException getException() {
      if (unsuccessful) {
        return new IllegalStateException("eligibility failed");
      }
      return null;
    }

    public boolean getResult() {
      getResultCalls += 1;
      if (throwOnGetResult || unsuccessful) {
        throw new IllegalStateException("Task is not complete");
      }
      return value;
    }
  }

  public static class ListResult {
    private final List<TokenInfo> value;
    private final boolean successful;

    public ListResult(List<TokenInfo> value, boolean successful) {
      this.value = value;
      this.successful = successful;
    }

    public void addOnCompleteListener(OnCompleteListener listener) {
      listener.onComplete(this);
    }

    public boolean isSuccessful() {
      return successful;
    }

    public List<TokenInfo> getResult() {
      if (!successful || throwOnListResult) {
        throw new IllegalStateException("Task is not complete");
      }
      return value;
    }
  }
}
