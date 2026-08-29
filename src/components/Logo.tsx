/**
 * The Flow wordmark. Type only, no symbol.
 *
 * Set in Outfit 600 while the entire interface is Switzer. Picked by rendering
 * a dozen candidates at size and comparing them, not from a list: its geometric,
 * near circular o and open w give the word a roundness the interface face does
 * not have, which is the whole job of a mark.
 *
 * Lowercase, because "flow" reads as a product rather than an institution, and
 * tracked to -0.045em, which is well past body spacing. That tightness is what
 * makes a word read as a mark rather than a heading that happens to be there.
 *
 * The terminal dot is the one piece of accent colour outside the primary button
 * and focus rings, so the eye learns this blue means Flow, and means act here,
 * and nothing else.
 */
export function Wordmark({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <span
      className={`${
        size === "lg" ? "text-[31px]" : "text-[22px]"
      } wordmark select-none font-semibold leading-none tracking-[-0.045em] text-ink`}
    >
      flow
      <span className="text-accent">.</span>
    </span>
  );
}
