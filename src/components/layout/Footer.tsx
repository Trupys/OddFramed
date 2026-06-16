export function Footer() {
  return (
    <footer 
      style={{ 
        borderColor: 'var(--footer-border-color, var(--border))',
        borderOpacity: 'var(--footer-border-opacity, 0.4)'
      } as any}
      className="fixed bottom-0 left-0 right-0 z-50 w-full border-t bg-background/80 backdrop-blur-md transition-colors duration-500 h-[7dvh]"
    >
      <div className="container mx-auto px-4 lg:px-6 lg:px-8 flex items-center justify-between h-full">
        <p className="text-xs tracking-widest text-muted-foreground">
          © {new Date().getFullYear()} OddFramed
        </p>
        <div className="flex items-center space-x-6 text-xs tracking-widest text-muted-foreground">
          <a href="https://www.instagram.com/oddframed?igsh=eHRrc3B4bTY2bXIy&utm_source=qr" className="hover:text-accent transition-colors" target="_blank" rel="noopener noreferrer">Instagram</a>
        </div>
      </div>
    </footer>
  );
}
