import {
  REGISTERED_COMPANY_NAME,
  REGISTERED_RC_NUMBER,
  REGISTERED_ADDRESS,
  PAYWAKA_SUPPORT_EMAIL,
  PAYWAKA_WEBSITE_DOMAIN,
  formatCompanyLegalLine,
} from "./companyInfo";

export {
  REGISTERED_COMPANY_NAME,
  REGISTERED_RC_NUMBER,
  REGISTERED_ADDRESS,
  PAYWAKA_SUPPORT_EMAIL,
  PAYWAKA_WEBSITE_DOMAIN,
};

export const LEGAL_POLICY_VERSION = "2026-11-v2";
export const LEGAL_EFFECTIVE_DATE = "November 2026";

export const TERMS_OF_SERVICE_SECTIONS = [
  {
    title: "1. About PayWaka & Eligibility",
    body: `PayWaka (${PAYWAKA_WEBSITE_DOMAIN}) is operated by ${formatCompanyLegalLine()}. PayWaka provides a Nigerian digital wallet, peer-to-peer (P2P) wallet transfers, utility bill payments (airtime, mobile data, electricity, cable TV), campus meal vouchers, loyalty points, and bank withdrawals. By creating an account, you confirm that you are at least 18 years old and capable of entering a binding agreement under Nigerian law. Accounts registered with false identity or age information will be refused or closed.`,
  },
  {
    title: "2. Regulatory Model, KYC Tiers & Account Limits",
    body: "PayWaka does not hold a CBN deposit-taking licence directly; customer wallet funds sit in dedicated Payout SubAccounts (PSAs) managed by Flutterwave Technology Solutions Ltd with virtual accounts issued by licensed Nigerian partner banks. In accordance with Central Bank of Nigeria (CBN) AML/CFT rules, unverified accounts (Tier 0) cannot receive virtual accounts or move funds. Before wallet activation, users must verify their email and pass Tier 1 BVN verification (₦50,000 single limit, ₦300,000 daily limit, ₦300,000 max balance). Tier 2 (BVN, NIN, government ID, and verified address: ₦200,000 single / ₦500,000 daily / ₦500,000 max balance) and Tier 3 (Tier 2 plus utility bill and identity/liveness verification: ₦5,000,000+ daily limit) are available subject to verification.",
  },
  {
    title: "3. Account Security, PIN & Two-Factor Authentication",
    body: "You are responsible for safeguarding your login credentials, 4-digit Transaction PIN, and Two-Factor Authentication (2FA) recovery keys. Transactions authorized with your valid credentials or Transaction PIN are deemed authorized by you. Notify PayWaka immediately if you suspect unauthorized access.",
  },
  {
    title: "4. Fees, Wallet Funding, P2P Transfers & Utility Payments",
    body: "PayWaka charges ₦0 to fund your PayWaka virtual account and ₦0 for internal PayWaka P2P wallet-to-wallet transfers. Outbound bank withdrawals carry a transparent processor fee disclosed before confirmation: ₦10 for transfers up to ₦5,000; ₦25 for ₦5,001 to ₦50,000; and ₦50 above ₦50,000. Airtime, mobile data, and cable TV carry ₦0 PayWaka service fee, while electricity bill payments carry a disclosed service fee (₦50 for ₦1,000–₦5,999; ₦30 for ₦6,000+). Once utility value (airtime, data bundles, cable activation, or electricity tokens) is successfully delivered, orders cannot be reversed.",
  },
  {
    title: "5. Cashback, Points, Meals & Referrals",
    body: "Loyalty points, cashback bonuses, meal vouchers, and referral incentives are promotional rewards and do not earn interest. PayWaka reserves the right to void abused, duplicate, or fraudulent reward claims.",
  },
  {
    title: "6. Acceptable Use, Restrictions & Account Closure",
    body: "You agree not to use PayWaka for fraud, money laundering, terrorist financing, automated scraping, or unlawful transactions. PayWaka may restrict or suspend accounts upon sanctions matches, suspected fraud, or regulatory request. You may request account closure once your wallet balance is withdrawn; statutory financial and KYC records are retained for at least 5 years.",
  },
  {
    title: "7. Contact & Governing Law",
    body: `These Terms are governed by the laws of the Federal Republic of Nigeria. For disputes, transaction support, or compliance inquiries, contact us at ${PAYWAKA_SUPPORT_EMAIL}.`,
  },
];

