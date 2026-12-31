import React from 'react';
import {
  AlertCircle,
  Banknote,
  Building2,
  Check,
  Copy,
  CreditCard,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import type { PaymentMethod, StoreSettings } from '../../types';

export interface GatewayCapabilitiesState {
  livePaymentsConfigured?: boolean;
  advancePaymentDiscount?: {
    enabled: boolean;
    percent: 3 | 5;
    eligibleMethods?: string[];
  };
  cashOnDelivery: { enabled: boolean };
  easypaisa: {
    enabled: boolean;
    apiConfigured?: boolean;
    environment?: 'sandbox' | 'production';
    mode?: 'api' | 'manual_tid';
    refundApiSupported?: boolean;
    accountNumber: string;
    accountTitle: string;
    settlementType?: string;
  };
  jazzcash: {
    enabled: boolean;
    apiConfigured?: boolean;
    environment?: 'sandbox' | 'production';
    mode?: 'api' | 'manual_tid';
    refundApiSupported?: boolean;
    accountNumber: string;
    accountTitle: string;
    settlementType?: string;
  };
  bankTransfer: { enabled: boolean };
  whatsappDirect: { enabled: boolean; whatsappNumber: string };
  onlineCardGateway: { enabled: boolean; provider: string };
  smsNotifications?: { provider: string; configured: boolean; senderConfigured: boolean };
}

interface CheckoutPaymentSelectorProps {
  destinationType: 'domestic' | 'international';
  paymentMethod: PaymentMethod;
  onSelectMethod: (method: PaymentMethod) => void;
  capabilities: GatewayCapabilitiesState | null;
  storeSettings: StoreSettings;
  walletNumber: string;
  onWalletNumberChange: (val: string) => void;
  cnicLast6: string;
  onCnicLast6Change: (val: string) => void;
  transactionId: string;
  onTransactionIdChange: (val: string) => void;
  copiedField: string | null;
  onCopy: (text: string, label: string) => void;
}

const EasypaisaBadge: React.FC = () => (
  <span
    aria-hidden="true"
    className="inline-flex items-center justify-center w-8 h-6 bg-[#00A859] text-white text-[10px] font-black tracking-tight shrink-0"
  >
    EP
  </span>
);

const JazzCashBadge: React.FC = () => (
  <span
    aria-hidden="true"
    className="inline-flex items-center justify-center w-8 h-6 bg-[#D91E2A] text-[#FFD200] text-[10px] font-black tracking-tight shrink-0"
  >
    JC
  </span>
);

interface PaymentOptionItem {
  id: PaymentMethod;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  disabled?: boolean;
  badge?: string;
  badgeTone?: 'gold' | 'green' | 'muted';
  discountBadge?: string;
}

export const CheckoutPaymentSelector: React.FC<CheckoutPaymentSelectorProps> = ({
  destinationType,
  paymentMethod,
  onSelectMethod,
  capabilities,
  storeSettings,
  walletNumber,
  onWalletNumberChange,
  cnicLast6,
  onCnicLast6Change,
  transactionId,
  onTransactionIdChange,
  copiedField,
  onCopy,
}) => {
  const cardEnabled = Boolean(capabilities?.onlineCardGateway?.enabled);
  const epApiActive = Boolean(capabilities?.easypaisa?.apiConfigured);
  const jcApiActive = Boolean(capabilities?.jazzcash?.apiConfigured);
  const epEnv = capabilities?.easypaisa?.environment || 'sandbox';
  const jcEnv = capabilities?.jazzcash?.environment || 'sandbox';
  const livePaymentsConfigured =
    capabilities?.livePaymentsConfigured ??
    ((epApiActive && epEnv === 'production') || (jcApiActive && jcEnv === 'production'));

  const discountEnabled =
    capabilities?.advancePaymentDiscount?.enabled ??
    (storeSettings?.advancePaymentDiscountEnabled !== false);
  const discountPercent: 3 | 5 =
    capabilities?.advancePaymentDiscount?.percent === 5 ||
    Number(storeSettings?.advancePaymentDiscountPercent) === 5
      ? 5
      : 3;

  const epAccountNumber =
    storeSettings?.easypaisaNumber || capabilities?.easypaisa?.accountNumber || '0334-6565636';
  const epAccountTitle =
    storeSettings?.easypaisaTitle || capabilities?.easypaisa?.accountTitle || 'Muhammad Niaz / Niaz Cloth House';
  const jcAccountNumber =
    storeSettings?.jazzcashNumber || capabilities?.jazzcash?.accountNumber || '0334-6565636';
  const jcAccountTitle =
    storeSettings?.jazzcashTitle || capabilities?.jazzcash?.accountTitle || 'Muhammad Niaz / Niaz Cloth House';

  const activeWalletNumber = paymentMethod === 'JazzCash' ? jcAccountNumber : epAccountNumber;
  const activeWalletTitle = paymentMethod === 'JazzCash' ? jcAccountTitle : epAccountTitle;
  const isSelectedWalletApi =
    (paymentMethod === 'EasyPaisa' && epApiActive) ||
    (paymentMethod === 'JazzCash' && jcApiActive);

  const codOption: PaymentOptionItem = {
    id: 'Cash on Delivery',
    title: 'Cash on Delivery (COD)',
    subtitle:
      destinationType === 'domestic'
        ? 'No advance discount · Unpaid until delivery — pay courier in PKR on parcel arrival'
        : 'Not available for international DHL/Skynet dispatches',
    icon: <Banknote className="w-4 h-4 text-[#D4AF37]" />,
    disabled: destinationType === 'international',
    badge: 'Unpaid (COD)',
    badgeTone: 'muted',
  };

  const advanceOptions: PaymentOptionItem[] = [
    {
      id: 'EasyPaisa',
      title: 'Easypaisa Mobile Account',
      subtitle: epApiActive
        ? 'Instant server-verified payment request sent directly to your Easypaisa app'
        : `Transfer to ${epAccountNumber} (${epAccountTitle}) — API activation pending`,
      icon: <EasypaisaBadge />,
      badge: epApiActive ? (epEnv === 'sandbox' ? 'Sandbox API' : 'Verified API') : 'Manual TID',
      badgeTone: epApiActive ? 'green' : 'gold',
      discountBadge: discountEnabled && epApiActive ? `Save ${discountPercent}%` : undefined,
    },
    {
      id: 'JazzCash',
      title: 'JazzCash Mobile Account',
      subtitle: jcApiActive
        ? 'Instant server-verified payment request sent directly to your JazzCash app'
        : `Transfer to ${jcAccountNumber} (${jcAccountTitle}) — 0% advance discount (API activation pending)`,
      icon: <JazzCashBadge />,
      badge: jcApiActive ? (jcEnv === 'sandbox' ? 'Sandbox API' : 'Verified API') : 'Manual TID',
      badgeTone: jcApiActive ? 'green' : 'gold',
      discountBadge: discountEnabled && jcApiActive ? `Save ${discountPercent}%` : undefined,
    },
  ];

  const secondaryOptions: PaymentOptionItem[] = [
    {
      id: 'Direct Bank Transfer',
      title: 'Direct Bank Transfer (IBFT / Raast)',
      subtitle: 'HBL / Meezan Bank transfer confirmed by Niaz Cloth House accounting desk',
      icon: <Building2 className="w-4 h-4 text-[#D4AF37]" />,
    },
    {
      id: 'WhatsApp Direct',
      title: 'WhatsApp Direct Concierge',
      subtitle: 'Register order & coordinate cloth cut / payment with Paris Bazaar staff (0334-6565636)',
      icon: <MessageCircle className="w-4 h-4 text-[#25D366]" />,
    },
    {
      id: 'Online Payment Gateway (Debit/Credit Card)',
      title: 'Online Card Payment (Visa / Mastercard)',
      subtitle: cardEnabled
        ? `Webhook-verified processing (${capabilities?.onlineCardGateway?.provider})`
        : 'Not enabled on this store — online gateway supports Easypaisa and JazzCash',
      icon: <CreditCard className="w-4 h-4 text-[#8C8478]" />,
      disabled: !cardEnabled,
      badge: cardEnabled ? 'Active' : 'Disabled',
      badgeTone: cardEnabled ? 'green' : 'muted',
    },
  ];

  const renderMethodButton = (m: PaymentOptionItem) => {
    const isSelected = paymentMethod === m.id;
    const badgeClasses =
      m.badgeTone === 'green'
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
        : m.badgeTone === 'gold'
        ? 'bg-[#D4AF37]/15 text-[#D4AF37] border-[#D4AF37]/35'
        : 'bg-[#14141A] text-[#B8B0A2] border-white/15';

    return (
      <button
        key={m.id}
        type="button"
        disabled={m.disabled}
        onClick={() => onSelectMethod(m.id)}
        className={`w-full p-3.5 border text-left transition-colors flex items-start justify-between gap-3 ${
          m.disabled
            ? 'bg-[#0E0E13] border-white/10 text-[#8C8478] opacity-55 cursor-not-allowed'
            : isSelected
            ? 'bg-[#14141A] border-[#D4AF37]'
            : 'bg-[#0E0E13] border-white/15 hover:border-[#D4AF37]/60'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="mt-0.5 shrink-0">{m.icon}</div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#F7F4EE]">{m.title}</span>
              {m.discountBadge && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-[#D4AF37] text-[#060608] border border-[#D4AF37]">
                  {m.discountBadge}
                </span>
              )}
              {m.badge && (
                <span
                  className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 border ${badgeClasses}`}
                >
                  {m.badge}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#B8B0A2] mt-0.5 leading-snug break-words">{m.subtitle}</p>
          </div>
        </div>
        <div
          className={`w-4 h-4 rounded-full border shrink-0 mt-0.5 flex items-center justify-center ${
            isSelected ? 'border-[#D4AF37] bg-[#D4AF37]' : 'border-white/30'
          }`}
        >
          {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-[#060608]" />}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#D4AF37]" />
          <span>2. Choose Your Payment Method</span>
        </h3>
      </div>

      {capabilities && !livePaymentsConfigured && (
        <div
          role="status"
          className="flex items-start gap-2.5 p-3 bg-[#14141A] border border-[#D4AF37]/40 text-[11px] text-[#E8D5A7]"
        >
          <AlertCircle className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
          <span>
            <strong className="text-[#F7F4EE]">Live online payments are not yet configured.</strong>{' '}
            {epApiActive || jcApiActive
              ? 'Sandbox test mode is active for configured wallets.'
              : 'You can still complete your order normally via Cash on Delivery, manual Easypaisa/JazzCash transfer (TID), Bank Transfer, or WhatsApp Direct.'}
          </span>
        </div>
      )}

      {/* Option A — Cash on Delivery (COD) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#B8B0A2]">
            Option A — Cash on Delivery (COD)
          </span>
          <span className="text-[10px] font-mono text-[#8C8478]">
            No advance discount
          </span>
        </div>
        {renderMethodButton(codOption)}
      </div>

      {/* Option B — Advance Online Payment */}
      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#D4AF37]">
            Option B — Advance Online Payment
          </span>
          {discountEnabled && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              {discountPercent}% off eligible subtotal (before shipping)
            </span>
          )}
        </div>
        <div className="space-y-2">
          {advanceOptions.map(renderMethodButton)}
        </div>
      </div>

      {/* Secondary / Manual Options */}
      <div className="space-y-2 pt-2 border-t border-white/10">
        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8C8478] block">
          Other Payment Options
        </span>
        <div className="space-y-2">
          {secondaryOptions.map(renderMethodButton)}
        </div>
      </div>

      {/* Live API Mobile Wallet Fields (Easypaisa REST v4 / JazzCash MWALLET v2.0) */}
      {(paymentMethod === 'EasyPaisa' || paymentMethod === 'JazzCash') && isSelectedWalletApi && (
        <div className="p-4 bg-[#0E0E13] border border-[#D4AF37]/40 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <span className="font-semibold text-[#F7F4EE] flex items-center gap-2">
              {paymentMethod === 'EasyPaisa' ? <EasypaisaBadge /> : <JazzCashBadge />}
              <span>
                {paymentMethod} Online Wallet Authorization
              </span>
            </span>
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#D4AF37]">
              {(paymentMethod === 'EasyPaisa' ? epEnv : jcEnv) === 'sandbox' ? 'SANDBOX TEST MODE' : 'LIVE GATEWAY'}
            </span>
          </div>

          <p className="text-[11px] text-[#C8C0B2] leading-relaxed">
            When you click <strong className="text-[#F7F4EE]">Pay Now</strong>, our server sends a secure authorization request to your{' '}
            <strong className="text-[#F7F4EE]">{paymentMethod}</strong> mobile account. Approve the prompt directly inside your{' '}
            {paymentMethod} app or USSD pop-up on your phone.
          </p>

          <div className={`grid grid-cols-1 ${paymentMethod === 'JazzCash' ? 'sm:grid-cols-2' : ''} gap-3`}>
            <div>
              <label
                htmlFor="wallet-mobile-input"
                className="block font-semibold text-[#F7F4EE] mb-1"
              >
                {paymentMethod} Mobile Account Number *
              </label>
              <input
                id="wallet-mobile-input"
                type="tel"
                inputMode="numeric"
                required
                value={walletNumber}
                onChange={(e) => onWalletNumberChange(e.target.value)}
                placeholder="03XXXXXXXXX"
                className="w-full py-2.5 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] font-mono focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            {paymentMethod === 'JazzCash' && (
              <div>
                <label
                  htmlFor="jazzcash-cnic-input"
                  className="block font-semibold text-[#F7F4EE] mb-1"
                >
                  Last 6 Digits of CNIC *
                </label>
                <input
                  id="jazzcash-cnic-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={cnicLast6}
                  onChange={(e) => onCnicLast6Change(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="e.g. 123456"
                  className="w-full py-2.5 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] font-mono focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 p-2.5 bg-[#121216] border border-emerald-500/30 text-[11px] text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Security notice: Never enter your MPIN, wallet PIN, or OTP on this website. Authorization happens solely inside your official {paymentMethod} app.
            </span>
          </div>
        </div>
      )}

      {/* Manual Transfer Fallback when API credentials are not active OR Direct Bank Transfer */}
      {(((paymentMethod === 'EasyPaisa' || paymentMethod === 'JazzCash') && !isSelectedWalletApi) ||
        paymentMethod === 'Direct Bank Transfer') && (
        <div className="p-4 bg-[#0E0E13] border border-[#D4AF37]/30 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <span className="font-semibold text-[#F7F4EE]">
              {paymentMethod === 'Direct Bank Transfer'
                ? 'Store IBFT / Raast Desk Details'
                : `${paymentMethod} Official Store Account`}
            </span>
            <button
              type="button"
              onClick={() => onCopy(activeWalletNumber, 'store-acct')}
              className="px-2.5 py-1 bg-[#121216] border border-[#D4AF37]/40 hover:border-[#D4AF37] text-[11px] font-semibold text-[#E8D5A7] inline-flex items-center gap-1"
            >
              {copiedField === 'store-acct' ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3 text-[#D4AF37]" />
              )}
              <span>{copiedField === 'store-acct' ? 'Copied' : `Copy ${activeWalletNumber}`}</span>
            </button>
          </div>

          {paymentMethod === 'Direct Bank Transfer' ? (
            <p className="text-[11px] text-[#C8C0B2] leading-relaxed">
              Pay via <strong className="text-[#F7F4EE]">Raast ID: {epAccountNumber}</strong> ({epAccountTitle}) or ask our Paris Bazaar desk on WhatsApp (<strong className="text-[#D4AF37]">0334-6565636</strong>) for the Meezan / HBL account IBAN. Orders remain <em>Pending Verification</em> until confirmed by our accounts ledger.
            </p>
          ) : (
            <p className="text-[11px] text-[#C8C0B2] leading-relaxed">
              Automated {paymentMethod} merchant API credentials are not active yet on this server. Send your order total to <strong className="text-[#F7F4EE]">{activeWalletNumber}</strong> ({activeWalletTitle}) and enter the Transaction ID (TID) below for staff verification.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#F7F4EE] mb-1">
                Sender Account / Mobile Number (optional)
              </label>
              <input
                type="text"
                value={walletNumber}
                onChange={(e) => onWalletNumberChange(e.target.value)}
                placeholder="03XX-XXXXXXX"
                className="w-full py-2.5 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] font-mono focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#F7F4EE] mb-1">
                Transaction ID / Reference (optional)
              </label>
              <input
                type="text"
                value={transactionId}
                onChange={(e) => onTransactionIdChange(e.target.value)}
                placeholder="e.g. TID-98123456"
                className="w-full py-2.5 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] font-mono focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>

          <div className="flex items-start gap-2 text-[11px] text-[#B8B0A2] pt-1">
            <AlertCircle className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
            <span>
              Your order is never auto-marked as Paid without verified gateway confirmation or accounting desk check. Never enter your MPIN or OTP on this website.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
