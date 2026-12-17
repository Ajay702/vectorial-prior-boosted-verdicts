import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Section({
  id,
  step,
  title,
  lede,
  aside,
  children,
  className,
}: {
  id: string;
  step?: string;
  title: string;
  lede?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={cn("border-t border-line py-14", className)}>
      <div className="mb-7 flex items-end justify-between gap-8">
        <div className="max-w-[720px]">
          {step && <div className="mb-1.5 text-sm text-faint">{step}</div>}
          <h2 className="text-[22px] font-semibold leading-snug tracking-[-0.01em]">{title}</h2>
          {lede && <p className="mt-2 text-muted">{lede}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
