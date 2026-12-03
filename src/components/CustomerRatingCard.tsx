"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, Star } from "lucide-react";

const QUICK_TAGS = ["Cepat", "Hasil Tajam", "Ramah", "Harga Pas", "Rapi"];

interface CustomerRatingCardProps {
  jobCode: string;
  shopName: string;
  initialScore?: number | null;
  initialTags?: string | null;
  initialComment?: string | null;
  onRated?: (data: {
    ratingScore: number;
    ratingTags: string | null;
    ratingComment: string | null;
  }) => void;
}

export function CustomerRatingCard({
  jobCode,
  shopName,
  initialScore,
  initialTags,
  initialComment,
  onRated,
}: CustomerRatingCardProps) {
  const [submittedScore, setSubmittedScore] = useState<number | null>(
    initialScore ?? null
  );
  const [submittedTags, setSubmittedTags] = useState<string | null>(
    initialTags ?? null
  );
  const [submittedComment, setSubmittedComment] = useState<string | null>(
    initialComment ?? null
  );

  const [score, setScore] = useState<number>(5);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (submittedScore) {
    const tagsArr = submittedTags ? submittedTags.split(",").filter(Boolean) : [];
    return (
      <div className="mt-4 rounded-xl border border-[#16a34a]/25 bg-[#16a34a]/8 p-4 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803d]">
            <CheckCircle2 className="h-4 w-4" strokeWidth={1.7} />
            <span>Terima kasih atas penilaian Anda!</span>
          </span>
          <span className="inline-flex items-center gap-0.5 text-amber-500">
            {Array.from({ length: 5 }).map((_, i) => (
              <Star
                key={i}
                className={`h-3.5 w-3.5 ${
                  i < submittedScore ? "fill-amber-400 text-amber-500" : "text-[#1f1b16]/15"
                }`}
              />
            ))}
          </span>
        </div>
        {tagsArr.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {tagsArr.map((t) => (
              <span
                key={t}
                className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-[#15803d]"
              >
                {t}
              </span>
            ))}
          </div>
        )}
        {submittedComment && (
          <p className="mt-1.5 text-[11px] text-[#5e554a]">
            &ldquo;{submittedComment}&rdquo;
          </p>
        )}
      </div>
    );
  }

  function toggleTag(tag: string) {
    setSelectedTags((prev) =>
      prev.includes(tag)
        ? prev.filter((t) => t !== tag)
        : prev.length < 4
        ? [...prev, tag]
        : prev
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/jobs/${encodeURIComponent(jobCode)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RATE",
          score,
          tags: selectedTags,
          comment: comment.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal mengirim penilaian.");
      } else {
        setSubmittedScore(data.ratingScore);
        setSubmittedTags(data.ratingTags);
        setSubmittedComment(data.ratingComment);
        onRated?.({
          ratingScore: data.ratingScore,
          ratingTags: data.ratingTags,
          ratingComment: data.ratingComment,
        });
      }
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-4 rounded-xl border border-amber-300/60 bg-amber-50/50 p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold text-[#1f1b16]">
            Puas dengan hasil cetak di {shopName}?
          </p>
          <p className="text-[11px] text-[#5e554a]">
            Penilaian Anda membantu pelanggan lain memilih mitra terbaik
          </p>
        </div>

        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setScore(n)}
              aria-label={`Beri ${n} bintang`}
              className="cursor-pointer p-0.5 transition-transform hover:scale-110"
            >
              <Star
                className={`h-5 w-5 ${
                  n <= score
                    ? "fill-amber-400 text-amber-500"
                    : "text-[#1f1b16]/20"
                }`}
              />
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUICK_TAGS.map((tag) => {
          const active = selectedTags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => toggleTag(tag)}
              className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                active
                  ? "border-[#1f1b16] bg-[#1f1b16] text-white"
                  : "border-[#1f1b16]/15 bg-white text-[#5e554a] hover:border-[#1f1b16]/40"
              }`}
            >
              {tag}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          maxLength={160}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Tulis ulasan singkat (opsional)..."
          className="h-9 flex-1 rounded-lg border border-[#1f1b16]/15 bg-white px-3 text-xs outline-none focus:border-[#1f1b16]"
        />
        <button
          type="submit"
          disabled={busy}
          className="btn-action inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#d9381e] px-4 text-xs font-medium text-white hover:bg-[#be2e17] disabled:opacity-60"
        >
          {busy ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Mengirim...</span>
            </>
          ) : (
            <span>Kirim Penilaian</span>
          )}
        </button>
      </div>

      {error && (
        <p className="mt-2 text-[11px] font-medium text-[#dc2626]">{error}</p>
      )}
    </form>
  );
}
