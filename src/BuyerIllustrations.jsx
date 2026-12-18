export function BuyerChibiIcon({ type, className = '' }) {
  return (
    <svg
      className={`buyer-chibi-icon buyer-chibi-icon-${type}${className ? ` ${className}` : ''}`}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {type === 'favorite' && (
        <>
          <path d="M13 25 24 22 31 10 38 22 51 24 42 34 44 48 31 42 19 49 21 35Z" fill="#CDB5E8" stroke="#321B50" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M8 32 13 34M49 15 53 12M18 53 17 58M44 52 47 57" stroke="#7651A8" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="27" cy="31" r="1.8" fill="#321B50" />
          <circle cx="36" cy="31" r="1.8" fill="#321B50" />
          <path d="M29 36 Q31.5 39 34 36" stroke="#321B50" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="23" cy="35" r="2" fill="#E59BAF" />
          <circle cx="40" cy="35" r="2" fill="#E59BAF" />
        </>
      )}
      {type === 'books' && (
        <>
          <path d="M8 20 Q18 15 29 20 V49 Q18 44 8 48Z" fill="#FFFFFF" stroke="#321B50" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M29 20 Q40 15 51 20 V48 Q40 44 29 49Z" fill="#E6D8F3" stroke="#321B50" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M29 20 V49" stroke="#7651A8" strokeWidth="2" />
          <path d="M13 27 Q20 24 25 27M13 33 Q20 30 25 33M34 27 Q41 24 46 27M34 33 Q41 30 46 33" stroke="#A88AC7" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="19" cy="40" r="1.5" fill="#321B50" />
          <circle cx="23" cy="40" r="1.5" fill="#321B50" />
          <path d="M19.5 43 Q21 45 22.5 43" stroke="#321B50" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M9 53 8 57M48 53 50 57" stroke="#7651A8" strokeWidth="2.5" strokeLinecap="round" />
        </>
      )}
      {type === 'parcel' && (
        <>
          <path d="M10 22 31 12 53 22 32 33Z" fill="#E6D8F3" stroke="#321B50" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M10 22 V45 L32 56 V33Z" fill="#CDB5E8" stroke="#321B50" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M53 22 V45 L32 56 V33Z" fill="#B796D5" stroke="#321B50" strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M26 16 47 27M32 14V33M32 56V33" stroke="#7651A8" strokeWidth="2" />
          <circle cx="26" cy="39" r="1.8" fill="#321B50" />
          <circle cx="35" cy="39" r="1.8" fill="#321B50" />
          <path d="M28 44 Q31 47 34 44" stroke="#321B50" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="22" cy="43" r="1.7" fill="#E59BAF" />
          <circle cx="39" cy="43" r="1.7" fill="#E59BAF" />
        </>
      )}
      {type === 'cart' && (
        <>
          <path d="M8 14 H14 L19 39 H48 L54 21 H18" stroke="#321B50" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M20 24 H50 L46 36 H22Z" fill="#CDB5E8" stroke="#7651A8" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="27" cy="29" r="1.6" fill="#321B50" />
          <circle cx="35" cy="29" r="1.6" fill="#321B50" />
          <path d="M28 33 Q31 36 34 33" stroke="#321B50" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="24" cy="46" r="4" fill="#FFFFFF" stroke="#321B50" strokeWidth="2" />
          <circle cx="44" cy="46" r="4" fill="#FFFFFF" stroke="#321B50" strokeWidth="2" />
          <circle cx="49" cy="13" r="5" fill="#E6D8F3" stroke="#7651A8" strokeWidth="1.5" />
          <path d="M48 13H50M49 12V14" stroke="#321B50" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {type === 'home' && (
        <>
          <path d="M8 30 31 11 55 30" stroke="#321B50" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M14 28 V52 H49 V28" fill="#E6D8F3" stroke="#321B50" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M26 52 V37 H37 V52" fill="#CDB5E8" stroke="#7651A8" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="21" cy="34" r="1.6" fill="#321B50" />
          <circle cx="27" cy="34" r="1.6" fill="#321B50" />
          <path d="M22 38 Q24 40 26 38" stroke="#321B50" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}
      {type === 'trash' && (
        <>
          <path d="M18 22 H46 L43 52 Q42 55 39 55 H25 Q22 55 21 52Z" fill="#E6D8F3" stroke="#321B50" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M14 18 H50 M24 18 27 13 H37 L40 18" stroke="#321B50" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M25 29 V37 M39 29 V37" stroke="#7651A8" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="27" cy="41" r="1.5" fill="#321B50" />
          <circle cx="37" cy="41" r="1.5" fill="#321B50" />
          <path d="M29 46 Q32 48 35 46" stroke="#321B50" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="23" cy="44" r="2" fill="#E59BAF" />
          <circle cx="41" cy="44" r="2" fill="#E59BAF" />
        </>
      )}
      {type === 'check' && (
        <>
          <path d="M32 9 39 14 48 14 50 23 56 31 51 39 50 48 41 50 32 56 24 51 15 50 13 41 8 33 13 24 15 15 24 14Z" fill="#CDB5E8" stroke="#321B50" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="m22 32 7 7 14-15" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="15" cy="11" r="2" fill="#7651A8" />
          <circle cx="51" cy="54" r="2" fill="#7651A8" />
        </>
      )}
      {type === 'alert' && (
        <>
          <path d="M32 8 55 49 Q57 54 51 55 H13 Q7 54 10 49Z" fill="#F8E8EC" stroke="#321B50" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M32 23 V36" stroke="#7651A8" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="32" cy="43" r="2" fill="#321B50" />
          <path d="M24 50 Q32 53 40 50" stroke="#321B50" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="20" cy="48" r="2" fill="#E59BAF" />
          <circle cx="44" cy="48" r="2" fill="#E59BAF" />
        </>
      )}
    </svg>
  );
}

export function BuyerAvatar({ name = 'Pembaca', className = '' }) {
  return (
    <span
      className={`buyer-avatar${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={`Avatar ${name}`}
    >
      <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="32" cy="32" r="30" fill="#F0E8F8" />
        <path d="M14 58 Q17 43 32 43 Q47 43 50 58" fill="#7651A8" stroke="#321B50" strokeWidth="2" />
        <path d="M19 27 Q19 12 32 12 Q46 12 46 28 V34 Q43 45 32 46 Q20 44 18 34Z" fill="#FFDCC8" stroke="#321B50" strokeWidth="2" />
        <path d="M18 28 Q15 14 29 9 Q44 8 48 22 L44 27 Q39 21 31 20 Q25 26 18 28Z" fill="#321B50" />
        <path d="M24 32 V33 M39 32 V33" stroke="#321B50" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M29 38 Q32 41 35 38" stroke="#7651A8" strokeWidth="2" strokeLinecap="round" />
        <circle cx="23" cy="37" r="2" fill="#E59BAF" />
        <circle cx="41" cy="37" r="2" fill="#E59BAF" />
        <path d="M24 50 Q32 46 40 50" stroke="#CDB5E8" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </span>
  );
}
