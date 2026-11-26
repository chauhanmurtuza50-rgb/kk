/**
 * Site footer (M1a structural stub).
 * Real footer in M2. Contains ONLY safe-public info — optional display phone
 * (<DISPLAY PHONE> placeholder), no shop address, no coordinates (§4.5).
 */
export default function Footer() {
  return (
    <footer className="mt-auto bg-charcoal-950 text-charcoal-300">
      <div className="mx-auto max-w-6xl px-4 py-8 text-sm">
        <p className="font-display font-semibold text-white">KK Chicken</p>
        <p className="mt-2">Fresh raw chicken, cut to order and delivered.</p>
        {/* Public contact + "We deliver to" locality list are added in M2 */}
      </div>
    </footer>
  )
}
