import React from 'react';
import {
  AlertCircle,
  Banknote,
  Building2,
  Check,
  Copy,
  CreditCard,
  MessageCircle,
  Smartphone,
} from 'lucide-react';
import type { PaymentMethod, StoreSettings } from '../../types';

export interface GatewayCapabilitiesState {
  cashOnDelivery: { enabled: boolean };
  easypaisa: { enabled: boolean; accountNumber: string; accountTitle: string };
  jazzcash: { enabled: boolean; accountNumber: string; accountTitle: string };
  bankTransfer: { enabled: boolean };
  whatsappDirect: { enabled: boolean; whatsappNumber: string };
  onlineCardGateway: { enabled: boolean; provider: string };
}

interface CheckoutPaymentSelectorProps {
  destinationType: 'domestic' | 'international';
  paymentMethod: PaymentMethod;
  onSelectMethod: (method: PaymentMethod) => void;
  capabilities: GatewayCapabilitiesState | null;
  storeSettings: StoreSettings;
  walletNumber: string;
  onWalletNumberChange: (val: string) => void;
  transactionId: string;
  onTransactionIdChange: (val: string) => void;
  copiedField: string | null;
  onCopy: (text: string, label: string) => void;
}

export const CheckoutPaymentSelector: React.FC<CheckoutPaymentSelectorProps> = ({
  destinationType,
  paymentMethod,
  onSelectMethod,
  capabilities,
  storeSettings,
  walletNumber,
  onWalletNumberChange,
  transactionId,
  onTransactionIdChange,
  copiedField,
  onCopy,
}) => {
  const cardEnabled = Boolean(capabilities?.onlineCardGateway?.enabled);
  const walletAccountNumber =
    storeSettings?.easypaisaNumber || capabilities?.easypaisa?.accountNumber || '0334-6565636';
  const walletAccountTitle =
    storeSettings?.easypaisaTitle || capabilities?.easypaisa?.accountTitle || 'Haji Niaz Ahmad';

  const methods: Array<{
    id: PaymentMethod;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    disabled?: boolean;
    badge?: string;
  }> = [
    {
      id: 'Cash on Delivery',
      title: 'Cash on Delivery (COD)',
      subtitle:
        destinationType === 'domestic'
          ? 'Pay courier in PKR upon parcel arrival across Pakistan'
          : 'Not available for international DHL/Skynet dispatches',
      icon: <Banknote className="w-4 h-4 text-[#D4AF37]" />,
      disabled: destinationType === 'international',
    },
    {
      id: 'EasyPaisa',
      title: 'EasyPaisa Mobile Wallet',
      subtitle: `Send to ${walletAccountNumber} (${walletAccountTitle}) — Store-verified TID`,
      icon: <Smartphone className="w-4 h-4 text-emerald-400" />,
    },
    {
      id: 'JazzCash',
      title: 'JazzCash Mobile Wallet',
      subtitle: `Send to ${storeSettings?.jazzcashNumber || '0334-6565636'} — Store-verified TID`,
      icon: <Smartphone className="w-4 h-4 text-red-400" />,
    },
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
        : 'Card gateway merchant credentials are not active on this server — select another method above',
      icon: <CreditCard className="w-4 h-4 text-[#8C8478]" />,
      disabled: !cardEnabled,
      badge: cardEnabled ? 'Active' : 'Unavailable',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <h3 className="font-serif text-base font-bold text-[#F7F4EE] flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#D4AF37]" />
          <span>2. Select Payment Method</span>
        </h3>
      </div>

      <div className="space-y-2">
        {methods.map((m) => {
          const isSelected = paymentMethod === m.id;
          return (
            <button
              key={m.id}
              type="button"
              disabled={m.disabled}
              onClick={() => onSelectMethod(m.id)}
              className={`w-full p-3.5 border text-left transition-all flex items-start justify-between gap-3 ${
                m.disabled
                  ? 'bg-[#0B0B0F] border-white/5 text-[#8C8478] opacity-60 cursor-not-allowed'
                  : isSelected
                  ? 'bg-[#14141A] border-[#D4AF37] ring-1 ring-[#D4AF37]'
                  : 'bg-[#121216] border-white/15 hover:border-[#D4AF37]/60'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="mt-0.5 shrink-0">{m.icon}</div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#F7F4EE]">{m.title}</span>
                    {m.badge && (
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 border ${
                          cardEnabled
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-[#0B0B0F] text-[#8C8478] border-white/10'
                        }`}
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
        })}
      </div>

      {/* Instructions & TID Fields for EasyPaisa / JazzCash / Direct Bank Transfer */}
      {(paymentMethod === 'EasyPaisa' ||
        paymentMethod === 'JazzCash' ||
        paymentMethod === 'Direct Bank Transfer') && (
        <div className="p-4 bg-[#121216] border border-[#D4AF37]/40 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <span className="font-bold text-[#F7F4EE]">
              {paymentMethod === 'Direct Bank Transfer'
                ? 'Store IBFT / Raast Desk Details'
                : `${paymentMethod} Official Store Account`}
            </span>
            <button
              type="button"
              onClick={() => onCopy(walletAccountNumber, 'store-acct')}
              className="px-2 py-1 bg-[#14141A] border border-white/15 hover:border-[#D4AF37] text-[11px] font-semibold text-[#F7F4EE] inline-flex items-center gap-1"
            >
              {copiedField === 'store-acct' ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3 text-[#D4AF37]" />
              )}
              <span>{copiedField === 'store-acct' ? 'Copied' : `Copy ${walletAccountNumber}`}</span>
            </button>
          </div>

          {paymentMethod === 'Direct Bank Transfer' ? (
            <p className="text-[11px] text-[#B8B0A2] leading-relaxed">
              Pay via <strong className="text-[#F7F4EE]">Raast ID: {walletAccountNumber}</strong> ({walletAccountTitle}) or ask our Paris Bazaar desk on WhatsApp (<strong className="text-[#D4AF37]">0334-6565636</strong>) for the Meezan / HBL account IBAN matching your city branch. Orders remain <em>Pending Verification</em> until confirmed by our accounts ledger.
            </p>
          ) : (
            <p className="text-[11px] text-[#B8B0A2] leading-relaxed">
              Send your order total to <strong className="text-[#D4AF37]">{walletAccountNumber}</strong> (Account Title: <strong className="text-[#F7F4EE]">{walletAccountTitle}</strong>) and enter the Transaction ID (TID) below for quick verification, or complete payment via WhatsApp confirmation.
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
                className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] font-mono focus:outline-none focus:border-[#D4AF37]"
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
                className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] font-mono focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>

          <div className="flex items-start gap-2 text-[11px] text-[#B8B0A2] pt-1">
            <AlertCircle className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
            <span>
              Your order is never auto-marked as Paid without staff or webhook verification.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
