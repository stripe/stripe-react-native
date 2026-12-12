import type { StyleProp, ViewStyle } from 'react-native';

export type LoaderStart = {
  elementTagName: string;
};

export type EmbeddedErrorType =
  | 'api_connection_error'
  | 'authentication_error'
  | 'account_session_create_error'
  | 'invalid_request_error'
  | 'rate_limit_error'
  | 'api_error'
  | 'render_error';

export type EmbeddedError = {
  type: EmbeddedErrorType;
  message?: string;
};

export type LoadError = {
  elementTagName: string;
  error: EmbeddedError;
};

export type StepChange = {
  step: string;
};

export type Status =
  | 'blocked'
  | 'canceled'
  | 'disputed'
  | 'early_fraud_warning'
  | 'failed'
  | 'incomplete'
  | 'partially_refunded'
  | 'pending'
  | 'refund_pending'
  | 'refunded'
  | 'successful'
  | 'uncaptured';

export type PaymentMethod =
  | 'ach_credit_transfer'
  | 'ach_debit'
  | 'acss_debit'
  | 'affirm'
  | 'afterpay_clearpay'
  | 'alipay'
  | 'alma'
  | 'amazon_pay'
  | 'amex_express_checkout'
  | 'android_pay'
  | 'apple_pay'
  | 'au_becs_debit'
  | 'nz_bank_account'
  | 'bancontact'
  | 'bacs_debit'
  | 'bitcoin_source'
  | 'bitcoin'
  | 'blik'
  | 'boleto'
  | 'boleto_pilot'
  | 'card_present'
  | 'card'
  | 'cashapp'
  | 'crypto'
  | 'customer_balance'
  | 'demo_pay'
  | 'dummy_passthrough_card'
  | 'gbp_credit_transfer'
  | 'google_pay'
  | 'eps'
  | 'fpx'
  | 'giropay'
  | 'grabpay'
  | 'ideal'
  | 'id_bank_transfer'
  | 'id_credit_transfer'
  | 'jp_credit_transfer'
  | 'interac_present'
  | 'kakao_pay'
  | 'klarna'
  | 'konbini'
  | 'kr_card'
  | 'kr_market'
  | 'link'
  | 'masterpass'
  | 'mb_way'
  | 'meta_pay'
  | 'multibanco'
  | 'mobilepay'
  | 'naver_pay'
  | 'netbanking'
  | 'ng_bank'
  | 'ng_bank_transfer'
  | 'ng_card'
  | 'ng_market'
  | 'ng_ussd'
  | 'vipps'
  | 'oxxo'
  | 'p24'
  | 'payto'
  | 'pay_by_bank'
  | 'paper_check'
  | 'payco'
  | 'paynow'
  | 'paypal'
  | 'pix'
  | 'promptpay'
  | 'revolut_pay'
  | 'samsung_pay'
  | 'sepa_credit_transfer'
  | 'sepa_debit'
  | 'sofort'
  | 'south_korea_market'
  | 'swish'
  | 'three_d_secure'
  | 'three_d_secure_2'
  | 'three_d_secure_2_eap'
  | 'twint'
  | 'upi'
  | 'us_bank_account'
  | 'visa_checkout'
  | 'wechat'
  | 'wechat_pay'
  | 'zip';

export type PaymentsListDefaultFilters = {
  amount?:
    | { equals: number }
    | { greaterThan: number }
    | { lessThan: number }
    | { between: { lowerBound: number; upperBound: number } };
  date?:
    | { before: Date }
    | { after: Date }
    | { between: { start: Date; end: Date } };
  status?: Array<Status>;
  paymentMethod?: PaymentMethod;
};

export type CollectionOptions = {
  fields: 'currently_due' | 'eventually_due';
  futureRequirements?: 'omit' | 'include';
  requirements?: { only: string[] } | { exclude: string[] };
};

export type OverlayOption = 'dialog' | 'drawer';

