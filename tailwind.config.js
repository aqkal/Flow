/**
 * Tokens taken from measuring the real thing, not from guessing.
 *
 * Scraped from linear.app and stripe.com computed styles:
 *   - Linear's canvas is rgb(8,9,10); its surface ladder steps are almost
 *     imperceptible (9,10,11 -> 15,16,17 -> 22,23,24).
 *   - Its borders are white at 5-12% alpha and sub-pixel wide, not solid grey.
 *     Alpha hairlines sit inside the surface instead of drawing a box on it.
 *   - Its h1 is weight 510. Stripe's is 300. NEITHER USES BOLD for display
 *     type, which is the most reliable tell of a template: reaching for 700
 *     because the heading needs to look important.
 *   - Display tracking is -0.022em, line-height ~1.1.
 *
 * House rules:
 *   - Three radii: 6 / 8 / 12, plus pill. Nothing else.
 *   - No shadows. Depth is the surface ladder.
 *   - One chromatic accent, on the primary action and focus rings only.
 *   - Status colour is permitted because "covered" versus "short" is real
 *     information about money, but only as dots and thin text, never a filled
 *     panel that competes with the accent.
 */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#08090a",
        s1: "#0f1011",
        s2: "#141516",
        s3: "#1a1b1d",
        ink: "#f7f8f8",
        muted: "#d0d6e0",
        subtle: "#8a8f98",
        /**
         * Raised from #62666d, which measured 3.46:1 on the canvas.
         *
         * This is the colour every caption, hint, meta line and empty state on
         * the page is set in, at 11 and 12px, and it was failing WCAG AA by a
         * wide margin. #7d828b clears 4.5:1 on all four surfaces (5.16 on
         * canvas, 4.95 on s1, 4.83 on s2, 4.67 on s3) and is still plainly a
         * step below `subtle`, so the four-rung ladder still reads as a ladder.
         * Tightening the gap at the bottom is the cost of the bottom rung being
         * legible.
         */
        faint: "#7d828b",
        accent: { DEFAULT: "#5e6ad2", hover: "#828fff" },
        pos: "#4cc38a",
        caution: "#d29922",
        neg: "#f2555a",
      },
      borderColor: {
        hair: "rgba(255,255,255,0.07)",
        hairStrong: "rgba(255,255,255,0.13)",
      },
      backgroundColor: {
        wash: "rgba(255,255,255,0.02)",
        washStrong: "rgba(255,255,255,0.045)",
      },
      fontFamily: {
        sans: ["Switzer", "SF Pro Text", "system-ui", "sans-serif"],
        display: ["Outfit", "Switzer", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      fontSize: {
        // Tracking tightens as size grows, which is what stops large type
        // looking like a browser default. Measured: Vercel runs -0.06em at
        // 48px, Linear -0.022em at 38px.
        eyebrow: ["11px", { lineHeight: "1.3", letterSpacing: "0.05em" }],
        caption: ["12px", { lineHeight: "1.45", letterSpacing: "0" }],
        body: ["14px", { lineHeight: "1.5", letterSpacing: "0" }],
        lede: ["16px", { lineHeight: "1.5", letterSpacing: "-0.01em" }],
        figure: ["21px", { lineHeight: "1.2", letterSpacing: "-0.02em" }],
        title: ["24px", { lineHeight: "1.2", letterSpacing: "-0.025em" }],
        display: ["38px", { lineHeight: "1.08", letterSpacing: "-0.032em" }],
      },
      fontWeight: {
        /**
         * Intermediate weights off the variable axis, and nothing above 510.
         *
         * Measured display weights on the sites worth copying: Stripe 300,
         * Ramp 400, Vercel 400, Mercury 480, Linear 510. Not one reaches 600.
         * Reaching for bold to make a heading feel important is the single
         * most reliable sign that nobody chose a type scale.
         */
        book: "400",
        medium: "450",
        strong: "510",
      },
      borderRadius: { sm: "6px", DEFAULT: "8px", lg: "12px", pill: "9999px" },
      keyframes: {
        rise: {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        sweep: { from: { transform: "scaleX(0)" }, to: { transform: "scaleX(1)" } },
        fade: { from: { opacity: "0" }, to: { opacity: "1" } },
        // Transform only, so the panel slides on the compositor rather than
        // relayouting the page behind it on every frame.
        slideIn: {
          from: { transform: "translateX(100%)" },
          to: { transform: "translateX(0)" },
        },
        // The same panel arriving from the bottom, for the phone layout where
        // it is a sheet rather than a drawer.
        slideUp: {
          from: { transform: "translateY(100%)" },
          to: { transform: "translateY(0)" },
        },
      },
      animation: {
        // Decelerate only. Bounce and elastic easing read as a template.
        rise: "rise 260ms cubic-bezier(0.22, 1, 0.36, 1) both",
        sweep: "sweep 520ms cubic-bezier(0.22, 1, 0.36, 1) both",
        fade: "fade 180ms ease-out both",
        "slide-in": "slideIn 260ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "slide-up": "slideUp 280ms cubic-bezier(0.22, 1, 0.36, 1) both",
      },
    },
  },
  plugins: [],
};
