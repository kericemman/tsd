import Image from "next/image";

export function PremiumHeroGallery() {
  return (
    <div className="premium-gallery">
      <div className="premium-gallery-stage premium-gallery-stage-single">
        <Image
          className="premium-hero-lens-image"
          src="/premium/visuals/africa-luminous-lens.png"
          alt="A luminous lens frames a glowing map of Africa and connected technology hubs."
          fill
          priority
          sizes="(max-width: 720px) 100vw, (max-width: 1200px) 46vw, 560px"
        />
      </div>
    </div>
  );
}
