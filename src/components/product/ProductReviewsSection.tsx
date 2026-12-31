import React, { useState } from 'react';
import { CheckCircle2, Filter, PenSquare, ShieldCheck, Star, X } from 'lucide-react';
import type { ProductReview } from '../../types';

interface RatingStats {
  averageRating: number;
  totalReviews: number;
  distribution: { 1: number; 2: number; 3: number; 4: number; 5: number };
}

interface ProductReviewsSectionProps {
  productId: string;
  stats: RatingStats;
  reviews: ProductReview[];
  defaultName?: string;
  isSubmittingReview: boolean;
  isLoadingReviews: boolean;
  hasMoreReviews: boolean;
  onLoadMoreReviews: () => void;
  onSubmitReview: (data: {
    productId: string;
    authorName: string;
    authorCity?: string;
    rating: number;
    title?: string;
    comment: string;
  }) => Promise<unknown>;
  onSuccessToast: (msg: string) => void;
}

export const ProductReviewsSection: React.FC<ProductReviewsSectionProps> = ({
  productId,
  stats,
  reviews,
  defaultName,
  isSubmittingReview,
  isLoadingReviews,
  hasMoreReviews,
  onLoadMoreReviews,
  onSubmitReview,
  onSuccessToast,
}) => {
  const [isReviewFormOpen, setIsReviewFormOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewHoverRating, setReviewHoverRating] = useState<number>(0);
  const [reviewName, setReviewName] = useState<string>('');
  const [reviewCity, setReviewCity] = useState<string>('Rawalpindi');
  const [reviewTitle, setReviewTitle] = useState<string>('');
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewSuccessMsg, setReviewSuccessMsg] = useState<string>('');
  const [reviewErrorMsg, setReviewErrorMsg] = useState<string>('');
  const [selectedStarFilter, setSelectedStarFilter] = useState<'all' | 5 | 4 | 3 | 2 | 1>('all');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewErrorMsg('');
    setReviewSuccessMsg('');

    if (reviewRating < 1 || reviewRating > 5) {
      setReviewErrorMsg('Please select a star rating between 1 and 5.');
      return;
    }

    const name = reviewName.trim() || defaultName || 'Customer';
    if (name.length < 2) {
      setReviewErrorMsg('Please enter your name (at least 2 characters).');
      return;
    }

    const comment = reviewComment.trim();
    if (comment.length < 6) {
      setReviewErrorMsg('Please write a brief review of at least 6 characters describing the fabric.');
      return;
    }

    try {
      await onSubmitReview({
        productId,
        authorName: name,
        authorCity: reviewCity.trim() || 'Rawalpindi',
        rating: reviewRating,
        title: reviewTitle.trim() || undefined,
        comment,
      });

      setReviewComment('');
      setReviewTitle('');
      setReviewSuccessMsg('Thank you. Your fabric review has been published.');
      onSuccessToast('Review submitted successfully.');
      setTimeout(() => {
        setIsReviewFormOpen(false);
        setReviewSuccessMsg('');
      }, 3000);
    } catch (err) {
      setReviewErrorMsg(err instanceof Error ? err.message : 'Failed to submit review. Please try again.');
    }
  };

  const filteredReviews = reviews.filter((r) =>
    selectedStarFilter === 'all' ? true : r.rating === selectedStarFilter
  );

  return (
    <div className="space-y-8 max-w-4xl">
      {/* Summary Header Card */}
      <div className="p-6 bg-[#0E0E13] border border-white/10">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          <div className="md:col-span-4 flex flex-col items-center md:items-start text-center md:text-left border-b md:border-b-0 md:border-r border-white/10 pb-6 md:pb-0 md:pr-6">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-4xl sm:text-5xl font-bold text-[#D4AF37] tabular-nums">
                {stats.averageRating.toFixed(1)}
              </span>
              <span className="text-xs text-[#B8B0A2] font-mono">/ 5.0</span>
            </div>
            <div className="flex items-center gap-1 my-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={`w-4 h-4 ${
                    star <= Math.round(stats.averageRating)
                      ? 'fill-[#D4AF37] text-[#D4AF37]'
                      : 'text-white/20'
                  }`}
                />
              ))}
            </div>
            <p className="text-xs text-[#B8B0A2] font-sans">
              Based on <strong className="text-[#F7F4EE]">{stats.totalReviews}</strong> customer reviews
            </p>
            <div className="mt-3 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] font-semibold text-[#E8D5A7] bg-[#14141A] px-2.5 py-1 border border-[#D4AF37]/30">
              <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span>Patron Feedback Archive</span>
            </div>
          </div>

          <div className="md:col-span-5 space-y-2">
            {([5, 4, 3, 2, 1] as const).map((star) => {
              const count = stats.distribution[star] || 0;
              const pct = stats.totalReviews > 0 ? Math.round((count / stats.totalReviews) * 100) : 0;
              return (
                <button
                  key={star}
                  type="button"
                  onClick={() => setSelectedStarFilter(selectedStarFilter === star ? 'all' : star)}
                  className="w-full flex items-center gap-2.5 text-xs text-left group hover:opacity-90"
                >
                  <span className="w-12 text-[#B8B0A2] font-medium shrink-0 group-hover:text-[#D4AF37]">
                    {star} Star{star > 1 ? 's' : ''}
                  </span>
                  <div className="flex-1 h-2 bg-[#14141A] border border-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#D4AF37] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-8 text-right font-mono text-[11px] text-[#B8B0A2] tabular-nums">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="md:col-span-3 flex flex-col justify-center items-center md:items-end text-center md:text-right border-t md:border-t-0 border-white/10 pt-6 md:pt-0">
            <p className="text-xs text-[#B8B0A2] mb-3 max-w-[200px]">
              Purchased this fabric? Share your tailoring and wear experience.
            </p>
            <button
              type="button"
              onClick={() => {
                setIsReviewFormOpen(!isReviewFormOpen);
                setReviewErrorMsg('');
                setReviewSuccessMsg('');
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] uppercase tracking-[0.16em] font-bold transition-colors"
            >
              <PenSquare className="w-3.5 h-3.5" />
              <span>{isReviewFormOpen ? 'Close Form' : 'Write a Review'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Review Submission Form */}
      {isReviewFormOpen && (
        <div className="p-6 bg-[#0E0E13] border border-[#D4AF37]/40 transition-all">
          <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE]">Write Your Customer Review</h3>
              <p className="text-xs text-[#B8B0A2] mt-0.5">
                Share your feedback on fabric texture, stitching fall, and wash quality.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsReviewFormOpen(false)}
              className="text-[#B8B0A2] hover:text-[#D4AF37] p-1"
              aria-label="Close review form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#F7F4EE] mb-1.5">
                Overall Rating (1 to 5 Stars) *
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                {[1, 2, 3, 4, 5].map((star) => {
                  const activeScore = reviewHoverRating || reviewRating;
                  const isFilled = star <= activeScore;
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setReviewRating(star)}
                      onMouseEnter={() => setReviewHoverRating(star)}
                      onMouseLeave={() => setReviewHoverRating(0)}
                      className="p-1 focus:outline-none"
                      aria-label={`Rate ${star} star`}
                    >
                      <Star
                        className={`w-6 h-6 ${
                          isFilled ? 'fill-[#D4AF37] text-[#D4AF37]' : 'text-white/20'
                        }`}
                      />
                    </button>
                  );
                })}
                <span className="text-xs font-medium text-[#D4AF37] ml-2 font-sans">
                  {(reviewHoverRating || reviewRating) === 5 && '5 Stars — Outstanding Quality & Drape'}
                  {(reviewHoverRating || reviewRating) === 4 && '4 Stars — Very Good Fabric'}
                  {(reviewHoverRating || reviewRating) === 3 && '3 Stars — Standard Fabric'}
                  {(reviewHoverRating || reviewRating) === 2 && '2 Stars — Below Expectations'}
                  {(reviewHoverRating || reviewRating) === 1 && '1 Star — Needs Improvement'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#F7F4EE] mb-1">Your Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Tariq Mehmood"
                  value={reviewName}
                  onChange={(e) => setReviewName(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#F7F4EE] mb-1">City *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Rawalpindi, Lahore, Islamabad"
                  value={reviewCity}
                  onChange={(e) => setReviewCity(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F7F4EE] mb-1">
                Review Headline (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Pure Boski — excellent sheen, weight, and drape"
                value={reviewTitle}
                onChange={(e) => setReviewTitle(e.target.value)}
                className="w-full px-3 py-2.5 text-xs bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F7F4EE] mb-1">
                Fabric Review &amp; Tailoring Feedback *
              </label>
              <textarea
                required
                rows={4}
                placeholder="Tell fellow patrons about the fabric handfeel, wash results, color stability, drape, or stitching experience..."
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                className="w-full px-3 py-2.5 text-xs bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:border-[#D4AF37] focus:outline-none leading-relaxed"
              />
            </div>

            {reviewErrorMsg && (
              <div className="p-3 bg-red-500/15 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
                <X className="w-4 h-4 shrink-0" />
                <span>{reviewErrorMsg}</span>
              </div>
            )}

            {reviewSuccessMsg && (
              <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{reviewSuccessMsg}</span>
              </div>
            )}

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={isSubmittingReview}
                className="px-6 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] uppercase tracking-[0.16em] font-bold transition-colors disabled:opacity-50"
              >
                {isSubmittingReview ? 'Submitting...' : 'Submit Review'}
              </button>
              <button
                type="button"
                onClick={() => setIsReviewFormOpen(false)}
                className="px-4 py-2.5 border border-white/20 text-xs text-[#B8B0A2] hover:text-[#F7F4EE] hover:border-[#D4AF37]"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Star Filter Chips */}
      <div className="flex flex-wrap items-center gap-2 pt-2 pb-3 border-b border-white/10">
        <span className="text-xs font-medium text-[#B8B0A2] flex items-center gap-1.5 mr-2">
          <Filter className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>Filter:</span>
        </span>
        <button
          type="button"
          onClick={() => setSelectedStarFilter('all')}
          className={`px-3 py-1.5 text-xs font-semibold border transition-colors ${
            selectedStarFilter === 'all'
              ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37]'
              : 'bg-[#0E0E13] text-[#B8B0A2] border-white/15 hover:border-[#D4AF37] hover:text-[#F7F4EE]'
          }`}
        >
          All ({stats.totalReviews})
        </button>
        {([5, 4, 3, 2, 1] as const).map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => setSelectedStarFilter(star)}
            className={`px-3 py-1.5 text-xs font-semibold border transition-colors ${
              selectedStarFilter === star
                ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37]'
                : 'bg-[#0E0E13] text-[#B8B0A2] border-white/15 hover:border-[#D4AF37] hover:text-[#F7F4EE]'
            }`}
          >
            {star} ★ ({stats.distribution[star] || 0})
          </button>
        ))}
      </div>

      {/* Review List */}
      <div className="space-y-4">
        {filteredReviews.map((rev) => (
          <div key={rev.id} className="p-5 bg-[#0E0E13] border border-white/10 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-xs text-[#F7F4EE]">
                  {rev.authorName} {rev.authorCity && `· ${rev.authorCity}`}
                </span>
                {rev.verifiedBuyer && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#E8D5A7] bg-[#14141A] px-2 py-0.5 border border-[#D4AF37]/30">
                    <CheckCircle2 className="w-3 h-3 text-[#D4AF37]" />
                    <span>Verified Buyer</span>
                  </span>
                )}
              </div>
              <span className="text-[11px] text-[#8C8478] font-mono">
                {new Date(rev.createdAt).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-3.5 h-3.5 ${
                      star <= rev.rating ? 'fill-[#D4AF37] text-[#D4AF37]' : 'text-white/20'
                    }`}
                  />
                ))}
              </div>
              {rev.title && <h4 className="font-serif text-sm text-[#F7F4EE]">{rev.title}</h4>}
            </div>

            <p className="text-xs text-[#C8C0B2] leading-relaxed font-sans">{rev.comment}</p>
          </div>
        ))}

        {filteredReviews.length === 0 && (
          <div className="p-8 text-center bg-[#0E0E13] border border-white/10 text-xs text-[#B8B0A2]">
            {isLoadingReviews
              ? 'Loading customer reviews...'
              : `No customer reviews found matching ${
                  selectedStarFilter === 'all' ? 'this article' : `${selectedStarFilter} star rating`
                }.`}
          </div>
        )}

        {hasMoreReviews && (
          <div className="pt-2 text-center">
            <button
              type="button"
              disabled={isLoadingReviews}
              onClick={onLoadMoreReviews}
              className="px-6 py-2.5 bg-transparent border border-[#D4AF37]/50 hover:bg-[#D4AF37] hover:text-[#060608] text-xs font-bold uppercase tracking-[0.16em] text-[#D4AF37] transition-colors disabled:opacity-50"
            >
              {isLoadingReviews ? 'Loading Reviews...' : 'Load Older Reviews'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
