export default function RoleCat({ type, police = false, className = '', pose = 'default' }) {
  const colors = police
    ? { primary: '#A3233D', deep: '#641B2B', accent: '#F2A9B6' }
    : { primary: '#7651A8', deep: '#321B50', accent: '#CDB5E8' };

  return (
    <svg
      className={`role-cat cat-${type}${police ? ' police-cat-art' : ''}${pose !== 'default' ? ` pose-${pose}` : ''}${className ? ` ${className}` : ''}`}
      viewBox="0 0 120 110"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {type === 'admin' && (
        <>
          <g className="admin-cat-gear" stroke="#7651A8" strokeWidth="3" strokeLinecap="round">
            <circle cx="92" cy="25" r="12" />
            <circle cx="92" cy="25" r="4" />
            <path d="M92 8 V12 M92 38 V42 M75 25 H79 M105 25 H109" />
            <path d="M80 13 L83 16 M101 34 L104 37 M104 13 L101 16 M83 34 L80 37" />
          </g>
          <path d="M22 83 C8 72 15 59 24 61" stroke="#7651A8" strokeWidth="5" strokeLinecap="round" />
          <path d="M29 72 C26 53 35 45 58 48 C79 51 85 70 76 88 H31Z" fill="#7651A8" />
          <path d="M31 48 L34 21 L51 34 L68 21 L74 49 C73 66 34 66 31 48Z" fill="#321B50" />
          <path d="M39 51 L40 43 M64 51 L65 43" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M42 89 L40 99 M65 89 L68 99" stroke="#321B50" strokeWidth="7" strokeLinecap="round" />
          <path d="M32 99 H46 M61 99 H75" stroke="#7651A8" strokeWidth="4" strokeLinecap="round" />
          <path d="M46 66 L54 72 L62 66" stroke="#CDB5E8" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {type === 'seller' && (
        <>
          <path d="M24 72 C10 65 15 53 23 51" stroke={colors.primary} strokeWidth="5" strokeLinecap="round" />
          <path d="M29 65 C25 49 35 43 57 46 C77 49 83 69 76 89 H31Z" fill={colors.primary} />
          <path d="M31 46 L34 19 L51 32 L68 19 L75 47 C73 64 34 64 31 46Z" fill={colors.deep} />
          <circle cx="43" cy="46" r="2" fill="#FFFFFF" />
          <circle cx="63" cy="46" r="2" fill="#FFFFFF" />
          <path d="M50 53 Q54 57 58 53" stroke={colors.accent} strokeWidth="2" strokeLinecap="round" opacity={police ? 0 : 1} />
          <g stroke={colors.deep} strokeWidth="2">
            <path d="M72 65 L99 65 L99 76 L72 76Z" fill={colors.accent} />
            <path d="M69 53 L101 53 L101 64 L69 64Z" fill={colors.primary} />
            <path d="M74 41 L98 41 L98 52 L74 52Z" fill={colors.accent} />
          </g>
          <path d="M43 88 L41 99 M65 88 L69 99" stroke={colors.deep} strokeWidth="7" strokeLinecap="round" />
        </>
      )}
      {type === 'buyer' && pose === 'packing' && (
        <>
          <path d="M23 80 C9 69 16 57 24 59" stroke="#7651A8" strokeWidth="5" strokeLinecap="round" />
          <path d="M29 70 C26 51 37 45 57 48 C77 51 83 70 75 87 H31Z" fill="#7651A8" />
          <path d="M31 48 L34 21 L51 34 L68 21 L75 49 C73 65 34 65 31 48Z" fill="#321B50" />
          <circle cx="43" cy="47" r="2" fill="#FFFFFF" />
          <circle cx="63" cy="47" r="2" fill="#FFFFFF" />
          <path d="M50 54 Q54 57 58 54" stroke="#CDB5E8" strokeWidth="2" strokeLinecap="round" />
          <path d="M39 68 Q49 73 58 82" stroke="#7651A8" strokeWidth="8" strokeLinecap="round" />
          <path d="M62 69 Q71 76 78 82" stroke="#7651A8" strokeWidth="8" strokeLinecap="round" />
          <circle cx="59" cy="82" r="4" fill="#CDB5E8" stroke="#321B50" strokeWidth="1.5" />
          <circle cx="79" cy="82" r="4" fill="#CDB5E8" stroke="#321B50" strokeWidth="1.5" />
          <path d="M39 87 L36 98 M70 87 L74 98" stroke="#321B50" strokeWidth="6" strokeLinecap="round" />
        </>
      )}
      {type === 'buyer' && pose === 'reading' && (
        <>
          <path d="M23 84 C8 77 14 63 24 64" stroke="#7651A8" strokeWidth="5" strokeLinecap="round" />
          <path d="M29 69 C31 55 38 51 57 51 C76 51 83 68 75 84 H31Z" fill="#7651A8" />
          <path d="M31 47 L34 21 L51 34 L68 21 L75 48 C73 64 34 64 31 47Z" fill="#321B50" />
          <ellipse className="buyer-cat-eye" cx="43" cy="47" rx="2" ry="3" fill="#FFFFFF" />
          <ellipse className="buyer-cat-eye" cx="63" cy="47" rx="2" ry="3" fill="#FFFFFF" />
          <path d="M50 54 Q54 58 58 54" stroke="#CDB5E8" strokeWidth="2" strokeLinecap="round" />
          <path d="M34 79 L47 84 M34 86 L47 91 M63 84 L77 79 M63 91 L77 86" stroke="#7651A8" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M24 73 Q39 66 55 78 V97 Q39 87 24 93Z" fill="#CDB5E8" stroke="#321B50" strokeWidth="2" />
          <path d="M55 78 Q70 66 86 73 V93 Q70 87 55 97Z" fill="#FFFFFF" stroke="#321B50" strokeWidth="2" />
          <path d="M55 78 V97" stroke="#7651A8" strokeWidth="2" />
          <path d="M39 92 Q44 97 51 95 M60 95 Q67 97 72 92" stroke="#321B50" strokeWidth="6" strokeLinecap="round" />
        </>
      )}
      {type === 'buyer' && pose === 'default' && (
        <>
          <path d="M23 80 C9 69 16 57 24 59" stroke="#7651A8" strokeWidth="5" strokeLinecap="round" />
          <path d="M29 70 C26 51 37 45 57 48 C77 51 83 70 75 87 H31Z" fill="#7651A8" />
          <path d="M31 48 L34 21 L51 34 L68 21 L75 49 C73 65 34 65 31 48Z" fill="#321B50" />
          <circle cx="43" cy="47" r="2" fill="#FFFFFF" />
          <circle cx="63" cy="47" r="2" fill="#FFFFFF" />
          <path d="M24 72 Q40 65 55 77 V96 Q39 85 24 91Z" fill="#CDB5E8" stroke="#321B50" strokeWidth="2" />
          <path d="M55 77 Q70 65 86 72 V91 Q70 85 55 96Z" fill="#FFFFFF" stroke="#321B50" strokeWidth="2" />
          <path d="M55 77 V96" stroke="#7651A8" strokeWidth="2" />
          <path d="M33 80 L47 84 M33 86 L47 90 M64 84 L78 80 M64 90 L78 86" stroke="#7651A8" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M39 91 L36 100 M70 91 L74 100" stroke="#321B50" strokeWidth="6" strokeLinecap="round" />
        </>
      )}
      {police && type === 'seller' && (
        <>
          <g strokeLinecap="round" strokeLinejoin="round">
            <path d="M39 31 L42 22 Q51 16 61 22 L64 31 Q51 28 39 31Z" fill="#8E2434" stroke={colors.deep} strokeWidth="2.5" />
            <path d="M36 31 Q51 27 67 31 L64 35 Q51 32 39 35Z" fill={colors.primary} stroke={colors.deep} strokeWidth="2" />
            <circle cx="51" cy="27" r="2.7" fill={colors.accent} stroke="#FFFFFF" strokeWidth="1.2" />
            <path d="M51 25 L51.7 26.4 H53.2 L52 27.5 L52.4 29 L51 28.2 L49.6 29 L50 27.5 L48.8 26.4 H50.3Z" fill="#FFFFFF" />
          </g>
          <g>
            <circle cx="57" cy="70" r="5" fill={colors.accent} stroke={colors.deep} strokeWidth="1.5" />
            <path d="M57 66.5 L58 69 H60.5 L58.5 70.5 L59.3 73 L57 71.5 L54.7 73 L55.5 70.5 L53.5 69 H56Z" fill="#FFFFFF" />
          </g>
          <g strokeLinecap="round">
            <path d="M37 39 L44 37 M60 37 L67 39" stroke={colors.accent} strokeWidth="2" />
            <ellipse cx="54" cy="54" rx="2.7" ry="3.5" fill={colors.accent} stroke={colors.deep} strokeWidth="1.2" />
          </g>
        </>
      )}
    </svg>
  );
}
