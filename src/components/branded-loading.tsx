import Image from "next/image";
import { brand } from "@/modules/domain/brand";

export function BrandedLoading({ newsroom = false }: { newsroom?: boolean }) {
  return (
    <main className={newsroom ? "brand-loading brand-loading-newsroom" : "brand-loading"}>
      <div className="brand-loading-card" role="status" aria-live="polite">
        <Image
          src={brand.assets.primary}
          alt={brand.name}
          width={2400}
          height={430}
          priority
          unoptimized
        />
        <span className="brand-loading-track" aria-hidden="true">
          <span />
        </span>
        <p>{newsroom ? "Loading TSD Newsroom…" : `Loading ${brand.name}…`}</p>
      </div>
    </main>
  );
}