export type AppearanceVariables = {
  fontFamily?: string;
  fontSizeBase?: string;
  spacingUnit?: string;
  borderRadius?: string;
  colorPrimary?: string;
  colorBackground?: string;
  colorText?: string;
  colorDanger?: string;
  colorSecondaryText?: string;
  buttonPrimaryColorBackground?: string;
  buttonPrimaryColorBorder?: string;
  buttonPrimaryColorText?: string;
  buttonSecondaryColorBackground?: string;
  buttonSecondaryColorBorder?: string;
  buttonSecondaryColorText?: string;
  buttonDangerColorBackground?: string;
  buttonDangerColorBorder?: string;
  buttonDangerColorText?: string;
  buttonPaddingX?: string;
  buttonPaddingY?: string;
  buttonLabelFontSize?: string;
  buttonLabelFontWeight?: string;
  buttonLabelTextTransform?: string;
  actionPrimaryColorText?: string;
  actionPrimaryTextDecorationLine?: string;
  actionPrimaryTextDecorationColor?: string;
  actionPrimaryTextDecorationStyle?: string;
  actionPrimaryTextDecorationThickness?: string;
  actionPrimaryTextTransform?: string;
  actionSecondaryColorText?: string;
  actionSecondaryTextDecorationLine?: string;
  actionSecondaryTextDecorationColor?: string;
  actionSecondaryTextDecorationStyle?: string;
  actionSecondaryTextDecorationThickness?: string;
  actionSecondaryTextTransform?: string;
  badgeNeutralColorBackground?: string;
  badgeNeutralColorText?: string;
  badgeNeutralColorBorder?: string;
  badgeSuccessColorBackground?: string;
  badgeSuccessColorText?: string;
  badgeSuccessColorBorder?: string;
  badgeWarningColorBackground?: string;
  badgeWarningColorText?: string;
  badgeWarningColorBorder?: string;
  badgeDangerColorBackground?: string;
  badgeDangerColorText?: string;
  badgeDangerColorBorder?: string;
  badgePaddingX?: string;
  badgePaddingY?: string;
  badgeLabelFontSize?: string;
  badgeLabelFontWeight?: string;
  badgeLabelTextTransform?: string;
  offsetBackgroundColor?: string;
  formBackgroundColor?: string;
  colorBorder?: string;
  formHighlightColorBorder?: string;
  formAccentColor?: string;
  formPlaceholderTextColor?: string;
  inputFieldPaddingX?: string;
  inputFieldPaddingY?: string;
  tableRowPaddingY?: string;
  buttonBorderRadius?: string;
  formBorderRadius?: string;
  badgeBorderRadius?: string;
  overlayBorderRadius?: string;
  overlayZIndex?: number;
  overlayBackdropColor?: string;
  bodyMdFontSize?: string;
  bodyMdFontWeight?: string;
  bodySmFontSize?: string;
  bodySmFontWeight?: string;
  headingXlFontSize?: string;
  headingXlFontWeight?: string;
  headingXlTextTransform?: string;
  headingLgFontSize?: string;
  headingLgFontWeight?: string;
  headingLgTextTransform?: string;
  headingMdFontSize?: string;
  headingMdFontWeight?: string;
  headingMdTextTransform?: string;
  headingSmFontSize?: string;
  headingSmFontWeight?: string;
  headingSmTextTransform?: string;
  headingXsFontSize?: string;
  headingXsFontWeight?: string;
  headingXsTextTransform?: string;
  labelMdFontSize?: string;
  labelMdFontWeight?: string;
  labelMdTextTransform?: string;
  labelSmFontSize?: string;
  labelSmFontWeight?: string;
  labelSmTextTransform?: string;
};

export type AppearanceOptions = {
  overlays?: OverlayOption;
  variables?: AppearanceVariables;
};

export type CssFontSource = {
  cssSrc: string;
};

export type CustomFontSource = {
  family: string;
  src: string;
  display?: string;
  style?: 'normal' | 'italic' | 'oblique';
  unicodeRange?: string;
  weight?: string;
};

export type ConnectFontSource = CssFontSource | CustomFontSource;

export type AuthChallengeRequiredEvent = {
  action: string;
  requestId: string;
};

export type AuthChallengeResponse = {
  requestId: string | null;
  completion: {
    secret: string;
    metadata?: Record<string, string>;
  } | null;
};

export type CommonComponentProps = {
  onLoaderStart?: (event: LoaderStart) => void;
  onLoadError?: (event: LoadError) => void;
  onPageDidLoad?: () => void;
  style?: StyleProp<ViewStyle>;
};
