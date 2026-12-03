"use client";

import { useRef } from "react";
import { fileToImageDataUrl } from "@/lib/imageUpload";
import { useToast } from "@/components/Toast";

/** A small "upload / change / remove" control with a preview, for logos and favicons. */
export default function ImageField({
  label,
  hint,
  value,
  onChange,
  limits,
  accept = "image/png,image/jpeg,image/webp",
  previewClass = "h-20 w-20",
  maxFileBytes,
  fallback = "👓",
}: {
  label: string;
  hint?: string;
  value: string | null;
  onChange: (v: string | null) => void;
  limits: { maxSide: number; maxChars: number };
  accept?: string;
  previewClass?: string;
  maxFileBytes?: number; // refuse a bigger file before it is even read
  fallback?: string;
}) {
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (maxFileBytes && file.size > maxFileBytes) return toast.error(`That picture is larger than ${Math.round(maxFileBytes / 1024 / 1024)} MB. Please choose a smaller one.`);
    try {
      onChange(await fileToImageDataUrl(file, limits));
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex items-center gap-4">
        <div className={`flex ${previewClass} shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-gray-300 bg-gray-50`}>
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt={`${label} preview`} className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-3xl">{fallback}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => ref.current?.click()}>
            {value ? "Change" : "Upload"}
          </button>
          {value && (
            <button type="button" className="btn-secondary" onClick={() => onChange(null)}>
              Remove
            </button>
          )}
          <input ref={ref} type="file" accept={accept} className="hidden" onChange={pick} />
        </div>
      </div>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}
