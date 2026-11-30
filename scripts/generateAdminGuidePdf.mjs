#!/usr/bin/env node
/**
 * Generates the official on-brand PayWaka Admin Dashboard & Metrics Guide PDF
 * at `public/docs/PayWaka-Admin-Dashboard-Guide.pdf` using Playwright Chromium.
 *
 * Usage:
 *   node scripts/generateAdminGuidePdf.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const LOGO_PATH = path.join(ROOT_DIR, "public", "logo.png");
const OUTPUT_DIR = path.join(ROOT_DIR, "public", "docs");
const OUTPUT_PDF = path.join(OUTPUT_DIR, "PayWaka-Admin-Dashboard-Guide.pdf");

function loadLogoDataUri() {
  if (!fs.existsSync(LOGO_PATH)) return "";
  const buf = fs.readFileSync(LOGO_PATH);
  return `data:image/png;base64,${buf.toString("base64")}`;
}

function buildHtml(logoUri) {
  const generatedDate = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const logoImg = logoUri
    ? `<img src="${logoUri}" alt="PayWaka" class="logo-img" />`
    : `<div class="logo-fallback">P</div>`;

  const miniLogoImg = logoUri
    ? `<img src="${logoUri}" alt="PayWaka" class="mini-logo" />`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>PayWaka Admin Dashboard & Metrics Field Guide</title>
<style>
  @page {
    size: A4;
    margin: 14mm 14mm 15mm 14mm;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    color: #0F172A;
    background: #FFFFFF;
    font-size: 9.5pt;
    line-height: 1.45;
  }
  .page {
    page-break-after: always;
    position: relative;
  }
  .page:last-child {
    page-break-after: auto;
  }

  /* Cover Banner */
  .cover-banner {
    background: linear-gradient(135deg, #070B0E 0%, #0E171D 60%, #0A2E20 100%);
    color: #F8FAFC;
    border-radius: 14px;
    padding: 26px 28px;
    border: 1px solid #1E293B;
    margin-bottom: 18px;
  }
  .brand-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
  }
  .brand-lockup {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .logo-img {
    width: 40px;
    height: 40px;
    object-fit: contain;
    border-radius: 8px;
    background: rgba(255,255,255,0.06);
    padding: 3px;
  }
  .logo-fallback {
    width: 40px;
    height: 40px;
    border-radius: 8px;
    background: #0FA958;
    color: #fff;
    font-weight: 900;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .brand-wordmark {
    font-size: 18pt;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .brand-wordmark span { color: #10B981; }
  .pill {
    display: inline-block;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 7.5pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    background: rgba(16, 185, 129, 0.16);
    color: #34D399;
    border: 1px solid rgba(16, 185, 129, 0.35);
  }
  .cover-title {
    margin: 0 0 6px 0;
    font-size: 20pt;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #FFFFFF;
  }
  .cover-sub {
    margin: 0;
    font-size: 10pt;
    color: #CBD5E1;
    max-width: 92%;
  }

  /* Running Section Header */
  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 2px solid #0FA958;
    padding-bottom: 7px;
    margin-bottom: 14px;
  }
  .page-header-left {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mini-logo {
    width: 20px;
    height: 20px;
    object-fit: contain;
  }
  .page-header-title {
    font-size: 11pt;
    font-weight: 800;
    color: #0B1014;
    letter-spacing: -0.01em;
  }
  .page-header-tag {
    font-size: 7.5pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #059669;
  }

  h2 {
    font-size: 11pt;
    font-weight: 800;
    color: #0B1014;
    margin: 12px 0 6px 0;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  h2::before {
    content: "";
    display: inline-block;
    width: 4px;
    height: 14px;
    border-radius: 2px;
    background: #0FA958;
  }
  p { margin: 0 0 6px 0; color: #334155; }

  /* Formula / Flow Box */
  .flow-box {
    background: #F8FAFC;
    border: 1px solid #CBD5E1;
    border-left: 4px solid #0FA958;
    border-radius: 10px;
    padding: 11px 14px;
    margin-bottom: 14px;
  }
  .flow-formula {
    font-family: "Cascadia Code", Consolas, monospace;
    font-size: 8.8pt;
    font-weight: 700;
    color: #065F46;
    background: #ECFDF5;
    padding: 6px 10px;
    border-radius: 6px;
    border: 1px solid #A7F3D0;
    margin-top: 6px;
  }

  /* Stat Cards Grid */
  .card-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px;
    margin-bottom: 12px;
  }
  .stat-card {
    border: 1px solid #E2E8F0;
    border-radius: 10px;
    padding: 9px 11px;
    background: #FFFFFF;
    break-inside: avoid;
  }
  .stat-card.warn {
    border-color: #FCD34D;
    background: #FFFBEB;
  }
  .stat-card.danger {
    border-color: #FCA5A5;
    background: #FEF2F2;
  }
  .stat-title {
    font-size: 9.2pt;
    font-weight: 800;
    color: #0F172A;
    margin-bottom: 3px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .stat-badge {
    font-size: 7pt;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 999px;
    background: #ECFDF5;
    color: #047857;
    border: 1px solid #A7F3D0;
  }
  .stat-card.warn .stat-badge {
    background: #FEF3C7;
    color: #B45309;
    border-color: #FDE68A;
  }
  .stat-card.danger .stat-badge {
    background: #FEE2E2;
    color: #B91C1C;
    border-color: #FECACA;
  }
  .stat-desc {
    font-size: 8.4pt;
    color: #334155;
    margin-bottom: 4px;
  }
  .stat-watch {
    font-size: 7.9pt;
    color: #475569;
    border-top: 1px dashed #E2E8F0;
    padding-top: 4px;
  }
  .stat-watch strong { color: #0F172A; }

  /* Tables */
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 12px;
    font-size: 8.3pt;
  }
  th {
    background: #0B1014;
    color: #F8FAFC;
    text-align: left;
    padding: 6px 8px;
    font-weight: 700;
    font-size: 7.8pt;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  th:first-child { border-top-left-radius: 6px; }
  th:last-child { border-top-right-radius: 6px; }
  td {
    padding: 6px 8px;
    border-bottom: 1px solid #E2E8F0;
    vertical-align: top;
    color: #1E293B;
  }
  tr:nth-child(even) td { background: #F8FAFC; }
  code {
    font-family: "Cascadia Code", Consolas, monospace;
    font-size: 7.8pt;
    background: #F1F5F9;
    color: #0F172A;
    padding: 1px 4px;
    border-radius: 4px;
  }

  /* Checklist */
  .checklist {
    background: #0B1014;
    color: #E2E8F0;
    border-radius: 10px;
    padding: 12px 15px;
    border: 1px solid #1E293B;
  }
  .checklist h3 {
    margin: 0 0 8px 0;
    color: #34D399;
    font-size: 10pt;
    font-weight: 800;
  }
  .checklist ol {
    margin: 0;
    padding-left: 18px;
    font-size: 8.6pt;
  }
  .checklist li { margin-bottom: 4px; }
  .checklist strong { color: #FFFFFF; }

  .footer-note {
    margin-top: 10px;
    padding-top: 6px;
    border-top: 1px solid #E2E8F0;
    display: flex;
    justify-content: space-between;
    font-size: 7.5pt;
    color: #64748B;
  }
</style>
</head>
<body>

  <!-- PAGE 1: COVER + MONEY FLOW + RBAC -->
  <section class="page">
    <div class="cover-banner">
      <div class="brand-row">
        <div class="brand-lockup">
          ${logoImg}
          <div class="brand-wordmark">Pay<span>waka</span></div>
        </div>
        <span class="pill">Executive Field Guide • ${generatedDate}</span>
      </div>
      <h1 class="cover-title">Admin Dashboard &amp; Metrics Field Guide</h1>
      <p class="cover-sub">
        A concise reference for every financial KPI, user balance metric, operational queue, and governance tab in the PayWaka Admin Console — what each number measures and what action to take when it moves.
      </p>
    </div>

    <h2>How Money Moves Through PayWaka</h2>
    <div class="flow-box">
      <p>
        Customers fund their <strong>Virtual Bank / PSA Wallet</strong> via Flutterwave and pay for VTU airtime, data bundles, electricity tokens, and cable TV. Each bill order can be co-funded from the customer's main wallet (<strong>W</strong>) and cashback vault (<strong>C</strong>), while PayWaka buys inventory wholesale from <strong>ClubKonnect</strong> and pays Flutterwave processing fees. <strong>Meal vouchers are redeemed with loyalty points as 100% merchant-funded discounts</strong> — PayWaka never owes or sweeps cash to meal merchants.
      </p>
      <div class="flow-formula">
        Exact Net Platform Profit = (Provider Commission + Customer Processing Fees) &minus; Cashback Issued &minus; Flutterwave Gateway Cost
      </div>
    </div>

    <h2>Admin Team RBAC Roles (5 Access Levels)</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 22%;">Role</th>
          <th style="width: 38%;">Core Scope</th>
          <th style="width: 40%;">Restricted Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Super Admin</strong><br/><code>super_admin</code></td>
          <td>Full platform control: finance, pricing, internal PSA sweeps, user suspension, team role grants &amp; settings.</td>
          <td>Cannot self-suspend, self-revoke, or remove the last active Super Admin.</td>
        </tr>
        <tr>
          <td><strong>Finance &amp; Pricing</strong><br/><code>finance_admin</code></td>
          <td>Overview, Transactions, Ledger &amp; Margins, Reconciliation &amp; Ops, PSA Treasury Sweeps, Data &amp; Bill Pricing.</td>
          <td>Cannot freeze/suspend users, resolve Padi disputes, or manage team roles/settings.</td>
        </tr>
        <tr>
          <td><strong>Support &amp; Disputes</strong><br/><code>support_admin</code></td>
          <td>Customer lookup, withdrawal lock/unlock, Padi dispute review/refunds, notifications, audit logs.</td>
          <td>Cannot edit pricing rules, trigger PSA sweeps, suspend accounts, or change settings.</td>
        </tr>
        <tr>
          <td><strong>Merchant Operations</strong><br/><code>merchant_ops</code></td>
          <td>Meal vendor provisioning, partner store oversight, voucher disputes, customer notifications.</td>
          <td>Cannot view Ledger/Reconciliation, edit bill pricing, or lock customer wallets.</td>
        </tr>
        <tr>
          <td><strong>Compliance Auditor</strong><br/><code>readonly_auditor</code></td>
          <td>Read-only inspection of dashboards, transactions, ledgers, disputes, merchants, audit trail &amp; settings.</td>
          <td>Strictly read-only across every tab; cannot mutate balances, rules, or accounts.</td>
        </tr>
      </tbody>
    </table>

    <div class="footer-note">
      <span>PayWaka Internal Operations • Obsidian Ember Emerald Standard</span>
      <span>Page 1 of 4</span>
    </div>
  </section>

  <!-- PAGE 2: OVERVIEW TAB METRICS -->
  <section class="page">
    <div class="page-header">
      <div class="page-header-left">
        ${miniLogoImg}
        <span class="page-header-title">Overview Tab — KPI Cards &amp; Charts</span>
      </div>
      <span class="page-header-tag">/admin?tab=Overview</span>
    </div>

    <p style="margin-bottom: 10px;">
      The Overview tab answers two questions in 10 seconds: <strong>Are we growing profitably today?</strong> and <strong>How much cash &amp; reward liability do we owe customers right now?</strong>
    </p>

    <div class="card-grid">
      <div class="stat-card">
        <div class="stat-title">Total Face Value <span class="stat-badge">Top-Line Volume</span></div>
        <div class="stat-desc">
          Total nominal Naira value of customer purchases (face amount before cashback discounts or wholesale cost), with today's count, lifetime count, and overall success rate.
        </div>
        <div class="stat-watch"><strong>Watch for:</strong> Success rate dropping below ~95% signals a telco/DISCO or ClubKonnect outage.</div>
      </div>

      <div class="stat-card">
        <div class="stat-title">Exact Net Platform Profit <span class="stat-badge">Bottom Line</span></div>
        <div class="stat-desc">
          True net margin after subtracting ClubKonnect wholesale cost, Flutterwave gateway fees, and cashback rewards issued. Shows average net margin % and Gross Gain (Fees + Commission).
        </div>
        <div class="stat-watch"><strong>Watch for:</strong> Negative profit or shrinking margin % — tighten cashback or markup in Pricing Engine.</div>
      </div>

      <div class="stat-card warn">
        <div class="stat-title">User Wallet Float &amp; Points <span class="stat-badge">Custodial Liability</span></div>
        <div class="stat-desc">
          Combined spendable Naira balances sitting across all customer wallets, alongside cumulative reward points owed across streaks and referrals.
        </div>
        <div class="stat-watch"><strong>Financial rule:</strong> Wallet Float is customer money held in trust — keep your PSA/bank settlement balance &ge; this figure.</div>
      </div>

      <div class="stat-card warn">
        <div class="stat-title">User Cashback Liability <span class="stat-badge">Vault Obligation</span></div>
        <div class="stat-desc">
          Unspent cashback currently sitting in user vaults, paired with total Cashback Given, Cashback Spent In-App, and Cashback Moved to Wallet (&ge; &#8358;1,000 threshold).
        </div>
        <div class="stat-watch"><strong>Financial rule:</strong> High "Spent In-App" recycles rewards into new revenue; sudden surges in transfers reduce cash float.</div>
      </div>

      <div class="stat-card">
        <div class="stat-title">ClubKonnect Reconciliation <span class="stat-badge">Wholesale Outlay</span></div>
        <div class="stat-desc">
          Total wholesale amount consumed at ClubKonnect plus earned Commission vs customer Processing Fees. Tracks <em>actual</em> API-reported commission vs <em>estimated fallback</em> orders.
        </div>
        <div class="stat-watch"><strong>Watch for:</strong> High fallback count means provider responses omitted exact wholesale cost; review fallback pricing tables.</div>
      </div>

      <div class="stat-card danger">
        <div class="stat-title">Negative-Net Alert Banner <span class="stat-badge">Margin Guard</span></div>
        <div class="stat-desc">
          Appears automatically whenever one or more transactions lost money (cost + gateway + cashback exceeded revenue).
        </div>
        <div class="stat-watch"><strong>Action:</strong> Click <em>Inspect Ledger &rarr;</em> and fix cashback caps or processing fee floors on that plan/category.</div>
      </div>
    </div>

    <h2>Overview Charts &amp; Activity Feeds</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 28%;">Widget</th>
          <th style="width: 72%;">What It Means for PayWaka</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Volume Performance</strong><br/>(Mon–Sun Bar Chart)</td>
          <td>Compares daily transaction volume vs net profit across 7 days. Hover any bar for daily volume, margin, and order count. Helps spot weekend spikes or mid-week dips.</td>
        </tr>
        <tr>
          <td><strong>Service Mix</strong></td>
          <td>Horizontal progress breakdown showing % share of orders across Airtime, Data, Electricity, Cable TV, and Meals — shows which vertical drives demand.</td>
        </tr>
        <tr>
          <td><strong>Recent Transactions</strong></td>
          <td>Live top-6 orders (customer, category, face amount, net gain, status). Click <em>View All Transactions</em> to filter the full ledger.</td>
        </tr>
      </tbody>
    </table>

    <div class="footer-note">
      <span>PayWaka Internal Operations • Overview Metrics</span>
      <span>Page 2 of 4</span>
    </div>
  </section>

  <!-- PAGE 3: TRANSACTIONS, LEDGER & RECONCILIATION -->
  <section class="page">
    <div class="page-header">
      <div class="page-header-left">
        ${miniLogoImg}
        <span class="page-header-title">Transactions, Ledger &amp; Reconciliation Ops</span>
      </div>
      <span class="page-header-tag">Finance &amp; Operations Tabs</span>
    </div>

    <h2>Ledger &amp; Margins Tab (<code>/admin?tab=Ledger</code>)</h2>
    <p>Filterable by timeframe (<strong>All</strong>, <strong>Today</strong>, <strong>7d</strong>, <strong>30d</strong>, <strong>This Month</strong>) so you can audit profitability per window:</p>
    <div class="card-grid">
      <div class="stat-card">
        <div class="stat-title">Exact Net Platform Profit <span class="stat-badge">Window Net</span></div>
        <div class="stat-desc">Gross Gain (Commission + Fees) minus Cashback Given and Flutterwave Gateway Cost inside the selected time range.</div>
      </div>
      <div class="stat-card warn">
        <div class="stat-title">Current Cashback Owed to Users <span class="stat-badge">Vault Audit</span></div>
        <div class="stat-desc">Unspent vault obligation alongside lifetime cashback granted, spent on bills, and swept to main wallets.</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">ClubKonnect Cost Reconciliation <span class="stat-badge">Provider Cost</span></div>
        <div class="stat-desc">Filtered wholesale outlay paid to ClubKonnect alongside provider commission earned and actual vs fallback breakdown.</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">Processing Fees Collected <span class="stat-badge">Fee Recovery</span></div>
        <div class="stat-desc">Convenience fees charged to users compared directly against Flutterwave payment gateway fees incurred.</div>
      </div>
    </div>

    <h2>Transactions Tab &amp; Profit Distribution</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 30%;">Feature / Card</th>
          <th style="width: 70%;">Operational Purpose</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Net Profit Distribution by Service</strong></td>
          <td>Splits filtered net profit and transaction counts across <strong>Data Bundles</strong> (MTN, Glo, Airtel, 9mobile), <strong>Airtime VTU</strong>, and <strong>Electricity &amp; Cable TV</strong>.</td>
        </tr>
        <tr>
          <td><strong>Transactions Table + Detail Modal</strong></td>
          <td>Search by user, email, reference, or service; filter by status; export CSV. Clicking an order reveals <code>Provider Cost</code>, <code>Commission (actual/fallback)</code>, <code>Funding Split (Wallet / CB)</code>, <code>Gateway Ref</code>, and <code>Pricing Rule Version</code>.</td>
        </tr>
      </tbody>
    </table>

    <h2>Reconciliation &amp; Exception Ops (<code>/admin?tab=Reconciliation</code>)</h2>
    <p>Your exception-handling command center — healthy steady state is <strong>0 pending items</strong> across all 6 queues:</p>
    <table>
      <thead>
        <tr>
          <th style="width: 28%;">Queue / Collection</th>
          <th style="width: 44%;">What Appears Here</th>
          <th style="width: 28%;">Required Admin Action</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Owed Refunds</strong><br/><code>owed_refunds</code></td>
          <td>Failed orders whose automatic refund could not settle and require manual credit or verification.</td>
          <td>Verify provider status, refund wallet once, mark settled.</td>
        </tr>
        <tr>
          <td><strong>Manual Review Queue</strong><br/><code>manual_review_queue</code></td>
          <td>High-risk transactions or disputes above auto-refund threshold held for human review.</td>
          <td>Inspect evidence &amp; approve or reject payout.</td>
        </tr>
        <tr>
          <td><strong>Reconciliation Alerts</strong><br/><code>reconciliation_alerts</code></td>
          <td>Webhook/provider mismatches between PayWaka ledger records and Flutterwave/ClubKonnect.</td>
          <td>Compare gateway ref vs Firestore ledger; clear mismatch.</td>
        </tr>
        <tr>
          <td><strong>System Failed Payouts</strong><br/><code>system_failed_payouts</code></td>
          <td>Bank/PSA transfers or cashback-to-wallet payouts that failed mid-flight.</td>
          <td>Confirm Flutterwave transfer status before re-triggering.</td>
        </tr>
        <tr>
          <td><strong>Pending ClubKonnect Orders</strong><br/><code>admin_pending_clubkonnect_orders</code></td>
          <td>VTU/bill requests awaiting asynchronous callback confirmation.</td>
          <td>Run status re-query; cancel/refund if provider confirms failure.</td>
        </tr>
        <tr>
          <td><strong>Pending PSA Sweeps + Trigger PSA Treasury Sweep</strong></td>
          <td>Queued internal Flutterwave PSA subaccount-to-PayWaka treasury sweeps for bill/VTU orders (never meal-merchant payouts &mdash; all meal coupons are 100% merchant-funded).</td>
          <td>Run Trigger PSA Treasury Sweep to reconcile pending customer PSA transfers into PayWaka's treasury.</td>
        </tr>
      </tbody>
    </table>

    <div class="footer-note">
      <span>PayWaka Internal Operations • Ledger &amp; Exception Queues</span>
      <span>Page 3 of 4</span>
    </div>
  </section>

  <!-- PAGE 4: USERS, PRODUCTS, GOVERNANCE & DAILY CHECKLIST -->
  <section class="page">
    <div class="page-header">
      <div class="page-header-left">
        ${miniLogoImg}
        <span class="page-header-title">Products, Users, Governance &amp; Founder Routine</span>
      </div>
      <span class="page-header-tag">Console Modules &amp; Checklist</span>
    </div>

    <h2>Users &amp; Balances Tab (<code>/admin?tab=Users</code>)</h2>
    <p>Displays 4 account KPI cards — <strong>Total Registered Users</strong> (active vs locked + admin count), <strong>Total Wallet Float</strong>, <strong>Total Cashback Vault</strong>, and <strong>Total Points Owed</strong> — plus each customer's uploaded profile photo, <code>Wallet &#8358;</code>, <code>Cashback &#8358;</code>, <code>Points</code>, <code>Streak</code>, KYC tier, and 2FA badge. Click any user row to open the audited <strong>User Detail Modal</strong> to inspect recent Transactions, Cashback Ledger, Points Ledger, Disputes, or Lock Withdrawals / Suspend Account with a mandatory reason.</p>

    <h2>Dedicated Product, Team &amp; Platform Tabs</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 28%;">Tab / Route</th>
          <th style="width: 72%;">What You Control There</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Data &amp; Bill Pricing</strong><br/><code>/admin/data-pricing</code></td>
          <td>Configure network-by-network markups, fee rules, and ClubKonnect catalog sync; bumps rule versions reflected in transaction receipts.</td>
        </tr>
        <tr>
          <td><strong>Padi Disputes</strong><br/><code>/admin/disputes</code></td>
          <td>Triage only genuine escalated tickets from Padi (fraudulent/fake claims are filtered silently by backend rules) and resolve pending credits.</td>
        </tr>
        <tr>
          <td><strong>Meal Merchants</strong><br/><code>/admin/merchants/provision</code></td>
          <td>Onboard campus food vendors, manage 100% merchant-funded discount campaigns &amp; store codes, and provision merchant staff access (PayWaka owes &#8358;0 to meal merchants).</td>
        </tr>
        <tr>
          <td><strong>Notifications</strong><br/><code>/admin?tab=Notifications</code></td>
          <td>Send targeted or broadcast FCM push + in-app notices to PayWaka users.</td>
        </tr>
        <tr>
          <td><strong>Admin Team &amp; Roles</strong><br/><code>/admin?tab=Team</code></td>
          <td>Grant or revoke RBAC roles for signed-up staff by email/UID (<code>super_admin</code> only). Bootstraps initial Founder via <code>bootstrapSuperAdmin.mjs</code>.</td>
        </tr>
        <tr>
          <td><strong>Audit Trail &amp; Settings</strong><br/><code>/admin?tab=Audit|Settings</code></td>
          <td>Immutable log of every role grant, withdrawal lock, suspension, and settings edit, plus live Firestore latency, maintenance toggle, and system queue counts.</td>
        </tr>
      </tbody>
    </table>

    <div class="checklist">
      <h3>5-Minute Daily Founder Operations Checklist</h3>
      <ol>
        <li><strong>Check Overview Profit &amp; Alerts:</strong> Confirm <em>Exact Net Platform Profit</em> is positive and zero <em>Negative-Net Alert</em> banners are showing.</li>
        <li><strong>Clear Exception Queues:</strong> Open <em>Reconciliation &amp; Ops</em> and confirm <code>Owed Refunds</code>, <code>Reconciliation Alerts</code>, and <code>Failed Payouts</code> are at 0.</li>
        <li><strong>Compare Float vs PSA Liquidity:</strong> Verify your Flutterwave/bank balance comfortably covers <em>User Wallet Float + User Cashback Liability</em>.</li>
        <li><strong>Review Padi Escalations:</strong> Clear any P0 security tickets or <em>Manual Review Queue</em> items in <code>/admin/disputes</code>.</li>
        <li><strong>Audit Team &amp; Lock Controls:</strong> Glance at <em>Audit Trail</em> weekly to verify staff actions, 2FA adoption on admin accounts, and unusual withdrawal locks.</li>
      </ol>
    </div>

    <div class="footer-note">
      <span>PayWaka Internal Operations • Executive Guide</span>
      <span>Page 4 of 4</span>
    </div>
  </section>

</body>
</html>`;
}

async function generate() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const logoUri = loadLogoDataUri();
  const html = buildHtml(logoUri);

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.pdf({
      path: OUTPUT_PDF,
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await browser.close();
  }

  const bytes = fs.statSync(OUTPUT_PDF).size;
  console.log(`Generated ${OUTPUT_PDF} (${bytes} bytes)`);
}

generate().catch((err) => {
  console.error("Failed to generate Admin Guide PDF:", err);
  process.exit(1);
});
