import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface FeedbackPopupEventDetail {
  type: 'ok' | 'err';
  text: string;
  title?: string;
}

interface FeedbackPopupItem extends FeedbackPopupEventDetail {
  id: number;
}

export function showFeedbackPopup(type: 'ok' | 'err', text: string, title?: string): void {
  if (!text) return;
  window.dispatchEvent(
    new CustomEvent<FeedbackPopupEventDetail>('koperasi:feedback-popup', {
      detail: { type, text, title },
    })
  );
}

export const FeedbackPopupHost: React.FC = () => {
  const [items, setItems] = useState<FeedbackPopupItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());
  const seqRef = useRef(1);

  const dismiss = (id: number) => {
    const t = timersRef.current.get(id);
    if (t) {
      window.clearTimeout(t);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  useEffect(() => {
    const scheduleAutoDismiss = (id: number, type: 'ok' | 'err') => {
      const prevTimer = timersRef.current.get(id);
      if (prevTimer) window.clearTimeout(prevTimer);
      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setItems((prev) => prev.filter((it) => it.id !== id));
      }, type === 'err' ? 8500 : 6000);
      timersRef.current.set(id, timer);
    };

    const onFeedback = (ev: Event) => {
      const detail = (ev as CustomEvent<FeedbackPopupEventDetail>).detail;
      if (!detail || !detail.text) return;

      const nextId = seqRef.current++;
      setItems((prev) => {
        const filtered = prev.filter((it) => !(it.text === detail.text && it.type === detail.type));
        for (const removed of prev) {
          if (removed.text === detail.text && removed.type === detail.type) {
            const oldTimer = timersRef.current.get(removed.id);
            if (oldTimer) {
              window.clearTimeout(oldTimer);
              timersRef.current.delete(removed.id);
            }
          }
        }
        return [{ id: nextId, ...detail }, ...filtered].slice(0, 3);
      });
      scheduleAutoDismiss(nextId, detail.type);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setItems((prev) => {
          if (prev.length === 0) return prev;
          for (const it of prev) {
            const oldTimer = timersRef.current.get(it.id);
            if (oldTimer) {
              window.clearTimeout(oldTimer);
              timersRef.current.delete(it.id);
            }
          }
          return [];
        });
      }
    };

    window.addEventListener('koperasi:feedback-popup', onFeedback);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('koperasi:feedback-popup', onFeedback);
      window.removeEventListener('keydown', onKeyDown);
      for (const timer of timersRef.current.values()) {
        window.clearTimeout(timer);
      }
      timersRef.current.clear();
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="no-print fixed top-5 left-1/2 -translate-x-1/2 z-[70] w-[calc(100vw-2rem)] max-w-lg space-y-2.5 pointer-events-none"
    >
      {items.map((item) => (
        <div
          key={item.id}
          className={`pointer-events-auto rounded-lg border bg-white p-4 shadow-xl flex items-start gap-3 ${
            item.type === 'err'
              ? 'border-[#FECACA] border-l-4 border-l-[#991B1B]'
              : 'border-[#BFDBFE] border-l-4 border-l-[#1E3A8A]'
          }`}
        >
          {item.type === 'err' ? (
            <AlertCircle className="h-5 w-5 text-[#991B1B] shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="h-5 w-5 text-[#1E3A8A] shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <div className={`text-xs font-bold ${item.type === 'err' ? 'text-[#991B1B]' : 'text-[#1E3A8A]'}`}>
              {item.title || (item.type === 'err' ? 'Perhatian / Validasi Gagal' : 'Berhasil Diproses')}
            </div>
            <p className="mt-0.5 text-xs sm:text-sm leading-relaxed text-[#0F172A]">{item.text}</p>
          </div>
          <button
            type="button"
            aria-label="Tutup pesan"
            onClick={() => dismiss(item.id)}
            className="rounded-md p-1.5 text-[#475569] hover:bg-[#EFF4FA] hover:text-[#0F172A] transition-colors duration-150 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
