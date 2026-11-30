export const LEGAL_POLICY_VERSION = "2026-11-v1";
export const LEGAL_EFFECTIVE_DATE = "November 2026";
export const PAYWAKA_SUPPORT_EMAIL = "support@paywaka.com";

export const TERMS_OF_SERVICE_SECTIONS = [
  {
    title: "1. About PayWaka & Eligibility",
    body: "PayWaka provides digital utility payments (airtime, mobile data, electricity, cable TV), campus meal vouchers, loyalty points, and peer/wallet transfers in Nigeria. By creating an account, you confirm that you are at least 15 years old (born in 2011 or earlier) and capable of entering a binding agreement under applicable Nigerian law. Accounts registered with false age or identity details may be suspended.",
  },
  {
    title: "2. Account Security, PIN & Two-Factor Authentication",
    body: "You are responsible for safeguarding your login credentials, 4-digit Transaction PIN, and Two-Factor Authentication (2FA) recovery keys. Transactions authorized with your valid credentials or Transaction PIN are deemed authorized by you. Notify PayWaka immediately if you suspect unauthorized access.",
  },
  {
    title: "3. Wallet Funding, Transfers & Utility Payments",
    body: "Virtual account funding, bank transfers, and utility purchases are processed through licensed payment partners and service aggregators. Standard network or processor fees (such as NIBSS/gateway charges) are disclosed before confirmation. Once value (such as airtime, data bundles, or electricity tokens) is successfully delivered by a provider, orders cannot be reversed.",
  },
  {
    title: "4. Failed Transactions & Refunds",
    body: "If a debited payment fails to deliver value due to a confirmed provider or network error, PayWaka reconciles and credits the reversible amount back to your PayWaka wallet after settlement verification.",
  },
  {
    title: "5. Cashback, Points, Meals & Referrals",
    body: "Loyalty points, cashback bonuses, meal vouchers, and referral incentives are promotional rewards and do not earn interest. PayWaka reserves the right to void abused, duplicate, or fraudulent reward claims.",
  },
  {
    title: "6. Acceptable Use & Pre-Launch Notice",
    body: "You agree not to use PayWaka for fraud, money laundering, automated scraping, or unlawful transactions. During pre-launch, features and service limits may be updated to protect platform reliability and regulatory compliance.",
  },
  {
    title: "7. Contact & Governing Law",
    body: `These Terms are governed by the laws of the Federal Republic of Nigeria. For disputes, transaction support, or account inquiries, contact us at ${PAYWAKA_SUPPORT_EMAIL}.`,
  },
];

export const PRIVACY_POLICY_SECTIONS = [
  {
    title: "1. Data We Collect",
    body: "To provide PayWaka services, we collect account details you provide (full name, email address, phone number, gender, and date of birth for age verification), transaction records (amounts, billers, recipients, references), device/security signals, and your communication preferences.",
  },
  {
    title: "2. How We Use Your Information",
    body: "We process your information to operate your virtual wallet, verify age eligibility (15+), execute airtime/data/bill payments and transfers, prevent fraud, provide customer support, and send essential transaction alerts. Promotional messages are sent only when you opt in.",
  },
  {
    title: "3. Data Sharing & Payment Partners",
    body: "We never sell your personal data. We share necessary transaction details strictly with licensed payment processors, banking partners, telecommunications/utility providers, and cloud infrastructure providers (such as Google Firebase) solely to fulfill requested services or comply with Nigerian regulatory obligations.",
  },
  {
    title: "4. Your Rights Under NDPA 2023",
    body: "In accordance with the Nigeria Data Protection Act (NDPA), you have the right to access your personal data, request correction of inaccurate records, withdraw marketing consent at any time in Settings → Notifications, or request account deletion subject to statutory financial record-retention rules.",
  },
  {
    title: "5. Security & Retention",
    body: "Sensitive operations use encrypted transport (HTTPS/TLS), hashed Transaction PIN verification, and optional TOTP Two-Factor Authentication. Financial ledger records are retained for as long as required by law and dispute-resolution obligations.",
  },
  {
    title: "6. Privacy Inquiries",
    body: `Questions about how your data is handled or requests to exercise your privacy rights can be directed to ${PAYWAKA_SUPPORT_EMAIL}.`,
  },
];
