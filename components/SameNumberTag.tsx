/** Small "Same number" tag: other customers share this mobile number (family members, friends who use one phone). */
export default function SameNumberTag({ others }: { others?: number }) {
  const title = others && others > 0 ? `${others} other customer${others === 1 ? " uses" : "s use"} this number` : "Several customers use this number";
  return (
    <span className="ml-1.5 inline-flex shrink-0 items-center rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 align-middle text-[10px] font-semibold leading-none text-amber-800" title={title}>
      Same number
    </span>
  );
}
