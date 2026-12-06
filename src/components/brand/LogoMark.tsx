/**
 * The OddFramed mark (its small-size drawing, from the favicon): a photo frame with one corner open, and arrows going
 * out to every place a photo was taken. Drawn in the text colour
 * (currentColor), so it follows the light and dark themes. Name it with
 * aria-label, or leave it out of the accessibility tree (the default).
 */
export function LogoMark({ className, label }: { className?: string; label?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <g transform="translate(64 64) scale(0.95)" strokeLinecap="square" strokeLinejoin="miter">
        <path d="M-44 -30 L-44 -38 Q-44 -44 -38 -44 L-30 -44" fill="none" stroke="currentColor" strokeWidth="5.0" strokeLinecap="round" />
        <path d="M-44 30 L-44 38 Q-44 44 -38 44 L-30 44" fill="none" stroke="currentColor" strokeWidth="5.0" strokeLinecap="round" />
        <path d="M44 30 L44 38 Q44 44 38 44 L30 44" fill="none" stroke="currentColor" strokeWidth="5.0" strokeLinecap="round" />
        <line x1="-1.49" y1="-5.55" x2="-6.99" y2="-26.08" stroke="currentColor" strokeWidth="5.0" strokeLinecap="butt" />
        <polyline points="0.62,-20.87 -6.99,-26.08 -10.97,-17.77" fill="none" stroke="currentColor" strokeWidth="5.0" />
        <line x1="4.07" y1="-4.07" x2="30.41" y2="-30.41" stroke="currentColor" strokeWidth="5.0" strokeLinecap="butt" />
        <polyline points="29.7,-21.21 30.41,-30.41 21.21,-29.7" fill="none" stroke="currentColor" strokeWidth="5.0" />
        <line x1="5.55" y1="1.49" x2="26.08" y2="6.99" stroke="currentColor" strokeWidth="5.0" strokeLinecap="butt" />
        <polyline points="17.77,10.97 26.08,6.99 20.87,-0.62" fill="none" stroke="currentColor" strokeWidth="5.0" />
        <line x1="1.49" y1="5.55" x2="6.99" y2="26.08" stroke="currentColor" strokeWidth="5.0" strokeLinecap="butt" />
        <polyline points="-0.62,20.87 6.99,26.08 10.97,17.77" fill="none" stroke="currentColor" strokeWidth="5.0" />
        <line x1="-4.07" y1="4.07" x2="-19.09" y2="19.09" stroke="currentColor" strokeWidth="5.0" strokeLinecap="butt" />
        <polyline points="-18.38,9.9 -19.09,19.09 -9.9,18.38" fill="none" stroke="currentColor" strokeWidth="5.0" />
        <line x1="-5.55" y1="-1.49" x2="-26.08" y2="-6.99" stroke="currentColor" strokeWidth="5.0" strokeLinecap="butt" />
        <polyline points="-17.77,-10.97 -26.08,-6.99 -20.87,0.62" fill="none" stroke="currentColor" strokeWidth="5.0" />
      </g>
    </svg>
  );
}
