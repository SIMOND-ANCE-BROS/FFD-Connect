/**
 * The two dancers of the app logo, redrawn as vectors so each partner can move
 * on its own. Also the source of the site's shapes: a head (disc) and a ribbon
 * that ends in a point.
 */
export function Couple({ className = '' }: { className?: string }) {
  return (
    <svg
      className={'couple ' + className}
      viewBox="70 56 392 402"
      aria-hidden="true"
      focusable="false"
    >
      <g className="couple-lead">
        <circle cx="190" cy="91" r="29" />
        <path d="M327 71C300 80 279 99 251 111C205 129 162 132 132 150C104 168 101 190 113 207C123 226 142 241 164 254C155 241 152 230 153 222C155 200 172 181 196 165C222 151 252 140 276 122C294 107 311 87 327 71Z" />
        <path d="M173 190C165 203 162 220 166 239C171 257 183 265 196 273C222 287 244 300 261 317.5L289 306C281 288 268 273 244 254.6C232 246 214 235 198 224C183 213 174 202 173 190Z" />
        <path d="M164 259.5C130 259 99 274 84 293C68 318 78 350 97 376C128 421 190 451 245 452.8C320 454 385 420 421 385C385 407 345 421 298 426C245 428 200 406 167 379C140 354 126 330 125 310C123 285 140 266 164 259.5Z" />
      </g>
      <g className="couple-follow">
        <circle cx="389.5" cy="146" r="28" />
        <path d="M324.5 82C304 110 298 138 312 156C320 172 333 183 345 195C370 220 382 243 381.7 272C396 260 411 240 411 217C409 200 397 191 378 179.4C340 159 323 140 321 110C320 100 322 91 324.5 82Z" />
        <path d="M368.5 234C367 254 345 277 318 291C285 309 255 320 228 333C205 345 194 360 195 372C198 392 225 411 252 416.5C230 399 234 382 246 375C262 365 285 369 308 374C335 382 360 385 379 383.8C410 381 437 367 455 345C430 357 402 358 384 349.5C365 340 362 325 367 307C374 282 381 262 368.5 234Z" />
      </g>
    </svg>
  );
}

/** One arm of the logo: links two steps of a diagram. */
export function Ribbon({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      className="ribbon"
      viewBox="0 0 200 60"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        transform={flip ? 'matrix(1 0 0 -1 0 60)' : undefined}
        d="M0 46C52 62 82 40 112 24C140 9 168 4 200 6C168 10 146 19 122 34C88 56 48 68 0 46Z"
      />
    </svg>
  );
}
