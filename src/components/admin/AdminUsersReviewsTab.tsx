import React, { useMemo, useState } from 'react';
import { CheckCircle2, Mail, Search, ShoppingBag, Star, Trash2, Users } from 'lucide-react';
import type { Order } from '../../types';
import type { NewsletterSubscriber, ProductReview } from '../../types';
import type { PatronProfile } from '../../context/AuthContext';

interface AdminUsersReviewsTabProps {
  orders: Order[];
  registeredUsers: PatronProfile[];
  reviews: ProductReview[];
  subscribers: NewsletterSubscriber[];
  onToggleVerifyReview?: (reviewId: string, verified: boolean) => Promise<void>;
  onDeleteReview?: (reviewId: string) => Promise<void>;
}

export const AdminUsersReviewsTab: React.FC<AdminUsersReviewsTabProps> = ({
  orders,
  registeredUsers,
  reviews,
  subscribers,
  onToggleVerifyReview,
  onDeleteReview,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const checkoutClients = useMemo(() => {
    const map = new Map<
      string,
      { fullName: string; phone: string; city: string; orderCount: number; lastMethod: string }
    >();
    orders.forEach((o) => {
      const key = `${o.customer.fullName.toLowerCase()}::${o.customer.phone}`;
      const existing = map.get(key);
      if (existing) {
        existing.orderCount += 1;
      } else {
        map.set(key, {
          fullName: o.customer.fullName,
          phone: o.customer.phone,
          city: o.customer.city,
          orderCount: 1,
          lastMethod: o.paymentMethod,
        });
      }
    });
    const list = Array.from(map.values());
    const q = searchQuery.toLowerCase().trim();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.fullName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q)
    );
  }, [orders, searchQuery]);

  const avgRating =
    reviews.length > 0
      ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1)
      : '5.0';

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
        <div className="bg-[#0E0E13] border border-white/10 p-4">
          <div className="flex items-center justify-between text-[#B8B0A2] uppercase font-semibold mb-1">
            <span>Checkout Customers</span>
            <ShoppingBag className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#F7F4EE]">{checkoutClients.length}</p>
        </div>
        <div className="bg-[#0E0E13] border border-white/10 p-4">
          <div className="flex items-center justify-between text-[#B8B0A2] uppercase font-semibold mb-1">
            <span>Registered Profiles</span>
            <Users className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#F7F4EE]">{registeredUsers.length}</p>
        </div>
        <div className="bg-[#0E0E13] border border-white/10 p-4">
          <div className="flex items-center justify-between text-[#B8B0A2] uppercase font-semibold mb-1">
            <span>Average Rating</span>
            <Star className="w-4 h-4 text-[#D4AF37] fill-[#D4AF37]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#F7F4EE]">{avgRating} / 5.0</p>
        </div>
        <div className="bg-[#0E0E13] border border-white/10 p-4">
          <div className="flex items-center justify-between text-[#B8B0A2] uppercase font-semibold mb-1">
            <span>Newsletter List</span>
            <Mail className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#F7F4EE]">{subscribers.length}</p>
        </div>
      </div>

      {/* Checkout Patrons Table */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
          <h3 className="font-serif text-base font-bold text-[#F7F4EE]">
            Customer Directory ({checkoutClients.length})
          </h3>
          <div className="relative sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#8C8478] absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search patrons..."
              className="w-full pl-8 pr-3 py-1.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>

        {checkoutClients.length === 0 ? (
          <p className="text-[#8C8478] py-6 text-center">No customer orders recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left min-w-[580px]">
              <thead className="bg-[#121216] border-b border-white/10 text-[10px] uppercase text-[#B8B0A2]">
                <tr>
                  <th className="py-2.5 px-3">Full Name</th>
                  <th className="py-2.5 px-3">Phone / WhatsApp</th>
                  <th className="py-2.5 px-3">City</th>
                  <th className="py-2.5 px-3">Orders</th>
                  <th className="py-2.5 px-3">Last Method</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {checkoutClients.map((c) => (
                  <tr key={`${c.fullName}-${c.phone}`} className="hover:bg-[#14141A]/70">
                    <td className="py-2.5 px-3 font-semibold text-[#F7F4EE]">{c.fullName}</td>
                    <td className="py-2.5 px-3 font-mono text-[#B8B0A2]">{c.phone}</td>
                    <td className="py-2.5 px-3 text-[#B8B0A2]">{c.city}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-[#D4AF37]">{c.orderCount}</td>
                    <td className="py-2.5 px-3 text-[#B8B0A2]">{c.lastMethod}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reviews & Newsletter */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-3">
          <h4 className="font-serif text-base font-bold text-[#F7F4EE] border-b border-white/10 pb-2">
            Recent Customer Reviews ({reviews.length})
          </h4>
          {reviews.length === 0 ? (
            <p className="text-[#8C8478] py-4">No reviews submitted yet.</p>
          ) : (
            <div className="divide-y divide-white/10 max-h-64 overflow-y-auto">
              {reviews.map((rev) => (
                <div key={rev.id} className="py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <strong className="text-[#F7F4EE] truncate">{rev.authorName}</strong>
                      {rev.verifiedBuyer && (
                        <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          Verified
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[#D4AF37] font-bold shrink-0">★ {rev.rating}/5</span>
                  </div>
                  <p className="text-[#B8B0A2]">{rev.comment}</p>
                  {(onToggleVerifyReview || onDeleteReview) && (
                    <div className="flex items-center gap-2 pt-0.5">
                      {onToggleVerifyReview && (
                        <button
                          type="button"
                          onClick={() => void onToggleVerifyReview(rev.id, !rev.verifiedBuyer)}
                          className="text-[10px] font-semibold px-2 py-0.5 border border-white/15 hover:border-[#D4AF37] text-[#F7F4EE] inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3 h-3 text-[#D4AF37]" />
                          <span>{rev.verifiedBuyer ? 'Unverify' : 'Verify'}</span>
                        </button>
                      )}
                      {onDeleteReview && (
                        <button
                          type="button"
                          onClick={() => void onDeleteReview(rev.id)}
                          className="text-[10px] font-semibold px-2 py-0.5 border border-red-500/30 hover:bg-red-500/15 text-red-300 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-3">
          <h4 className="font-serif text-base font-bold text-[#F7F4EE] border-b border-white/10 pb-2">
            Newsletter Subscribers ({subscribers.length})
          </h4>
          {subscribers.length === 0 ? (
            <p className="text-[#8C8478] py-4">No newsletter subscribers yet.</p>
          ) : (
            <div className="divide-y divide-white/10 max-h-64 overflow-y-auto">
              {subscribers.map((sub) => (
                <div key={sub.email} className="py-2 flex items-center justify-between">
                  <span className="font-mono text-[#F7F4EE]">{sub.email}</span>
                  <span className="text-[11px] text-[#8C8478]">
                    {new Date(sub.subscribedAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
