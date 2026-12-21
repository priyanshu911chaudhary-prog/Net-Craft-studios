import { useRef, useEffect } from 'react';
import gsap from 'gsap';

import atlassian from '../../assets/images/brand-logo/atlassian_2024-logo_brandlogos.net_lqsq6.png';
import cursor from '../../assets/images/brand-logo/cursor_code_editor-logo_brandlogos.net_rt3vi.png';
import paypal from '../../assets/images/brand-logo/paypal_2014-logo_brandlogos.net_r9meu.png';
import honda from '../../assets/images/brand-logo/honda-logo_brandlogos.net_xhjei.png';
import googlePhotos from '../../assets/images/brand-logo/google_photos_2025-logo_brandlogos.net_lxwt7.png';
import leetcode from '../../assets/images/brand-logo/leetcode-logo_brandlogos.net_c4kgx.png';
import linkedin from '../../assets/images/brand-logo/linkedin-logo.png';
import arcfox from '../../assets/images/brand-logo/arcfox-logo_brandlogos.net_zhtz5.png';
import replit from '../../assets/images/brand-logo/replit-logo_brandlogos.net_afdxm.png';
import youtube from '../../assets/images/brand-logo/youtube_2017-2024-logo_brandlogos.net_2nnlz.png';
import nike from '../../assets/images/brand-logo/nike_just_do_it-logo_brandlogos.net_wp96x.png';
import facebook from '../../assets/images/brand-logo/facebook_2019-2023-logo_brandlogos.net_wgusz.png';

// Row 1 — logos 1 to 6
const row1Logos = [
  { id: 1, src: atlassian, alt: "Client 01", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 2, src: cursor, alt: "Client 02", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 3, src: paypal, alt: "Client 03", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 4, src: honda, alt: "Client 04", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 5, src: googlePhotos, alt: "Client 05", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 6, src: leetcode, alt: "Client 06", className: "h-8 min-[400px]:h-10 md:h-16" },
];

// Row 2 — logos 7 to 12
const row2Logos = [
  { id: 7, src: linkedin, alt: "Client 07", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 8, src: arcfox, alt: "Client 08", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 9, src: replit, alt: "Client 09", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 10, src: youtube, alt: "Client 10", className: "h-8 min-[400px]:h-10 md:h-16" },
  { id: 11, src: nike, alt: "Client 11", className: "h-7 min-[400px]:h-9 md:h-15" },
  { id: 12, src: facebook, alt: "Client 12", className: "h-8 min-[400px]:h-10 md:h-16" },
];

const renderLogo = (logo) => (
  <div key={logo.id} className="flex-shrink-0 flex items-center justify-center px-6 md:px-10 lg:px-12">
    {logo.src ? (
      <img
        src={logo.src}
        alt={logo.alt}
        className={`${logo.className || "h-8 md:h-12"} w-auto object-contain filter grayscale opacity-50 hover:grayscale-0 hover:opacity-100 transition-all duration-300`}
        loading="lazy"
      />
    ) : (
      <div className="w-24 md:w-28 h-8 md:h-10 bg-[#0D0D0D]/[0.06] rounded-sm flex items-center justify-center text-[9px] md:text-[10px] uppercase tracking-widest text-[#0D0D0D]/25">
        {logo.alt}
      </div>
    )}
  </div>
);

// Reusable marquee row driven by GSAP for pixel-perfect, jank-free looping
const MarqueeRow = ({ logos, direction = 'left', speed = 30 }) => {
  const trackRef = useRef(null);
  const tweenRef = useRef(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    // Measure the width of ONE set of logos (the first half of children)
    const totalChildren = track.children.length;
    const singleSetCount = totalChildren / 2;
    let singleSetWidth = 0;
    for (let i = 0; i < singleSetCount; i++) {
      singleSetWidth += track.children[i].offsetWidth;
    }

    // Duration = distance / speed (pixels per second)
    const duration = singleSetWidth / speed;

    // Set initial position for reverse direction
    if (direction === 'right') {
      gsap.set(track, { x: -singleSetWidth });
    }

    // GSAP tween for buttery smooth, GPU-composited infinite loop
    tweenRef.current = gsap.to(track, {
      x: direction === 'left' ? -singleSetWidth : 0,
      duration,
      ease: 'none',
      repeat: -1,
      force3D: true, // GPU compositing
    });

    // Pause on hover
    const handleEnter = () => gsap.to(tweenRef.current, { timeScale: 0, duration: 0.6, ease: 'power2.out' });
    const handleLeave = () => gsap.to(tweenRef.current, { timeScale: 1, duration: 0.6, ease: 'power2.out' });

    track.addEventListener('mouseenter', handleEnter);
    track.addEventListener('mouseleave', handleLeave);

    return () => {
      tweenRef.current?.kill();
      track.removeEventListener('mouseenter', handleEnter);
      track.removeEventListener('mouseleave', handleLeave);
    };
  }, [direction, speed]);

  return (
    <div className="overflow-hidden w-full">
      <div ref={trackRef} className="flex w-max will-change-transform">
        {logos.map(renderLogo)}
        {logos.map((logo) => renderLogo({ ...logo, id: `${logo.id}-dup` }))}
      </div>
    </div>
  );
};

const Clients = () => {
  return (
    <section className="bg-transparent pt-0 pb-10 overflow-hidden w-full my-8 lg:my-12">
      <h2 className="font-sans text-[clamp(14px,4vw,1.1rem)] uppercase tracking-widest text-[#555] mx-4 md:mx-8 lg:mx-14 px-0 lg:px-6 mb-8 lg:mb-12 font-bold text-center lg:text-left" style={{ fontFamily: "Major Mono Display, sans-serif" }}>
        Brand references (not a client list)
      </h2>

      {/* Row 1 — moves left */}
      <div className="mb-4 md:mb-6">
        <MarqueeRow logos={row1Logos} direction="left" speed={35} />
      </div>

      {/* Row 2 — moves right (opposing direction for premium feel) */}
      <MarqueeRow logos={row2Logos} direction="right" speed={25} />
    </section>
  );
};

export default Clients;