export const PRIVACY_POLICY_SECTIONS = [
  {
    title: "1. Data We Collect",
    body: "To provide PayWaka services and comply with Nigerian AML/CFT rules, we collect: (a) registration details (full legal name, email address, phone number, gender, and date of birth confirming 18+ eligibility); (b) KYC verification data including your Bank Verification Number (BVN) at Tier 1, and National Identification Number (NIN), government-issued ID, proof of residential address, utility bill, and selfie/liveness verification for Tier 2/3 upgrades; (c) transaction records (amounts, billers, recipients, bank names, references); and (d) device/security signals and communication preferences.",
  },
  {
    title: "2. How We Use Your Information",
    body: "We process your personal data to verify your identity, provision and operate your PSA virtual wallet, enforce CBN transaction limits, execute P2P transfers, bank withdrawals, and utility bill payments, screen against UN and Nigeria sanctions lists, monitor for fraud and money laundering, provide customer support, and send essential security/transaction alerts. Promotional messages are sent only with your opt-in consent.",
  },
  {
    title: "3. Data Sharing & Payment Partners",
    body: "We never sell your personal data. We share necessary verification and transaction details strictly with licensed payment and banking partners (including Flutterwave Technology Solutions Ltd and its partner banks), utility/VTU aggregators (to fulfill airtime, data, electricity, and cable orders), cloud infrastructure providers (such as Google Firebase), and competent Nigerian regulators or law enforcement (including NFIU/CBN) when legally required.",
  },
  {
    title: "4. Security & 5-Year Statutory Retention",
    body: "Sensitive operations use encrypted transport (HTTPS/TLS), HMAC/scrypt-hashed Transaction PINs, TOTP Two-Factor Authentication, and masked/hashed storage for identity numbers (raw BVN and NIN numbers are never exposed in user-readable records or logs). Under the Money Laundering (Prevention and Prohibition) Act 2022 and CBN AML/CFT Regulations, KYC records, verification results, transaction logs, flags, and audit trails are retained for at least 5 years after an account is closed or a transaction occurs.",
  },
  {
    title: "5. Your Rights Under NDPA 2023",
    body: "In accordance with the Nigeria Data Protection Act (NDPA) 2023, you have the right to access your personal data, request correction of inaccurate records, withdraw marketing consent at any time in Settings, or request account closure subject to mandatory 5-year statutory financial record-retention rules.",
  },
  {
    title: "6. Privacy Inquiries",
    body: `Questions about how your data is handled or requests to exercise your privacy rights can be directed to ${PAYWAKA_SUPPORT_EMAIL}.`,
  },
];

export const REFUND_POLICY_SECTIONS = [
  {
    title: "1. Over-Limit & Rejected Virtual Account Deposits",
    body: "Each PayWaka KYC tier carries CBN single-deposit, daily, and maximum wallet balance limits. Transfers sent to your virtual account that exceed your tier's single-deposit limit or maximum wallet balance are automatically rejected or reversed back to the originating bank account by Flutterwave and its partner banks.",
  },
  {
    title: "2. Failed Bank Withdrawals",
    body: "If an outbound bank withdrawal fails at the payment processor or destination bank (including transfers exceeding your tier limits or failing NIP settlement), both the principal transfer amount and the processor withdrawal fee are automatically credited back to your PayWaka wallet.",
  },
  {
    title: "3. Failed or Undelivered Bill & VTU Purchases",
    body: "If a debited airtime, mobile data, electricity, or cable TV order fails to deliver value due to a confirmed provider or network error, PayWaka automatically refunds both the wallet amount and any applied cashback back to your PayWaka wallet and Cashback Vault. Once a provider confirms delivery (such as credited airtime/data or a valid electricity token), transactions are final and non-reversible.",
  },
  {
    title: "4. Peer-to-Peer (P2P) Transfers & Meal Vouchers",
    body: "Completed PayWaka P2P wallet transfers are instant and irreversible once settled. Always confirm the recipient's verified name before authorizing with your PIN. Unused PayWaka Points deducted for expired or unredeemed meal vouchers are reconciled automatically according to campaign terms.",
  },
  {
    title: "5. How to Request Refund Investigation",
    body: `If a debited transaction remains pending or unresolved, open a ticket directly from your receipt via Padi Support in the app or email ${PAYWAKA_SUPPORT_EMAIL} with your PayWaka transaction reference (e.g. pwk...).`,
  },
];
