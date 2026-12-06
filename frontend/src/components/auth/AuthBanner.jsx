import React, { useState } from 'react';

export default function AuthBanner() {
  const [imgError, setImgError] = useState(false);

  const primaryBannerWebp = '/assets/auth-banner.webp';
  const primaryBannerImg = '/assets/auth-banner.jpg';
  const fallbackBannerImg =
    'https://images.unsplash.com/photo-1593062096033-9a26b09da705?auto=format&fit=crop&w=1200&q=80';

  return (
    <div className="relative w-full h-full min-h-[580px] lg:min-h-[660px] rounded-[36px] overflow-hidden select-none shadow-xl">
      {/* Background Image (WebP primary with compressed JPEG fallback) */}
      <picture>
        {!imgError && <source srcSet={primaryBannerWebp} type="image/webp" />}
        <img
          src={imgError ? fallbackBannerImg : primaryBannerImg}
          onError={() => setImgError(true)}
          alt="TEGAR Workspace"
          width="896"
          height="1200"
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
      </picture>

      {/* Subtle Atmospheric Gradient for text legibility */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/70" />

      {/* Overlaid Typography strictly matching reference */}
      <div className="relative z-10 p-10 sm:p-12 lg:p-14 flex flex-col justify-between h-full">
        {/* Top Text */}
        <div className="pt-2">
          <h2 className="text-3xl sm:text-4xl lg:text-[40px] font-normal text-white tracking-tight leading-[1.25] font-['Poppins']">
            Sit Straight, Work Better
            <br />
            with <span className="font-bold text-white">Tegar</span>.
          </h2>
        </div>

        {/* Bottom Text */}
        <div className="text-center pb-2">
          <p className="text-xs sm:text-sm font-normal text-white/90 font-['Poppins'] tracking-normal">
            Teknologi Ergonomi Anti Rungkuk
          </p>
        </div>
      </div>
    </div>
  );
}
