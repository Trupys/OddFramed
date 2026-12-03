import Link from "next/link";

export function Footer() {
  return (
    <footer 
      style={{ 
        borderColor: 'var(--footer-border-color, var(--border))',
      }}
      className="fixed bottom-0 left-0 right-0 z-50 w-full border-t bg-background/80 backdrop-blur-md transition-colors duration-500 h-(--footer-h) pb-[env(safe-area-inset-bottom)]"
    >
      <div className="container mx-auto px-4 lg:px-8 flex items-center justify-between h-full">
        <p className="text-xs tracking-widest text-muted-foreground">
          {/* The smallest phones drop the name, so the links still fit on one line. */}
          © {new Date().getFullYear()}<span className="max-[400px]:hidden"> OddFramed</span>
        </p>
        <div className="flex items-center gap-3 sm:gap-6 text-xs tracking-widest text-muted-foreground">
          <Link href="/privacy" className="hover:text-accent transition-colors">Privacy</Link>
          <Link href="/terms" className="hover:text-accent transition-colors">Terms</Link>
          <a href="https://www.instagram.com/oddframed?igsh=eHRrc3B4bTY2bXIy&utm_source=qr" className="hover:text-accent transition-colors" target="_blank" rel="noopener noreferrer">Instagram</a>
        </div>
      </div>
    </footer>
  );
}
