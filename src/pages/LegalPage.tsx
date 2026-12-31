import React, { useState } from 'react';
import {
  ShieldCheck,
  FileText,
  Cookie,
  Lock,
  Phone,
  Printer,
  Truck,
} from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';
import { Breadcrumbs } from '../components/Breadcrumbs';

export type PolicyTab = 'privacy' | 'terms' | 'cookies' | 'refund';

interface LegalPageProps {
  initialTab?: PolicyTab;
}

export const LegalPage: React.FC<LegalPageProps> = ({ initialTab = 'privacy' }) => {
  const { navigateTo, currentPage } = useNavigation();

  const resolveTab = (): PolicyTab => {
    if (currentPage === 'privacy') return 'privacy';
    if (currentPage === 'terms') return 'terms';
    if (currentPage === 'cookies') return 'cookies';
    if (currentPage === 'refund') return 'refund';
    return initialTab;
  };

  const [activeTab, setActiveTab] = useState<PolicyTab>(resolveTab());

  React.useEffect(() => {
    if (currentPage === 'privacy' || currentPage === 'terms' || currentPage === 'cookies' || currentPage === 'refund') {
      setActiveTab(currentPage);
    }
  }, [currentPage]);

  const handleTabChange = (tab: PolicyTab) => {
    setActiveTab(tab);
    navigateTo(tab);
  };

  const triggerCookieModal = () => {
    window.dispatchEvent(new CustomEvent('openCookieSettings'));
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="w-full bg-[#060608] min-h-screen py-10 sm:py-14 font-sans text-[#F7F4EE]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Breadcrumb & Legal Header */}
        <div className="border-b border-white/10 pb-6">
          <div className="mb-4">
            <Breadcrumbs
              items={[
                { name: 'Home', path: '/', page: 'home' as const },
                {
                  name:
                    activeTab === 'privacy'
                      ? 'Privacy Policy (DPDP)'
                      : activeTab === 'terms'
                      ? 'Terms & Conditions'
                      : activeTab === 'cookies'
                      ? 'Cookies Policy'
                      : 'Fabric Order Policy',
                  path:
                    activeTab === 'privacy'
                      ? '/privacy-policy'
                      : activeTab === 'terms'
                      ? '/terms-and-conditions'
                      : activeTab === 'cookies'
                      ? '/cookie-policy'
                      : '/refund-policy',
                },
              ]}
            />
          </div>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-300 mb-2">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Verified Legal Framework · DPDP Act Compliant</span>
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE] tracking-tight">
                Customer Trust &amp; Legal Governance
              </h1>
              <p className="text-xs sm:text-sm text-[#B8B0A2] font-sans mt-1.5 max-w-2xl leading-relaxed">
                Niaz Cloth House (Established 1970, Shop # 166-C, Paris Bazaar, Rawalpindi). Transparent, consumer-first legal agreements, data protection disclosures, and customer service commitments.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handlePrint}
                className="px-3.5 py-2.5 bg-[#0E0E13] border border-white/15 hover:border-[#D4AF37] text-xs font-semibold text-[#F7F4EE] flex items-center gap-1.5 transition-colors"
                title="Print policy document"
              >
                <Printer className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Print Document</span>
              </button>

              <button
                type="button"
                onClick={triggerCookieModal}
                className="px-4 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.12em] flex items-center gap-1.5 transition-colors"
              >
                <Cookie className="w-3.5 h-3.5" />
                <span>Cookie Settings</span>
              </button>
            </div>
          </div>
        </div>

        {/* 4-Tab Navigation Selector */}
        <nav
          aria-label="Policy Navigation Tabs"
          className="flex flex-wrap items-center border-b border-white/10 gap-x-2 gap-y-1 sm:gap-x-6"
        >
          <button
            type="button"
            onClick={() => handleTabChange('privacy')}
            className={`pb-3 px-2 text-xs sm:text-sm font-semibold border-b-2 flex items-center gap-1.5 sm:gap-2 transition-colors ${
              activeTab === 'privacy'
                ? 'border-[#D4AF37] text-[#D4AF37]'
                : 'border-transparent text-[#8C8478] hover:text-[#F7F4EE]'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0" />
            <span>Privacy Policy (DPDP)</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('terms')}
            className={`pb-3 px-2 text-xs sm:text-sm font-semibold border-b-2 flex items-center gap-1.5 sm:gap-2 transition-colors ${
              activeTab === 'terms'
                ? 'border-[#D4AF37] text-[#D4AF37]'
                : 'border-transparent text-[#8C8478] hover:text-[#F7F4EE]'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Terms &amp; Conditions (T&amp;C)</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('cookies')}
            className={`pb-3 px-2 text-xs sm:text-sm font-semibold border-b-2 flex items-center gap-1.5 sm:gap-2 transition-colors ${
              activeTab === 'cookies'
                ? 'border-[#D4AF37] text-[#D4AF37]'
                : 'border-transparent text-[#8C8478] hover:text-[#F7F4EE]'
            }`}
          >
            <Cookie className="w-4 h-4 shrink-0" />
            <span>Cookies Policy</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('refund')}
            className={`pb-3 px-2 text-xs sm:text-sm font-semibold border-b-2 flex items-center gap-1.5 sm:gap-2 transition-colors ${
              activeTab === 'refund'
                ? 'border-[#D4AF37] text-[#D4AF37]'
                : 'border-transparent text-[#8C8478] hover:text-[#F7F4EE]'
            }`}
          >
            <Truck className="w-4 h-4 shrink-0" />
            <span>Order &amp; Dispatch Policy</span>
          </button>
        </nav>

        {/* TAB 1: PRIVACY POLICY */}
        {activeTab === 'privacy' && (
          <article className="space-y-8 bg-[#0E0E13] p-6 sm:p-10 border border-white/10">
            <header className="border-b border-white/10 pb-6 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                  DPDP Act (2023/2024 Standards)
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-[#0B0B0F] text-[#C8C0B2] border border-white/15 font-semibold">
                  Effective Date: October 2026
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-[#121216] text-[#B8B0A2] border border-white/10 font-semibold">
                  Document ID: NCH-PRIV-2026-v2
                </span>
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F7F4EE]">
                Privacy Policy &amp; Personal Data Governance
              </h2>
              <p className="text-xs text-[#B8B0A2]">
                Issued by Niaz Cloth House, operating from Shop # 166-C, Paris Bazaar, Rawalpindi, Pakistan.
              </p>
            </header>

            <div className="p-5 bg-[#0B0B0F] border border-[#D4AF37]/30 text-xs space-y-2 leading-relaxed text-[#C8C0B2]">
              <h3 className="font-semibold text-[#D4AF37] flex items-center gap-1.5 uppercase tracking-[0.14em] text-[11px]">
                <ShieldCheck className="w-4 h-4" />
                <span>Our Clear Privacy Commitment</span>
              </h3>
              <p>
                We do not sell, rent, or barter your personal contact information to any marketing broker, data harvester, or ad exchange. We collect only what is strictly necessary to fulfill your unstitched fabric order, provide courier Cash-on-Delivery delivery tracking, and provide direct customer support over WhatsApp or phone.
              </p>
            </div>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                1. Data Fiduciary &amp; Identity
              </h3>
              <p>
                For the purposes of the <strong className="text-[#F7F4EE]">Digital Personal Data Protection (DPDP) Act</strong>, the <strong className="text-[#F7F4EE]">General Data Protection Regulation (GDPR)</strong>, and Pakistani electronic commerce regulations, the Data Fiduciary (Controller) is:
              </p>
              <div className="p-4 bg-[#121216] border border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-sans">
                <div>
                  <span className="text-[#8C8478] block font-semibold text-[10px] uppercase tracking-[0.12em]">Legal Trade Entity:</span>
                  <strong className="text-[#F7F4EE]">Niaz Cloth House (Established 1970)</strong>
                </div>
                <div>
                  <span className="text-[#8C8478] block font-semibold text-[10px] uppercase tracking-[0.12em]">Registered Shop Address:</span>
                  <span className="text-[#F7F4EE]">Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Punjab 46000, Pakistan</span>
                </div>
                <div>
                  <span className="text-[#8C8478] block font-semibold text-[10px] uppercase tracking-[0.12em]">Official Helpline:</span>
                  <span className="font-mono text-[#D4AF37] font-bold">0334-6565636</span>
                </div>
                <div>
                  <span className="text-[#8C8478] block font-semibold text-[10px] uppercase tracking-[0.12em]">Official Privacy Email:</span>
                  <span className="text-[#F7F4EE]">privacy@niazcloth.ai.studio</span>
                </div>
              </div>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                2. Categories of Personal Data Collected (Data Minimization Principle)
              </h3>
              <p>
                In strict adherence to the principle of <em>Data Minimization</em>, we exclusively collect personal details that you voluntarily submit for legitimate transactional purposes:
              </p>
              <ul className="list-disc list-inside space-y-1.5 pl-2">
                <li>
                  <strong className="text-[#F7F4EE]">Customer Identity &amp; Delivery Information:</strong> Full name, physical courier delivery address, postal code, and city within Pakistan.
                </li>
                <li>
                  <strong className="text-[#F7F4EE]">Direct Contact Coordinates:</strong> Mobile phone number (used for courier delivery dispatch calls and Cash-on-Delivery confirmation) and WhatsApp number (for order status alerts and inquiry responses).
                </li>
                <li>
                  <strong className="text-[#F7F4EE]">Transaction &amp; Ledger Records:</strong> Unstitched fabric article codes, order value in PKR, payment mode (Cash-on-Delivery, EasyPaisa, or JazzCash), and courier dispatch tracking numbers.
                </li>
                <li>
                  <strong className="text-[#F7F4EE]">Technical Session Data:</strong> Ephemeral session tokens, shopping bag state, and cookie consent preferences stored locally in your browser.
                </li>
              </ul>
              <div className="p-3.5 bg-[#0B0B0F] border border-[#D4AF37]/30 text-[#F7F4EE] text-xs">
                <strong className="text-[#D4AF37]">What We Never Collect:</strong> We never collect sensitive personal information, biometric data, religious beliefs, or credit/debit card numbers. All mobile payments (EasyPaisa/JazzCash) are completed directly within your own banking app.
              </div>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                3. Lawful Basis for Processing
              </h3>
              <p>Under the DPDP framework, we process your personal data under the following legitimate grounds:</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-4 bg-[#121216] border border-white/10">
                  <strong className="text-[#D4AF37] block mb-1 uppercase tracking-[0.1em] text-[10px]">Contractual Fulfillment</strong>
                  <p className="text-[#B8B0A2]">Processing necessary to package, dispatch, and deliver your unstitched suits via national courier services.</p>
                </div>
                <div className="p-4 bg-[#121216] border border-white/10">
                  <strong className="text-[#D4AF37] block mb-1 uppercase tracking-[0.1em] text-[10px]">Explicit Consent</strong>
                  <p className="text-[#B8B0A2]">Where you opt-in to WhatsApp customer support or accept functional and analytical cookie preferences.</p>
                </div>
                <div className="p-4 bg-[#121216] border border-white/10">
                  <strong className="text-[#D4AF37] block mb-1 uppercase tracking-[0.1em] text-[10px]">Statutory Compliance</strong>
                  <p className="text-[#B8B0A2]">Maintaining tax, invoice, and commercial records in accordance with Pakistani commercial statutes.</p>
                </div>
              </div>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                4. Your Rights as a Data Principal
              </h3>
              <p>As a valued customer and Data Principal, you possess clear rights over your personal data:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-4 bg-[#121216] border border-white/10 space-y-1">
                  <strong className="text-[#F7F4EE] block font-serif text-sm">Right to Access &amp; Summary</strong>
                  <p className="text-[#B8B0A2]">You may request a digital copy of all personal records and order histories held by Niaz Cloth House.</p>
                </div>
                <div className="p-4 bg-[#121216] border border-white/10 space-y-1">
                  <strong className="text-[#F7F4EE] block font-serif text-sm">Right to Correction &amp; Rectification</strong>
                  <p className="text-[#B8B0A2]">You may update incorrect delivery addresses, phone numbers, or account profiles at any time.</p>
                </div>
                <div className="p-4 bg-[#121216] border border-white/10 space-y-1">
                  <strong className="text-[#F7F4EE] block font-serif text-sm">Right to Erasure (&lsquo;Right to be Forgotten&rsquo;)</strong>
                  <p className="text-[#B8B0A2]">You may demand the complete deletion of your customer profile, order history, and contact data once fulfillment is finalized.</p>
                </div>
                <div className="p-4 bg-[#121216] border border-white/10 space-y-1">
                  <strong className="text-[#F7F4EE] block font-serif text-sm">Right to Withdraw Consent</strong>
                  <p className="text-[#B8B0A2]">You may revoke consent for non-essential cookies or WhatsApp communication at any time with immediate effect.</p>
                </div>
              </div>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                5. Data Retention &amp; Cryptographic Security
              </h3>
              <p>We enforce technical and organizational safeguards:</p>
              <ul className="list-disc list-inside space-y-1 pl-2 text-xs">
                <li><strong className="text-[#F7F4EE]">SSL/TLS Encryption:</strong> All browser-to-server data transmissions are protected via 256-bit TLS encryption.</li>
                <li><strong className="text-[#F7F4EE]">Retention Schedule:</strong> Order records are archived for a maximum of 24 months to satisfy tax compliance, after which they are permanently expunged.</li>
                <li><strong className="text-[#F7F4EE]">Restricted Staff Access:</strong> Only authenticated staff members at Shop # 166-C, Paris Bazaar with verified role credentials can view dispatch manifests.</li>
              </ul>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed pt-2">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                6. Grievance Redressal &amp; Data Protection Officer
              </h3>
              <p>
                In compliance with DPDP provisions, Niaz Cloth House has appointed a dedicated Grievance Officer. If you have concerns, requests for data deletion, or compliance queries:
              </p>
              <div className="p-5 bg-[#121216] border border-white/10 space-y-2 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-[#8C8478] block uppercase text-[10px] font-semibold tracking-[0.12em]">Grievance Officer:</span>
                    <strong className="text-sm font-serif text-[#F7F4EE]">Muhammad Uzair Niaz</strong>
                  </div>
                  <div>
                    <span className="text-[#8C8478] block uppercase text-[10px] font-semibold tracking-[0.12em]">Designation:</span>
                    <span className="text-[#F7F4EE]">Data Protection Lead &amp; Customer Support</span>
                  </div>
                  <div>
                    <span className="text-[#8C8478] block uppercase text-[10px] font-semibold tracking-[0.12em]">Direct Email:</span>
                    <a href="mailto:grievance@niazcloth.ai.studio" className="text-[#D4AF37] font-semibold hover:underline">
                      grievance@niazcloth.ai.studio
                    </a>
                  </div>
                  <div>
                    <span className="text-[#8C8478] block uppercase text-[10px] font-semibold tracking-[0.12em]">Official Phone / WhatsApp:</span>
                    <span className="font-mono text-[#D4AF37] font-bold">0334-6565636</span>
                  </div>
                </div>
                <p className="text-[11px] text-[#B8B0A2] pt-3 border-t border-white/10">
                  <strong className="text-[#F7F4EE]">Statutory Response Timeline:</strong> All grievances are formally investigated and resolved within <strong className="text-[#F7F4EE]">7 business days</strong> of receipt.
                </p>
              </div>
            </section>
          </article>
        )}

        {/* TAB 2: TERMS & CONDITIONS */}
        {activeTab === 'terms' && (
          <article className="space-y-8 bg-[#0E0E13] p-6 sm:p-10 border border-white/10">
            <header className="border-b border-white/10 pb-6 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-[#0B0B0F] text-[#D4AF37] border border-[#D4AF37]/30 font-semibold">
                  Commercial Agreement
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-[#121216] text-[#B8B0A2] border border-white/10 font-semibold">
                  Effective: 2026 Season
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-[#121216] text-[#B8B0A2] border border-white/10 font-semibold">
                  Version 4.1
                </span>
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F7F4EE]">
                Terms &amp; Conditions of Sale
              </h2>
              <p className="text-xs text-[#B8B0A2]">
                Operating terms governing all retail unstitched fabric purchases from Niaz Cloth House.
              </p>
            </header>

            <div className="p-5 bg-[#0B0B0F] border border-[#D4AF37]/30 text-xs space-y-1.5 leading-relaxed text-[#C8C0B2]">
              <strong className="text-[#D4AF37] block font-semibold uppercase tracking-[0.14em] text-[11px]">
                Notice of Unstitched Fabric Nature (Not Tailor Made)
              </strong>
              <p>
                Niaz Cloth House specializes exclusively in pure, unstitched textile cuts. Our garments are supplied in standard raw bolts (generous 4.5m / 54-inch wide cuts for gentlemen and 3-piece complete fabrics for ladies). We do not provide tailoring or stitching services.
              </p>
            </div>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                1. Order Placement &amp; Telephonic / WhatsApp Verification
              </h3>
              <p>
                Orders placed via our website or directly through WhatsApp are subject to confirmation. Due to high demand for authentic unstitched pure Chinese Boski and Wash and Wear Suiting, our staff may contact you via WhatsApp or voice call at <strong className="text-[#F7F4EE]">0334-6565636</strong> to verify your delivery address before courier dispatch.
              </p>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                2. Pricing &amp; Approved Payment Gateways
              </h3>
              <ul className="list-disc list-inside space-y-1.5 pl-2 text-xs">
                <li><strong className="text-[#F7F4EE]">Currency:</strong> All prices are displayed and billed in Pakistani Rupees (PKR) inclusive of domestic packaging.</li>
                <li><strong className="text-[#F7F4EE]">Cash on Delivery (COD):</strong> Payable in cash upon parcel handover to courier delivery personnel nationwide across Pakistan.</li>
                <li>
                  <strong className="text-[#F7F4EE]">Digital Wallets:</strong> Verified merchant transfers to official accounts:
                  <ul className="list-none pl-4 pt-1 space-y-0.5 text-[11px] font-mono text-[#D4AF37]">
                    <li>• EasyPaisa Account: <strong>0334-6565636</strong> (Title: Muhammad Niaz)</li>
                    <li>• JazzCash Account: <strong>0334-6565636</strong> (Title: Muhammad Niaz)</li>
                  </ul>
                </li>
              </ul>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                3. Fabric Care Disclaimers &amp; Risk Disclosures
              </h3>
              <div className="space-y-2.5 text-xs">
                <div className="p-4 bg-[#0B0B0F] border border-[#D4AF37]/30">
                  <strong className="text-[#D4AF37] block font-semibold mb-1">
                    A. Natural Fiber Pre-Shrinkage (Tarr-Karna / Soaking Mandatory):
                  </strong>
                  <p className="text-[#C8C0B2] leading-relaxed">
                    Pure 100% natural cotton (Latha), handloom Khaddar, and raw spun Karandi fibers naturally contract upon initial moisture contact. Customers and tailors are strictly advised to soak the uncut fabric in clean water for at least 2 hours and air-dry in shade before scissors cut. Niaz Cloth House is not liable for shrinkage after stitching.
                  </p>
                </div>

                <div className="p-4 bg-[#121216] border border-white/10">
                  <strong className="text-[#F7F4EE] block font-semibold mb-1">
                    B. Digital Screen Hue &amp; Color Variance:
                  </strong>
                  <p className="text-[#B8B0A2] leading-relaxed">
                    While our textile photography is captured in calibrated daylight studios, minor 5% to 8% color shade variations may occur due to diverse display screen color temperatures (AMOLED, Retina, LCD).
                  </p>
                </div>
              </div>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                4. Image Copyright &amp; Intellectual Property Protection
              </h3>
              <p>
                All photographs, textile roll presentations, banners, brand wordmarks (&ldquo;Niaz Cloth House&rdquo;, &ldquo;Since 1970&rdquo;), product descriptions, and technical fabric specifications are proprietary intellectual property. Unauthorized downloading, commercial catalog copying, or scraping of these assets is legally actionable under the Copyright Ordinance of Pakistan.
              </p>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                5. Governing Law &amp; Jurisdiction
              </h3>
              <p>
                These Terms and Conditions are governed by and construed in accordance with the substantive laws of the Islamic Republic of Pakistan. Any legal proceedings or dispute resolutions shall be subject to the exclusive jurisdiction of the competent civil courts of <strong className="text-[#F7F4EE]">Rawalpindi, Punjab, Pakistan</strong>.
              </p>
            </section>
          </article>
        )}

        {/* TAB 3: COOKIES POLICY */}
        {activeTab === 'cookies' && (
          <article className="space-y-8 bg-[#0E0E13] p-6 sm:p-10 border border-white/10">
            <header className="border-b border-white/10 pb-6 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                  Granular User Control
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-[#0B0B0F] text-[#C8C0B2] border border-white/15 font-semibold">
                  Zero Third-Party Ad Trackers
                </span>
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F7F4EE]">
                Cookies &amp; Local Storage Policy
              </h2>
              <p className="text-xs text-[#B8B0A2]">
                Detailed disclosure of browser cookies, local web storage, and your privacy toggles.
              </p>
            </header>

            <div className="p-5 bg-[#0B0B0F] border border-[#D4AF37]/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <strong className="text-sm font-serif text-[#F7F4EE] block">Manage Your Cookie Preferences Now</strong>
                <p className="text-xs text-[#B8B0A2] mt-0.5">Toggle optional performance and functional cookies at any time.</p>
              </div>
              <button
                type="button"
                onClick={triggerCookieModal}
                className="px-4 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.12em] transition-colors shrink-0"
              >
                Open Cookie Settings
              </button>
            </div>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                1. What Are Cookies and Local Storage?
              </h3>
              <p>
                Cookies and browser local storage are small text packets saved to your device when visiting web domains. They allow our website to remember your unstitched suits inside your shopping cart as you navigate between Men&rsquo;s and Women&rsquo;s pages without losing your selection.
              </p>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                2. Categories of Cookies Used
              </h3>

              <div className="overflow-x-auto border border-white/10">
                <table className="min-w-full text-xs text-left">
                  <thead className="bg-[#0B0B0F] border-b border-white/10 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D4AF37]">
                    <tr>
                      <th className="py-3 px-4">Cookie Category</th>
                      <th className="py-3 px-4">Purpose &amp; Technical Usage</th>
                      <th className="py-3 px-4">Retention</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10 text-[#B8B0A2]">
                    <tr>
                      <td className="py-3 px-4 font-semibold text-[#F7F4EE]">Strictly Necessary</td>
                      <td className="py-3 px-4">Maintains cart items, shopping bag counts, checkout step state, and stores your privacy consent selection.</td>
                      <td className="py-3 px-4 font-mono text-[11px]">Session / 1 Year</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">Always Required</span>
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-semibold text-[#F7F4EE]">Functional Preferences</td>
                      <td className="py-3 px-4">Remembers your selected fabric weight filters (GSM), thread counts, and preferred seasonal category.</td>
                      <td className="py-3 px-4 font-mono text-[11px]">6 Months</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 bg-[#121216] text-[#C8C0B2] border border-white/15 text-[10px] font-semibold">User Opt-In</span>
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-semibold text-[#F7F4EE]">Performance &amp; Analytics</td>
                      <td className="py-3 px-4">Anonymized aggregate performance logs (catalog load speeds, UI responsiveness) with zero third-party data broker sharing.</td>
                      <td className="py-3 px-4 font-mono text-[11px]">30 Days</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 bg-[#121216] text-[#C8C0B2] border border-white/15 text-[10px] font-semibold">User Opt-In</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                3. Third-Party Embeds &amp; Sandboxed iframes
              </h3>
              <p>
                To help customers easily find our physical store at Shop # 166-C, Paris Bazaar, Rawalpindi, our Location page embeds an interactive Google Maps frame. We configure this embed with strict security:
              </p>
              <ul className="list-disc list-inside space-y-1 pl-2 text-xs">
                <li><code className="text-[#E8D5A7]">loading=&quot;lazy&quot;</code> to ensure no network calls occur until you scroll to the map.</li>
                <li><code className="text-[#E8D5A7]">referrerpolicy=&quot;no-referrer-when-downgrade&quot;</code> to prevent leaking browsing data.</li>
                <li>No advertising tracking scripts from social networks or data brokers are loaded.</li>
              </ul>
            </section>
          </article>
        )}

        {/* TAB 4: FABRIC ORDER & DISPATCH POLICY */}
        {activeTab === 'refund' && (
          <article className="space-y-8 bg-[#0E0E13] p-6 sm:p-10 border border-white/10">
            <header className="border-b border-white/10 pb-6 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-[#0B0B0F] text-[#D4AF37] border border-[#D4AF37]/30 font-semibold">
                  Fresh Cut Guarantee
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-[#121216] text-[#C8C0B2] border border-white/10 font-semibold">
                  Cash on Delivery &amp; Mobile Wallet
                </span>
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F7F4EE]">
                Fabric Order &amp; Delivery Policy
              </h2>
              <p className="text-xs text-[#B8B0A2]">
                Transparent guidance on custom-cut unstitched Pakistani textiles and courier dispatch.
              </p>
            </header>

            <div className="p-5 bg-[#0B0B0F] border border-[#D4AF37]/30 grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37] shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <strong className="block text-sm font-serif text-[#F7F4EE]">Authentic Yardage Guarantee</strong>
                  <p className="text-[#B8B0A2] mt-0.5">Every bolt cut is measured precisely with authentic unstitched yardage.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="p-2 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37] shrink-0">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <strong className="block text-sm font-serif text-[#F7F4EE]">Nationwide Courier Delivery</strong>
                  <p className="text-[#B8B0A2] mt-0.5">Dispatched across 200+ Pakistani cities with live courier tracking.</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="p-2 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37] shrink-0">
                  <Phone className="w-5 h-5" />
                </div>
                <div>
                  <strong className="block text-sm font-serif text-[#F7F4EE]">Direct Desk Support</strong>
                  <p className="text-[#B8B0A2] mt-0.5">Assistance via official WhatsApp (0334-6565636) for any delivery inquiries.</p>
                </div>
              </div>
            </div>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                1. Custom-Cut Unstitched Textile Terms (Final Sale)
              </h3>
              <p>
                All unstitched fabrics (Boski silk, Wash and Wear, Kamalia Khaddar, Karandi, and Lawn) are individually measured and cut from rolls specifically for your order. Because each piece is cut to custom customer orders:
              </p>
              <div className="p-4 bg-[#0B0B0F] border border-[#D4AF37]/30 text-[#F7F4EE] text-xs space-y-1.5">
                <strong className="font-semibold text-[#D4AF37] block">Custom-Cut Policy:</strong>
                <p className="text-[#C8C0B2]">
                  Once fabric is measured and cut from the wholesale bolt, returns, exchanges, and cancellations are not available. Please verify your selected fabric, yardage, color, and weight before confirming your order.
                </p>
              </div>

              <div className="p-4 bg-red-500/15 border border-red-500/30 text-red-300 text-xs space-y-2">
                <strong className="font-semibold block">Strict Exclusions:</strong>
                <ul className="list-disc list-inside space-y-1">
                  <li>No returns, exchanges, or refund claims once bolts are measured and cut from master rolls.</li>
                  <li>Fabrics that have been tailored, scissor-cut, soaked in water (tarr-karna), or washed.</li>
                  <li>Custom-cut bolts from wholesale master rolls are final sale.</li>
                </ul>
              </div>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                2. Transit Damage &amp; Discrepancy Replacement
              </h3>
              <div className="space-y-3 text-xs">
                <div className="p-4 bg-[#121216] border border-white/10 flex items-start gap-3">
                  <span className="w-6 h-6 bg-[#D4AF37] text-[#060608] flex items-center justify-center font-bold text-xs shrink-0">1</span>
                  <div>
                    <strong className="text-[#F7F4EE] block font-semibold">Immediate WhatsApp Notification (Within 24 Hours)</strong>
                    <p className="text-[#B8B0A2] mt-0.5">
                      In the rare event that your courier parcel arrives damaged or with an incorrect suit dispatched, message our Paris Bazaar desk at <strong className="text-[#F7F4EE]">0334-6565636</strong> within <strong className="text-[#F7F4EE]">24 hours</strong> of delivery with unboxing photos.
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-[#121216] border border-white/10 flex items-start gap-3">
                  <span className="w-6 h-6 bg-[#D4AF37] text-[#060608] flex items-center justify-center font-bold text-xs shrink-0">2</span>
                  <div>
                    <strong className="text-[#F7F4EE] block font-semibold">Prompt Exchange Dispatch</strong>
                    <p className="text-[#B8B0A2] mt-0.5">
                      Our dispatch team will immediately review your inquiry and arrange a complimentary replacement dispatch at zero additional courier cost to you.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-3 text-xs sm:text-sm text-[#C8C0B2] leading-relaxed">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] border-b border-white/10 pb-1.5">
                3. Courier Delivery &amp; Tracking
              </h3>
              <p className="text-xs text-[#B8B0A2]">
                Parcels are dispatched daily from our Paris Bazaar shop via trusted domestic couriers (TCS, Leopards, and PostEx). Standard transit duration is 2 to 4 working days across Pakistan. Customers receive a live tracking SMS upon shipment. Cash on Delivery (COD), EasyPaisa, and JazzCash payments are accepted.
              </p>
            </section>
          </article>
        )}

        {/* Bottom Contact & Verification Help Strip */}
        <div className="p-6 bg-[#0B0B0F] border border-[#D4AF37]/30 flex flex-col md:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37] shrink-0">
              <Phone className="w-5 h-5" />
            </div>
            <div>
              <span className="font-serif font-semibold text-base text-[#F7F4EE] block">
                Have questions about our policies or orders?
              </span>
              <p className="text-[#B8B0A2]">
                Call or WhatsApp our Paris Bazaar desk at <strong className="font-mono text-[#D4AF37]">0334-6565636</strong> (Monday to Sunday 10am-9pm).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <a
              href="/location"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('location');
              }}
              className="px-4 py-2.5 bg-[#0E0E13] border border-white/15 hover:border-[#D4AF37] text-[#F7F4EE] font-semibold transition-colors"
            >
              Visit Store at Shop # 166-C, Paris Bazaar
            </a>
            <a
              href="https://wa.me/923346565636?text=Hello%2C%20I%20have%20an%20inquiry%20regarding%20store%20policies."
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2.5 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] font-bold uppercase tracking-[0.1em] transition-colors"
            >
              WhatsApp Support
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
